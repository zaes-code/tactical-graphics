// @vitest-environment node
/**
 * # A hostile supporting attack keeps its ENY when its label is too small to read
 *
 * `ENY` is set behind the name on the supporting attack. Once the two would be under 6 px,
 * the name goes and `ENY` takes the anchor at 6 px; once the arrow is under twice `ENY`,
 * neither is drawn. @see legibleDesignation
 */
import type {Paint, PaintContext, PaintFeature} from '../core/paint';
import {TacticalGraphicHostility, TacticalGraphicName} from '../core/type';
import {TacticalGraphicsConfig, setTacticalGraphicsConfig} from '../core/config';
import {directionArrowPaint} from './linePaints';

const context: PaintContext = {
    resolution: 1,
    measureText: (text, font) => text.length * parseFloat(font.match(/(\d*\.?\d+)px/)?.[1] ?? '16') * 0.6,
};

/** An arrow `length` px long, pointing east, whose stamped extent, `boundsPx`, caps its labels. */
const arrow = (length: number, boundsPx: number): Paint[] =>
    directionArrowPaint(TacticalGraphicName.DirectionOfSupportingAttack)(
        {
            geometry: {
                type: 'MultiLineString',
                coordinates: [
                    [[0, 0], [length, 0]],
                    [[length - 5, 3], [length, 0], [length - 5, -3]],
                ],
            },
            properties: {
                name: TacticalGraphicName.DirectionOfSupportingAttack,
                designation: 'BLUE',
                hostility: TacticalGraphicHostility.hostileFaker,
            },
            bounds: {minX: 0, minY: 0, maxX: boundsPx, maxY: 0},
        } as unknown as PaintFeature,
        context,
    );

const texts = (paints: Paint[]) => paints.filter(p => p.text?.text).map(p => p.text!);

// These pin the ENY marks, so they say so rather than lean on the default. @see TacticalGraphicsConfigOptions.enemyLabels
beforeEach(() => setTacticalGraphicsConfig(new TacticalGraphicsConfig({enemyLabels: true})));

describe('directionArrowPaint', () => {
    it('sets BLUE and ENY apart while legible', () => {
        expect(texts(arrow(400, 400)).map(t => t.text)).toEqual(['BLUE', 'ENY']);
    });

    it('draws ENY alone at 6 px once the label would be under it', () => {
        const [only, ...rest] = texts(arrow(100, 10));
        expect(rest).toEqual([]);
        expect(only.text).toBe('ENY');
        expect(16 * only.scale!).toBeCloseTo(6, 9);
    });

    it('draws no label on an arrow under twice ENY', () => {
        expect(texts(arrow(20, 10))).toEqual([]);
    });
});

/**
 * APP-06 140601, 140602, 140603 and 140605 all box N behind T on the shaft, and every Enemy
 * example reads `ENY MAIN`, set in a break of the line.
 */
describe('the four direction-of-attack arrows', () => {
    const DIRECTION_ARROWS = [
        TacticalGraphicName.DirectionOfMainAttack,
        TacticalGraphicName.DirectionOfSupportingAttack,
        TacticalGraphicName.DirectionOfMainAttackFeint,
        TacticalGraphicName.AviationDirectionOfAttack,
    ];
    const paintArrow = (name: TacticalGraphicName, hostility: TacticalGraphicHostility): Paint[] =>
        directionArrowPaint(name)(
            {
                geometry: {
                    type: 'MultiLineString',
                    coordinates: [
                        [[0, 0], [400, 0]],
                        [[390, 6], [400, 0], [390, -6]],
                    ],
                },
                properties: {name, designation: 'BLUE', hostility},
            } as unknown as PaintFeature,
            context,
        );

    it.each(DIRECTION_ARROWS)('%s carries ENY behind its name when hostile', name => {
        expect(texts(paintArrow(name, TacticalGraphicHostility.hostileFaker)).map(t => t.text)).toEqual(['BLUE', 'ENY']);
        expect(texts(paintArrow(name, TacticalGraphicHostility.friend)).map(t => t.text)).toEqual(['BLUE']);
    });

    it.each(DIRECTION_ARROWS)('%s breaks its shaft where each word sits, with the shaft between', name => {
        // `A —N—T—>`: ENY and the name are two breaks, and the line shows between them.
        const paints = paintArrow(name, TacticalGraphicHostility.hostileFaker);
        const shaft = paints[0].geometry;
        expect(shaft.type).toBe('MultiLineString');
        const runs = (shaft as {coordinates: number[][][]}).coordinates;
        expect(runs).toHaveLength(3);
        const breaks = [0, 1].map(i => [runs[i][runs[i].length - 1][0], runs[i + 1][0][0]]);
        const words = paints.filter(p => p.text?.kind !== 'amplifier' && p.text);
        expect(words).toHaveLength(2);
        for (const t of words) {
            const x = (t.geometry.coordinates as number[])[0];
            expect(breaks.some(([from, to]) => x > from && x <= to)).toBe(true);
        }
    });

    it.each(DIRECTION_ARROWS)('%s cuts one break when ENY is off', name => {
        setTacticalGraphicsConfig(new TacticalGraphicsConfig({enemyLabels: false}));
        const runs = (paintArrow(name, TacticalGraphicHostility.hostileFaker)[0].geometry as {coordinates: number[][][]}).coordinates;
        expect(runs).toHaveLength(2);
    });
});

