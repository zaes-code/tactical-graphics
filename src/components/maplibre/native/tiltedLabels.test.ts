/**
 * # Turned labels on a tilted map
 *
 * A label laid along a line turns with the map and faces the camera when the map is tilted.
 * MapLibre then turns it by `text-rotate` from the map's east axis as seen on screen, which is
 * right for a level line only: a tilt foreshortens a diagonal line and the label stood steeper
 * than its line (an air corridor's MRR was the first one seen). The layout now asks what angle
 * the line has on screen. These check that angle against a camera modeled independently, the
 * expression MapLibre draws with against the function, and the renderer setting the layout
 * again as the tilt and the turn move.
 */
import {expression} from '@maplibre/maplibre-gl-style-spec';
import {TacticalGraphicName} from '@zaes/tactical-graphics';
import {buildTacticalGraphic} from '../maplibreAdapter';
import {NativeLayerRenderer, TURNED_SYMBOL_LAYER_ID} from './NativeLayerRenderer';
import {perspectiveCorrection, screenLean, tiltedLabelFlips, tiltedTextRotate, turnedLabelFlips, turnedSymbolLayout} from './paintToLayers';

/**
 * Where a map direction points on screen: the map turned by `bearing` (so east-up at 90),
 * then tipped back by `pitch` about the screen's horizontal axis. Degrees counter-clockwise,
 * from vectors rather than from the formula under test.
 */
function screenAngle(mapAngleCcw: number, bearing: number, pitch: number): number {
    const t = (mapAngleCcw * Math.PI) / 180;
    const b = (bearing * Math.PI) / 180;
    const p = (pitch * Math.PI) / 180;
    // Turn the map: a direction (x east, y north) turned counter-clockwise by the bearing.
    const x = Math.cos(t) * Math.cos(b) - Math.sin(t) * Math.sin(b);
    const y = Math.cos(t) * Math.sin(b) + Math.sin(t) * Math.cos(b);
    // Tip it back: the screen's up axis leans away from the viewer, so it shows cos(pitch) of it.
    return (Math.atan2(y * Math.cos(p), x) * 180) / Math.PI;
}

/** Degrees apart, ignoring a half turn: a label reads along a line in either direction. */
const apart = (a: number, b: number) => {
    const d = (((a - b) % 180) + 180) % 180;
    return Math.min(d, 180 - d);
};

const rotateExpression = (bearing: number, pitch: number) => {
    const parsed = expression.createExpression(turnedSymbolLayout(bearing, pitch)['text-rotate'], {
        type: 'number',
        'property-type': 'data-driven',
        expression: {interpolated: false, parameters: ['zoom', 'feature']},
    } as never);
    if (parsed.result !== 'success') throw new Error(JSON.stringify(parsed.value));
    return (rotate: number) => parsed.value.evaluate({zoom: 0}, {type: 'Point', properties: {rotate}} as never) as number;
};

describe('tiltedTextRotate', () => {
    it("is the paint's rotation on a flat map, however it is turned", () => {
        for (const bearing of [0, 30, 135, -170])
            for (const rotate of [-90, -30, 0, 45, 90]) expect(tiltedTextRotate(rotate, bearing, 0)).toBe(rotate);
    });

    it('lays the label along its line as the tilted camera sees it', () => {
        for (const pitch of [20, 45, 60, 80]) {
            for (let bearing = -180; bearing < 180; bearing += 15) {
                for (let rotate = -90; rotate <= 90; rotate += 10) {
                    // MapLibre draws at the east axis's screen angle, less text-rotate (clockwise).
                    const drawn = screenAngle(0, bearing, pitch) - tiltedTextRotate(rotate, bearing, pitch);
                    // The line: the paint's rotation is clockwise from east, so -rotate counter-clockwise.
                    expect(apart(drawn, screenAngle(-rotate, bearing, pitch))).toBeLessThan(1e-9);
                }
            }
        }
    });

    it("would have stood a diagonal label well off its line had the paint's angle been kept", () => {
        // The fault as it was: east axis plus the paint's angle.
        const kept = screenAngle(0, 0, 60) + 45;
        expect(apart(kept, screenAngle(45, 0, 60))).toBeGreaterThan(15);
    });
});

