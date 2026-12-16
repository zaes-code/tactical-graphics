// @vitest-environment node
import type {Paint, PaintFeature, ProjectedBounds, ProjectedPosition} from '../core/paint';
import {TacticalGraphicMineType, TacticalGraphicName} from '../core/type';
import {castellatedPath, centredRun, centredRunNear, crenellatedPath, itemsNear, obstacleRing, wavePath} from './decorations';
import {crossTies} from './echelonPaints';
import {minedAreaFencedPaint} from './minePaints';
import {antiTankDitchPaint, wireObstaclePaint} from './obstaclePaints';
import {minefieldStaticPaint, minelinePaint} from './protectionLinePaints';

/** A square ring `size` meters across, closed, centered on the origin, with `perSide` vertices per side. */
function squareRing(size: number, perSide = 50): ProjectedPosition[] {
    const h = size / 2;
    const corners: ProjectedPosition[] = [[-h, -h], [h, -h], [h, h], [-h, h], [-h, -h]];
    const ring: ProjectedPosition[] = [];
    for (let c = 0; c < 4; c++) {
        const [a, b] = [corners[c], corners[c + 1]];
        for (let i = 0; i < perSide; i++) {
            const t = i / perSide;
            ring.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
        }
    }
    ring.push(ring[0]);
    return ring;
}

const inside = (p: ProjectedPosition, b: ProjectedBounds) => p[0] >= b.minX && p[0] <= b.maxX && p[1] >= b.minY && p[1] <= b.maxY;

describe('decorations on a long path at street zoom', () => {
    it('lays two hundred thousand teeth without overflowing the stack', () => {
        // A 150 km obstacle belt at 0.02 m/px threw "Maximum call stack size exceeded" from
        // `out.push(...alongRun(...))` before the appends became a loop.
        const ring = squareRing(150_000);
        expect(() => obstacleRing(ring, 0.02, true)).not.toThrow();
        const line: ProjectedPosition[] = [[0, 0], [200_000, 0]];
        expect(() => castellatedPath(line, 0.3, 0.3, 0.22, 'up')).not.toThrow();
    });
});

describe('PaintContext.decorationBounds', () => {
    const ring = squareRing(30_000);
    const resolution = 0.1;
    // A 1600 x 1000 px view on the ring's south edge, padded by itself as both engines pad it.
    const view = {minX: -80, maxX: 80, minY: -15_050, maxY: -14_950};
    const bounds: ProjectedBounds = {minX: view.minX - 160, maxX: view.maxX + 160, minY: view.minY - 100, maxY: view.maxY + 100};

    it('draws the same teeth inside the bounds as with no bounds at all', () => {
        const full = obstacleRing(ring, resolution, true).filter(p => inside(p, view));
        const clipped = obstacleRing(ring, resolution, true, bounds).filter(p => inside(p, view));
        expect(clipped).toEqual(full);
        expect(full.length).toBeGreaterThan(10);
    });

    it('keeps the vertex count to what the bounds hold, not the whole outline', () => {
        const full = obstacleRing(ring, resolution, true);
        const clipped = obstacleRing(ring, resolution, true, bounds);
        expect(full.length).toBeGreaterThan(50_000);
        expect(clipped.length).toBeLessThan(2_000);
    });

    it('keeps every vertex of the plain path where it draws no teeth', () => {
        const clipped = crenellatedPath(ring, 3, 5, 5, 1, bounds);
        for (const vertex of ring) expect(clipped).toContainEqual(vertex);
    });

    it('draws waves off the bounds as their chords, with the waves in view unchanged', () => {
        const line: ProjectedPosition[] = [[-15_000, -15_000], [15_000, -15_000]];
        const full = wavePath(line, 1.6, 0.8, 1).filter(p => inside(p, view));
        const clipped = wavePath(line, 1.6, 0.8, 1, 0, bounds);
        expect(clipped.filter(p => inside(p, view))).toEqual(full);
        expect(clipped.length).toBeLessThan(full.length * 4);
    });

    it('draws the strong point ties in view as with no bounds, and only those near it', () => {
        // The outline arrives broken into segments, as the strong point hands it over.
        const outline = [ring.slice(0, 101), ring.slice(100)];
        const tieIn = (p: {geometry?: unknown}) => inside((p.geometry as {coordinates: ProjectedPosition[]}).coordinates[0], view);
        const full = crossTies(outline, resolution, 'black');
        const clipped = crossTies(outline, resolution, 'black', bounds);
        expect(clipped.filter(tieIn)).toEqual(full.filter(tieIn));
        expect(full.filter(tieIn).length).toBeGreaterThan(5);
        expect(full.length).toBeGreaterThan(5_000);
        expect(clipped.length).toBeLessThan(full.length / 20);
    });
});

