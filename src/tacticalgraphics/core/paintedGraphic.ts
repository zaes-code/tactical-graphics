import type {Feature as GeoJSONFeature, Position} from 'geojson';
import {standardProperties} from './standards';
import {RSD_DEFAULT_START_SHARE} from '../graphics/MaritimeArea';
import {resolveRangeFanBands} from '../graphics/RangeFan';
import {withFittedDashes} from '../symbology/dashFit';
import {areaLabelInView, type LabelFootprint} from '../symbology/viewFollow';
import {getFullLabel, withHiddenAmplifiers, withLegibleText, withUnobscuredNames} from '../symbology/paintFunctions';
import {CORRIDOR_GRAPHICS, getPaintFunction} from '../symbology/registry';
import {axisFromRectangleRing, RECTANGLE_DEFAULT_HALF_WIDTH_PX, rectangleDefaultHalfWidth} from './anchors';
import {arrowheadMeters, axisAndWidth, decorationMeters, drawnSizeMeters, hasAxisAndWidth, hasBakedDecoration} from './decorationSizes';
import {drawnAnchorFrame, drawnAnchors} from './drawnAnchors';
import {normalizeDrawnBase} from './drawnBase';
import {carriesRectangleLength, groundMeters, isMovementGraphic, isRectangular, RANGE_FANS, ratioLockOf, rectangleAmplifiers, shapedByWidth, usesDrawnAnchors} from './handles';
import {groundLength} from './mercator';
import {boundsOf, hasLabelClearance, outerRingOf, type Paint, type PaintContext, type PaintFeature, paintGeometryMembers, paintGeometryPositions, type ProjectedGeometry, type ProjectedInputGeometry, type ProjectedPosition} from './paint';
import {renderTacticalGraphic, TACTICAL_GRAPHIC_KEY, type TacticalGraphicProperties, toGraphicOptions} from './render';
import {describedProperties} from './snapshot';
import {areaLabelRing, configuredLabelScale, fontStyle, GLYPH_CUT_GAP_GRAPHICS, topEdgeLabel, usesStandoffWidth} from './symbology';
import {BASE_FONT_SIZE_PX} from './config';
import {TacticalGraphicName} from './type';
import {lonLatToMercator as toMercator, mercatorToLonLat as toLonLat} from './mercator';

/**
 * # Generator output → paint features, for any renderer
 *
 * Written as the MapLibre twin of `openlayersAdapter.ts` and moved into the root once a
 * second renderer built from it: nothing here names a map library, and a renderer that
 * draws from the shared paint layer builds its graphics here so they agree on sizes,
 * defaults and old-file repairs. The `/maplibre` entry point still offers it under its old
 * names (`buildTacticalGraphic`, `MapLibreTacticalGraphic`).
 *
 * It is markedly shorter than the OpenLayers adapter, for a reason worth recording:
 * **the reprojection does not disappear, it moves.**
 *
 * It was expected that the 4326 → 3857 hop would go away because
 * MapLibre consumes lon/lat directly. It does not. Every screen-pixel decoration
 * in this library is `pixels × resolution` in *projected meters*, and every
 * distance and angle in the ported paint functions is planar — so the paint layer
 * still has to work in EPSG:3857, and it is the **renderer** that converts back
 * to lon/lat on the way out. What actually changed is that the conversion is now
 * two lines of arithmetic here instead of an OpenLayers `GeoJSON` format
 * round-trip per feature.
 *
 * This adapter also goes through the **public** `renderTacticalGraphic` rather
 * than reaching into the registry, which the OpenLayers adapter predates. That is
 * the entry point a real consumer has, so anything missing from it is a gap in
 * the published library rather than in this file.
 */

/**
 * GeoJSON `Position` (lon/lat) → projected meters, recursively, keeping structure.
 *
 * Recurses on nesting depth rather than switching on the geometry type, so one
 * function covers Point through MultiPolygon. The base case is "an array whose
 * first element is a number", which is exactly a `Position`.
 */
function projectCoordinates(coordinates: unknown): unknown {
    // Guarded, not assumed: a generator handed a degenerate base (an empty
    // LineString, most often a draw that was canceled on its first click) can
    // return a geometry whose `coordinates` is absent, and indexing that threw a
    // TypeError straight out of the render loop. Returning an empty list lets the
    // caller draw nothing, which is what a half-finished graphic should do.
    if (!Array.isArray(coordinates)) return [];
    if (typeof coordinates[0] === 'number') return toMercator(coordinates as [number, number]);
    return coordinates.map(projectCoordinates);
}

/**
 * A GeoJSON geometry in lon/lat → the same shape in projected meters.
 *
 * **`GeometryCollection` has to be handled, not skipped.** Several mission-task
 * generators pack their arcs, arrowheads and solid teeth into one — `AreaDefense`,
 * `CordonAndSearch`, `Isolate` and `Retain` all do — and returning `undefined`
 * meant `buildPaintedGraphic` refused them outright, so they were registered as
 * paintable and never drew a thing.
 *
 * This is the exact mirror of the bug `fromOlGeometry` had on the OpenLayers side.
 * There, the existing test suite caught it within the hour; here there was no
 * coverage, and it took the sample sweep listing four graphics it could not build.
 * Two renderers, one class of bug, found two very different ways — which is the
 * argument for the sweep existing at all.
 */
export function projectToMercator(geometry: GeoJSONFeature['geometry']): ProjectedInputGeometry | undefined {
    if (!geometry) return undefined;

    if (geometry.type === 'GeometryCollection') {
        return {
            type: 'GeometryCollection',
            geometries: geometry.geometries
                .map(projectToMercator)
                // Nested collections are dropped: no generator emits one, and a mark
                // cannot hold a collection anyway.
                .filter((g): g is ProjectedGeometry => !!g && g.type !== 'GeometryCollection'),
        };
    }

    return {
        type: geometry.type,
        coordinates: projectCoordinates(geometry.coordinates),
    } as ProjectedGeometry;
}

/** One rendered graphic, ready to paint. */
export interface PaintedGraphic {
    id: string;
    name: TacticalGraphicName;
    properties: TacticalGraphicProperties;
    /** The base the operator drew, in lon/lat — the only thing worth persisting. */
    base: GeoJSONFeature;
    /** The line work. */
    graphic: PaintFeature;
    /** The text anchors, when the graphic keeps its label on a separate feature. */
    labels?: PaintFeature;
    /** Drag handles, in projected meters. */
    handles: ProjectedPosition[];
}

/**
 * The same graphic with its label scale re-anchored to `resolution`.
 *
 * `drawingResolution` is the zoom a graphic was *created* at, and it anchors the
 * zoom-relative label scale so a designation holds its size at the zoom it was drawn
 * and grows only within a clamp. Rebuilding a graphic to re-derive a screen-sized
 * decoration re-stamps it with the *current* resolution, which silently turns that
 * anchor into "now" — the scale then computes as 1.0 at every zoom and the label
 * never grows at all.
 *
 * Measured on a passage lane: OpenLayers' date-time group reached its 1.5x clamp two
 * zooms in and MapLibre's stayed at 1.0, which read as ink 0.58 against 1.00.
 *
 * @see carryPaintFlags
 */
