// @vitest-environment node
import {buildPaintedGraphic, configureTacticalGraphics, paintGraphic, resetTacticalGraphicsConfig, TacticalGraphicName} from '../index';
import type {PaintContext} from '../core/paint';

const context: PaintContext = {resolution: 20, measureText: (t: string) => t.length * 9};

function filledHeads(): number {
    const control = buildPaintedGraphic(TacticalGraphicName.Control, {type: 'Point', coordinates: [-116.5, 35.2]} as never, {} as never, 20)!;
    const fills = paintGraphic(control, context).filter(p => p.fill && p.geometry.type === 'MultiPolygon');
    return fills.reduce((n, p) => n + (p.geometry.coordinates as unknown[]).length, 0);
}

afterEach(() => resetTacticalGraphicsConfig());

describe('Control heads by standard (343200)', () => {
    it('fills both heads under APP-6(E)', () => {
        configureTacticalGraphics({standards: ['APP-6(E)']});
        expect(filledHeads()).toBe(2);
    });

    it('keeps both heads open under FM 1-02.2, which the default order draws', () => {
        expect(filledHeads()).toBe(0);
        configureTacticalGraphics({standards: ['FM 1-02.2']});
        expect(filledHeads()).toBe(0);
    });
});
