import type {Feature, FeatureCollection} from 'geojson';
import {upgradeSavedLine} from './savedBase';
import {completeDemolitionBase} from './drawnBase';
import {applyAmplifierAliases, migrateRetiredGraphic, TACTICAL_GRAPHIC_KEY, TacticalGraphicError, type TacticalGraphicProperties} from './render';
import {assertReadableSnapshotVersion, declaredSnapshotVersion, editableBaseGeometry, snapshotVersionOf} from './snapshot';
import {DEFAULT_OFFSET_PX, buildPaintedGraphic, type PaintedGraphic} from './paintedGraphic';

/** One graphic read back out of a file, and the identity the file gave it. */
export interface RestoredGraphic {
    graphic: PaintedGraphic;
    /** The saved `symbolId`, or `undefined` when the file carried none. */
    symbolId?: string;
}

/** A feature {@link restoreSnapshotGraphics} could not rebuild, and why. */
export interface SkippedSnapshotFeature {
    /** Its position in `snapshot.features`. */
    index: number;
    /** The graphic it names, when it names one. */
    name?: string;
    /** The saved `symbolId`, when it carries one. */
    symbolId?: string;
    reason: string;
}

export interface RestoreSnapshotOptions {
    /**
     * Called once for each feature that is skipped. The other features are still restored, so
     * one bad record does not cost the rest of the file.
     */
    onSkip?: (skipped: SkippedSnapshotFeature) => void;
}

/**
 * Every graphic in a saved collection, migrated to the current shape and rebuilt through
 * the generators.
 *
 * A feature that cannot be rebuilt (not an object, no graphic name, no geometry, or a base
 * its generator cannot draw) is skipped and passed to `options.onSkip`; the rest still come
 * back.
 *
 * @throws {TacticalGraphicError} when `snapshot` is not a FeatureCollection-like object
 *         with a `features` array.
 * @throws {UnsupportedSnapshotVersionError} when the file declares a version newer than
 *         {@link SNAPSHOT_VERSION}.
 *
 * **One reading of a file for every renderer that builds from this adapter.** It lived
 * inline in the MapLibre façade's `restore`, where nothing else could reach it; any other
 * renderer building from the adapter needs the same four repairs, and a second copy is how
 * two engines come to disagree about an old file.
 *
 * `resolution` is projected meters per pixel, spent only where an old file forces a
 * screen size to be invented (a version 1 axis arrow's width point).
 */
export function restoreSnapshotGraphics(snapshot: FeatureCollection, resolution: number, options: RestoreSnapshotOptions = {}): RestoredGraphic[] {
    if (!snapshot || typeof snapshot !== 'object') {
        throw new TacticalGraphicError('A snapshot must be a GeoJSON FeatureCollection, got ' + (snapshot === null ? 'null' : typeof snapshot) + '.');
    }
    // An absent list is an empty file, as before; anything else that is not a list is not a file.
    const features: unknown = (snapshot as {features?: unknown}).features ?? [];
    if (!Array.isArray(features)) {
        throw new TacticalGraphicError('A snapshot\'s "features" must be an array.');
    }
    assertReadableSnapshotVersion(snapshot);
    /*
     * A resolution of zero, below zero or not a number is "unknown" (ArcGIS has reported a
     * zero before). Spent as is it turns every screen-sized default into zero or NaN, so it is
     * treated as absent, and the defaults fall back to the base's own length.
     */
    const usable = Number.isFinite(resolution) && resolution > 0 ? resolution : undefined;
    /*
     * **The file's own version, because a version 1 axis arrow is a different shape.**
     *
     * The eleven filed their width as an amplifier and carry it as
     * their last coordinate now, so an older record is a run of route points and a
     * `width` where a current one is that run plus a coordinate. A collection that
     * declares no version is read as version 1, except that each axis arrow's own
     * geometry says whether it already carries its width point. @see upgradeSavedLine
     */
    const version = snapshotVersionOf(snapshot);
    const declared = declaredSnapshotVersion(snapshot) !== undefined;
    const restored: RestoredGraphic[] = [];
    features.forEach((feature: unknown, index) => {
        const skip = (reason: string, name?: string, symbolId?: string) => options.onSkip?.({index, name, symbolId, reason});
        if (!feature || typeof feature !== 'object' || Array.isArray(feature)) {
            skip('not a GeoJSON feature');
            return;
        }
        let outcome: RestoredGraphic | Skipped;
        try {
            outcome = restoreFeature(feature as Feature, version, declared, usable);
        } catch (e) {
            // A geometry malformed past what the generators guard against: this record, not the file.
            outcome = {reason: (e as Error)?.message ?? String(e)};
        }
        if ('graphic' in outcome) restored.push(outcome);
        else skip(outcome.reason, outcome.name, outcome.symbolId);
    });
    return restored;
}