export function withDrawingResolution(
    graphic: PaintedGraphic,
    resolution: number | undefined,
): PaintedGraphic {
    return {
        ...graphic,
        graphic: {...graphic.graphic, drawingResolution: resolution},
        labels: graphic.labels ? {...graphic.labels, drawingResolution: resolution} : undefined,
    };
}

/**
 * Everything that lives on the **paint features** rather than in the portable bag, carried
 * from a graphic onto the one that replaces it.
 *
 * `buildPaintedGraphic` builds `graphic` and `labels` from `properties.tacticalGraphic`, so
 * anything not in that bag is gone the moment a graphic is rebuilt — and MapLibre rebuilds
 * on an amplifier edit (`featurePropertiesSource.apply`) and on a config change that moves geometry.
 *
 * There were two such fields and only one was being carried. `drawingResolution` had its own
 * helper and a paragraph explaining why forgetting it is silent; `hideAmplifiers` had
 * neither, so the "name only" toggle hid the labels and the next rebuild put them straight
 * back. Reported as *"briefly hide the labels but then they reappear"*.
 *
 * **One function for the class, rather than a second special case.** A third flag added to a
 * paint feature and not to this is the same defect again, so the fix is a place for them to
 * be listed rather than a fix for this one.
 */
/**
 * A graphic's **description** — what it would be saved as, and what a rebuild starts from.
 *
 * `graphic.properties` is the completed bag this adapter drew with, and it holds values it
 * worked out from the points plus a couple aimed at the paint layer. Handing *that* back in
 * as a caller's properties makes every one of them look stated, so they go straight back into
 * the file: the strip held for a graphic nobody touched and came undone on the first gesture
 * or amplifier edit. Re-deriving them is what `buildPaintedGraphic` does at its top, so the
 * description is the honest input. @see describedProperties
 */
export function descriptionOf(graphic: PaintedGraphic): TacticalGraphicProperties {
    const filed = graphic.base.properties?.[TACTICAL_GRAPHIC_KEY] as TacticalGraphicProperties | undefined;
    return filed ?? graphic.properties;
}

export function carryPaintFlags(
    previous: PaintedGraphic,
    rebuilt: PaintedGraphic,
): PaintedGraphic {
    const hideAmplifiers = previous.graphic.hideAmplifiers;
    return withDrawingResolution(
        {
            ...rebuilt,
            graphic: {...rebuilt.graphic, hideAmplifiers},
            labels: rebuilt.labels ? {...rebuilt.labels, hideAmplifiers: previous.labels?.hideAmplifiers} : undefined,
        },
        previous.graphic.drawingResolution,
    );
}

/**
 * The same graphic built again through its generator, from the base and description it holds.
 *
 * For a config change that moves **geometry** rather than paint, which `smoothLines` is: a
 * renderer's restyle re-runs the paint functions over the geometry it already holds, so the new
 * setting would not show until each graphic was edited. Every renderer building from this
 * adapter calls this on such a change, so they all redraw the same way. The id, the drawing
 * resolution and the paint flags carry over; a generator that refuses leaves the graphic as it
 * was. @see geometryConfigKey
 */
export function rebuildPaintedGraphic<T extends PaintedGraphic>(graphic: T): T {
    const rebuilt = buildPaintedGraphic(graphic.name, graphic.base.geometry, graphic.properties, graphic.graphic.drawingResolution);
    return rebuilt ? {...graphic, ...carryPaintFlags(graphic, {...rebuilt, id: graphic.id})} : graphic;
}

let nextId = 0;

/**
 * Builds a paint-ready graphic from a base feature the operator drew.
 *
 * `size` and `rotation` reach the generator through `properties.tacticalGraphic`
 * (`radius`, `rotation`) rather than as separate arguments, because that bag is
 * the portable description — the same object persistence saves and any renderer
 * consumes. Nothing renderer-specific travels with it.
 *
 * ## `drawingResolution` is the caller's job, and forgetting it is silent
 *
 * The zoom-anchored label scale reads it: at the resolution a graphic was created
 * at, its label renders at exactly the configured size, and it shrinks from there
 * as you zoom out. It is **live view state, not part of the symbol**, so the
 * saved bag deliberately does not carry it (no viewport state
 * travels with it) — which means every renderer has to supply it independently.
 *
 * Omit it and `labelScale` falls back to a `sqrt` curve. Nothing throws; the
 * labels just come out a different size from the other renderer's. This spike
 * shipped that bug for one run: the phase line's "PL BLUE" rendered at 0.55×
 * against OpenLayers' 1.0×, while the obstacle line's and Secure's labels matched
 * — because those two are size-proportional and read `graphicSize` instead. Two
 * of three labels agreeing is exactly how a scale bug hides.
 */

/**
 * Share of a drawn base's length used for a size the caller did not give.
 *
 * Matches what the OpenLayers holders produce: they seed an offset of 20 screen
 * pixels at the drawing zoom against a base dragged a few hundred pixels long, so
 * roughly a twentieth either way.
 */
const DEFAULT_SIZE_FRACTION = 1 / 20;

/** Screen pixels at the drawing zoom, matching what the OpenLayers holders seed. */
export const DEFAULT_OFFSET_PX = 20;

/**
 * Sizes for a graphic drawn with none, measured against what was drawn.
 *
 * ## Why the renderer, and not the generators
 *
 * Every generator falls back to a flat `20` **meters** for a missing `radius` or
 * `size`. On a 700 km corridor that puts the rails 20 m apart — collapsed onto the
 * centerline — and it is why a corridor drawn in this renderer looked nothing like
 * the same corridor in OpenLayers.
 *
 * Fixing it in the generators is the tempting move and it is wrong: `LineGraphicBase`
 * passes **only `size`**, so 41 OpenLayers graphics deliberately rely on that 20 m
 * `radius`, and changing it reflowed 7% of the sample gallery. The default is load
 * bearing for the renderer that already ships.
 *
 * So the *renderer* supplies them, which is exactly what the OpenLayers holders do —
 * `MovementGraphicBase` passes `{radius: this.offset, size: decorationMeters(…)}`
 * derived from the map resolution. This is the same job done from the base's own
 * length, because that is what a MapLibre view has to hand.
 *
 * An explicit value always wins: these are spread *before* the caller's properties.
 *
 * **The underlying library gap is real and is not fixed here.** A consumer calling
 * `renderTacticalGraphic` with only a center still gets 20 m rails. Closing that
 * means changing what those 41 graphics draw in OpenLayers, which is a decision
 * about the shipped renderer rather than a bug fix.
 */
