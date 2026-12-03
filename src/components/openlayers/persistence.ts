/**
 * Save a map full of tactical graphics to GeoJSON, and rebuild it — still
 * **editable** — from that GeoJSON.
 *
 * ## Why one feature per graphic
 *
 * A graphic's rendered line work is derived: the generator produces it from a base
 * geometry plus a handful of inputs. Persisting the derivation rather than the result
 * means a restored graphic is the same object the operator drew, not a picture of it —
 * it rotates, resizes and modifies exactly as before. So a snapshot holds **only the
 * base feature**.
 *
 * ## One object: the graphic describes itself
 *
 * ```jsonc
 * "properties": {
 *   "tacticalGraphic": { "name": …, amplifiers…, "size": …, "rotation": … },
 *   "role": "base", "symbolId": "…", "graphicName": "…"
 * }
 * ```
 *
 * `tacticalGraphic` is the **portable description of the symbol** — the same object the
 * map-agnostic `renderTacticalGraphic` consumes. Everything in it is meters, degrees or
 * text: meaningful to any renderer, in any language, forever. There is nothing else,
 * and that is the contract: a record carrying only this bag rebuilds exactly.
 *
 * ## Why there is no viewport state in the file
 *
 * `getController(name, res)` derives decoration sizes from the map resolution —
 * `20 * res` arrowheads, `res * 20` block widths, `CENTER_PADDING_PX * res` gaps. By the
 * time the generator sees one it is a distance in **meters**, and a distance is portable;
 * the meters-per-pixel it came from is not. So holders stamp the derived value into
 * `tacticalGraphic` on every rebuild, and a restore replays the distance rather than
 * re-deriving one from whatever zoom the loading session happens to be at.
 *
 * The other half is the minimum-length floors (`LineGraphicBase`, `Block`), which
 * *modify base geometry* against a screen-pixel constant. Right on a draw, wrong on a
 * restore — suspended for the rebuild, see `suspendMinimumLength`.
 *
 * There is no exception left. The security operations were one — they held a constant
 * on-screen size, so restore re-anchored them to the live view resolution — and APP-06's
 * four anchor points made them ordinary two-point graphics.
 *
 * Pass `includeDerived` to additionally emit the rendered `graphic` and `label`
 * features. Restore ignores them; they are there for consumers that only want to draw
 * the shape without this library.
 *
 * ## Order matters when restoring
 *
 * Three steps, and the middle one is squeezed from both sides:
 *
 * 1. **Seed the base geometry.** Some `setLabel`s regenerate the shape, and they
 *    regenerate *from the base* — with an empty base they throw deep inside turf.
 * 2. **Apply amplifiers.** `AreaGraphicBase.setLabel` regenerates when Encirclement's
 *    hostility flips, and `RangeFanGraphicBase.setLabel` always does, because bands
 *    change the vertex count. Applied after step 3, both are silently discarded.
 * 3. **Apply the geometry inputs** — the authoritative rebuild, with size and rotation.
 *
 * Then `getFeatures()` is re-read: `MovementGraphicBase` adds or drops its offset handle
 * depending on how many handle points the generator emitted, so the set is only correct
 * once there is geometry to generate from.
 */

import Feature from 'ol/Feature';
import GeoJSON from 'ol/format/GeoJSON';
import {LineString, Point, Polygon} from 'ol/geom';
import type {Coordinate} from 'ol/coordinate';
import type {Feature as GeoJSONFeature, FeatureCollection, Position} from 'geojson';
import {
    applyAmplifierAliases,
    migrateRetiredGraphic,
    upgradeSavedLine,
    declaredSnapshotVersion,
    completeDemolitionBase,
    carriesWidthPointInBase,
    axisFromRectangleRing,
    isRectangular,
    hasAxisAndWidth,
    hasBakedDecoration,
    normalizeDrawnBase,
    statesShapeAsRangeBands,
    shapedByWidth,
    TacticalGraphicName,
    usesStandoffWidth,
    usesDrawnAnchors,
    baseGeometryFor,
    drawnAnchors,
    toSnapshot,
    SNAPSHOT_VERSION,
    snapshotVersionOf,
    UnsupportedSnapshotVersionError,
    editableBaseGeometry,
    smoothingKindOf,
    type TacticalGraphicsSnapshot,
} from '@zaes/tactical-graphics';
import {fromLonLat, toLonLat} from 'ol/proj';
import type {TacticalGraphicsManager} from './TacticalGraphicsManager';

/**
 * The full width to spend on a version 1 axis arrow that filed none.
 *
 * Both engines open one of these at 20 screen pixels of half-width, so a save with no `width`
 * at all — the shape MapLibre wrote before it stamped one — comes back the size a fresh draw
 * would be rather than with no arrowhead. @see upgradeAxisBase
 */
const defaultWidthMetres = (resolution: number): number => resolution * 20 * 2;
import type {GraphicLabels, GraphicObject} from '../../utils/graphicLinkRegistry';
import {GraphicLinkRegistry} from '../../utils/graphicLinkRegistry';
import type {TacticalGraphicHandler} from './openlayersAdapter';
import {getController} from './controllerRegistry';
import {LineGraphicController} from './controllers/LineGraphicController';
import {MissionTaskController} from './controllers/MissionTaskController';
import {PolygonGraphicController} from './controllers/PolygonGraphicController';
import {
    GraphicGeometryState,
    readGraphicGeometryState,
    readGraphicLabels,
    readRole,
    writeGraphicProperties,
} from './graphicProperties';

/*
 * **The file format moved to the library**, so MapLibre can stamp the same version without
 * importing across the renderer boundary. Re-exported here because this module's public
 * surface has carried it since 1.3.0 and consumers import it from the `/openlayers` entry.
 * @see core/snapshot.ts
 */
export {SNAPSHOT_VERSION};

/** Map projection the OL features live in. Snapshots are written in 4326. */
const MAP_PROJECTION = 'EPSG:3857';
const GEOJSON_PROJECTION = 'EPSG:4326';