describe('marks strung along a line, kept to the bounds', () => {
    const resolution = 0.1;
    const view = {minX: -80, maxX: 80, minY: -50, maxY: 50};
    const bounds: ProjectedBounds = {minX: -240, maxX: 240, minY: -150, maxY: 150};
    // A bend in the view, and a second pass through it, so a line that comes back is marked twice.
    const line: ProjectedPosition[] = [[-20_000, -20], [10, -20], [30, 15_000], [60, 15_000], [60, -15_000]];
    const context = {resolution, measureText: (t: string) => t.length * 9};
    const name = TacticalGraphicName;

    const lineFeature = (graphic: TacticalGraphicName, mineType?: TacticalGraphicMineType) =>
        ({geometry: {type: 'LineString', coordinates: line}, properties: {name: graphic, mineType}}) as PaintFeature;
    const ring = squareRing(30_000).map(([x, y]): ProjectedPosition => [x, y + 15_000]);
    const fenced = {geometry: {type: 'Polygon', coordinates: [ring]}, properties: {name: name.MinedAreaFenced}} as PaintFeature;

    /** Every separate path a paint draws. */
    const pathsOf = (paints: Paint[]): ProjectedPosition[][] =>
        paints.flatMap(({geometry}) => {
            switch (geometry.type) {
                case 'LineString':
                    return [geometry.coordinates];
                case 'MultiLineString':
                case 'Polygon':
                    return geometry.coordinates;
                case 'Point':
                    return [[geometry.coordinates]];
                default:
                    return [];
            }
        }) as ProjectedPosition[][];
    /** The paths wholly in view: the marks, and not the line that runs on past it. */
    const inView = (paints: Paint[]) => pathsOf(paints).filter(path => path.every(p => inside(p, view)));
    const points = (paints: Paint[]) => pathsOf(paints).reduce((n, path) => n + path.length, 0);

    const cases: Array<[string, (c: object) => Paint[]]> = [
        ...[
            name.WireUnspecified,
            name.WireSingleFence,
            name.WireDoubleFence,
            name.WireDoubleApronFence,
            name.WireLowWireFence,
            name.WireHighWireFence,
            name.WireSingleConcertina,
            name.WireDoubleStrandConcertina,
            name.WireTripleStrandConcertina,
        ].map((n): [string, (c: object) => Paint[]] => [n, c => wireObstaclePaint(n)(lineFeature(n), {...context, ...c})]),
        ...[name.AntiTankDitchUnderConstruction, name.AntiTankDitchCompleted, name.AntiTankDitchReinforcedWithMines].map(
            (n): [string, (c: object) => Paint[]] => [n, c => antiTankDitchPaint(n)(lineFeature(n), {...context, ...c})],
        ),
        ...Object.values(TacticalGraphicMineType).flatMap((type): Array<[string, (c: object) => Paint[]]> => [
            [`Mineline, ${type}`, c => minelinePaint(name.Mineline)(lineFeature(name.Mineline, type), {...context, ...c})],
            [`MinefieldStaticDepiction, ${type}`, c => minefieldStaticPaint()(lineFeature(name.MinefieldStaticDepiction, type), {...context, ...c})],
        ]),
        ['MinedAreaFenced', c => minedAreaFencedPaint()(fenced, {...context, ...c})],
    ];

    it.each(cases)('%s: the same marks in view, and none far from it', (_, paint) => {
        const full = paint({});
        const clipped = paint({decorationBounds: bounds});
        expect(inView(full).length).toBeGreaterThan(5);
        expect(inView(clipped)).toEqual(inView(full));
        expect(points(clipped)).toBeLessThan(points(full) / 10);
    });

    it('lays a run out as it does with no bounds, and only near them', () => {
        const run: ProjectedPosition[] = [[-5_000, 0], [5_000, 0]];
        const all = centredRun(10_000, 3, 2);
        const near = centredRunNear(run, 3, 2, 1, bounds);
        expect(centredRunNear(run, 3, 2, 1)).toEqual(all);
        expect(near.every(from => all.includes(from))).toBe(true);
        // Every item that touches the bounds is there.
        const touching = all.filter(from => from + 3 - 5_000 >= bounds.minX && from - 5_000 <= bounds.maxX);
        expect(near).toEqual(expect.arrayContaining(touching));
        expect(near.length).toBeLessThanOrEqual(touching.length + 4);
    });

    it('lists no item twice where two segments share one, and none when the path misses the bounds', () => {
        const bent: ProjectedPosition[] = [[-10, 0], [0, 0], [0, 10]];
        const items = itemsNear(bent, {first: 0, pitch: 4, length: 4, count: 5}, 0, bounds);
        expect(items).toEqual([0, 1, 2, 3, 4]);
        expect(itemsNear([[1_000, 1_000], [2_000, 1_000]], {first: 0, pitch: 4, length: 4, count: 250}, 5, bounds)).toEqual([]);
    });
});
