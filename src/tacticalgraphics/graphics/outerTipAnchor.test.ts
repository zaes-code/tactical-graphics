// @vitest-environment node
import {configureTacticalGraphics, renderTacticalGraphic, resetTacticalGraphicsConfig, TacticalGraphicName} from '../index';
import type {Position} from 'geojson';

/**
 * 140601 and 140605 put point 1 at the tip of the whole symbol, which is the outer chevron
 * (solid on the main attack, dashed on the feint), not the head the shaft ends in. Stored
 * tip first, so point 1 is the first coordinate.
 */
const BASE: Position[] = [[-116.4, 35.2], [-116.6, 35.2]];

/** How far east of point 1 the graphic reaches, in degrees of longitude. */
function reachPastPointOne(name: TacticalGraphicName): number {
    const rendered = renderTacticalGraphic({
        type: 'Feature',
        geometry: {type: 'LineString', coordinates: BASE},
        properties: {tacticalGraphic: {name, size: 500}},
    } as never);
    const lines = (rendered.graphic.geometry as {coordinates: Position[][]}).coordinates;
    return Math.max(...lines.flat().map(p => p[0])) - BASE[0][0];
}

describe('point 1 is the outer chevron tip', () => {
    afterEach(() => resetTacticalGraphicsConfig());

    it.each([
        [TacticalGraphicName.DirectionOfMainAttack, 'FM 1-02.2'],
        [TacticalGraphicName.DirectionOfMainAttackFeint, 'FM 1-02.2'],
        [TacticalGraphicName.DirectionOfMainAttackFeint, 'APP-6(E)'],
    ] as const)('%s under %s', (name, standard) => {
        configureTacticalGraphics({standards: [standard]});
        expect(Math.abs(reachPastPointOne(name))).toBeLessThan(1e-7);
    });

    it('keeps the grips on the placed points', () => {
        const rendered = renderTacticalGraphic({
            type: 'Feature',
            geometry: {type: 'LineString', coordinates: BASE},
            properties: {tacticalGraphic: {name: TacticalGraphicName.DirectionOfMainAttack}},
        } as never);
        const grips = (rendered.handles.geometry as {coordinates: Position[]}).coordinates;
        expect([...grips].sort()).toEqual([...BASE].sort());
    });
});