/**
 * Where a restored graphic keeps **the description it arrived with**.
 *
 * A save walks the holders and asks each what it knows, which is the right question for a
 * graphic the operator drew here and the wrong one for a file someone else wrote: a holder that
 * owns no `decorationSize` answers nothing, and the figure the file stated is gone on the
 * first re-save. Measured against MapLibre's own output, that is `decorationSize` on 146 of
 * the 318 — every one of them a screen-sized default spent at the zoom the graphic was drawn
 * at, which is the one value a snapshot carries that nothing else can re-derive, because a
 * snapshot holds no viewport.
 *
 * So the incoming bag is kept beside the holder and a save reads *under* it. Anything the
 * holder states wins, on every key, which is what keeps this from resurrecting an amplifier
 * the operator cleared — `writeGraphicProperties` replaces the bag wholesale, so a field the
 * holder manages is always present in its answer, blank or not. Only a key no holder has an
 * opinion about falls through.
 *
 * It is the mirror of `descriptionOf` on the MapLibre side, and the two together are what
 * make a file mean the same thing whichever engine last wrote it. @see describedProperties,
 */
const FILED_DESCRIPTION_KEY = 'filedDescription';

/**
 * Two bases that are the same base, in degrees.
 *
 * About a millimetre, which is far below anything a normalizer means by moving a point and
 * far above the 3857 round trip the coordinates have already made. It exists so a restore
 * writes the tidied base back when it differs and leaves the feature alone when it does not.
 */
const SAME_BASE_EPSILON_DEG = 1e-8;

const samePath = (a: Position[], b: Position[]): boolean =>
    a.length === b.length &&
    a.every((p, i) => Math.abs(p[0] - b[i][0]) < SAME_BASE_EPSILON_DEG && Math.abs(p[1] - b[i][1]) < SAME_BASE_EPSILON_DEG);

/*
 * The snapshot type is the library's too, and **its version field is optional** — which is
 * the honest shape for a value a *reader* takes. Files written before the stamp was shared
 * between the engines carry no version, and refusing them would refuse collections that are
 * structurally identical to ones this library wrote. `snapshotVersionOf` supplies the
 * default. @see core/snapshot.ts
 */
export type {TacticalGraphicsSnapshot};

/** One graphic that could not be restored, and why. */
export interface RestoreFailure {
    symbolId?: string;
    name?: string;
    error: string;
}

export interface RestoreReport {
    restored: number;
    failed: RestoreFailure[];
    /**
     * The version the file declared, or `LEGACY_SNAPSHOT_VERSION` where it declared none.
     *
     * **A missing version is not an invalid file.** Every MapLibre export up to
     * carried none — the stamp lived in this module, which MapLibre cannot import — and a
     * host assembling a collection by hand from the documented property carries none
     * either. Both are structurally identical to what this engine writes, so they are read,
     * and the report says what was assumed rather than leaving the caller to guess.
     */
    version: number;
}

export interface SerializeOptions {
    /**
     * Also emit the rendered `graphic` and `label` features. Restore ignores them —
     * they exist so a consumer can draw the symbol without this library. Off by
     * default: they are derived state, and a snapshot that carries two copies of the
     * same shape can disagree with itself.
     */
    includeDerived?: boolean;
}

const format = new GeoJSON();

/** Keys `writeGraphicProperties` merges in that are not amplifiers. */
export const GEOMETRY_KEYS = ['radius', 'decorationSize', 'width', 'length', 'rotation', 'bend', 'mirrored'] as const;

/**
 * The geometry inputs out of a stamped bag — **every key `GEOMETRY_KEYS` writes**.
 *
 * A function rather than an object literal at the call site, and exported, because the
 * literal it replaces quietly omitted `length` and nothing could see it: `GraphicGeometryState`
 * is a `Pick` of optional fields, so a missing key is a valid value of the type and the
 * compiler has no opinion. The restore then always fell through to `radius`, which is fine
 * for a file OpenLayers wrote — that engine stamps both — and wrong for one MapLibre wrote,
 * which stamps `length` and no `radius`. A rectangular target came back at the *view
 * resolution* instead of its own size. @see restoreTacticalGraphics
 *
 * `persistence.test.ts` walks `GEOMETRY_KEYS` against this, so the next key added to the
 * write side cannot be dropped from the read side.
 */
export function readGeometryState(bag: Record<string, unknown>): GraphicGeometryState {
    return {
        radius: bag.radius as number | undefined,
        decorationSize: bag.decorationSize as number | undefined,
        width: bag.width as number | undefined,
        length: bag.length as number | undefined,
        rotation: bag.rotation as number | undefined,
        bend: bag.bend as number | undefined,
        mirrored: bag.mirrored as boolean | undefined,
    };
}

/**
 * Splits a stamped bag back into the amplifiers a `setLabel` expects. `name` and the
 * geometry inputs are handled separately, and passing them through as "labels" would
 * put them straight back into the bag on the next write.
 */
function toLabels(bag: Record<string, unknown>): GraphicLabels {
    const labels: Record<string, unknown> = {...bag};
    delete labels.name;
    for (const key of GEOMETRY_KEYS) delete labels[key];
    return {designation: '', ...labels} as GraphicLabels;
}

/** First value of `prop` found across a handler's features, if any. */
function findProp<T>(handler: TacticalGraphicHandler, prop: string): T | undefined {
    for (const feature of handler.getFeatures()) {
        const value = feature.get(prop);
        if (value !== undefined && value !== null) return value as T;
    }
    return undefined;
}

/**
 * A bag with the figures this engine refuses to file taken out of it.
 *
 * **`statePublishedFor` is the rule; this applies it to a whole bag**, so the two doors that
 * both had to know it cannot drift. Those doors are a restore, which keeps what the file
 * stated, and a save, which publishes what the holders stamped — and each was separately
 * capable of putting back a figure the library had already decided not to keep beside the
 * points that carry it. The reason has a name: 151204 contain went on reporting the file's
 * 40 km next to a symbol drawn at 29.8, because a number filed beside the geometry it came
 * from is then trusted over it.
 *
 * Both were live. Carrying the description forward without this re-filed `radius` and
 * `rotation` for the eight drawn-anchor graphics the sample sheet states a radius for; saving
 * without it filed the holder's own derived `radius` beside the `length` and `width` that are
 * the whole of the five axis-and-width plates' shape, contradicting them by 150 km.
 */
