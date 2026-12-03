import type {Feature, FeatureCollection, Geometry, Position} from 'geojson';
import {editableStrikeBase, filedStrikeBase} from '../graphics/SafeDistanceZone';
import {TacticalGraphicName} from './type';
import {TacticalGraphicError} from './render';

/**
 * # The saved-graphics file format, stated once for every renderer
 *
 * A snapshot is a `FeatureCollection` of **one base feature per graphic**, each carrying the
 * portable description under `properties.tacticalGraphic`. Everything else — the drawn
 * geometry, the decorations, the labels — regenerates from that, which is what makes a saved
 * graphic come back *editable* rather than as a picture of itself.
 *
 * **It lives here rather than in a renderer because it is not a renderer's fact.** The shape
 * of the file is what the two engines hand each other across the toggle and what a host
 * writes to disk; stating it inside `openlayers/persistence.ts` meant MapLibre could not
 * reach it without importing across the renderer boundary, which the build forbids and which
 * would drag `ol` into the MapLibre bundle. So MapLibre wrote a collection with no version
 * stamp at all, and the two engines produced files that were interchangeable in memory and
 * *not* interchangeable on disk. @, "A symbology fact never lives in a
 * holder" — the same argument, one level up
 */

/**
 * Bumped when the snapshot shape changes in a way a reader must notice.
 *
 * **2**, when the eleven axis arrows stopped filing their width as an
 * amplifier and started storing it as their last coordinate. That is the structure moving:
 * a version 1 base holds a run of route points and a `width` beside it, a version 2 base holds
 * the same run with one more coordinate on the end and no width at all. Both are readable, and
 * `upgradeAxisBase` is where a version 1 one is converted. @see axisWidth.ts
 *
 * **3**, when the four direction-of-attack arrows (140601, 140602, 140603,
 * 140605) joined `TIP_FIRST_GRAPHICS`: their plates letter the arrowhead PT 1, and they had
 * been stored rear first. A version 2 base of theirs is reversed on read. @see upgradeSavedLine
 *
 * The 3.0.0 amplifier renames did not bump it: they are handled on read by
 * `applyAmplifierAliases`, which is the cheaper answer for a rename that leaves the
 * *structure* alone. Bump this when the structure itself moves — a second feature per
 * graphic, a different home for the description, a geometry in another projection.
 */
export const SNAPSHOT_VERSION = 3;

/**
 * The version a file that declares none is read as.
 *
 * **Not {@link SNAPSHOT_VERSION}**, which is what this used to be. Two things wrote unversioned
 * collections and both of them wrote the *oldest* shape: MapLibre, until the stamp moved here on
 * and any host that assembled a FeatureCollection by hand from the documented
 * property. Reading those as "current" was harmless while there was only one shape, and became a
 * silent misreading the moment there were two — an axis arrow's route point taken for a width.
 */
export const LEGACY_SNAPSHOT_VERSION = 1;

/** The property every saved feature carries the portable description under. */
export const SNAPSHOT_PROPERTY = 'tacticalGraphic';

/** A saved-graphics file: base features, plus the version a reader checks. */
export interface TacticalGraphicsSnapshot extends FeatureCollection {
    features: Feature<Geometry>[];
    /**
     * Absent on files written before this was shared between the engines — every MapLibre
     * export up to. A reader treats a missing version as {@link LEGACY_SNAPSHOT_VERSION}
     * rather than refusing the file, and checks each axis arrow's own shape. @see upgradeSavedLine
     */
    tacticalGraphicsVersion?: number;
}

/**
 * The version a snapshot declares, defaulting to the oldest.
 *
 * **Absent is not invalid.** Two things wrote unversioned collections: MapLibre, until the
 * stamp moved here, and any host that assembled a FeatureCollection by hand from the
 * documented property. Both are readable, and refusing them would break files that are
 * structurally identical to ones this library wrote itself. A value that is not a finite
 * number is treated the same way — "unknown" is the oldest thing it can safely be.
 * @see LEGACY_SNAPSHOT_VERSION
 */
