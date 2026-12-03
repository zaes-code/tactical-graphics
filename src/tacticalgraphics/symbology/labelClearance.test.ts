// @vitest-environment node
/**
 * The pass every engine runs to keep labels clear of each other. @see paintWithClearance
 */

import {TacticalGraphicName} from '../core/type';
import {configureTacticalGraphics, resetTacticalGraphicsConfig} from '../core/config';
import {buildPaintedGraphic, paintGraphic, type PaintedGraphic} from '../core/paintedGraphic';
import {paintGeometryPositions, type Paint, type PaintContext, type ProjectedBounds, type ProjectedPosition} from '../core/paint';
import {addGraphicLines, emptyLabelSpace, paintWithClearance, takeLabels, textBounds, withClearance} from './labelClearance';

// Label moving is off by default; these pin what it does when a host turns it on.
beforeEach(() => {
    resetTacticalGraphicsConfig();
    configureTacticalGraphics({autoPlaceLabels: true});
});

const ring = [
    [0, 0],
    [0.4, 0],
    [0.4, 0.4],
    [0, 0.4],
    [0, 0],
];
const objective = (designation: string) =>
    buildPaintedGraphic(TacticalGraphicName.ObjectiveArea, {type: 'Polygon', coordinates: [ring]}, {designation}, 20)!;

function viewAround(graphic: PaintedGraphic): ProjectedBounds {
    const xs = (graphic.graphic.geometry as {coordinates: ProjectedPosition[][]}).coordinates[0].map(([x]) => x);
    const ys = (graphic.graphic.geometry as {coordinates: ProjectedPosition[][]}).coordinates[0].map(([, y]) => y);
    return {minX: Math.min(...xs) - 5_000, minY: Math.min(...ys) - 5_000, maxX: Math.max(...xs) + 5_000, maxY: Math.max(...ys) + 5_000};
}

const context = (view?: ProjectedBounds): PaintContext => ({resolution: 20, measureText: text => text.length * 9, ...(view ? {view} : {})});
const boxesOf = (paints: Paint[], ctx: PaintContext) => paints.map(p => textBounds(p, ctx)).filter((b): b is ProjectedBounds => !!b);
const overlap = (a: ProjectedBounds, b: ProjectedBounds) => a.minX < b.maxX && b.minX < a.maxX && a.minY < b.maxY && b.minY < a.maxY;

describe('paintWithClearance', () => {
    it('moves the second of two labels that would land on each other', () => {
        const [a, b] = [objective('ALPHA'), objective('BRAVO')];
        const ctx = context(viewAround(a));
        const items = [a, b].map(g => ({id: g.id, feature: g.graphic, item: g}));

        // Painted alone, the two names sit on the same spot.
        const alone = [a, b].map(g => boxesOf(paintGraphic(g, ctx), ctx)[0]);
        expect(overlap(alone[0], alone[1])).toBe(true);

        const [first, second] = paintWithClearance(items, ctx, paintGraphic).map(paints => boxesOf(paints, ctx)[0]);
        expect(first).toEqual(alone[0]);
        expect(overlap(first, second)).toBe(false);
    });

    it('moves nothing without a view, as before', () => {
        const [a, b] = [objective('ALPHA'), objective('BRAVO')];
        const ctx = context();
        const items = [a, b].map(g => ({id: g.id, feature: g.graphic, item: g}));
        expect(paintWithClearance(items, ctx, paintGraphic)).toEqual([paintGraphic(a, ctx), paintGraphic(b, ctx)]);
    });

    it('hands each graphic every line but its own', () => {
        const [a, b] = [objective('ALPHA'), objective('BRAVO')];
        const space = emptyLabelSpace();
        addGraphicLines(space, a.id, a.graphic);
        addGraphicLines(space, b.id, b.graphic);
        expect(space.lines.map(l => l.id)).toEqual([a.id, b.id]);
        expect(withClearance(context(), space, a.id).avoidLines).toEqual([space.lines[1].path]);
    });

    it('leaves out line work far from the view', () => {
        const a = objective('ALPHA');
        const view = viewAround(a);
        const far = {minX: view.minX + 10_000_000, minY: view.minY, maxX: view.maxX + 10_000_000, maxY: view.maxY};
        const space = emptyLabelSpace();
        addGraphicLines(space, a.id, a.graphic, far);
        expect(space.lines).toEqual([]);
    });
});

