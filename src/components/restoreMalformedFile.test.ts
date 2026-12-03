/**
 * # OpenLayers' restore reports a bad record rather than throwing, and refuses a newer file
 *
 * The same faults as `core/inputValidation.test.ts`, on the OpenLayers door: a `null`
 * among a file's features threw a raw TypeError out of `restoreTacticalGraphics` and lost every
 * good graphic, and a file declaring a version newer than the library was read as current.
 */
import VectorSource from 'ol/source/Vector';
import type {Feature as GeoJSONFeature, FeatureCollection} from 'geojson';
import {SNAPSHOT_VERSION, TacticalGraphicName} from '@zaes/tactical-graphics';
import type {TacticalGraphicHandler} from './openlayers/openlayersAdapter';
import type {TacticalGraphicsManager} from './openlayers/TacticalGraphicsManager';
import {restoreTacticalGraphics} from './openlayers/persistence';

function fakeManager() {
    return {
        renderingVectorSource: new VectorSource(),
        graphicControllers: [] as TacticalGraphicHandler[],
        map: {getView: () => ({on: () => undefined, getResolution: () => 1200})},
        watchResolution: () => undefined,
        unwatchResolution: () => undefined,
        releaseAllGraphics: () => undefined,
    } as unknown as TacticalGraphicsManager;
}

const good = {
    type: 'Feature',
    geometry: {type: 'LineString', coordinates: [[11.6, 41], [12.4, 41]]},
    properties: {tacticalGraphic: {name: TacticalGraphicName.PhaseLine}},
} as GeoJSONFeature;

describe('restoreTacticalGraphics on a malformed file', () => {
    it('skips a null and a non-object entry and keeps the good one', () => {
        const report = restoreTacticalGraphics(fakeManager(), {type: 'FeatureCollection', features: [null, good, 'x']} as unknown as FeatureCollection);
        expect(report.restored).toBe(1);
        expect(report.failed).toEqual([{error: 'not a GeoJSON feature'}, {error: 'not a GeoJSON feature'}]);
    });

    it('reads a string version as its number', () => {
        const report = restoreTacticalGraphics(fakeManager(), {type: 'FeatureCollection', tacticalGraphicsVersion: '3', features: [good]} as unknown as FeatureCollection);
        expect(report.version).toBe(3);
        expect(report.restored).toBe(1);
    });

    it('refuses a file newer than the library and says which version it is', () => {
        const manager = fakeManager();
        const version = SNAPSHOT_VERSION + 96;
        const report = restoreTacticalGraphics(manager, {type: 'FeatureCollection', tacticalGraphicsVersion: version, features: [good]} as FeatureCollection);
        expect(report.restored).toBe(0);
        expect(report.failed).toHaveLength(1);
        expect(report.failed[0].error).toContain(`version ${version}`);
        expect(manager.graphicControllers).toHaveLength(0);
    });
});