type Skipped = {reason: string; name?: string; symbolId?: string};

function restoreFeature(feature: Feature, version: number, declared: boolean, resolution: number | undefined): RestoredGraphic | Skipped {
    const props = (feature.properties && typeof feature.properties === 'object' ? feature.properties : {}) as Record<string, unknown>;
    const symbolId = typeof props.symbolId === 'string' && props.symbolId ? props.symbolId : undefined;
    const rawBag = props[TACTICAL_GRAPHIC_KEY];
    const stored = rawBag && typeof rawBag === 'object' ? (rawBag as TacticalGraphicProperties) : undefined;
    // @see applyAmplifierAliases — a snapshot may predate the 3.0.0 rename.
    let properties = stored && applyAmplifierAliases(stored);
    let geometry = feature.geometry;
    /*
     * **And it may name a graphic that no longer exists.** `FightingPosition` was
     * retired into `FortifiedPosition`, and the two drew from different point
     * models, so the record needs its geometry rewritten and not just its name.
     * Stated in the library so this engine and OpenLayers migrate a file the same
     * way. @see migrateRetiredGraphic
     */
    const migrated = properties && geometry && migrateRetiredGraphic(properties, geometry);
    if (migrated) {
        properties = migrated.properties;
        geometry = migrated.geometry;
    }
    if (!properties?.name) return {reason: 'feature has no graphic name', symbolId};
    if (!geometry || typeof geometry !== 'object') return {reason: 'feature has no geometry', name: properties.name, symbolId};
    // The geometry an engine edits, out of the one the file carries. @see filedBaseGeometry
    geometry = editableBaseGeometry(properties.name, geometry, properties);
    // A demolition obstacle saved with two points gets its third, whatever the version. @see completeDemolitionBase
    if (geometry.type === 'LineString') {
        const completed = completeDemolitionBase(properties.name, geometry.coordinates);
        if (completed !== geometry.coordinates) geometry = {...geometry, coordinates: completed};
    }
    if (geometry.type === 'LineString') {
        const upgraded = upgradeSavedLine(version, declared, properties.name, geometry.coordinates, properties.width, resolution === undefined ? undefined : resolution * DEFAULT_OFFSET_PX * 2);
        if (upgraded.coordinates !== geometry.coordinates) geometry = {...geometry, coordinates: upgraded.coordinates};
        if (upgraded.widthSpent) {
            // **And the amplifier goes with it**, because the point now says what it
            // said. Left in the bag it is the second copy the whole change exists to
            // remove, and it rides straight back out into the next save.
            const {width, ...rest} = properties;
            void width;
            properties = rest as typeof properties;
        }
    }
    // Rebuilt through the generator from the saved description rather than
    // restored as drawn output, which is what makes a graphic saved in the
    // other engine arrive **editable** rather than as a picture of itself.
    const graphic = buildPaintedGraphic(properties.name, geometry, properties, resolution);
    if (!graphic) {
        const reason = geometry.type === 'Point' && properties.radius === undefined
            ? 'it is drawn from one point and the file carries no radius, and no usable resolution was given to default one'
            : 'its generator cannot draw this base';
        return {reason, name: properties.name, symbolId};
    }
    return {graphic, symbolId};
}