describe('perspectiveCorrection', () => {
    /** A screen point `length` px from the anchor at `angleCcw` degrees counter-clockwise, y down. */
    const toward = (angleCcw: number, length = 50) => ({
        x: 400 + length * Math.cos((angleCcw * Math.PI) / 180),
        y: 300 - length * Math.sin((angleCcw * Math.PI) / 180),
    });
    const anchor = {x: 400, y: 300};

    it("adds nothing where the camera's pitch says it all", () => {
        for (const [rotate, bearing] of [
            [30, 0],
            [-60, 20],
            [80, 135],
        ]) {
            const along = toward(screenAngle(-rotate, bearing, 60));
            const east = toward(screenAngle(0, bearing, 60));
            expect(perspectiveCorrection(anchor, along, east, rotate, bearing, 60)).toBeCloseTo(0, 9);
        }
    });

    it('adds the lean a line has where it stands, which perspective gives it', () => {
        for (const lean of [-12, -3, 4, 15]) {
            const along = toward(screenAngle(90, 0, 60) + lean);
            const east = toward(screenAngle(0, 0, 60));
            // A north-south line: drawn clockwise from the east axis, so a counter-clockwise lean subtracts.
            expect(perspectiveCorrection(anchor, along, east, -90, 0, 60)).toBeCloseTo(-lean, 9);
        }
    });

    it('takes a line either way along it, and adds nothing for a point seen end-on', () => {
        const east = toward(screenAngle(0, 0, 60));
        const forward = perspectiveCorrection(anchor, toward(80), east, -70, 0, 60);
        const backward = perspectiveCorrection(anchor, toward(260), east, -70, 0, 60);
        expect(forward).toBeCloseTo(backward, 9);
        expect(Math.abs(forward)).toBeLessThanOrEqual(90);
        expect(perspectiveCorrection(anchor, anchor, east, -70, 0, 60)).toBe(0);
    });

    it('is added by the layout, on a tilted map only', () => {
        const parse = (pitch: number) => {
            const parsed = expression.createExpression(turnedSymbolLayout(0, pitch)['text-rotate'], {
                type: 'number',
                'property-type': 'data-driven',
                expression: {interpolated: false, parameters: ['zoom', 'feature']},
            } as never);
            if (parsed.result !== 'success') throw new Error(JSON.stringify(parsed.value));
            return (properties: Record<string, unknown>) => parsed.value.evaluate({zoom: 0}, {type: 'Point', properties} as never) as number;
        };
        expect(parse(60)({rotate: 30, perspective: 7}) - parse(60)({rotate: 30})).toBeCloseTo(7, 9);
        expect(parse(0)({rotate: 30, perspective: 7})).toBe(30);
    });
});

describe('the turned layout on a tilted map', () => {
    it('draws what tiltedTextRotate says, turned the other half turn where a label flips', () => {
        for (const pitch of [0, 30, 60, 80]) {
            for (let bearing = -180; bearing <= 180; bearing += 22.5) {
                const drawn = rotateExpression(bearing, pitch);
                for (let rotate = -90; rotate <= 90; rotate += 5) {
                    const along = tiltedTextRotate(rotate, bearing, pitch);
                    const expected = tiltedLabelFlips(rotate, bearing, pitch) ? along + 180 : along;
                    expect(drawn(rotate)).toBeCloseTo(expected, 9);
                }
            }
        }
    });

    it('reads the right way up on a tilted map wherever it does on a flat one', () => {
        // A flip is about which way the line runs across the screen, which a tilt never reverses.
        for (const pitch of [30, 60, 80]) {
            for (let bearing = -180; bearing < 180; bearing += 10) {
                const drawn = rotateExpression(bearing, pitch);
                for (let rotate = -85; rotate <= 85; rotate += 5) {
                    // Screen angle of the text's reading direction, counter-clockwise.
                    const reading = screenAngle(0, bearing, pitch) - drawn(rotate);
                    const wrapped = ((((reading + 180) % 360) + 360) % 360) - 180;
                    expect(Math.abs(wrapped)).toBeLessThanOrEqual(90 + 1e-9);
                }
            }
        }
    });
});

/** `degrees` in [-180, 180). */
const wrap = (degrees: number) => ((((degrees + 180) % 360) + 360) % 360) - 180;

