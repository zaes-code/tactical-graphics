// @vitest-environment node
import {buildPaintedGraphic, configureTacticalGraphics, paintGraphic, resetTacticalGraphicsConfig, TacticalGraphicName} from '../index';
import type {Paint, PaintContext, ProjectedPosition} from '../core/paint';
import {joinedRails} from './corridorPaints';

const context: PaintContext = {resolution: 50, measureText: (t: string) => t.length * 9};
const BENT = {type: 'LineString', coordinates: [[-116.6, 35.2], [-116.4, 35.2], [-116.3, 35.35]]};

function paints(): Paint[] {
    const corridor = buildPaintedGraphic(TacticalGraphicName.AirCorridor, BENT as never, {designation: 'BLUE', minAltitude: '500', width: 2500} as never, 50)!;
    return paintGraphic(corridor, context);
}

afterEach(() => resetTacticalGraphicsConfig());

describe('air corridor layout (2525E p498)', () => {
    it('sets the amplifier block above the first leg, between PT 1 and PT 2', () => {
        const all = paints();
        const block = all.find(p => p.text?.text.startsWith('NAME:'))!;
        const [x, y] = block.geometry.coordinates as ProjectedPosition;
        const turning = all.filter(p => p.text?.text.startsWith('ACP')).map(p => p.geometry.coordinates as ProjectedPosition);
        const [pt1, pt2] = turning;
        expect(x).toBeGreaterThan(pt1[0]);
        expect(x).toBeLessThan(pt2[0]);
        expect(y).toBeGreaterThan(pt1[1]);
        expect(block.text!.baseline).toBe('bottom');
    });

    it('stacks ACP over its number inside each circle', () => {
        expect(paints().filter(p => p.text?.text.startsWith('ACP')).map(p => p.text!.text)).toEqual(['ACP\n1', 'ACP\n2', 'ACP\n3']);
    });

    it('drops the circles and their labels when corridorControlPoints is off, and joins the rails', () => {
        configureTacticalGraphics({corridorControlPoints: false});
        const all = paints();
        expect(all.some(p => p.text?.text.startsWith('ACP'))).toBe(false);
        expect(all.some(p => p.stroke && p.geometry.type === 'Polygon')).toBe(false);
        const rails = all.find(p => p.stroke && p.geometry.type === 'MultiLineString')!.geometry.coordinates as ProjectedPosition[][];
        expect(rails).toHaveLength(2);
        expect(rails.every(rail => rail.length === 3)).toBe(true);
    });
});

describe('joinedRails', () => {
    it('meets two legs of a right-angle bend at the corner', () => {
        // Legs east then north, half-width 1: top rail y=1 then x=-1... as the generator emits them.
        const joined = joinedRails([
            [[0, 1], [10, 1]],
            [[0, -1], [10, -1]],
            [[9, 0], [9, 10]],
            [[11, 0], [11, 10]],
        ]);
        expect(joined[0][1][0]).toBeCloseTo(9);
        expect(joined[0][1][1]).toBeCloseTo(1);
        expect(joined[1][1][0]).toBeCloseTo(11);
        expect(joined[1][1][1]).toBeCloseTo(-1);
    });
});
