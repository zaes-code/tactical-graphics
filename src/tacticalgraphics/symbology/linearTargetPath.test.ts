// @vitest-environment node
import type {PaintContext, PaintFeature, ProjectedPosition} from '../core/paint';
import {TacticalGraphicName} from '../core/type';
import {baseVertexCount} from '../core/handles';
import {linearTargetPaint} from './linearTargetPaints';

const context: PaintContext = {resolution: 10, measureText: text => text.length * 8};
const feature = (coordinates: ProjectedPosition[]): PaintFeature => ({
    geometry: {type: 'LineString', coordinates},
    properties: {name: TacticalGraphicName.LinearTarget, designation: 'AB1234'},
});

describe('linear targets take more than two points (MIL-STD-2525E Line1)', () => {
    it('leaves the vertex count open for all three', () => {
        for (const name of [TacticalGraphicName.LinearTarget, TacticalGraphicName.FinalProtectiveFire, TacticalGraphicName.LinearSmokeTarget]) {
            expect(baseVertexCount(name)).toBeUndefined();
        }
    });

    it('draws the whole path, with each end bar square to its own segment', () => {
        const path: ProjectedPosition[] = [[0, 0], [10_000, 0], [10_000, 10_000]];
        const [line] = linearTargetPaint(TacticalGraphicName.LinearTarget)(feature(path), context);
        const [drawn, startBar, endBar] = (line.geometry as {coordinates: ProjectedPosition[][]}).coordinates;
        expect(drawn).toEqual(path);
        expect(startBar[0][0]).toBeCloseTo(startBar[1][0]); // vertical bar across an eastward start
        expect(endBar[0][1]).toBeCloseTo(endBar[1][1]); // horizontal bar across a northward end
    });

    it('posts the designation once, at the middle of the path', () => {
        const path: ProjectedPosition[] = [[0, 0], [10_000, 0], [10_000, 10_000]];
        const labels = linearTargetPaint(TacticalGraphicName.LinearTarget)(feature(path), context).filter(p => p.text);
        expect(labels).toHaveLength(1);
        const [x, y] = labels[0].geometry.coordinates as ProjectedPosition;
        expect(Math.hypot(x - 10_000, y)).toBeLessThan(200); // the corner is the path's middle
    });
});
