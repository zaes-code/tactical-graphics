// @vitest-environment node
/**
 * # Solid arrowheads drawn as filled rings
 *
 * APP-06 340700 (counterattack by fire) ends its small arrow in a dashed shaft and a small
 * solid head, and 342900 (advance to contact) ends both lightning bolts in solid heads. A
 * `MultiLineString` cannot say "fill this", so the generator closes the ring, `FILLED_PARTS`
 * names it, and `strokeParts` paints it as a filled polygon, on both renderers, since both
 * paint from the same paint functions. @see FILLED_PARTS
 */
import type {Position} from 'geojson';
import {getPaintFunction} from './registry';
import {PLANNED_DASH_PX, strokeParts} from './dashFit';
import type {Paint, PaintContext, PaintFeature, ProjectedGeometry} from '../core/paint';
import {FILLED_PARTS} from '../core/filledParts';
import {DASHED_PARTS} from '../core/dashedParts';
import {renderTacticalGraphic} from '../core/render';
import {axisWithWidthPoint} from '../core/axisWidth';
import {TacticalGraphicName} from '../core/type';
import {resetTacticalGraphicsConfig} from '../core/config';

const N = TacticalGraphicName;
const measureText = (text: string) => text.length * 8;
const CONTEXT: PaintContext = {resolution: 20, measureText};
const WIDTH = 1400;

beforeEach(() => resetTacticalGraphicsConfig());

function rendered(name: TacticalGraphicName) {
    const coordinates = axisWithWidthPoint(name, [[-0.42, 51.55], [-0.2, 51.55]], WIDTH);
    return renderTacticalGraphic({
        type: 'Feature',
        geometry: {type: 'LineString', coordinates},
        properties: {tacticalGraphic: {name, radius: WIDTH}},
    } as never);
}

const partsOf = (name: TacticalGraphicName) => (rendered(name).graphic.geometry as {coordinates: Position[][]}).coordinates;

/** The graphic's paints, with its geometry handed over as it comes (a paint only needs the shape). */
function paintsOf(name: TacticalGraphicName): Paint[] {
    const graphic = rendered(name).graphic;
    const feature = {
        geometry: graphic.geometry as unknown as ProjectedGeometry,
        properties: {name, radius: WIDTH},
    } as unknown as PaintFeature;
    return getPaintFunction(name)!.graphic!(feature, CONTEXT);
}

const isClosed = (ring: Position[]) => ring.length >= 4 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1];

describe('FILLED_PARTS', () => {
    it('names the two graphics whose plates draw solid heads, and each index is a closed ring', () => {
        expect(Object.keys(FILLED_PARTS).sort()).toEqual([N.AdvanceToContact, N.CounterattackByFire].sort());
        for (const name of Object.keys(FILLED_PARTS) as TacticalGraphicName[]) {
            const parts = partsOf(name);
            for (const index of FILLED_PARTS[name]!) {
                expect(index).toBeLessThan(parts.length);
                expect(isClosed(parts[index])).toBe(true);
                // A triangle: three corners and the closing repeat.
                expect(parts[index]).toHaveLength(4);
            }
            expect(rendered(name).graphic.properties?.filledParts).toEqual(FILLED_PARTS[name]);
        }
    });

    it('is not stamped on a graphic with no filled parts', () => {
        expect(rendered(N.Counterattack).graphic.properties?.filledParts).toBeUndefined();
    });
});

describe('counterattack by fire (340700)', () => {
    it('dashes the little shaft along with the outline and the bar', () => {
        expect(DASHED_PARTS[N.CounterattackByFire]).toEqual([0, 1, 2]);
        const shaft = partsOf(N.CounterattackByFire)[2];
        const dashed = paintsOf(N.CounterattackByFire).filter(p => p.stroke?.dashPx?.length);
        expect(dashed).toHaveLength(1);
        expect(dashed[0].stroke!.dashPx).toEqual(PLANNED_DASH_PX);
        expect((dashed[0].geometry as {coordinates: Position[][]}).coordinates).toContainEqual(shaft);
    });

    it('ends it in a small solid head: one filled triangle, and no solid line left', () => {
        const head = partsOf(N.CounterattackByFire)[3];
        const paints = paintsOf(N.CounterattackByFire);
        const filled = paints.filter(p => p.fill);
        expect(filled).toHaveLength(1);
        expect(filled[0].geometry).toEqual({type: 'Polygon', coordinates: [head]});
        expect(filled[0].fill!.color).toBe(filled[0].stroke!.color);
        expect(filled[0].stroke!.dashPx).toBeUndefined();
        // The head is the only solid part; every line mark is dashed.
        expect(paints.filter(p => !p.fill && !p.stroke?.dashPx?.length)).toEqual([]);
    });

    it('lands the head on point 1, the tip of the shaft', () => {
        const [, shaftEnd] = partsOf(N.CounterattackByFire)[2];
        expect(partsOf(N.CounterattackByFire)[3][1]).toEqual(shaftEnd);
    });
});

describe('advance to contact (342900)', () => {
    it('fills both bolt heads and draws everything else solid', () => {
        const parts = partsOf(N.AdvanceToContact);
        const paints = paintsOf(N.AdvanceToContact);
        const filled = paints.filter(p => p.fill);
        expect(filled.map(p => p.geometry)).toEqual([
            {type: 'Polygon', coordinates: [parts[4]]},
            {type: 'Polygon', coordinates: [parts[6]]},
        ]);
        expect(paints.some(p => p.stroke?.dashPx?.length)).toBe(false);
        // Each head sits on the end of its bolt.
        expect(parts[4][1]).toEqual(parts[3][parts[3].length - 1]);
        expect(parts[6][1]).toEqual(parts[5][parts[5].length - 1]);
    });
});

describe('strokeParts with filled parts', () => {
    const stroke = {color: '#123456', widthPx: 2};
    const open: [number, number][] = [[0, 0], [1, 1], [2, 0]];

    it('closes an open ring before filling it', () => {
        const parts: [number, number][][] = [[[0, 0], [5, 0]], [[0, 0], [5, 0]], [[0, 0], [5, 0]], [[0, 0], [5, 0]], open];
        const out = strokeParts(N.AdvanceToContact, parts, stroke);
        const filled = out.filter(p => p.fill);
        expect(filled).toHaveLength(1);
        expect(filled[0].geometry).toEqual({type: 'Polygon', coordinates: [[...open, open[0]]]});
        expect(filled[0].fill).toEqual({color: '#123456'});
    });

    it('counts filled parts from firstIndex, as it does dashed ones', () => {
        const out = strokeParts(N.CounterattackByFire, [open], stroke, 3);
        expect(out).toHaveLength(1);
        expect(out[0].fill).toBeDefined();
    });
});
