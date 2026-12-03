// @vitest-environment node
import {anchorsForBow, renderTacticalGraphic, TacticalGraphicName} from '../index';
import type {Feature} from 'geojson';

// 2525E p576 / p628 and APP-06 270504: points 1 and 2 are joined by a 90 degree arc.
describe.each([TacticalGraphicName.Turn, TacticalGraphicName.TacticalTurn])('%s draws a 90 degree circular arc', name => {
    const curveOf = (bend: number): number[][] => {
        const f: Feature = {
            type: 'Feature',
            geometry: {type: 'LineString', coordinates: anchorsForBow([10, 0], 50_000, 0, bend)},
            properties: {tacticalGraphic: {name, labelGap: 0}},
        };
        const [lines] = (renderTacticalGraphic(f, {labelGap: 0} as never).graphic.geometry as any).geometries;
        return (lines.coordinates as number[][][]).flat();
    };
    const heading = (a: number[], b: number[]) => Math.atan2(b[1] - a[1], b[0] - a[0]);

    it.each([0.3, 1.5, -0.8])('turns through a right angle at bend %s', bend => {
        const c = curveOf(bend);
        const start = heading(c[0], c[1]);
        const end = heading(c[c.length - 2], c[c.length - 1]);
        const turn = Math.abs(((end - start + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
        // Chord headings fall short of the tangents by one step of the arc, 90/32 degrees.
        expect(turn).toBeCloseTo(Math.PI / 2 - Math.PI / 64, 2);
    });

    it('keeps every point the same distance from one centre', () => {
        const c = curveOf(0.5);
        // Near the equator degrees are square enough for this to measure the shape.
        const [a, m, b] = [c[0], c[Math.floor(c.length / 2)], c[c.length - 1]];
        const d = (2 * (a[0] * (m[1] - b[1]) + m[0] * (b[1] - a[1]) + b[0] * (a[1] - m[1])));
        const sq = (p: number[]) => p[0] * p[0] + p[1] * p[1];
        const ux = (sq(a) * (m[1] - b[1]) + sq(m) * (b[1] - a[1]) + sq(b) * (a[1] - m[1])) / d;
        const uy = (sq(a) * (b[0] - m[0]) + sq(m) * (a[0] - b[0]) + sq(b) * (m[0] - a[0])) / d;
        const radii = c.map(p => Math.hypot(p[0] - ux, p[1] - uy));
        expect((Math.max(...radii) - Math.min(...radii)) / radii[0]).toBeLessThan(1e-3);
    });
});
