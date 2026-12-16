/**
 * # Drawing an arrow from its tail
 *
 * `drawArrowheadLast` changes which end the user clicks first and nothing else. So the claim is an
 * equality: the same points clicked from the other end store the same base, on both engines, and
 * the clicks of a graphic the option does not cover are read as they always were.
 */
import {Map, View} from 'ol';
import {Draw} from 'ol/interaction';
import {fromLonLat} from 'ol/proj';
import type {LineString, Position} from 'geojson';
import {
    baseVertexCount,
    configureTacticalGraphics,
    drawClickCount,
    drawsArrowheadLast,
    exploitationAnchors,
    exploitationTailPoint,
    listTacticalGraphicNames,
    resetTacticalGraphicsConfig,
    TacticalGraphicName,
    TacticalGraphicsConfig,
    TIP_FIRST_GRAPHICS,
} from '@zaes/tactical-graphics';
import {createTacticalGraphics} from './openlayers/createTacticalGraphics';
import {MapLibreInteractions} from './maplibre/interaction/MapLibreInteractions';
import {NativeLayerRenderer} from './maplibre/native/NativeLayerRenderer';

beforeAll(() => {
    if (!('ResizeObserver' in window)) {
        (window as unknown as {ResizeObserver: unknown}).ResizeObserver = class {
            observe() {}
            unobserve() {}
            disconnect() {}
        };
    }
});
afterEach(() => resetTacticalGraphicsConfig());

/** Arrowhead, bend, rear: far enough apart that no pixel floor moves one. */
const TIP_FIRST_CLICKS: Position[] = [[9.2, 46.4], [8.6, 46.3], [8, 45.8]];
const VEES: string[] = [
    TacticalGraphicName.FieldsOfFire, TacticalGraphicName.FinalProtectiveFireLeft, TacticalGraphicName.FinalProtectiveFireRight,
    TacticalGraphicName.PrincipalDirectionOfFire, TacticalGraphicName.SecondaryDirectionOfFire, TacticalGraphicName.SearchArea,
];
/** Points 1 and 2 are one arrow's head and rear, and what follows them keeps its place. */
const SWAPPED: string[] = [
    TacticalGraphicName.Exploitation, TacticalGraphicName.Turn, TacticalGraphicName.TacticalTurn, TacticalGraphicName.ReliefInPlace,
    TacticalGraphicName.Cover, TacticalGraphicName.Guard, TacticalGraphicName.Screen,
];
const ARROWS = [
    ...TIP_FIRST_GRAPHICS.filter(name => !VEES.includes(name)), ...SWAPPED,
    TacticalGraphicName.AttackByFire, TacticalGraphicName.Ambush, TacticalGraphicName.Demonstration, TacticalGraphicName.Bypass,
    TacticalGraphicName.ObstacleBypassEasy, TacticalGraphicName.ObstacleBypassDifficult, TacticalGraphicName.ObstacleBypassImpossible,
] as TacticalGraphicName[];
const clicksFor = (name: string): Position[] => {
    const count = drawClickCount(name as TacticalGraphicName) ?? baseVertexCount(name as TacticalGraphicName);
    if (count === 2) return [TIP_FIRST_CLICKS[0], TIP_FIRST_CLICKS[2]];
    return count === 4 ? [...TIP_FIRST_CLICKS, [7.6, 46.2]] : TIP_FIRST_CLICKS;
};

/** The same points as a user starting from the tail clicks them: @see SWAPPED */
const fromTheTail = (name: string): Position[] => {
    const [tip, end, ...rest] = clicksFor(name);
    if (name === TacticalGraphicName.Exploitation) {
        // The size is measured from the click before it: the rear by default, the arrowhead here.
        const {arm} = exploitationAnchors([tip, end, rest[0]], 0)!;
        return [end, tip, exploitationTailPoint(end, tip, arm)];
    }
    return SWAPPED.includes(name) ? [end, tip, ...rest] : [...clicksFor(name)].reverse();
};

/** Draws through OpenLayers' own `Draw`, a click at a time, and returns the saved base. */
function drawOnOpenLayers(name: TacticalGraphicName, clicks: Position[]): Position[] {
    const target = document.createElement('div');
    Object.defineProperty(target, 'clientWidth', {value: 800});
    Object.defineProperty(target, 'clientHeight', {value: 600});
    document.body.appendChild(target);
    const map = new Map({target, view: new View({center: fromLonLat([8.6, 46.1]), zoom: 9})});
    const engine = createTacticalGraphics(map);
    engine.startDrawing(name);
    const draw = map.getInteractions().getArray().find((i): i is Draw => i instanceof Draw)!;
    // The steps a pointer takes through it: the first click, then a move and a click for each point.
    const steps = draw as unknown as Record<'startDrawing_' | 'modifyDrawing_' | 'addToDrawing_', (at: number[]) => void>;
    steps.startDrawing_(fromLonLat(clicks[0]));
    clicks.slice(1).forEach(click => {
        steps.modifyDrawing_(fromLonLat(click));
        steps.addToDrawing_(fromLonLat(click));
    });
    // A fixed-length draw ends itself on the last click.
    if (!engine.snapshot().features.length) draw.finishDrawing();
    const [saved] = engine.snapshot().features;
    map.setTarget(undefined);
    target.remove();
    return (saved.geometry as LineString).coordinates;
}

