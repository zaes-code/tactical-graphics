// @vitest-environment node
import type {ProjectedBounds} from '../core/paint';
import {decorationBoundsFor, isNearView, paddedByView} from './nearView';

const WORLD = 2 * Math.PI * 6378137;
const HALF = WORLD / 2;
const box = (minX: number, maxX: number, minY = -10, maxY = 10): ProjectedBounds => ({minX, maxX, minY, maxY});

describe('what is near the view', () => {
    it('is what meets the view grown by one view on every side', () => {
        const view = box(0, 100, 0, 50);
        expect(isNearView(box(150, 160), view)).toBe(true);
        expect(isNearView(box(201, 300), view)).toBe(false);
        expect(isNearView(box(0, 10, 101, 200), view)).toBe(false);
        expect(isNearView(undefined, view)).toBe(true);
        expect(decorationBoundsFor(box(10, 20), view)).toEqual(paddedByView(view));
    });

    it('reaches a graphic stored on the other side of 180 degrees, from either side', () => {
        const eastEdge = box(HALF - 100, HALF + 100);
        const stored = box(-HALF + 10, -HALF + 50);
        expect(isNearView(stored, eastEdge)).toBe(true);
        // The limit is where the graphic is stored, so its marks on screen are drawn.
        const bounds = decorationBoundsFor(stored, eastEdge)!;
        expect(bounds.minX).toBeLessThanOrEqual(stored.minX);
        expect(bounds.maxX).toBeGreaterThanOrEqual(stored.maxX);

        const westEdge = box(-HALF - 100, -HALF + 100);
        expect(isNearView(box(HALF - 50, HALF - 10), westEdge)).toBe(true);
        // A view panned a whole world along.
        expect(isNearView(box(0, 10), box(WORLD - 100, WORLD + 100))).toBe(true);
    });

    it('sets no limit when the view shows a graphic in two copies of the world', () => {
        expect(decorationBoundsFor(box(-HALF, HALF), box(HALF - 100, HALF + 100))).toBeUndefined();
    });
});