function describedBy(name: TacticalGraphicName, bag: Record<string, unknown>): Record<string, unknown> {
    // `readGeometryState` is defined as the `GEOMETRY_KEYS` subset and nothing else, so the
    // three figures 200700 states its shape as have to be read across by hand. They are not
    // *removed* by any rule here — they are what makes a `radius` beside them redundant.
    const state: GraphicGeometryState = {
        ...readGeometryState(bag),
        startRange: bag.startRange as number | undefined,
        stopRange: bag.stopRange as number | undefined,
        searchAxisAzimuthDeg: bag.searchAxisAzimuthDeg as number | undefined,
    };
    const published = statePublishedFor(name, state) as Record<string, unknown>;
    const described = {...bag};
    for (const key of GEOMETRY_KEYS) {
        if (state[key] !== undefined && published[key] === undefined) delete described[key];
    }
    return described;
}

/**
 * Reads back the properties a graphic needs to be rebuilt.
 *
 * Assembled from the handler rather than trusted off the base feature, because not
 * every holder stamps everything everywhere: `drawingResolution` in particular lives
 * on whichever feature its holder happened to choose, and the block and exfiltrate
 * families never write a `tacticalGraphic` bag at all unless the operator opens the
 * properties dialog.
 */
function collectProperties(handler: TacticalGraphicHandler): Record<string, unknown> | undefined {
    const base = handler.graphic.base;
    const name = (findProp<TacticalGraphicName>(handler, 'graphicName')
        ?? (readGraphicLabels(base) as GraphicLabels & {name?: TacticalGraphicName}).name);
    if (!name) return undefined;

    const bag = {...readGraphicLabels(base), ...readGraphicGeometryState(base)} as Record<string, unknown>;
    // A holder that never stamped anything still has state worth saving.
    if (Object.keys(bag).length <= 1) {
        for (const feature of handler.getFeatures()) {
            Object.assign(bag, readGraphicLabels(feature), readGraphicGeometryState(feature));
        }
    }

    // **Under** the holder's answer, never over it: a value this engine manages is the live
    // one, and a value it does not manage is the file's to keep. @see FILED_DESCRIPTION_KEY
    const filed = (base.get(FILED_DESCRIPTION_KEY) ?? {}) as Record<string, unknown>;

    return {
        tacticalGraphic: describedBy(name, {...filed, ...bag, name}),
        role: 'base',
        // Mirrors `tacticalGraphic.name` for the OL-side dialog, which reads this
        // property directly. Restore prefers `tacticalGraphic.name`; this is a fallback
        // that also makes hand-written records easier.
        graphicName: name,
        symbolId: handler.getSymbolId(),
    };
}

/** Writes one OL feature out as GeoJSON in 4326, with `properties` replaced wholesale. */
function toGeoJSON(feature: Feature, properties: Record<string, unknown>): GeoJSONFeature {
    const written = format.writeFeatureObject(feature, {
        dataProjection: GEOJSON_PROJECTION,
        featureProjection: MAP_PROJECTION,
    }) as GeoJSONFeature;
    written.properties = properties;
    return written;
}

/**
 * One graphic as the portable base feature — what `snapshot()` would write for it.
 *
 * Exported because the selection needs exactly this: a host reading `getSelection()`
 * gets the same `properties.tacticalGraphic` bag it would get from a save, rather than
 * a second, subtly different description of the same symbol. @see SelectedGraphic
 */
export function serializeOneGraphic(handler: TacticalGraphicHandler): GeoJSONFeature {
    return toGeoJSON(handler.graphic.base, collectProperties(handler) ?? {});
}

/**
 * Snapshots every graphic the manager is holding.
 *
 * Walks `graphicControllers` rather than the vector source: the source is a flat bag of
 * features with no notion of which belong together, whereas each controller knows its
 * own base. A graphic drawn but never registered with the manager is not saved, which
 * matches what the rest of the manager already considers to exist.
 */
/**
 * The latitude a restored graphic is going to, in degrees, or the equator if its geometry
 * cannot say.
 *
 * Read off the **saved** feature rather than the map, because the figure it decides is a
 * property of the symbol's place on the ground and not of where the operator happens to be
 * looking. @see getController
 */
function restoreLatitude(feature: GeoJSONFeature): number {
    const coordinates = (feature.geometry as {coordinates?: unknown} | undefined)?.coordinates;
    let node: unknown = coordinates;
    while (Array.isArray(node) && Array.isArray(node[0])) node = node[0];
    return Array.isArray(node) && typeof node[1] === 'number' ? node[1] : 0;
}

/**
 * The geometry state a restore may stamp, which for a drawn-anchor graphic is not all of it.
 *
 * `MissionTaskGraphicBase.writeBase` refuses to file `radius`, `rotation` and `mirrored` for
 * the graphics whose anchor points carry them — *"stamping them as well is a second copy of
 * the geometry"*, decided after the demolition block and 200700 each shipped one.
 * The restore was filing exactly those three anyway, straight out of the saved bag, and
 * `writeGraphicProperties` merges, so the figure stuck: 151204 contain rebuilt its shape from
 * the points and went on reporting the file's 40 km beside a symbol drawn at 29.8.
 *
 * The arrowhead size is deliberately kept. It is a screen distance rather than a place, so the
 * points cannot carry it, which is the same line `writeBase` draws. @see usesDrawnAnchors
 */