function anyMap(): never {
    const canvas = document.createElement('canvas');
    const noop = () => undefined;
    const known: Record<string, unknown> = {
        getCanvas: () => canvas,
        getCanvasContainer: () => canvas,
        getZoom: () => 8,
        getBearing: () => 0,
        getStyle: () => ({layers: []}),
        getLayer: noop,
        getSource: noop,
        queryRenderedFeatures: () => [],
        hasImage: () => true,
        dragPan: {enable: noop, disable: noop, isEnabled: () => true},
        doubleClickZoom: {enable: noop, disable: noop, isEnabled: () => true},
    };
    return new Proxy(known, {get: (target, key: string) => (key in target ? target[key] : noop)}) as never;
}

type Reach = {graphicFrom(n: TacticalGraphicName, v: Position[]): {base: {geometry: LineString}}};

function drawOnMapLibre(name: TacticalGraphicName, clicks: Position[], whileDrawing?: () => void): Position[] {
    const map = anyMap();
    const interactions = new MapLibreInteractions(map, new NativeLayerRenderer(map));
    interactions.startDraw(name);
    whileDrawing?.();
    // What the preview and the last click both build through.
    return (interactions as unknown as Reach).graphicFrom(name, clicks).base.geometry.coordinates;
}

function expectSamePoints(actual: Position[], expected: Position[]): void {
    expect(actual).toHaveLength(expected.length);
    actual.forEach((point, i) => {
        expect(point[0]).toBeCloseTo(expected[i][0], 7);
        expect(point[1]).toBeCloseTo(expected[i][1], 7);
    });
}

describe.each([['OpenLayers', drawOnOpenLayers], ['MapLibre', drawOnMapLibre]] as const)('%s', (_, draw) => {
    it.each(ARROWS)('stores %s the same whichever end it was drawn from', name => {
        const standard = draw(name, clicksFor(name));
        configureTacticalGraphics({drawArrowheadLast: true});
        expectSamePoints(draw(name, fromTheTail(name)), standard);
    });

    it.each([...VEES, TacticalGraphicName.PhaseLine, TacticalGraphicName.FerryCrossing, TacticalGraphicName.Pursuit, TacticalGraphicName.Infiltration] as TacticalGraphicName[])(
        'reads the clicks of %s as it always did', name => {
            const before = draw(name, clicksFor(name));
            configureTacticalGraphics({drawArrowheadLast: true});
            expectSamePoints(draw(name, clicksFor(name)), before);
        });
});

it('starts exploit\'s angled lines from the click just made, whichever end that is', () => {
    const name = TacticalGraphicName.Exploitation;
    const [tip, end] = TIP_FIRST_CLICKS;
    const nudge = ([x, y]: Position): Position => [x + 0.02, y];
    const armOf = (points: Position[]) => exploitationAnchors(points, 0)!.arm;
    const standard = armOf(drawOnMapLibre(name, [tip, end, nudge(end)]));
    configureTacticalGraphics({drawArrowheadLast: true});
    const fromTail = armOf(drawOnMapLibre(name, [end, tip, nudge(tip)]));
    expect(fromTail / standard).toBeCloseTo(1, 1);
});

it('keeps the order a draw started with when the setting changes part-way', () => {
    const name = TacticalGraphicName.MainAxisOfAdvance;
    const standard = drawOnMapLibre(name, TIP_FIRST_CLICKS);
    expectSamePoints(drawOnMapLibre(name, TIP_FIRST_CLICKS, () => configureTacticalGraphics({drawArrowheadLast: true})), standard);
});

it('covers the 43 graphics whose point 1 is an arrowhead with a tail, and no other', () => {
    configureTacticalGraphics({drawArrowheadLast: true});
    expect(listTacticalGraphicNames().filter(drawsArrowheadLast).sort()).toEqual([...ARROWS].sort());
    expect(ARROWS).toHaveLength(43);
});

it('is off by default, and a config can turn it back off', () => {
    expect(drawsArrowheadLast(TacticalGraphicName.Fix)).toBe(false);
    const on = new TacticalGraphicsConfig({drawArrowheadLast: true});
    expect(on.with({lineWidth: 3}).drawArrowheadLast).toBe(true);
    expect(on.with({drawArrowheadLast: false}).drawArrowheadLast).toBe(false);
    configureTacticalGraphics({drawArrowheadLast: true});
    expect(drawsArrowheadLast(TacticalGraphicName.Fix)).toBe(true);
    VEES.forEach(name => expect(drawsArrowheadLast(name)).toBe(false));
});
