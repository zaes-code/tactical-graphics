/**
 * # Graphics off the screen on MapLibre: not uploaded, still saved
 *
 * The renderer hands MapLibre only what is near the view, so what its sources hold is what it
 * painted. The snapshot comes from the graphics it holds, not from those sources.
 */
import {TacticalGraphicName, resetTacticalGraphicsConfig} from '@zaes/tactical-graphics';
import {buildTacticalGraphic} from '../maplibreAdapter';
import {NativeLayerRenderer} from './NativeLayerRenderer';

type Source = {data: {features: Array<{geometry: {coordinates: unknown}; properties: Record<string, unknown>}>}};

/** The part of `maplibregl.Map` the renderer uses, over `[lon, lat]` at `zoom`. */
function fakeMap(center: [number, number], zoom: number) {
    const sources = new Map<string, Source & {setData(d: unknown): void}>();
    const layers = new Map<string, unknown>();
    const nothing = () => undefined;
    const map = {
        center,
        sources,
        getZoom: () => zoom,
        getBearing: () => 0,
        getPitch: () => 0,
        on: nothing,
        off: nothing,
        setGlyphs: nothing,
        hasImage: () => true,
        addImage: nothing,
        project: () => ({x: 0, y: 0}),
        queryRenderedFeatures: () => [],
        getLayer: (id: string) => layers.get(id),
        getStyle: () => ({layers: Array.from(layers.values())}),
        addLayer: (layer: {id: string}) => void layers.set(layer.id, layer),
        removeLayer: (id: string) => layers.delete(id),
        removeSource: (id: string) => sources.delete(id),
        setLayoutProperty: nothing,
        setPaintProperty: nothing,
        setFilter: nothing,
        moveLayer: nothing,
        getSource: (id: string) => sources.get(id),
        addSource: (id: string, spec: {data: Source['data']}) =>
            void sources.set(id, {
                data: spec.data,
                setData(d: unknown) {
                    this.data = d as Source['data'];
                },
            }),
        getBounds: () => {
            const half = 180 / 2 ** zoom;
            return {
                getWest: () => map.center[0] - half,
                getEast: () => map.center[0] + half,
                getSouth: () => map.center[1] - half / 2,
                getNorth: () => map.center[1] + half / 2,
            };
        },
    };
    return map;
}

const along = (name: TacticalGraphicName, from: number, to: number) =>
    buildTacticalGraphic(name, {type: 'LineString', coordinates: [[from, 0.001], [to, 0.001]]}, {designation: 'A'})!;

const uploaded = (map: ReturnType<typeof fakeMap>) => Array.from(map.sources.values()).flatMap(s => s.data.features);
const idsIn = (map: ReturnType<typeof fakeMap>, ids: string[]) => {
    const text = uploaded(map).map(f => JSON.stringify(f.properties));
    return ids.filter(id => text.some(t => t.includes(`"${id}"`)));
};
const points = (node: unknown): number => (Array.isArray(node) ? (typeof node[0] === 'number' ? 1 : node.reduce((n: number, c) => n + points(c), 0)) : 0);
const pointCount = (map: ReturnType<typeof fakeMap>) => uploaded(map).reduce((n, f) => n + points(f.geometry.coordinates), 0);

beforeEach(() => resetTacticalGraphicsConfig());

describe('graphics off the screen on MapLibre', () => {
    it('are not uploaded, come back on a pan, and are all exported', () => {
        const map = fakeMap([0, 0], 10);
        const renderer = new NativeLayerRenderer(map as never);
        const far = Array.from({length: 20}, (_, i) => `far-${i}`);
        far.forEach((id, i) => renderer.add({...along(i % 2 ? TacticalGraphicName.ObstacleLine : TacticalGraphicName.PhaseLine, 40 + i * 3, 40.1 + i * 3), id}));
        renderer.add({...along(TacticalGraphicName.PhaseLine, -0.05, 0.05), id: 'near'});
        renderer.flush();

        expect(idsIn(map, [...far, 'near'])).toEqual(['near']);
        expect(renderer.snapshot().features.map(f => f.properties?.symbolId)).toEqual([...far, 'near']);

        map.center = [40, 0];
        renderer.realize();
        expect(idsIn(map, [...far, 'near'])).toEqual(['far-0']);
    });

    it.each([TacticalGraphicName.ObstacleLine, TacticalGraphicName.WireDoubleApronFence, TacticalGraphicName.AntiTankDitchCompleted, TacticalGraphicName.Mineline])(
        'a 1,100 km %s seen at street zoom uploads only the marks near the view',
        name => {
            const map = fakeMap([5, 0], 17);
            const renderer = new NativeLayerRenderer(map as never);
            renderer.add(along(name, 0, 10));
            renderer.flush();
            expect(pointCount(map)).toBeGreaterThan(50);
            expect(pointCount(map)).toBeLessThan(5_000);
        },
    );

    it('draws a graphic stored on the other side of 180 degrees, with its teeth', () => {
        const map = fakeMap([179.999, 0], 14);
        const renderer = new NativeLayerRenderer(map as never);
        renderer.add({...along(TacticalGraphicName.ObstacleLine, -179.999, -179.95), id: 'west'});
        renderer.flush();
        expect(idsIn(map, ['west'])).toEqual(['west']);
        expect(pointCount(map)).toBeGreaterThan(50);
    });
});