function statePublishedFor(name: TacticalGraphicName, state: GraphicGeometryState): GraphicGeometryState {
    /*
     * **And a radius is a third copy for the five drawn about an axis and a width.**
     *
     * 240802, the three maritime ellipses and 200600 state a `length` *and* a `width` about
     * one anchor point, which is the whole of their shape — `axisAndWidth` is the library's
     * statement of the pair and both engines build from it. A `radius` arriving beside the two
     * is the older, partial way of saying the same thing, and once the pair is present nothing
     * reads it: `applyRestoredGeometry` spends `length / 2` and ignores the radius entirely.
     * Filing this holder's own derived one anyway put a number in the file that contradicted
     * the two beside it — a bag stating 180,000 came back filed at 30,600 — which is the
     * defect `usesDrawnAnchors` is guarded against, one family over.
     *
     * Only when the pair is actually there. A legacy bag carrying a radius and no length still
     * needs it, because for that file the radius *is* the description. @see hasAxisAndWidth
     */
    let published = state;

    /*
     * **A `radius` is the older, partial way of saying three other things**, and once the
     * thing it is partial to is present, filing it too is a second copy of the shape. Each
     * of these was measured after a carried description started keeping figures this engine
     * had previously dropped on the floor:
     *
     * - **An axis and a width.** 240802, the three maritime ellipses and 200600 state a
     *   `length` *and* a `width` about one anchor point, which is the whole of their shape —
     *   `applyRestoredGeometry` spends `length / 2` and never looks at the radius. A bag
     *   stating 180,000 came back filed at 30,600, contradicting the pair beside it.
     * - **A baked decoration.** For these the radius *is* the decoration size — that is what
     *   `bakedDecorationSize` reads and what `LineGraphicBase.setOffset` replays — so a
     *   `decorationSize` and a `radius` in one bag are two names for one number, and the
     *   engines disagreed over which: 180,000 here against 89,832 on MapLibre for a bridge.
     * - **A search axis and its range bands.** 200700's plate names a start range, a stop
     *   range *and* a search azimuth, and against all four a `radius` is the outer ring said
     *   less precisely and a `rotation` is the azimuth said less precisely. Neither is
     *   updated by a gesture, so a rotate left the file saying 0 where the graphic had turned
     *   26.1 degrees.
     *
     *   **Keyed on the azimuth, not on the bands.** The weapon and sensor range fans state
     *   bands too, and theirs are *derived from* a stated `radius` — `sizeDefaults` spends
     *   the radius as the outer ring and `RSD_DEFAULT_START_SHARE` as the inner. Dropping the
     *   radius there would keep the derived pair and throw away what it was derived from,
     *   which is this rule pointed backwards. The azimuth is what only 200700 states.
     *
     * Only when the fuller statement is actually there. A legacy bag carrying a radius and
     * nothing else still needs it, because for that file the radius *is* the description.
     * @see hasAxisAndWidth, hasBakedDecoration, statesShapeAsRangeBands
     */
    const statedMorePrecisely =
        (hasAxisAndWidth(name) && published.length !== undefined)
        || (hasBakedDecoration(name) && published.decorationSize !== undefined)
        || (statesShapeAsRangeBands(name) && published.searchAxisAzimuthDeg !== undefined);
    if (statedMorePrecisely) {
        const {radius: _radius, ...withoutReach} = published;
        published = withoutReach;
    }
    if (statesShapeAsRangeBands(name) && published.searchAxisAzimuthDeg !== undefined) {
        const {rotation: _rotation, ...withoutTurn} = published;
        published = withoutTurn;
    }

    if (!usesDrawnAnchors(name)) return published;
    const {radius: _reach, rotation: _rotation, mirrored: _mirrored, ...carried} = published;
    return carried;
}

/**
 * Rebuilds, in place, every graphic a geometry-moving config change reshapes.
 *
 * The OpenLayers half of `rebuildPaintedGraphic`: `smoothLines` changes what the generators
 * build, and a restyle only re-runs the style functions over geometry already held. Each
 * holder regenerates from its own base, keeping its features, its id, its selection and every
 * scalar it holds. The minimum-length floors are suspended exactly as a restore suspends them,
 * because the base is final and re-flooring it at today's zoom would lengthen it.
 * @see geometryConfigKey
 */
export function rebuildGraphicsForConfig(manager: TacticalGraphicsManager): void {
    for (const handler of manager.graphicControllers) {
        const name = handler.getFeatures().map(f => f.get('graphicName')).find(Boolean);
        if (!smoothingKindOf(name)) continue;
        const base = handler.graphic.base;
        if (!base.getGeometry()) continue;
        const holder = handler.graphic as {suspendMinimumLength?: boolean};
        const guarded = typeof holder.suspendMinimumLength === 'boolean';
        if (guarded) holder.suspendMinimumLength = true;
        try {
            handler.graphic.setBaseFeature(base);
        } finally {
            if (guarded) holder.suspendMinimumLength = false;
        }
    }
}

export function serializeTacticalGraphics(
    manager: TacticalGraphicsManager,
    opts: SerializeOptions = {},
): TacticalGraphicsSnapshot {
    const features: GeoJSONFeature[] = [];

    for (const handler of manager.graphicControllers) {
        const properties = collectProperties(handler);
        if (!properties) continue;

        const base = handler.graphic.base;
        if (!base.getGeometry()) continue;
        features.push(toGeoJSON(base, properties));

        if (!opts.includeDerived) continue;
        for (const feature of handler.getFeatures()) {
            const role = readRole(feature);
            if (role !== 'graphic' && role !== 'label') continue;
            if (!feature.getGeometry()) continue;
            features.push(toGeoJSON(feature, {...properties, role}));
        }
    }

    return toSnapshot(features);
}

/**
 * Gives a freshly built handler its base geometry.
 *
 * Point-anchored graphics go through `updateGeom`, not `setBaseFeature`: their center,
 * size and rotation are cached on the holder and `updateGeom` is the only entry that
 * sets all three together. Shared with the demo's sample gallery, which needs the same
 * dispatch to build graphics without a draw interaction.
 */
