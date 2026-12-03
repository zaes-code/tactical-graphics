// @vitest-environment node
/**
 * # 140601's shaft stops at the bow-tie
 *
 * Both Templates draw the bow-tie hollow, with the line meeting each triangle's base and not
 * running on between them, so no stretch of the shaft is drawn inside either triangle.
 */
import type {Paint, PaintContext, ProjectedPosition} from '../core/paint';
import {TacticalGraphicName} from '../core/type';
import {directionArrowPaint, shaftOutsideBowtie} from './linePaints';

const context: PaintContext = {resolution: 1, measureText: text => text.length * 9};

// A bow-tie on the x axis between x = 100 and x = 140, apexes meeting at x = 120.
const LEFT: ProjectedPosition[] = [[100, 20], [100, -20], [120, 0], [100, 20]];
const RIGHT: ProjectedPosition[] = [[140, 20], [140, -20], [120, 0], [140, 20]];

const runsOf = (geometry: Paint['geometry']): ProjectedPosition[][] =>
    geometry.type === 'LineString' ? [geometry.coordinates] : geometry.type === 'MultiLineString' ? geometry.coordinates : [];

/** Whether any drawn stretch of the runs runs along the axis strictly between the two bases. */
const crossesBowtie = (runs: ProjectedPosition[][]) =>
    runs.some(run =>
        run.slice(1).some((q, i) => {
            const p = run[i];
            const overlap = Math.min(Math.max(p[0], q[0]), 140) - Math.max(Math.min(p[0], q[0]), 100);
            return Math.abs(p[1]) < 1e-6 && Math.abs(q[1]) < 1e-6 && overlap > 1e-6;
        }),
    );

describe('shaftOutsideBowtie', () => {
    it('cuts the stretch between the two bases out of a straight shaft', () => {
        const runs = runsOf(shaftOutsideBowtie({type: 'LineString', coordinates: [[0, 0], [400, 0]]}, LEFT, RIGHT));
        expect(runs).toEqual([
            [[0, 0], [100, 0]],
            [[140, 0], [400, 0]],
        ]);
    });

    it('leaves the runs a label break already made', () => {
        const runs = runsOf(
            shaftOutsideBowtie(
                {
                    type: 'MultiLineString',
                    coordinates: [
                        [[0, 0], [200, 0]],
                        [[260, 0], [400, 0]],
                    ],
                },
                LEFT,
                RIGHT,
            ),
        );
        expect(runs).toEqual([
            [[0, 0], [100, 0]],
            [[140, 0], [200, 0]],
            [[260, 0], [400, 0]],
        ]);
    });

    it('leaves a later leg that crosses the axis off the bow-tie', () => {
        const runs = runsOf(shaftOutsideBowtie({type: 'LineString', coordinates: [[0, 0], [400, 0], [120, 50], [120, -50]]}, LEFT, RIGHT));
        expect(runs.flat()).toContainEqual([120, -50]);
        expect(crossesBowtie(runs)).toBe(false);
    });
});

describe('the painted aviation arrow', () => {
    const paint = (name: TacticalGraphicName) =>
        directionArrowPaint(name)(
            {
                geometry: {
                    type: 'MultiLineString',
                    coordinates: [
                        [[0, 0], [400, 0]],
                        [[390, 6], [400, 0], [390, -6]],
                        LEFT,
                        RIGHT,
                    ],
                },
                properties: {name},
            } as never,
            context,
        );

    it('draws no shaft inside the bow-tie', () => {
        expect(crossesBowtie(runsOf(paint(TacticalGraphicName.AviationDirectionOfAttack)[0].geometry))).toBe(false);
    });

    it('still draws the shaft up to each base', () => {
        const ends = runsOf(paint(TacticalGraphicName.AviationDirectionOfAttack)[0].geometry).flatMap(run => [run[0], run[run.length - 1]]);
        expect(ends).toContainEqual([100, 0]);
        expect(ends).toContainEqual([140, 0]);
    });
});
