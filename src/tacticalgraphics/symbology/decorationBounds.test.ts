// @vitest-environment node
import type {ProjectedBounds, ProjectedPosition} from '../core/paint';
import {castellatedPath, crenellatedPath, obstacleRing, wavePath} from './decorations';
import {crossTies} from './echelonPaints';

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