function sizeDefaults(
    name: TacticalGraphicName,
    geometry: GeoJSONFeature['geometry'],
    supplied: Omit<TacticalGraphicProperties, 'name'>,
    drawingResolution?: number,
): Partial<TacticalGraphicProperties> {
    // **The same rule the OpenLayers holders use**, so the two engines draw the same
    // graphic: 20 screen pixels at the zoom it was drawn at. Matching the rule rather
    // than approximating it is what makes a corridor drawn here the width of one
    // drawn there.
    //
    // The base's own length is the fallback, for a restore that carries no
    // resolution — a snapshot deliberately holds no viewport state, so there is
    // nothing else to measure against.
    const meters = drawingResolution
        ? drawingResolution * DEFAULT_OFFSET_PX
        : baseLengthMeters(geometry) * DEFAULT_SIZE_FRACTION;
    if (meters <= 0) return {};

    /*
     * **A rectangular zone's un-supplied width.**
     *
     * With a zoom to spend it at it is a screen size, wider than the generic drawn offset
     * because half of it is half an *area* rather than a rail standing off a route. With
     * no zoom — a sample sheet, a raw-GeoJSON reader — it is a share of the axis, which is
     * the figure both engines reach from the same function and therefore the only one that
     * makes two sheets comparable. @see rectangleDefaultHalfWidth
     *
     * **To the metre**, because that is the resolution the library states a rectangle's
     * width at: OpenLayers files whatever `rectangleAmplifiers` measures off the built ring
     * and that function rounds. Left as a float, the two engines filed 176156 and
     * 176156.16224730815 for the same box — the same number, and a difference in every diff
     * of the two files. @see rectangleAmplifiers
     */
    if (isRectangular(name) && supplied.width === undefined) {
        const half = drawingResolution
            ? RECTANGLE_DEFAULT_HALF_WIDTH_PX * drawingResolution
            : rectangleDefaultHalfWidth(baseLengthMeters(geometry));
        return {width: Math.round(half * 2)};
    }

    /*
     * **A graphic described by range bands takes its ranges from a stated radius.**
     *
     * 200700's plate names a start range and a stop range, and a bag holding only a `radius`
     * is the older, partial way of saying the same thing: the radius *is* the outer ring.
     * `RSD_DEFAULT_START_SHARE` is the library's own figure for the inner one, and the
     * OpenLayers holder has always spent it — so a file with a radius and no ranges opened as
     * a two-arc sector there and as nothing at all here. Measured: 16,000 and 40,000 against
     * neither. @see statesShapeAsRangeBands, RSD_DEFAULT_START_SHARE
     */
    /*
     * **200700 only.** The two weapon fans are range-band graphics too, but they are drawn
     * from `rangeFan.bands`, and OpenLayers never gives them a start or stop range. Filling
     * them in here put 200700's fields on every weapon fan this builder touched, and the
     * shared editor then took those fans for a radar search.
     */
    if (name === TacticalGraphicName.RadarSearchDoctrine && supplied.startRange === undefined && supplied.stopRange === undefined) {
        const outer = supplied.radius !== undefined && supplied.radius > 0 ? supplied.radius : undefined;
        if (outer !== undefined) return {startRange: outer * RSD_DEFAULT_START_SHARE, stopRange: outer};
    }

    /*
     * **Five plates state a length *and* a width about one anchor point, and a drag gives
     * one number.**
     *
     * 240802, the three maritime ellipses and 200600 all carry `AM` and `AM1`, so a bag
     * holding only a `radius` describes half of each of them. The generator falls back to a
     * flat two-kilometre length for the half it was not told, and against a width derived
     * from the drag that is a **vertical stroke** — measured at 3 km by 461 km on the sweep,
     * an aspect of 176 where the symbol is about 1.7.
     *
     * `axisAndWidth` is the library's statement of the pair and both engines already read
     * it — the OpenLayers holder through `halfWidth`, MapLibre's *draw* through
     * `graphicFrom`. What was missing is that a draw is not the only door: the sample sheet,
     * a restore of a bag written before the pair was filed, and any consumer handing in a
     * radius all arrive here instead, and every one of them drew the stroke. Deriving it at
     * the door is the same argument `withNormalizedBase` makes at the top of
     * `buildPaintedGraphic`. @see axisAndWidth, hasAxisAndWidth
     *
     * Each figure is filled independently, so a caller who typed one of them keeps it — and
     * the generic half-width rule below must not also run, because for these the width is
     * a share of the length rather than a rail standing off a route.
     */
    if (hasAxisAndWidth(name)) {
        const derived = axisAndWidth(name, supplied.radius !== undefined && supplied.radius > 0 ? supplied.radius : meters);
        if (derived) {
            return {
                ...(supplied.length === undefined ? {length: derived.length} : {}),
                ...(supplied.width === undefined ? {width: derived.width} : {}),
            };
        }
    }

    // A stamped `radius` on a line graphic **is** its half-width: that is what
    // `LineGraphicBase.setOffset` replays on restore, and what the OpenLayers holder
    // did with the same bag. Inventing a width beside it made the two engines draw
    // different corridors from one saved description — 6.3% of the frame, the largest
    // single disagreement left in the sweep. A supplied `width` still wins over both.
    const halfWidth = supplied.radius !== undefined && supplied.radius > 0 ? supplied.radius : meters;

    /*
     * **A graphic with a baked decoration gets its own size, not the generic 20 px.**
     *
     * `meters` is the default *offset* — the half-width of a corridor's rails — and
     * stamping it as `decorationSize` was harmless only until something rebuilt the
     * graphic: `bakedDecorationSize` prefers a stamped `decorationSize` over the
     * per-name table, so the second build silently replaced the symbol's own size with
     * 20 px worth. A bridge's ticks went 15 px -> 20, Fix's zigzag 14 -> 20, and Abatis's
     * chevron *shrank* 26 -> 20 — each of them drifting away from OpenLayers, which
     * derives `decorationMeters` on every render and never stores it.
     *
     * A rebuild is not rare: an amplifier edit and a geometry config change both make one.
     * @see decorationMeters
     */
    // The block family states a size of its own — a bar across the line, three times the
    // generic offset — and it is a library fact both engines read. @see drawnSizeMeters
    const decoration = hasBakedDecoration(name)
        ? decorationMeters(name, drawingResolution ?? 0)
        : drawnSizeMeters(name, drawingResolution ?? 0) ?? meters;

    /*
     * **A width is filed only for a graphic whose shape is built from one.**
     *
     * This was five separate refusals — the block family, whose size is a bar; the graphics
     * whose rail separation is a base vertex; the range-band symbols; the multiple-strike
     * standoff; and the eleven axis arrows once their width became a coordinate. Each was
     * added after the same defect: a number the generator never reads, filed anyway, and
     * then replayed as something else by whatever restored it. A block drawn here at 60 px
     * came back at 20 on OpenLayers; the multiple-strike zone came back a self-crossing star.
     *
     * `shapedByWidth` is the positive rule those five were approximating, and it is measured
     * rather than listed — 34 graphics of 318. For the other 284 the field is inert, so the
     * only thing filing one ever did was put a figure nobody typed into a saved file. That
     * is the whole of the 259-graphic bag difference the two engines' sample sheets reported:
     * this side echoed the number, OpenLayers rebuilt its bag from a holder that owns no such
     * number. @, shapedByWidth
     *
     * **Reading a width is not the same as wanting one invented.** The multiple-strike zone
     * is shaped by its width and still takes no default: for that one graphic the *absence*
     * of a width is the legacy two-ring description saying it carries both rings itself, and
     * inventing one made the generator read those points as a single traced ring. Its seed
     * belongs to the draw path, which is the only caller that means "this graphic is new".
     * @see usesStandoffWidth, MapLibreInteractions.graphicFrom
     */
    const takesDefaultWidth = shapedByWidth(name) && !usesStandoffWidth(name);

    return {
        // `width` is a full width; the generators halve it. @see toGraphicOptions
        ...(supplied.width === undefined && takesDefaultWidth ? {width: halfWidth * 2} : {}),
        ...(supplied.decorationSize === undefined && supplied.radius === undefined && drawingResolution
            ? {decorationSize: decoration}
            : {}),
    };
}