export function applyRestoredGeometry(
    handler: TacticalGraphicHandler,
    base: Feature,
    state: GraphicGeometryState,
): void {
    /*
     * **A rectangular zone saved as the box it was drawn as.**
     *
     * APP-06 defines these as two anchor points and a width, and that is what the base
     * carries — but every file written before it holds the drawn ring.
     * Read the axis and the width back out: the same rectangle returns, and it returns
     * with a width the operator can drag. @see axisFromRectangleRing
     */
    const geometry = base.getGeometry();
    const restoredName = (handler.graphic as {name?: TacticalGraphicName; graphicName?: TacticalGraphicName}).name
        ?? (handler.graphic as {graphicName?: TacticalGraphicName}).graphicName;
    if (restoredName && isRectangular(restoredName) && geometry instanceof Polygon) {
        const ring = geometry.getCoordinates()[0]?.map(c => toLonLat(c)) as [number, number][] | undefined;
        const axis = axisFromRectangleRing(ring);
        if (axis) {
            base = new Feature(new LineString([fromLonLat(axis.p1 as Coordinate), fromLonLat(axis.p2 as Coordinate)]));
            if (state.width === undefined) state = {...state, width: Math.round(axis.halfWidth * 2)};
        }
    }

    /*
     * **A graphic that used to be dropped, saved as the single point it was dropped on.**
     *
     * The shim below does this for the frame-editing holders, and it is keyed on
     * `MissionTaskController` — so a graphic that leaves that family takes its own legacy
     * files with it. 344000 pursuit did exactly that, when it was made to edit
     * as the cane arrow it draws: every pursuit saved before then is a `Point` plus a radius
     * and a rotation, and it silently stopped upgrading.
     *
     * Done here instead, before any controller branch, because the question is about the
     * *base* and not about who holds it: a graphic whose base is a `LineString` now, handed a
     * `Point`, is a file from before its conversion. `drawnAnchors` is the library's own
     * layout for each of them, which is the same function the holders wrote their points with
     * — so the upgraded symbol is the one that was saved, not an approximation of it.
     * @see drawnAnchors, baseGeometryFor
     */
    const restoredGeometry = base.getGeometry();
    if (restoredName && restoredGeometry instanceof Point && baseGeometryFor(restoredName) === 'LineString') {
        const anchors = drawnAnchors(restoredName, {
            center: toLonLat(restoredGeometry.getCoordinates() as Coordinate) as Position,
            size: state.radius ?? 0,
            rotation: state.rotation ?? 0,
            bend: state.bend,
            mirrored: state.mirrored,
        });
        if (anchors?.length) {
            base = new Feature(new LineString(anchors.map((c: Position) => fromLonLat(c as Coordinate))));
        }
    }

    if (handler instanceof MissionTaskController) {
        // **The shim.** A graphic converted to APP-06's drawn anchor points saves a
        // LineString base, and one saved before the conversion saves a Point. Both have
        // to restore: the anchored form is handed straight to `setBaseFeature`, which
        // reads the frame back out of the points; the old form keeps going through
        // `updateGeom` with the center, radius and rotation it was saved with, and the
        // holder writes the anchor points out on the next update. Nothing an operator saved
        // stops loading, and it upgrades in place. @see core/anchors.ts
        const geometry = base.getGeometry();
        if (geometry instanceof LineString && usesDrawnAnchors(handler.graphic.name)) {
            if (state.decorationSize !== undefined) {
                const withHead = handler.graphic as {headSize?: number};
                if (typeof withHead.headSize === 'number') withHead.headSize = state.decorationSize;
            }
            // No floor to suspend on the way in any more: the anchor points are the size,
            // and a restore rebuilds from them. This used to guard against a draw-time
            // minimum measured at *this* session's zoom, which brought an envelopment saved
            // zoomed in back 4x too large. @see decorationSizes.ts, "There is no floor"
            handler.setBaseFeature(base as Feature<LineString>);
            if (state.mirrored !== undefined) handler.setMirrored?.(state.mirrored);
            return;
        }

        const coords = (geometry as Point | undefined)?.getCoordinates();
        if (!coords || coords.length < 2) throw new Error('point-based graphic has no center coordinate');
        // `bend` before `updateGeom`: the holder reads it back out when it
        // regenerates, so setting it afterwards would leave the restored graphic drawn
        // at the default sharpness until the next edit. It also has to be before the
        // holder writes its anchor points out, since the reach is derived from it.
        //
        // Routed through the holder's own `setBend` rather than an `instanceof
        // TurnGraphicBase` test: envelopment is a sibling of that class, not a subclass,
        // so the old check skipped it and every saved envelopment restored at the
        // default bend. @see TurnGraphicBase.setBend
        /*
         * **200700's four numbers, before the frame is rebuilt.**
         *
         * A point-anchored graphic restores through `updateGeom` rather than
         * `setBaseFeature`, so a holder whose shape is stated as values rather than as a
         * `radius` and a `rotation` has to be handed them here. Without it a saved radar
         * search doctrine came back at whatever size the fallback produced — caught by
         * `manipulateRoundTrip`, which resizes before saving. @see RangeFanGraphicBase.radar
         */
        const stated = handler.graphic as {adoptStatedShape?: (s: GraphicGeometryState) => void};
        stated.adoptStatedShape?.(state);

        const bendable = handler.graphic as {setBend?: (value: number) => void};
        if (state.bend !== undefined) bendable.setBend?.(state.bend);
        // Arrowhead size, for the holders that carry one. Seeded from the drawing
        // resolution when the graphic was made and stamped since, because a restore has
        // no drawing resolution to re-derive it from. Before `updateGeom`, which reads it.
        const withHead = handler.graphic as {headSize?: number};
        if (state.decorationSize !== undefined && typeof withHead.headSize === 'number') {
            withHead.headSize = state.decorationSize;
        }
        if (state.mirrored !== undefined) handler.setMirrored?.(state.mirrored);
        // The rectangular target is the one point-anchored graphic whose shape is filed
        // rather than derived: its width is typed, never dragged, so nothing else replays
        // it. Duck-typed for the same reason the flags above are — a future holder that
        // files a width should inherit this without being named here.
        const widthed = handler.graphic as {setOffset?: (n: number) => void};
        if (state.width !== undefined) widthed.setOffset?.(state.width / 2);
        handler.graphic.updateGeom({
            center: coords as Coordinate,
            // `size` is a half-length for a graphic that files a length, and a radius
            // for everything else. A holder files one or the other, never both.
            size: state.length !== undefined ? state.length / 2 : state.radius,
            rotation: state.rotation,
        });
        return;
    }

    if (handler instanceof PolygonGraphicController) {
        handler.setBaseFeature(base as Feature<Polygon>);
        // Encirclement's triangles are sized from a stamped distance. Without this the
        // area families re-derive it from the loading session's resolution.
        const holder = handler.graphic as {setOffset?: (n: number) => void};
        if (state.decorationSize !== undefined) holder.setOffset?.(state.decorationSize);
        return;
    }

    if (handler instanceof LineGraphicController) {
        // Minimum-length floors modify base geometry against a screen-pixel constant.
        // Correct while drawing, wrong here: this geometry is already final, so
        // re-applying a larger floor lengthens the line the operator drew. Suspended for the
        // rebuild only, so draw and modify keep the protection.
        //
        // Duck-typed rather than instanceof: `LineGraphicBase` and `Block` both carry
        // the flag and neither shares a base class with the other, so a name check here
        // would silently miss whichever one a future holder copies.
        const holder = handler.graphic as {suspendMinimumLength?: boolean};
        const guarded = typeof holder.suspendMinimumLength === 'boolean';
        if (guarded) holder.suspendMinimumLength = true;
        try {
            handler.setBaseFeature(base as Feature<LineString>);
        } finally {
            if (guarded) holder.suspendMinimumLength = false;
        }
        // The holder's own scalar, replayed. A line holder stamps whichever of the two it
        // owns and never both: `width` for the families whose number is a perpendicular
        // half-width (movement, air corridor), `radius` for the ones whose number is a
        // reach or a decoration size. After the geometry — `setOffset` regenerates, and
        // there is nothing to regenerate from until the base is set.
        // `setOffset` takes the holder's own number, and a holder owns exactly one of the
        // three: a half-width for the width family (stored full, so halve it back), a
        // decoration size for the line families, a radius for anything with a center.
        // **Decoration size first, because a width is not always the holder's own scalar.**
        // It was, while every line holder owned exactly one number. The multiple-strike
        // safe distance zone broke that: its `width` is the standoff between its two rings,
        // a typed amplifier the generator reads straight from the bag, and it sits beside
        // the decoration size its holder stamps like every other line graphic. Replaying
        // the standoff through `setOffset` overwrote that decoration size with an unrelated
        // number and the round trip stopped agreeing with itself.
        //
        // The width families are unaffected: `AirCorridor` and `MovementGraphicBase` stamp
        // a width and no decoration size, so they still take the second branch.
        /*
         * **Nothing beside the base may set a width the base itself states.**
         *
         * `MovementGraphicBase.setOffset` moves the stored width point for the eleven axis
         * arrows, which is right for a grip drag and destructive here: the point is already in
         * the coordinates that were just restored, and replaying a scalar over it republishes
         * it at whatever number happened to be in the bag. The sample sheet is the case that
         * showed it — its records carry a `decorationSize`, so every axis arrow on the sweep
         * came back with its width point 300 km from where MapLibre, which rebuilds from the
         * geometry and reads the width off it, put the same graphic's.
         *
         * A version 1 record is unaffected: `upgradeAxisBase` has already spent the `width`
         * beside it on the way in, so the coordinate states the saved figure before this runs.
         * @see carriesWidthPointInBase, optionsFromWidthPoint
         */
        /*
         * **`radius` is not a rectangle's scalar, and must not be spent as one.**
         *
         * The chain below is "the holder's own number", and for a rectangle that number is the
         * half-width. `radius` means *how far does this reach* — a centre-anchored figure — and
         * no rectangle files one; the library's answer for an un-typed rectangle width is
         * `rectangleDefaultHalfWidth`, which is what the holder seeds for itself. So a stray
         * radius arriving in the bag, from a hand-written file or an older format, was being
         * read as half the box. Measured on 152500 free fire area with `radius` 40,000 and no
         * width: 80 km wide here against MapLibre's own seed for the same file, which ignores
         * the field. @see isRectangular, rectangleDefaultHalfWidth
         */
        const reach = restoredName && isRectangular(restoredName) ? undefined : state.radius;
        /*
         * **A width outranks a decoration size for the families whose scalar *is* the width.**
         *
         * The order above was written against the files this engine writes. OpenLayers stamps
         * one number per holder, so a corridor or a rectangle arrived carrying a `width` and
         * nothing else and the decoration branch never fired — which is what the note above
         * means by "the width families are unaffected". It is only true of a file OpenLayers
         * wrote. MapLibre states both: a width, because the shape is built from one, and the
         * 20 px `decorationSize` every drawn graphic gets. Reading that file here spent the
         * decoration as the half-width and threw the stated one away — measured on the twenty
         * rectangular areas, a box saved at 87,465 m came back 45,733 wide and drew **20.7 km**
         * from where the same file draws on MapLibre.
         *
         * `shapedByWidth` is the library's own answer to "is this graphic built from a width",
         * which is the question, and it is the same predicate MapLibre files one against. The
         * standoff zone is excluded for the reason the note above gives: its `width` is a gap
         * between two rings rather than the holder's scalar, and it is replayed through
         * `setStandoff` a few lines down. @see shapedByWidth, usesStandoffWidth
         */
        const widthIsTheScalar = restoredName !== undefined
            && shapedByWidth(restoredName)
            && !usesStandoffWidth(restoredName)
            && state.width !== undefined;
        const scalar = carriesWidthPointInBase(restoredName)
            ? undefined
            : widthIsTheScalar
                ? (state.width as number) / 2
                : state.decorationSize ?? (state.width !== undefined ? state.width / 2 : reach);
        if (scalar !== undefined) handler.setOffset?.(scalar);
        // A width that is an amplifier rather than a half-width. `toLabels` strips it from
        // the bag as a geometry key, so a holder that reads one needs it handed back here or
        // it re-seeds from the loading session's zoom. Duck-typed: only the multiple-strike
        // zone answers today, and a future holder that files a standoff inherits this.
        const standoffed = handler.graphic as {setStandoff?: (n: number) => void};
        if (state.width !== undefined) standoffed.setStandoff?.(state.width);
        // Which side the hook hangs on — user intent, so it has to come back.
        if (state.mirrored !== undefined) handler.setMirrored?.(state.mirrored);
        return;
    }

    throw new Error(`unclassified controller for restore: ${handler.constructor.name}`);
}

