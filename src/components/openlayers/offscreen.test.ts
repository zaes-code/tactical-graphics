/**
 * # Graphics off the screen on OpenLayers: not styled, still saved
 *
 * OpenLayers itself skips a feature whose geometry misses the view and its render buffer. This
 * runs its real layer renderer over a plan that is mostly elsewhere, so a layer option or a
 * holder that defeated that would show here.
 */
import {get as getProjection} from 'ol/proj';
import type {Feature} from 'ol';
import {configureTacticalGraphics, resetTacticalGraphicsConfig, toSnapshot} from '@zaes/tactical-graphics';
import {TacticalGraphicsManager} from './TacticalGraphicsManager';
import {endPaintFrame} from './paintToOpenLayers';
import {restoreTacticalGraphics, serializeTacticalGraphics} from './persistence';

const RES = 100;

function stubMap() {
    const listeners: Record<string, (event?: unknown) => void> = {};
    return {
        listeners,
        map: {
            addInteraction: () => {},
            addLayer: () => {},
            removeInteraction: () => {},
            on: (type: string, fn: (event?: unknown) => void) => {
                listeners[type] = fn;
                return {type, listener: fn};
            },
            un: () => {},
            render: () => {},
            getView: () => ({getResolution: () => RES, on: () => ({}), un: () => {}}),
            getTargetElement: () => ({style: {}, getBoundingClientRect: () => ({left: 0, top: 0})}),
            getInteractions: () => ({getArray: () => []}),
        },
    };
}

const line = (id: string, name: string, lon: number) => ({
    type: 'Feature' as const,
    geometry: {type: 'LineString' as const, coordinates: [[lon - 0.2, 0.1], [lon + 0.2, 0.1]]},
    properties: {role: 'base', symbolId: id, graphicName: name, tacticalGraphic: {name, designation: 'A'}},
});

afterEach(() => {
    endPaintFrame();
    resetTacticalGraphicsConfig();
});

describe('graphics off the screen on OpenLayers', () => {
    it.each([false, true])('are not styled, and are all exported (autoPlaceLabels %s)', autoPlaceLabels => {
        configureTacticalGraphics({autoPlaceLabels});
        const {map, listeners} = stubMap();
        const manager = new TacticalGraphicsManager(map as never);
        const far = Array.from({length: 20}, (_, i) => line(`far-${i}`, i % 2 ? 'ObstacleLine' : 'PhaseLine', 40 + i * 3));
        restoreTacticalGraphics(manager, toSnapshot([...far, line('near', 'PhaseLine', 0)] as never));

        const styled = new Set<string>();
        for (const feature of manager.renderingVectorSource.getFeatures() as Feature[]) {
            const own = feature.getStyleFunction();
            feature.setStyle((f, resolution) => {
                styled.add(feature.get('symbolId') as string);
                return own?.(f, resolution) as never;
            });
        }

        const extent = [-80_000, -50_000, 80_000, 50_000];
        const viewState = {center: [0, 0], resolution: RES, rotation: 0, projection: getProjection('EPSG:3857')};
        const frameState = {viewHints: [0, 0], extent, viewState, pixelRatio: 1, size: [1600, 1000]};
        listeners.precompose({frameState});
        manager.renderingVectorLayer.getRenderer()!.prepareFrame(frameState as never);
        listeners.postcompose({frameState});

        expect(Array.from(styled)).toEqual(['near']);
        expect(serializeTacticalGraphics(manager).features.map(f => f.properties?.symbolId)).toEqual([...far.map(f => f.properties.symbolId), 'near']);
    });
});