/**
 * Turn and Envelopment's arrowhead, when the caller did not stamp one.
 *
 * Their heads are a **screen** length baked into meters once at draw time — 26 px
 * and 22 px — not a fraction of the graphic. The OpenLayers holders do this in their
 * constructors; without the same default here the generator fell back to its
 * fraction-of-`size` ratio and drew a visibly smaller head.
 *
 * A stamped `decorationSize` wins, because that is a restore replaying the head the
 * graphic was actually drawn with. @see arrowheadMeters
 */
function arrowheadDefault(
    name: TacticalGraphicName,
    supplied: Omit<TacticalGraphicProperties, 'name'>,
    drawingResolution?: number,
): Partial<TacticalGraphicProperties> {
    if (!drawingResolution || supplied.decorationSize !== undefined) return {};
    const meters = arrowheadMeters(name, drawingResolution);
    return meters === undefined ? {} : {decorationSize: meters};
}

/**
 * The decoration size for a graphic whose `size` option *is* a decoration.
 *
 * For these, `size` means "how big is the chevron" rather than "how far does this
 * reach", so it belongs to the renderer, which knows the zoom. The OpenLayers
 * holder does exactly this — `LineGraphicBase` passes
 * `decorationMeters(name, resolution)` and lets a stamped value override it.
 *
 * Applied **after** the caller's properties, like the security operations and for
 * the same reason: a `radius` arriving from a sweep or a snapshot is a reach in
 * meters, and `toGraphicOptions` prefers it over `decorationSize` — so leaving it
 * in place drew a bridge tick at 200 km. A caller who genuinely means to set the
 * decoration passes `decorationSize`, which is honored here.
 */
function bakedDecorationSize(
    name: TacticalGraphicName,
    supplied: Omit<TacticalGraphicProperties, 'name'>,
    drawingResolution?: number,
): Partial<TacticalGraphicProperties> {
    if (!drawingResolution || !hasBakedDecoration(name)) return {};

    // A stamped `radius` is the decoration size for the line family — that is what
    // `LineGraphicBase.setOffset` replays on restore — but means nothing for the
    // movement family, whose holder stamps `width` for its rails and derives the
    // decoration from the resolution every time. Honoring it there drew a bridge
    // tick 200 km tall; ignoring it here shrank a restored fields-of-fire arrowhead
    // to a quarter of its size. The two families genuinely differ.
    const stamped = isMovementGraphic(name) ? undefined : supplied.radius;
    return {radius: supplied.decorationSize ?? stamped ?? decorationMeters(name, drawingResolution)};
}

/**
 * Moves an origin-centered graphic onto its base point.
 *
 * Cover, Guard and Screen needed it while they were placed from a single anchor: their
 * generator emitted arms and label anchors as offsets from `[0, 0]` and never looked at
 * the base, so whatever consumed it had to do the placing. Since they are
 * drawn from a two-point base and the generator returns coordinates already in place,
 * so the ordinary path serves them and the OpenLayers half of this arithmetic is gone.
 *
 * Kept for the placement API that remains — a symbol dropped on an existing unit, given
 * a point and a size rather than two anchors.
 *
 * The offsets are added in **lon/lat**, because that is the space the generator
 * built them in — `getSearchAreaArrow` converts its meter inputs to degrees on the
 * way out. OpenLayers adds them in projected meters instead, and is self-consistent
 * because its holder passes the five dimensions already in projected meters; the two
 * renderers therefore feed the same generator different units. That is the open item
 * about `size` meaning meters-per-pixel, and it is not resolved
 * here — this only puts the arms where the graphic is.
 *
 * A rotation turns the arms about the center, as the holder's does. Everything else
 * passes through untouched.
 */
function placeOriginCentered(
    name: TacticalGraphicName,
    rendered: {graphic: GeoJSONFeature; labels: GeoJSONFeature; handles: GeoJSONFeature},
    baseGeometry: GeoJSONFeature['geometry'],
    rotationDegrees?: number,
): {graphic: GeoJSONFeature['geometry']; labels: GeoJSONFeature['geometry']; handles: GeoJSONFeature['geometry']} {
    const asIs = {graphic: rendered.graphic.geometry, labels: rendered.labels.geometry, handles: rendered.handles.geometry};
    if (!ORIGIN_CENTERED.has(name) || baseGeometry.type !== 'Point') return asIs;

    const center = toMercator(baseGeometry.coordinates as [number, number]);
    const rotation = ((rotationDegrees ?? 0) * Math.PI) / 180;
    const cos = Math.cos(rotation);
    const sin = Math.sin(rotation);
    /*
     * **Placed in projected metres, not in degrees.**
     *
     * The generator builds these three around `[0, 0]`, so their offsets are degrees at
     * the equator — where a degree of longitude and a degree of latitude are the same
     * distance and a projected metre is a real one. Adding those degrees to the target
     * point pasted an equator-shaped symbol onto a stretched parallel: at 60 degrees
     * north the arms held their width and the symbol grew to **1.93x** its height, so a
     * screen it drew as a 410 x 29 px bracket on the equator came out 410 x 56. Converting
     * the offset to metres and adding it in the projected frame is what OpenLayers'
     * holder does, and it is what keeps the symbol the same shape and size anywhere.
     */
    const place = (offset: Position): Position => {
        const [xDegrees, yDegrees] = offset;
        const x = xDegrees * EQUATOR_METERS_PER_DEGREE;
        const y = yDegrees * EQUATOR_METERS_PER_DEGREE;
        return toLonLat([center[0] + x * cos - y * sin, center[1] + x * sin + y * cos]);
    };

    return {
        graphic: mapGeometryPositions(asIs.graphic, place),
        labels: mapGeometryPositions(asIs.labels, place),
        handles: mapGeometryPositions(asIs.handles, place),
    };
}