/**
 * Rebuilds every graphic in a snapshot onto the manager.
 *
 * Additive — it does not clear what is already on the map. Call
 * `clearAllGraphics(manager)` first for a load-over-the-top.
 *
 * A graphic that fails is rolled back feature-by-feature and reported rather than
 * aborting the load, so one unreadable record cannot cost the operator the other fifty.
 */
export function restoreTacticalGraphics(
    manager: TacticalGraphicsManager,
    snapshot: FeatureCollection,
): RestoreReport {
    const report: RestoreReport = {restored: 0, failed: [], version: snapshotVersionOf(snapshot)};
    if (!snapshot || !Array.isArray(snapshot.features)) {
        report.failed.push({error: 'not a GeoJSON FeatureCollection'});
        return report;
    }
    // A file newer than this library holds a shape it has no rule for; reading it as the
    // current one would draw it wrong without saying so. Refused whole, and reported.
    // @see assertReadableSnapshotVersion
    if (report.version > SNAPSHOT_VERSION) {
        report.failed.push({error: new UnsupportedSnapshotVersionError(report.version).message});
        return report;
    }

    for (const entry of snapshot.features as unknown[]) {
        // One bad entry is one failure, not the file. @see restoreSnapshotGraphics
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
            report.failed.push({error: 'not a GeoJSON feature'});
            continue;
        }
        const raw = entry as GeoJSONFeature;
        const rawProps = raw.properties;
        const props = (rawProps && typeof rawProps === 'object' ? rawProps : {}) as Record<string, unknown>;
        // Derived features carry the same properties as their base; only bases rebuild.
        if (props.role !== undefined && props.role !== 'base') continue;

        // A snapshot is exactly the case the alias exists for: this bag may have been
        // written before 3.0.0 renamed `label` and `secondId`. @see applyAmplifierAliases
        let bag = applyAmplifierAliases((props.tacticalGraphic ?? {}) as Record<string, unknown>);
        let source = raw;
        /*
         * **And this bag may name a graphic that no longer exists.** `FightingPosition` was
         * retired into `FortifiedPosition` — the same bracket under FM's name for it — and
         * the two drew from different point models, so the record needs its geometry
         * rewritten and not just its name. One direction, applied here so a file written
         * before the retirement opens rather than reporting an unknown graphic.
         * @see migrateRetiredGraphic
         */
        const migrated = migrateRetiredGraphic(bag as never, raw.geometry);
        if (migrated) {
            bag = migrated.properties as unknown as Record<string, unknown>;
            // Parsed from the rewritten record, not the saved one: the survivor's base is a
            // front edge where the retired graphic filed a centre.
            source = {...raw, geometry: migrated.geometry, properties: {...props, tacticalGraphic: bag}};
        }
        const name = (bag.name ?? props.graphicName) as TacticalGraphicName | undefined;
        const symbolId = (props.symbolId as string) || crypto.randomUUID();
        // The geometry an engine edits, out of the one the file carries. @see filedBaseGeometry
        if (name && source.geometry) {
            const editable = editableBaseGeometry(name, source.geometry, bag);
            if (editable !== source.geometry) source = {...source, geometry: editable};
        }

        if (!name) {
            report.failed.push({symbolId, error: 'feature has no graphic name'});
            continue;
        }

        let handler: TacticalGraphicHandler | undefined;
        let added: Feature[] = [];
        try {
            // The current view resolution, and nothing from the file. Holders seed their
            // decoration sizes from it, then the stamped meter values in `tacticalGraphic`
            // overwrite them — so which resolution this is does not affect the result.
            const resolution = manager.map.getView().getResolution();
            if (!resolution || resolution <= 0) {
                throw new Error('no resolution available to build the controller with');
            }

            /*
             * **And where it is going**, which decides what a screen-pixel default costs on
             * the ground. `getController`'s latitude defaults to the equator, where a projected
             * metre and a real one agree, and a restore was taking that default: a rectangular
             * zone with no stated width came back 132 km wide at 40 degrees north where
             * MapLibre, which converts, built the same file at 101. The error is 1/cos, so it
             * grows with latitude — half again at 50 degrees. @see RectangularAreaGraphicBase
             */
            handler = getController(name, resolution, restoreLatitude(source));
            handler.setSymbolId(symbolId);
            handler.getFeatures().forEach(f => {
                f.set('graphicName', name);
                f.set('symbolId', symbolId);
            });

            const state = readGeometryState(bag);

            // Seed the base geometry onto the holder's *own* base feature before anything
            // else. Two reasons, and they pull in opposite directions:
            //
            //  - Amplifiers must go on before the authoritative rebuild, because
            //    `AreaGraphicBase.setLabel` regenerates when Encirclement's hostility
            //    flips and `RangeFanGraphicBase.setLabel` always regenerates (bands change
            //    the vertex count). Applied after, both are silently discarded.
            //  - But those same `setLabel`s regenerate *from the base*, so a base with no
            //    geometry throws deep inside turf.
            //
            // Seeding first satisfies both. Writing into the holder's existing feature
            // rather than swapping in the one just parsed also keeps the flags the holder
            // put there — `role`, the deliberately-false `base`, `drawingResolution`.
            const incoming = format.readFeature(source, {
                dataProjection: GEOJSON_PROJECTION,
                featureProjection: MAP_PROJECTION,
            }) as Feature;
            const geometry = incoming.getGeometry();
            if (!geometry) throw new Error('base feature has no geometry');
            // **Tidied on the way in, exactly as a drawn base is.** A saved base can be
            // short of what its graphic needs — the sample sweep hands a fields-of-fire
            // two points, and every snapshot written before the draw path started
            // normalizing has the same shape. Left alone, the generator synthesizes the
            // missing leg on every render and the V cannot be reshaped, because there is
            // no vertex there to drag. MapLibre normalizes inside `buildTacticalGraphic`,
            // which every one of its paths goes through; this is the same door on this
            // side. @see normalizeDrawnBase
            if (geometry instanceof LineString) {
                /*
                 * **A version 1 base is upgraded before anything else reads it.**
                 *
                 * The eleven axis arrows filed their width as an amplifier and
                 * carry it as their last coordinate now, so an older file is two coordinates and
                 * a `width` where a current one is three and no width at all. The conversion has
                 * to happen here rather than in `normalizeDrawnBase`, because it spends a number
                 * that lives beside the geometry and the normalizer only ever sees the geometry.
                 *
                 * A file that declares no version is read as version 1, except that each axis
                 * arrow's geometry says whether it already ends in its width point. The same
                 * call reverses a direction-of-attack arrow saved before version 3.
                 * @see upgradeSavedLine, snapshotVersionOf
                 */
                const stored = geometry.getCoordinates().map(c => toLonLat(c)) as Position[];
                const declared = declaredSnapshotVersion(snapshot) !== undefined;
                const upgraded = upgradeSavedLine(report.version, declared, name, stored, state.width, defaultWidthMetres(resolution)).coordinates;
                // And a demolition obstacle saved with two points gets its third, whatever the
                // version: the draw that allowed it was current. @see completeDemolitionBase
                const tidied = normalizeDrawnBase(name, completeDemolitionBase(name, upgraded));
                /*
                 * **Written back whenever it changed, not only when the count did.**
                 *
                 * The guard used to test `length`, from the one fault it was added for: a base
                 * saved with fewer points than its graphic needs. But the normalizer also
                 * *re-places* points — the demolition family's third point onto the
                 * perpendicular, the axis arrows' width point onto the arrowhead's back corner
                 * — and that answer was being computed and thrown away.
                 *
                 * The effect was two engines holding different saves of one file. MapLibre
                 * squares inside `buildTacticalGraphic`, so a restored 271201-271204 had a
                 * square point 3 there and the raw click here; the shape matched, because the
                 * generator projects again on every render, but the stored base did not — and
                 * the first endpoint drag turned that into a visible difference, since each
                 * engine re-squared from a different point 3. Measured on the running app:
                 * 197 m apart after a point 1 drag, 981 m after a point 2 drag.
                 */
                if (!samePath(tidied, stored)) {
                    geometry.setCoordinates(tidied.map(c => fromLonLat(c as Coordinate)));
                }
            }
            handler.graphic.base.setGeometry(geometry);
            /*
             * **Kept before anything rebuilds**, because the rebuild is what loses it: the
             * holder re-stamps its own bag over the features and a key it does not manage is
             * simply not in the replacement. Stored on the base, which is the feature that
             * survives every regenerate, and read back by `collectProperties` on save.
             *
             * `bag` rather than `props.tacticalGraphic`: the aliases and the retirement
             * rewrite have already run on it, so what is kept is the description as this
             * version of the library reads it and not as some older writer spelled it.
             */
            handler.graphic.base.set(FILED_DESCRIPTION_KEY, describedBy(name, bag));

            const labels = toLabels(bag);
            const holder = handler.graphic as {setLabel?: (l: GraphicLabels) => void};
            if (holder.setLabel) holder.setLabel(labels);
            else writeGraphicProperties(handler.getFeatures(), name, labels, statePublishedFor(name, state));

            applyRestoredGeometry(handler, handler.graphic.base, state);

            // Re-read: the offset handle only exists once there is geometry.
            //
            // A security operation used to be re-anchored to the current zoom here, because
            // every size in its holder was a screen-pixel constant times the live map
            // resolution. They are drawn from two points in metres now, so there is nothing
            // to re-anchor and the ordinary path serves them.
            added = handler.getFeatures();
            manager.renderingVectorSource.addFeatures(added);
            manager.graphicControllers.push(handler);
            // Kept because it is the contract, not because anything uses it: no graphic in
            // the library derives its geometry from the resolution any more, so every live
            // controller's `onResolutionChangeFunc` is empty. A host building a
            // screen-sized graphic of its own needs the hook, and the failure it prevents
            // is silent.
            manager.watchResolution(handler);
            // The holder satisfies one arm of the GraphicObject union; which arm depends on
            // the controller, and the handler interface is deliberately narrower than all of them.
            GraphicLinkRegistry.registerAll(added, handler.graphic as GraphicObject, symbolId);

            report.restored += 1;
        } catch (e) {
            if (handler) {
                const index = manager.graphicControllers.indexOf(handler);
                if (index >= 0) manager.graphicControllers.splice(index, 1);
                // Roll the zoom subscription back with the features — a record that
                // failed halfway may already have been watched.
                manager.unwatchResolution(handler);
                for (const feature of added) {
                    if (manager.renderingVectorSource.hasFeature(feature)) {
                        manager.renderingVectorSource.removeFeature(feature);
                    }
                }
            }
            report.failed.push({symbolId, name, error: e instanceof Error ? e.message : String(e)});
        }
    }

    return report;
}