describe('which way a label reads on a tilted map', () => {
    /** A line's real direction on screen, degrees clockwise from screen right, y down, from the vector model. */
    const direction = (rotate: number, bearing: number, pitch: number) => -screenAngle(-rotate, bearing, pitch);

    it('agrees with the flat rule wherever perspective adds no lean', () => {
        for (const pitch of [0, 30, 60, 80]) {
            for (let bearing = -180; bearing < 180; bearing += 7.5) {
                for (let rotate = -180; rotate < 180; rotate += 5) {
                    // Exactly vertical on screen either reading will do, and rounding picks one.
                    if (Math.abs(Math.abs(wrap(rotate - bearing)) - 90) < 1e-6) continue;
                    expect(tiltedLabelFlips(rotate, bearing, pitch)).toBe(turnedLabelFlips(rotate, bearing));
                }
            }
        }
    });

    it('turns a label whose line perspective leans past the vertical, which the flat rule did not', () => {
        // A north-south line on a map facing north, and an east-west one on a map facing east:
        // both vertical on screen at the center, leaning either way off it.
        for (const [rotate, bearing, past] of [
            [90, 0, 10],
            [0, 90, -14],
        ]) {
            expect(turnedLabelFlips(rotate, bearing)).toBe(false);
            expect(tiltedLabelFlips(rotate, bearing, 60, past)).toBe(true);
            expect(tiltedLabelFlips(rotate, bearing, 60, -past)).toBe(false);
        }
    });

    it('is drawn the right way up by the layout, lean and all', () => {
        for (const pitch of [45, 60]) {
            for (let bearing = -180; bearing < 180; bearing += 15) {
                const parsed = expression.createExpression(turnedSymbolLayout(bearing, pitch)['text-rotate'], {
                    type: 'number',
                    'property-type': 'data-driven',
                    expression: {interpolated: false, parameters: ['zoom', 'feature']},
                } as never);
                if (parsed.result !== 'success') throw new Error(JSON.stringify(parsed.value));
                for (let rotate = -90; rotate <= 90; rotate += 5) {
                    for (const lean of [-25, -8, 0, 8, 25]) {
                        const drawn = parsed.value.evaluate({zoom: 0}, {type: 'Point', properties: {rotate, lean}} as never) as number;
                        const flipped = Math.abs(wrap(drawn - tiltedTextRotate(rotate, bearing, pitch))) > 90;
                        const reading = wrap(direction(rotate, bearing, pitch) + lean + (flipped ? 180 : 0));
                        // Within a hair of vertical either reading will do.
                        expect(Math.abs(reading)).toBeLessThanOrEqual(90 + 1e-6);
                    }
                }
            }
        }
    });

    it('measures the lean from where the line really points on screen', () => {
        const anchor = {x: 400, y: 300};
        const at = (clockwise: number) => ({
            x: 400 + 50 * Math.cos((clockwise * Math.PI) / 180),
            y: 300 + 50 * Math.sin((clockwise * Math.PI) / 180),
        });
        expect(screenLean(anchor, at(direction(40, 20, 60)), 40, 20, 60)).toBeCloseTo(0, 9);
        expect(screenLean(anchor, at(direction(90, 0, 60) + 12), 90, 0, 60)).toBeCloseTo(12, 9);
        // Its direction, not just its line: the far end of a line is a half turn off.
        expect(Math.abs(screenLean(anchor, at(direction(90, 0, 60) + 180), 90, 0, 60))).toBeCloseTo(180, 9);
        expect(screenLean(anchor, anchor, 90, 0, 60)).toBe(0);
        expect(screenLean(anchor, at(5), 0, 0, 0)).toBe(0);
    });
});