export function snapshotVersionOf(snapshot: unknown): number {
    return declaredSnapshotVersion(snapshot) ?? LEGACY_SNAPSHOT_VERSION;
}

/**
 * The version a snapshot states, or `undefined` when it states none.
 *
 * A reader that has to tell "an old file" from "a file with its stamp missing" asks this:
 * an axis arrow's base can be read either way, and its geometry says which. @see endsInWidthPoint
 *
 * **A whole number written as a string counts.** A hand-edited file, or one that passed through
 * a tool that writes every value as text, carries `"3"`; reading that as "no version" read it as
 * version 1, and a version 1 file has its four direction-of-attack arrows reversed on the way in.
 * Any other string is still "no version".
 */
export function declaredSnapshotVersion(snapshot: unknown): number | undefined {
    const declared = (snapshot as {tacticalGraphicsVersion?: unknown} | null | undefined)?.tacticalGraphicsVersion;
    if (typeof declared === 'number') return Number.isFinite(declared) ? declared : undefined;
    if (typeof declared === 'string' && /^\s*\d+\s*$/.test(declared)) return Number(declared);
    return undefined;
}

/**
 * Thrown when a snapshot declares a version newer than this library reads.
 *
 * The version only moves when the file's structure does, so a newer file holds a shape this
 * reader has no rule for. Reading it as the current one would draw it wrong without saying so,
 * the way a version 1 file read as current reverses the direction-of-attack arrows. The error
 * names both versions, so a host can ask for an update. A {@link TacticalGraphicError}, so a
 * caller already catching those catches this too.
 */
export class UnsupportedSnapshotVersionError extends TacticalGraphicError {
    constructor(
        /** The version the file declared. */
        public readonly version: number,
        /** The newest version this library reads, {@link SNAPSHOT_VERSION}. */
        public readonly supported: number = SNAPSHOT_VERSION,
    ) {
        super(
            `This file is tactical graphics snapshot version ${version}, and this library reads up to version ${supported}. ` +
                'Update @zaes/tactical-graphics to open it.',
        );
        this.name = 'UnsupportedSnapshotVersionError';
    }
}

/**
 * Throws {@link UnsupportedSnapshotVersionError} when the snapshot declares a version newer than
 * {@link SNAPSHOT_VERSION}, and does nothing otherwise. Every restore calls it before reading.
 */
export function assertReadableSnapshotVersion(snapshot: unknown): void {
    const declared = declaredSnapshotVersion(snapshot);
    if (declared !== undefined && declared > SNAPSHOT_VERSION) throw new UnsupportedSnapshotVersionError(declared);
}

/** The name and standoff a base's description states, for the two functions below. */
function strikeStandoff(name: unknown, bag: unknown): number | undefined {
    if (name !== TacticalGraphicName.MinimumSafeDistanceMultipleStrike) return undefined;
    const width = (bag as {width?: unknown} | undefined)?.width;
    return typeof width === 'number' && width > 0 ? width : undefined;
}

/**
 * A base's geometry **as a file carries it**, out of the geometry an engine edits.
 *
 * The same for every graphic but one. The multiple-strike safe distance zone is edited as zone 1
 * alone, with zone 2 derived from its standoff, and filed with both rings' points as APP-06
 * 272101 lists them. @see filedStrikeBase
 */
export function filedBaseGeometry(name: unknown, geometry: Geometry, bag: unknown): Geometry {
    const standoff = strikeStandoff(name, bag);
    if (standoff === undefined || geometry.type !== 'LineString') return geometry;
    const coordinates = filedStrikeBase(geometry.coordinates as Position[], standoff);
    return coordinates === geometry.coordinates ? geometry : {...geometry, coordinates};
}