/**
 * Metres per degree on the equator, where these symbols are generated and where a
 * projected metre is a ground metre. @see placeOriginCentered
 */
const EQUATOR_METERS_PER_DEGREE = (6378137 * Math.PI) / 180;

/** @see placeOriginCentered */
const ORIGIN_CENTERED = new Set<TacticalGraphicName>([
    TacticalGraphicName.Cover,
    TacticalGraphicName.Guard,
    TacticalGraphicName.Screen,
]);

/** Applies `move` to every position of a GeoJSON geometry, keeping its shape. */
function mapGeometryPositions(
    geometry: GeoJSONFeature['geometry'],
    move: (position: Position) => Position,
): GeoJSONFeature['geometry'] {
    const walk = (node: unknown): unknown => {
        if (!Array.isArray(node) || !node.length) return node;
        if (typeof node[0] === 'number') return move(node as Position);
        return node.map(walk);
    };
    if (geometry.type === 'GeometryCollection') {
        return {...geometry, geometries: geometry.geometries.map(g => mapGeometryPositions(g, move))};
    }
    return {...geometry, coordinates: walk(geometry.coordinates)} as GeoJSONFeature['geometry'];
}

/** The band data `rangeFanLabelPaint` walks. @see resolveRangeFanBands */
function rangeFanFields(name: TacticalGraphicName, props: TacticalGraphicProperties) {
    const {shape, bands} = resolveRangeFanBands(name, toGraphicOptions(props));
    return {rangeFanShape: shape, rangeFanBands: bands};
}

/**
 * The perpendicular size of a ratio-locked graphic: a fixed fraction of its own
 * base length, measured end to end.
 *
 * **After the caller's properties, like the security operations and for the same
 * reason.** Being ratio-locked *is* the rule that a caller does not choose the
 * aspect ratio — the OpenLayers holder recomputes this on every geometry change and
 * refuses the width drag outright — so a `radius` arriving from a snapshot or a
 * sweep does not get to override it.
 *
 * Measured in projected meters end to end, which is what the OpenLayers holder
 * measures. Both `radius` and `decorationSize` are set: the first is what
 * `toGraphicOptions` turns into the generator's `size`, the second is what the
 * holder stamps, so a graphic handed between the engines carries the same number.
 */
function ratioLockedSize(
    name: TacticalGraphicName,
    baseGeometry: GeoJSONFeature['geometry'],
): Partial<TacticalGraphicProperties> {
    const ratio = ratioLockOf(name);
    if (ratio === undefined) return {};

    const projected = projectToMercator(baseGeometry);
    const positions: ProjectedPosition[] = [];
    if (projected) {
        for (const member of paintGeometryMembers(projected)) positions.push(...paintGeometryPositions(member));
    }
    if (positions.length < 2) return {};

    const first = positions[0];
    const last = positions[positions.length - 1];
    const length = Math.hypot(last[0] - first[0], last[1] - first[1]);
    if (!(length > 0)) return {};

    const size = length * ratio;
    /*
     * **Filed as the decoration it is, and nothing else.**
     *
     * For this family `size` is the bar across the line, not a reach — the OpenLayers
     * holder stamps `decorationSize` alone — so writing `radius` as well put a number in
     * the file under a key that means something different, and `toGraphicOptions` prefers
     * `radius` over `decorationSize` when both are present. `width` goes the same way: a
     * block has no rails, and the generic 20 px offset `sizeDefaults` hands every drawn
     * graphic is not one of its amplifiers.
     *
     * Cleared rather than omitted, because this is spread *after* the caller's properties:
     * a stale `radius` from a snapshot would otherwise outrank the size derived here,
     * which is the whole reason this runs last.
     */
    return {decorationSize: size, radius: undefined, width: undefined};
}

/**
 * **Gone too, and for the reason the block below already teaches.**
 *
 * `securityOperationSize` overwrote `radius` with
 * `SECURITY_OPERATION_HALF_EXTENT_PX * drawingResolution` for cover, guard and screen,
 * correctly, while those three were fixed-size badges pinned to a screen constant.
 *
 * They stopped being badges — APP-06 gives them four anchor points, so
 * they are drawn from two and the generator builds the arms from the *base*, ignoring
 * `radius` entirely. Measured: rendering a cover with the override applied and without
 * gives byte-identical geometry.
 *
 * So it was inert rather than wrong, which is worse in one way — it survived the change
 * that retired it, put a bogus ground distance in the saved bag, and told every reader of
 * this file that MapLibre still treats these three as screen-sized when OpenLayers routes
 * them through `line(2)`. A reviewer reading the two files side by side would reasonably
 * conclude the engines disagree about what a cover is. They do not.
 */

/**
 * **Gone, and deliberately not replaced.** This used to overwrite the caller's `radius`
 * for all four crossed mission tasks, correctly, while all four were fixed-size badges
 * pinned to a screen constant.
 *
 * They all carry a real size, and the override is why unpinning them did
 * not work the first time: the paint, the controller, the handles and the gesture table
 * were all changed and the symbols still came out the same width, because the number was
 * replaced on the way in. **The size was stored, the handle moved, and nothing looked
 * wrong at the zoom the graphic was placed at.** When a graphic's category changes, hunt
 * for the code that *overwrites* a property, not the code that reads it — a reader that
 * ignores a value at least leaves it visible in the data.
 *
 * `CROSSED_MISSION_TASK_PX` and `crossedMissionTaskMeters` stay exported: they shipped in
 * 2.0.0 and removing them is a consumer's breaking change, not a tidy-up.
 * @see dropSizePx, which is what a renderer should ask now.
 */

/**
 * A base's drawn length in meters.
 *
 * A local equirectangular approximation rather than turf: this runs on every build
 * and the answer only has to be the right order of magnitude. The cosine keeps a
 * north-south and an east-west drag of the same *distance* measuring the same.
 */
function baseLengthMeters(geometry: GeoJSONFeature['geometry']): number {
    const positions: number[][] = [];
    const walk = (node: unknown): void => {
        if (!Array.isArray(node) || !node.length) return;
        if (typeof node[0] === 'number') positions.push(node as number[]);
        else node.forEach(walk);
    };
    walk((geometry as {coordinates?: unknown}).coordinates);
    if (positions.length < 2) return 0;

    const METERS_PER_DEGREE = 111_319;
    let length = 0;
    for (let i = 0; i < positions.length - 1; i++) {
        const [x1, y1] = positions[i];
        const [x2, y2] = positions[i + 1];
        const dx = (x2 - x1) * Math.cos((((y1 + y2) / 2) * Math.PI) / 180);
        length += Math.hypot(dx, y2 - y1) * METERS_PER_DEGREE;
    }
    return length;
}