describe('paintWithClearance at scale', () => {
    // A crowded grid of areas and lines, close enough that many labels have to move.
    const crowd = (count: number): PaintedGraphic[] => {
        const side = Math.ceil(Math.sqrt(count));
        return Array.from({length: count}, (_, i) => {
            const [x, y] = [(i % side) * 0.05, Math.floor(i / side) * 0.05];
            if (i % 3 === 2) {
                const line = [
                    [x, y],
                    [x + 0.12, y + 0.03],
                    [x + 0.2, y - 0.02],
                ];
                return buildPaintedGraphic(TacticalGraphicName.PhaseLine, {type: 'LineString', coordinates: line}, {designation: `PL${i}`}, 20)!;
            }
            const square = ring.map(([px, py]) => [x + px / 4, y + py / 4]);
            return buildPaintedGraphic(TacticalGraphicName.ObjectiveArea, {type: 'Polygon', coordinates: [square]}, {designation: `OBJ${i}`}, 20)!;
        });
    };
    const itemsOf = (graphics: PaintedGraphic[]) => graphics.map(g => ({id: g.id, feature: g.graphic, item: g}));
    const viewOf = (graphics: PaintedGraphic[]): ProjectedBounds => {
        const xs: number[] = [];
        const ys: number[] = [];
        for (const g of graphics) {
            for (const [x, y] of paintGeometryPositions(g.graphic.geometry as never)) {
                xs.push(x);
                ys.push(y);
            }
        }
        return {minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys)};
    };

    // The pass as it was before the index: every graphic handed copies of every box and line.
    function plainPass(items: ReturnType<typeof itemsOf>, ctx: PaintContext): Paint[][] {
        const space = emptyLabelSpace();
        for (const {id, feature} of items) addGraphicLines(space, id, feature, ctx.view);
        return items.map(({id, item}) => {
            const own = {...ctx, avoid: space.boxes.slice(), avoidLines: space.lines.filter(line => line.id !== id).map(line => line.path)};
            const paints = paintGraphic(item, own);
            takeLabels(space, paints, own);
            return paints;
        });
    }

    it('places every label exactly where copying the arrays did, in several views', () => {
        const graphics = crowd(90);
        const items = itemsOf(graphics);
        const all = viewOf(graphics);
        const [w, h] = [all.maxX - all.minX, all.maxY - all.minY];
        const views: Array<[ProjectedBounds, number]> = [
            [all, w / 1200],
            [{minX: all.minX, minY: all.minY, maxX: all.minX + w / 3, maxY: all.minY + h / 3}, w / 3600],
            [{minX: all.minX + w * 0.4, minY: all.minY + h * 0.4, maxX: all.minX + w * 0.6, maxY: all.minY + h * 0.6}, w / 8000],
        ];
        let moved = 0;
        for (const [view, resolution] of views) {
            const ctx: PaintContext = {resolution, measureText: text => text.length * 9, view};
            const indexed = paintWithClearance(items, ctx, paintGraphic);
            expect(indexed).toEqual(plainPass(items, ctx));
            moved += indexed.filter((paints, i) => JSON.stringify(paints) !== JSON.stringify(paintGraphic(graphics[i], ctx))).length;
        }
        // The comparison means something only if the pass moved labels.
        expect(moved).toBeGreaterThan(10);
    });

    it('asks each label about what is near it, not about every graphic on the map', () => {
        const graphics = crowd(600);
        const all = viewOf(graphics);
        const ctx: PaintContext = {resolution: (all.maxX - all.minX) / 1600, measureText: text => text.length * 9, view: all};
        let tests = 0;
        const counted = (graphic: PaintedGraphic, own: PaintContext) => {
            const lookup = own.clearance!;
            const count =
                <A extends unknown[]>(test: (...args: A) => boolean) =>
                (...args: A) => (tests++, test(...args));
            const clearance = {
                isEmpty: lookup.isEmpty,
                someBox: (box: ProjectedBounds, test: (b: ProjectedBounds) => boolean) => lookup.someBox(box, count(test)),
                someSegment: (box: ProjectedBounds, test: (a: ProjectedPosition, b: ProjectedPosition) => boolean) =>
                    lookup.someSegment(box, count(test)),
                someLine: (at: ProjectedPosition, test: (line: ProjectedPosition[]) => boolean) => lookup.someLine(at, count(test)),
            };
            return paintGraphic(graphic, {...own, clearance});
        };
        paintWithClearance(itemsOf(graphics), ctx, counted);
        // About 160 thousand with the index; going through every box and line takes about 16 million.
        expect(tests).toBeLessThan(1_000_000);
    });
});

describe('textBounds', () => {
    it('covers the text where it is drawn, turned with it, with a margin', () => {
        const ctx = context();
        const at: Paint = {geometry: {type: 'Point', coordinates: [1000, 2000]}, text: {text: 'PL', font: 'bold 16px sans-serif', fill: '#000'}};
        const box = textBounds(at, ctx)!;
        // 2 letters at 9 px, 16 px high, 3 px margin, 20 m a pixel.
        expect(box.maxX - box.minX).toBeCloseTo((18 + 6) * 20);
        expect(box.maxY - box.minY).toBeCloseTo((16 + 6) * 20);
        const turned = textBounds({...at, text: {...at.text!, rotation: Math.PI / 2}}, ctx)!;
        expect(turned.maxX - turned.minX).toBeCloseTo((16 + 6) * 20);
        expect(textBounds({geometry: at.geometry, stroke: {color: '#000', widthPx: 1}}, ctx)).toBeNull();
    });
});