describe('direction of attack labels stay on a bent route', () => {
    // A long leg up the page and a last leg too short for "ENY  BLUE": the words left the line
    // where it turned. Every glyph must stand on the route.
    const route: [number, number][] = [[0, -400], [0, 0], [60, 0]];
    const paints = directionArrowPaint(TacticalGraphicName.DirectionOfMainAttack)(
        {
            geometry: {type: 'MultiLineString', coordinates: [route, [[50, 6], [60, 0], [50, -6]]]},
            properties: {name: TacticalGraphicName.DirectionOfMainAttack, designation: 'BLUE', hostility: TacticalGraphicHostility.hostileFaker},
        } as unknown as PaintFeature,
        context,
    );
    const offRoute = ([x, y]: number[]) =>
        Math.min(...route.slice(1).map((b, i) => {
            const a = route[i];
            const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
            const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy)));
            return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy);
        }));

    it('sets ENY and the name on the line, glyph by glyph', () => {
        const words = paints.filter(p => p.text && p.text.kind !== 'amplifier' && p.text.fill !== 'rgba(0,0,0,0)');
        expect(words.map(p => p.text!.text).join('')).toBe('BLUEENY');
        for (const p of words) expect(offRoute(p.geometry.coordinates as number[])).toBeLessThan(1);
    });
});

describe('direction of attack dates follow a bend under a short last leg', () => {
    // The last leg is shorter than the dates, so they must bend round onto the leg before it
    // and stay the same distance from the route.
    it('stands the dates on the leg they fall on, one offset from the route', () => {
        const route: [number, number][] = [[0, 300], [400, 0], [440, 0]];
        const paints = directionArrowPaint(TacticalGraphicName.DirectionOfMainAttack)(
            {
                geometry: {type: 'MultiLineString', coordinates: [route, [[380, 60], [440, 0], [380, -60]]]},
                properties: {name: TacticalGraphicName.DirectionOfMainAttack, designation: 'ALPHA', startDate: '011200ZOCT26', endDate: '021800ZOCT26'},
            } as unknown as PaintFeature,
            context,
        );
        const dates = paints.filter(p => p.text?.kind === 'amplifier' && p.text.fill !== 'rgba(0,0,0,0)');
        // W - over W1 (R-009): two lines, each fitting on the long leg, so each is one label
        // turned to that leg, not to the last.
        expect(dates.map(p => p.text!.text)).toEqual(['011200ZOCT26 -', '021800ZOCT26']);
        for (const date of dates) expect(date.text!.rotation).toBeCloseTo(-Math.atan2(-300, 400), 6);
        const off = ([x, y]: number[]) => Math.min(...route.slice(1).map((b, i) => {
            const a = route[i];
            const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
            const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy)));
            return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy);
        }));
        const [first, second] = dates.map(p => off(p.geometry.coordinates as number[]));
        expect(first).toBeGreaterThan(15);
        expect(first).toBeLessThan(40);
        // The second line one line further below the route.
        expect(second - first).toBeGreaterThan(10);
        expect(second - first).toBeLessThan(30);
    });
});