/**
 * `normalizeDrawnBase` applied to a geometry, leaving anything that is not a
 * LineString exactly as it arrived.
 *
 * The guard is the point: a polygon's ring closes by repeating its first vertex, and a
 * Point has a bare coordinate pair rather than a list, so neither is something to tidy.
 */
function withNormalizedBase(name: TacticalGraphicName, geometry: GeoJSONFeature['geometry']): GeoJSONFeature['geometry'] {
    if (geometry.type !== 'LineString') return geometry;
    const coordinates = normalizeDrawnBase(name, geometry.coordinates);
    return coordinates === geometry.coordinates ? geometry : {...geometry, coordinates};
}

/**
 * The latitude a base sits at, for sizing anything specified in screen pixels.
 *
 * The first coordinate rather than a centroid: it is defined for every geometry this
 * takes — point, line, ring — and a graphic is never long enough for the difference to
 * show against a factor that changes by 1% per degree.
 */
/**
 * A drawn-anchor graphic's base, rewritten as the point layout its symbol is defined by.
 *
 * **The points are the truth for these six, so they have to be the *right* points.** A
 * base can arrive with a set that describes the symbol without being the one APP-06 names:
 * the sample sweep hands Contain three points where its layout is two and Envelopment
 * three where its layout is four, and OpenLayers silently rewrote them — its holder
 * republishes the base from state on every gesture — while this engine kept whatever it
 * was given. The two engines then held different anchor counts for the same picture, and
 * offered a different number of handles to drag.
 *
 * Read the frame, write it back: idempotent for a base that is already canonical, which is
 * every base this engine draws itself. @see drawnAnchorFrame, drawnAnchors
 */
function withCanonicalAnchors(
    name: TacticalGraphicName,
    geometry: GeoJSONFeature['geometry'],
): GeoJSONFeature['geometry'] {
    if (!usesDrawnAnchors(name) || geometry.type !== 'LineString') return geometry;

    const frame = drawnAnchorFrame(name, geometry.coordinates as Position[]);
    const anchors = frame && drawnAnchors(name, frame);
    if (!anchors) return geometry;
    return {type: 'LineString', coordinates: anchors};
}

/**
 * What a drawn-anchor graphic's own points say about it, as properties.
 *
 * `radius` and `rotation` describe where the anchors are; they are not a second input
 * beside them. A base whose points disagreed with its stamped figures — the sweep's do —
 * left this engine reporting the stamped ones while OpenLayers reported what it had
 * adopted from the geometry: 180,000 m against 125,392 for the same restored turn.
 * Spread after the caller's properties for that reason. @see drawnAnchorFrame
 */
function anchorFrameProperties(
    name: TacticalGraphicName,
    geometry: GeoJSONFeature['geometry'],
): Partial<TacticalGraphicProperties> {
    if (!usesDrawnAnchors(name) || geometry.type !== 'LineString') return {};

    const frame = drawnAnchorFrame(name, geometry.coordinates as Position[]);
    if (!frame) return {};
    return {
        radius: frame.size,
        rotation: frame.rotation ?? 0,
        ...(frame.bend === undefined ? {} : {bend: frame.bend}),
        ...(frame.mirrored === undefined ? {} : {mirrored: frame.mirrored}),
    };
}

/**
 * The rectangular target's `length`, read off the axis its two anchor points describe.
 *
 * Every other rectangle takes its length from those points and files nothing; this one
 * names it as an amplifier, so the number has to exist. A caller's own value wins.
 * @see carriesRectangleLength
 */
function rectangleAxisLength(
    name: TacticalGraphicName,
    geometry: GeoJSONFeature['geometry'],
    supplied: Omit<TacticalGraphicProperties, 'name'>,
): Partial<TacticalGraphicProperties> {
    if (!carriesRectangleLength(name) || supplied.length !== undefined) return {};
    if (geometry.type !== 'LineString' || geometry.coordinates.length < 2) return {};
    const [a, b] = geometry.coordinates as Position[];
    return {length: Math.round(groundMeters(a as [number, number], b as [number, number]))};
}

/** A polygon base's outer ring in lon/lat, or undefined for anything else. */
function ringOf(geometry: GeoJSONFeature['geometry']): [number, number][] | undefined {
    return geometry.type === 'Polygon' ? (geometry.coordinates[0] as [number, number][]) : undefined;
}

function latitudeOf(geometry: GeoJSONFeature['geometry']): number {
    let found: number | undefined;
    const walk = (node: unknown): void => {
        if (found !== undefined || !Array.isArray(node) || !node.length) return;
        if (typeof node[0] === 'number') found = (node as number[])[1];
        else node.forEach(walk);
    };
    walk((geometry as {coordinates?: unknown}).coordinates);
    return found ?? 0;
}