/**
 * Removes every rendered graphic and its controllers.
 *
 * **Not a bare `renderingVectorSource.clear()`.** The source holds the features; the
 * manager also holds a controller per graphic and a zoom subscription per controller.
 * Clearing only the source empties the screen and leaves all of that behind — a
 * snapshot then still reports graphics nobody can see, an export carries them, and
 * every orphaned listener goes on re-deriving geometry for features that are gone.
 *
 * It lived in `sampleGallery.ts`, which is demo-only and stripped from the published
 * build — so the one correct way to empty a map was the one thing a consumer could not
 * import. Restoring a snapshot has to clear first, which makes this part of the
 * save/restore story rather than part of the gallery's.
 */
export function clearAllGraphics(manager: TacticalGraphicsManager): void {
    // Before the controllers go: the selection holds one of them, and a selection
    // pointing at a graphic that is no longer on the map keeps a host drawing edit
    // chrome around empty space.
    manager.setSelection(undefined);
    manager.renderingVectorSource.clear();
    manager.graphicControllers.length = 0;
    manager.releaseAllGraphics();
}

/**
 * Removes one graphic: its features, its controller and its zoom subscription, the same
 * three a failed restore rolls back. Deselects it first if it held the selection. True
 * when there was a graphic with that id. @see clearAllGraphics
 */
export function removeGraphic(manager: TacticalGraphicsManager, symbolId: string): boolean {
    const controller = manager.getFeatureControllerBySymbolId(symbolId);
    if (!controller) return false;
    if (manager.getSelection() === controller) manager.setSelection(undefined);
    for (const feature of controller.getFeatures()) {
        if (manager.renderingVectorSource.hasFeature(feature)) manager.renderingVectorSource.removeFeature(feature);
    }
    const index = manager.graphicControllers.indexOf(controller);
    if (index >= 0) manager.graphicControllers.splice(index, 1);
    manager.unwatchResolution(controller);
    GraphicLinkRegistry.unregister(symbolId);
    return true;
}