/**
 * The geometry an engine edits, out of a base as a file carries it: the reverse of
 * {@link filedBaseGeometry}. Every restore reads a base through it.
 */
export function editableBaseGeometry(name: unknown, geometry: Geometry, bag: unknown): Geometry {
    const standoff = strikeStandoff(name, bag);
    if (standoff === undefined || geometry.type !== 'LineString') return geometry;
    const coordinates = editableStrikeBase(geometry.coordinates as Position[], standoff);
    return coordinates === geometry.coordinates ? geometry : {...geometry, coordinates};
}

/**
 * Wraps base features as a snapshot, with the version on it, and each base **as filed**.
 *
 * The one line every engine's `snapshot()` goes through, so none can forget the stamp —
 * which is exactly how they came to disagree — or file a base differently from the others.
 *
 * **A new list, never the caller's.** The features are copied where a base files differently and
 * passed through otherwise, so nothing the caller holds is changed. A caller that wraps its list
 * before filling it has to wrap it again after. @see filedBaseGeometry
 */
export function toSnapshot(features: Feature<Geometry>[]): TacticalGraphicsSnapshot {
    const filed = features.map(feature => {
        const bag = (feature?.properties as {tacticalGraphic?: {name?: unknown}} | null | undefined)?.tacticalGraphic;
        if (!feature?.geometry || !bag) return feature;
        const geometry = filedBaseGeometry(bag.name, feature.geometry, bag);
        return geometry === feature.geometry ? feature : {...feature, geometry};
    });
    return {type: 'FeatureCollection', features: filed, tacticalGraphicsVersion: SNAPSHOT_VERSION};
}

/**
 * The description a file carries, out of the bag a renderer rendered with.
 *
 * **A renderer completes the bag before it draws and the completed bag is not the
 * description.** MapLibre fills in a label gap of zero for the arc mission tasks, reads a
 * rectangle's width back off the ring it was handed, and recovers a drawn-anchor graphic's
 * `radius` and `rotation` from the points themselves — every one of which is either an
 * instruction to a renderer or a second copy of the geometry. Filing them made the *same
 * file* open as two different saves depending on which engine last wrote it: measured on the
 * import/export sweep, MapLibre wrote `labelGapDegrees` for 192 graphics and `radius` plus
 * `rotation` for 249 that OpenLayers wrote nothing for.
 *
 * A second copy is worse than redundant, because the two can disagree. 151204 contain
 * reported a 40 km radius beside a symbol drawn at 29.8, from exactly this: a figure filed
 * next to the points it was derived from, and then trusted over them.
 *
 * So what is filed is what the *caller* stated, plus whatever a renderer derived from
 * something the file does not carry — the drawing resolution, most often, which is the only
 * record of a screen-sized default and travels nowhere else. @, "A saved
 * graphic carries one object"
 *
 * @param completed what the renderer drew with
 * @param supplied what it was handed, which is the caller's own statement
 * @param derived the keys this renderer worked out from the geometry, or added for itself
 */
export function describedProperties<T extends {name: unknown}>(
    completed: T,
    supplied: Partial<Record<keyof T, unknown>>,
    derived: Iterable<keyof T>,
): T {
    const filed = {...completed};
    for (const key of derived) {
        /*
         * A caller who stated it keeps it, **and keeps their own number** — whatever the
         * renderer then made of it. The value is theirs and the file is where they put it.
         *
         * Keeping `completed[key]` here was the same defect one level down: these keys are
         * spread *after* the caller's properties precisely so the renderer draws with its own
         * figure, so filing the completed bag filed the overwrite. A bag stating
         * `radius: 180000` for a bridge came back filed at 146,485 — the tick size this engine
         * had substituted to draw with — and the caller's own number was gone from their file
         * after a round trip they never asked for.
         */
        if (supplied[key] === undefined) delete filed[key];
        else filed[key] = supplied[key] as T[typeof key];
    }
    return filed;
}