export function buildPaintedGraphic(
    name: TacticalGraphicName,
    baseGeometry: GeoJSONFeature['geometry'],
    properties: Omit<TacticalGraphicProperties, 'name'> = {},
    drawingResolution?: number,
): PaintedGraphic | undefined {
    // **Every graphic this engine builds comes through here** — drawn, restored,
    // imported, or built by the sample sweep — so the base is tidied once, at the door,
    // rather than in each of those paths.
    //
    // The sweep is why this is not in the draw handler. A drawn fields-of-fire was
    // normalized there and came out editable; the sweep builds its base directly from a
    // candidate geometry, got the two-point version, and produced a graphic whose second
    // leg was synthesized on every render and whose V therefore could not be opened. Same
    // symbol, same engine, editable or not depending on which door it came through.
    //
    // Restore and import get the repair too, which upgrades a fields-of-fire saved before
    // this: the shape does not move — `normalizeDrawnBase` calls the very function the
    // renderer would have called — it just gains the handle it was missing.
    baseGeometry = withNormalizedBase(name, baseGeometry);
    baseGeometry = withCanonicalAnchors(name, baseGeometry);

    /*
     * **A rectangular zone drawn as a box, from before the conversion.**
     *
     * APP-06 defines these as two anchor points and a width, and that is what the base
     * carries now — but every snapshot written holds the drawn ring,
     * and so does anything that still hands one in. Read the axis and the width back out
     * of it: the same rectangle comes back, and it comes back editable.
     * @see axisFromRectangleRing, RectangularArea
     */
    const drawnBox = isRectangular(name) && baseGeometry.type === 'Polygon'
        ? axisFromRectangleRing(baseGeometry.coordinates[0] as Position[])
        : undefined;
    if (drawnBox) {
        baseGeometry = {type: 'LineString', coordinates: [drawnBox.p1, drawnBox.p2]};
    }

    // **The resolution these screen sizes are spent at, corrected for where the graphic
    // is.** A pixel constant times the raw resolution is a *projected* length, and every
    // decoration, badge and default width derived that way came out 1/cos(latitude) too
    // big — twice the size at 60 degrees north. The raw value still travels as
    // `drawingResolution`, because the label scale is anchored to the zoom itself and is
    // not a distance at all. @see screenMeters
    const sizingResolution = drawingResolution === undefined
        ? undefined
        : groundLength(drawingResolution, latitudeOf(baseGeometry));

    const props: TacticalGraphicProperties = {
        name,
        // The arc mission tasks are asked for **no** gap: their two arcs run right up
        // to the label axis and `arcMissionTaskPaint` takes back exactly what the
        // rendered glyph needs. A fixed angular gap cannot track a capped label scale.
        ...(getPaintFunction(name)?.label ? {labelGapDegrees: 0} : {}),
        ...sizeDefaults(name, baseGeometry, properties, sizingResolution),
        ...arrowheadDefault(name, properties, sizingResolution),
        // The paint layer measures the letter and cuts its own hole, so the geometry
        // must arrive unbroken. @see GLYPH_CUT_GAP_GRAPHICS
        ...(GLYPH_CUT_GAP_GRAPHICS.includes(name) && properties.labelGap === undefined ? {labelGap: 0} : {}),
        ...properties,
        // **After** the caller's properties, unlike most defaults here: a baked decoration's
        // size is not a ground distance a caller may set. A value arriving from a saved
        // snapshot is a number in metres from some other zoom, and honouring it draws the
        // decoration at the wrong size.
        ...bakedDecorationSize(name, properties, sizingResolution),
        // Also after the caller's properties: a ratio-locked graphic's size is not a
        // size the caller may set. @see ratioLockedSize
        ...ratioLockedSize(name, baseGeometry),
        /*
         * **A rectangle's width is what its own ring measures.**
         *
         * APP-06 defines these as "two anchor points and a width, defined in metres", and
         * the operator draws the box — so the shape is the input and the amplifier describes
         * it. It was derived only *during a drag*, so a freshly drawn zone carried the
         * generic 20 px default instead: a box drawn 160 px tall at zoom 6 reported 98 km
         * where OpenLayers reported 391. Doing it here rather than in the draw handler
         * covers every door — drawn, restored, imported, swept — the same argument
         * `withNormalizedBase` makes at the top of this function.
         */
        // A box handed in states its own width; an axis takes the caller's, or the
        // screen-sized default `sizeDefaults` supplies. @see axisFromRectangleRing
        ...(drawnBox && properties.width === undefined ? {width: Math.round(drawnBox.halfWidth * 2)} : {}),
        ...rectangleAmplifiers(name, ringOf(baseGeometry)),
        // The rectangular target is the one that files a length, and it now comes from the
        // two anchor points like every other rectangle's does — the ring it used to be
        // measured off is derived. @see carriesRectangleLength
        ...rectangleAxisLength(name, baseGeometry, properties),
        // The same argument one family over: for the six drawn from anchor points, the
        // points are the description and these figures follow them. @see anchorFrameProperties
        ...anchorFrameProperties(name, baseGeometry),
    };

    /*
     * **The base carries the description; `props` above is the render input.**
     *
     * Everything in this function's literal that is spread *after* the caller's own
     * properties is worked out from the points, and the label-gap pair at the top is an
     * instruction to the paint layer rather than anything a file should state. The base is
     * what `snapshot()` writes, so filing them made a MapLibre-written file differ from an
     * OpenLayers-written one describing the same symbol — `labelGapDegrees` on 192 graphics,
     * `radius` and `rotation` on 249 — and a figure filed beside the points it came from can
     * go stale against them, which is how 151204 contain came to report a 40 km radius next
     * to a symbol drawn at 29.8.
     *
     * The screen-sized defaults are deliberately **not** in this list: `sizeDefaults` and
     * `arrowheadDefault` spend the drawing resolution, and a snapshot carries no viewport,
     * so the metre value they produce is the only record of that size there will ever be.
     * @see describedProperties
     */
    const derivedFromGeometry: (keyof TacticalGraphicProperties)[] = [
        ...(getPaintFunction(name)?.label ? (['labelGapDegrees'] as const) : []),
        ...(GLYPH_CUT_GAP_GRAPHICS.includes(name) ? (['labelGap'] as const) : []),
        /*
         * **`bakedDecorationSize` states the same number twice.** It exists to put a baked
         * decoration's size where `toGraphicOptions` looks for it, which is `radius` — so for
         * the 29 graphics with one, a file came out carrying a `radius` and a `decorationSize`
         * holding the identical figure. OpenLayers files only the second, reads only the
         * second, and drops the first on the next save; two names for one size is the second
         * copy this whole rule exists to stop. A caller who stated a `radius` still keeps it,
         * which is what `describedProperties` is for. @see bakedDecorationSize
         */
        ...(Object.keys(bakedDecorationSize(name, properties, sizingResolution)) as (keyof TacticalGraphicProperties)[]),
        ...(Object.keys(ratioLockedSize(name, baseGeometry)) as (keyof TacticalGraphicProperties)[]),
        ...(Object.keys(rectangleAmplifiers(name, ringOf(baseGeometry))) as (keyof TacticalGraphicProperties)[]),
        ...(Object.keys(rectangleAxisLength(name, baseGeometry, properties)) as (keyof TacticalGraphicProperties)[]),
        ...(Object.keys(anchorFrameProperties(name, baseGeometry)) as (keyof TacticalGraphicProperties)[]),
    ];

    /** What is drawn from: the completed bag, with everything this function worked out in it. */
    const renderInput: GeoJSONFeature = {
        type: 'Feature',
        geometry: baseGeometry,
        properties: {[TACTICAL_GRAPHIC_KEY]: props},
    };

    /**
     * What is **kept**, and therefore what `snapshot()` writes and a later gesture rebuilds
     * from. Handing it back through this function re-derives everything stripped here, which
     * is the property that makes the description enough.
     */
    const base: GeoJSONFeature = {
        type: 'Feature',
        geometry: baseGeometry,
        properties: {[TACTICAL_GRAPHIC_KEY]: describedProperties(props, properties, derivedFromGeometry)},
    };

    let rendered;
    try {
        rendered = renderTacticalGraphic(renderInput);
    } catch {
        // A generator that cannot draw this base — too few vertices mid-draw, most
        // often. The caller shows nothing rather than a half-graphic.
        return undefined;
    }

    // The security operations come back **centered on the origin**: their generator
    // builds every arm from `[0, 0]` and never reads the base point, so all three
    // stacked at lon/lat 0 in this renderer while their center icons sat where the
    // user clicked. OpenLayers has always placed them itself, in its holder; this is
    // the same step, and the same arithmetic. @see placeOriginCentered
    const placed = placeOriginCentered(name, rendered, baseGeometry, props.rotation);

    const graphicGeometry = projectToMercator(placed.graphic);
    if (!graphicGeometry) return undefined;

    const labelGeometry = projectToMercator(placed.labels);
    const center = projectToMercator(baseGeometry);

    // The projected center cannot be recovered from the drawn geometry: the
    // generator walks out geodesically and Mercator does not preserve a midpoint.
    // Same reasoning as `MissionTaskGraphicBase.updateGeometry`, which stamps it.
    const graphicCenter = center?.type === 'Point' ? center.coordinates : undefined;
    // Where the label sits — which direction that is differs per graphic (Contain's
    // is due west, everyone else's follows the rotation axis), so it is published by
    // the generator rather than re-derived from `rotation` here.
    const graphicLabelPoint = labelGeometry?.type === 'Point'
        ? labelGeometry.coordinates
        : labelGeometry?.type === 'MultiPoint'
            ? labelGeometry.coordinates[0]
            : undefined;

    /*
     * The base first — an area the operator traced *is* its own outline — then the rendered
     * shape, which is where a circular variant's outline comes from, since its base is a
     * single point. **Unless the outline is drawn smooth**, when the traced corners are cut
     * away and a label anchored on one would float outside the curve. @see outerRingOf
     */
    // The ring the area labels read, by the rule OpenLayers' holder reads too. @see areaLabelRing
    const ring = areaLabelRing(name, outerRingOf(projectToMercator(baseGeometry)), outerRingOf(graphicGeometry));
    /*
     * **Group or series of targets writes its name on the top edge of the outline it draws.**
     * OpenLayers' holder stamped this; nothing here did, so the designation had no segment to
     * sit on on this engine. @see topEdgeLabel
     */
    const top = topEdgeLabel(name, outerRingOf(graphicGeometry));
    const labelSegment = top?.segment;

    const shared = {
        properties: props,
        /*
         * **A corridor's size is its half-width**, which it files as `width` and never as
         * `radius`. OpenLayers' holder stamps that half-width; this read only `radius`, so an
         * imported corridor carried no size here and its ACP labels fell back to a fixed
         * 12 px circle, a third of the size OpenLayers drew them. @see acpLabelScale
         */
        graphicSize: CORRIDOR_GRAPHICS.includes(name) && props.width ? props.width / 2 : props.radius,
        drawingResolution,
        graphicCenter,
        graphicLabelPoint,
        // The geometry facts the area labels read. On the OpenLayers side these are
        // stamped onto the label feature by `AreaGraphicBase`; a label feature is a
        // bare anchor point and cannot work them out for itself, so whichever layer
        // owns the holder has to supply them. Here that is this adapter.
        bounds: boundsOf(graphicGeometry),
        ring,
        // A range fan's bands reach the generator and come back as anonymous points,
        // so the label paint has to re-resolve them with the generator's own
        // defaults. `RangeFanGraphicBase` does the same call. @see resolveRangeFanBands
        ...(RANGE_FANS.includes(name) ? rangeFanFields(name, props) : {}),
    };

    return {
        id: `mlb-${nextId++}`,
        name,
        properties: props,
        base,
        graphic: {geometry: graphicGeometry, ...shared},
        labels: labelSegment
            ? {
                geometry: {type: 'Point', coordinates: top!.anchor},
                ...shared,
                labelSegment,
            }
            : labelGeometry ? {geometry: labelGeometry, ...shared} : undefined,
        // **`placed`, not `rendered`.** The security operations are generated centered
        // on the origin and moved onto their base here; taking the handles from the
        // raw output left all three graphics' handles at null island, so the symbol
        // drew in the right place and could not be grabbed at all.
        handles: handlePositions(placed.handles),
    };
}