describe('the renderer', () => {
    function fakeMap() {
        const listeners: Record<string, () => void> = {};
        const camera = {bearing: 0, pitch: 0};
        const layouts: Array<{layer: string; name: string; value: unknown}> = [];
        const container = document.createElement('div');
        const canvas = document.createElement('canvas');
        Object.defineProperty(canvas, 'clientWidth', {value: 800});
        Object.defineProperty(canvas, 'clientHeight', {value: 600});
        const sources = new Map<string, {data: unknown; setData(d: unknown): void}>();
        return {
            camera,
            layouts,
            fire: (event: string) => listeners[event]?.(),
            getZoom: () => 8,
            getBearing: () => camera.bearing,
            getPitch: () => camera.pitch,
            getCenter: () => ({lng: 0, lat: 0}),
            getBounds: () => ({getWest: () => -1, getEast: () => 1, getSouth: () => -1, getNorth: () => 1}),
            on: (event: string, fn: () => void) => void (listeners[event] = fn),
            off: () => undefined,
            triggerRepaint: () => undefined,
            setGlyphs: () => undefined,
            hasImage: () => true,
            addImage: () => undefined,
            // A skewed projection: north leans right on screen, as it does left of a vanishing point.
            project: ([lon, lat]: [number, number]) => ({x: 400 + lon * 1000 + lat * 300, y: 300 - lat * 500}),
            unproject: () => ({lng: 0, lat: 0}),
            queryRenderedFeatures: () => [],
            getCanvasContainer: () => container,
            getCanvas: () => canvas,
            dragPan: {enable: () => undefined, disable: () => undefined},
            getLayer: () => undefined,
            getStyle: () => ({layers: []}),
            removeLayer: () => undefined,
            removeSource: () => undefined,
            setLayoutProperty: (layer: string, name: string, value: unknown) => void layouts.push({layer, name, value}),
            setFilter: () => undefined,
            moveLayer: () => undefined,
            setPaintProperty: () => undefined,
            addLayer: () => undefined,
            addSource: (id: string, spec: {data: unknown}) =>
                void sources.set(id, {
                    data: spec.data,
                    setData(d: unknown) {
                        this.data = d;
                    },
                }),
            getSource: (id: string) => sources.get(id),
            sources,
        };
    }

    const phaseLine = () =>
        buildTacticalGraphic(
            TacticalGraphicName.PhaseLine,
            {
                type: 'LineString',
                coordinates: [
                    [-0.5, -0.3],
                    [0.5, 0.3],
                ],
            },
            {designation: 'BLUE'},
        )!;
    const rotateSets = (map: ReturnType<typeof fakeMap>) =>
        map.layouts.filter(l => l.layer === TURNED_SYMBOL_LAYER_ID && l.name === 'text-rotate').length;

    it('sets the layout again as the map tilts, and as a tilted map turns', () => {
        const map = fakeMap();
        const renderer = new NativeLayerRenderer(map as never);
        renderer.add(phaseLine());
        renderer.flush();
        const before = rotateSets(map);
        map.camera.pitch = 45;
        map.fire('pitch');
        expect(rotateSets(map)).toBe(before + 1);
        map.camera.bearing = 10;
        map.fire('rotate');
        expect(rotateSets(map)).toBe(before + 2);
        // Less than the half-degree step: nothing to lay out again.
        map.camera.bearing = 10.1;
        map.fire('rotate');
        expect(rotateSets(map)).toBe(before + 2);
        renderer.destroy();
    });

    const turned = (map: ReturnType<typeof fakeMap>) =>
        ((map.sources.get('tg-symbols')?.data as {features: Array<{properties: Record<string, unknown>}>}).features ?? []).filter(
            f => f.properties.turned,
        );

    it('stamps each turned label with what perspective adds where it stands, on a tilted map only', () => {
        const map = fakeMap();
        const renderer = new NativeLayerRenderer(map as never);
        renderer.add(phaseLine());
        renderer.flush();
        expect(turned(map).length).toBeGreaterThan(0);
        for (const label of turned(map)) expect(label.properties.perspective).toBeUndefined();
        // Labels are uploaded again when the camera settles.
        map.camera.pitch = 60;
        map.fire('moveend');
        renderer.flush();
        for (const label of turned(map)) {
            expect(Number.isFinite(label.properties.perspective)).toBe(true);
            expect(label.properties.perspective).not.toBe(0);
            expect(Number.isFinite(label.properties.lean)).toBe(true);
        }
        renderer.destroy();
    });

    it("gives every letter of a run along a curve the run's one lean, so it flips as one", () => {
        const map = fakeMap();
        // Perspective-like: the farther north, the nearer the middle, so leans differ by place.
        map.project = ([lon, lat]: [number, number]) => ({x: 400 + (lon * 1000) / (1 + lat), y: 300 - lat * 500});
        map.camera.pitch = 60;
        const renderer = new NativeLayerRenderer(map as never);
        const letter = (id: string, lon: number, lat: number, rotate: number, side: string, run = 85) => ({
            type: 'Feature' as const,
            geometry: {type: 'Point' as const, coordinates: [lon, lat]},
            properties: {tgId: id, turned: true, glyph: true, rotate, run, side} as Record<string, unknown>,
        });
        const plain = {
            type: 'Feature' as const,
            geometry: {type: 'Point' as const, coordinates: [0.5, 0.4]},
            properties: {tgId: 'c', turned: true, rotate: 80} as Record<string, unknown>,
        };
        const symbols = [
            ...[0, 0.1, 0.2, 0.3].flatMap(lat => [letter('a', -0.4, lat, 85, 'read'), letter('a', -0.4, lat + 0.05, -95, 'reversed')]),
            ...[0, 0.1, 0.2].flatMap(lat => [letter('b', 0.4, lat, 85, 'read'), letter('b', 0.4, lat + 0.05, -95, 'reversed')]),
            plain,
        ];
        (renderer as unknown as {stampPerspective(features: unknown[]): void}).stampPerspective(symbols);
        const leans = (id: string) => new Set(symbols.filter(f => f.properties.tgId === id).map(f => f.properties.lean));
        expect(leans('a').size).toBe(1);
        expect(leans('b').size).toBe(1);
        const [a] = leans('a');
        const [b] = leans('b');
        expect(a).not.toBeCloseTo(b as number, 3);
        expect(Number.isFinite(plain.properties.lean)).toBe(true);
        renderer.destroy();
    });

    it("leaves a flat map's layout alone as it turns, until a label flips", () => {
        const map = fakeMap();
        const renderer = new NativeLayerRenderer(map as never);
        renderer.add(phaseLine());
        renderer.flush();
        const before = rotateSets(map);
        map.camera.bearing = 10;
        map.fire('rotate');
        map.camera.pitch = 0.2;
        map.fire('pitch');
        expect(rotateSets(map)).toBe(before);
        renderer.destroy();
    });
});