/** The outer ring of a polygon base, for the irregular zones' vertex anchor. */
function handlePositions(geometry: GeoJSONFeature['geometry']): ProjectedPosition[] {
    const projected = projectToMercator(geometry);
    if (!projected) return [];
    if (projected.type === 'Point') return [projected.coordinates];
    if (projected.type === 'MultiPoint') return projected.coordinates;
    return [];
}

/**
 * `feature` with the configured standard's properties: the same object when the standard leaves
 * nothing out, which is almost always, so nothing keyed on it misses. @see standardProperties
 */
function forStandard<T extends {properties?: TacticalGraphicProperties}>(name: TacticalGraphicName, feature: T): T {
    if (!feature.properties) return feature;
    const properties = standardProperties(name, feature.properties);
    return properties === feature.properties ? feature : {...feature, properties};
}

/**
 * Every mark one graphic contributes at this view scale.
 *
 * Returns an empty list for a graphic with no paint function rather than throwing or
 * drawing a placeholder. That is now the rare case — 215 of the 216 registered names
 * are paintable — but it is still the honest response, and `isPaintable` is how a
 * caller finds out in advance.
 */
export function paintGraphic(graphic: PaintedGraphic, context: PaintContext): Paint[] {
    const painters = getPaintFunction(graphic.name);
    if (!painters) return [];

    // The MapLibre half of the hide-amplifiers toggle; OpenLayers applies the same
    // function in `asStyleFunction`, and the legibility floor and the name-over-amplifier rule beside it.
    // @see withHiddenAmplifiers, withLegibleText, withUnobscuredNames
    //
    // The dash fit runs once per half, as OpenLayers' does, because OpenLayers styles the
    // graphic and its labels as two features and cannot see both at once. @see withFittedDashes
    //
    // Each half is handed the properties of the configured standard's version: values that
    // standard does not box are left out here, at paint time, so a change of `standards` needs
    // only a repaint. @see standardProperties
    const own = forStandard(graphic.name, graphic.graphic);
    const paints = withFittedDashes(withUnobscuredNames(withLegibleText(withHiddenAmplifiers(painters.graphic(own, context), graphic.graphic.hideAmplifiers)), context), context);
    if (painters.label && graphic.labels) {
        const labels = forStandard(graphic.name, graphic.labels);
        paints.push(...withFittedDashes(withUnobscuredNames(withLegibleText(withHiddenAmplifiers(painters.label(placeAreaLabel(labels, context), context), graphic.labels.hideAmplifiers)), context), context));
    }
    return paints;
}

/**
 * An area's label feature moved into the visible part of the area and clear of other labels, as
 * every engine places it before painting it: here for the engines that paint a whole graphic, and
 * in OpenLayers' style function for the label feature it styles on its own. Unchanged without a
 * view, or for a label that does not sit inside its area. @see areaLabelInView
 */
export function placeAreaLabel(labels: PaintFeature, context: PaintContext): PaintFeature {
    return areaLabelInView(labels, context, areaLabelFootprint(labels, context));
}

/**
 * How far an area's centred name reaches, for sliding it clear of other labels and lines; only
 * worked out when the context names something to avoid. @see PaintContext.avoid
 */
function areaLabelFootprint(labels: PaintFeature, context: PaintContext): LabelFootprint | undefined {
    if (!hasLabelClearance(context)) return undefined;
    const scale = configuredLabelScale();
    const text = getFullLabel(labels.properties.name, labels.properties.designation ?? '');
    return {alongPx: (context.measureText(text, fontStyle) * scale) / 2, acrossPx: BASE_FONT_SIZE_PX * scale};
}

/** Re-exported so callers do not need a second import for the lon/lat form. */
export type {Position};
