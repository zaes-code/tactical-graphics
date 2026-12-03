// @vitest-environment node
import {buildPaintedGraphic, configureTacticalGraphics, paintGraphic, resetTacticalGraphicsConfig, TacticalGraphicName} from '../index';
import type {PaintContext} from '../core/paint';

const context: PaintContext = {resolution: 20, measureText: (t: string) => t.length * 9};
const SQUARE = {type: 'Polygon', coordinates: [[[-116.6, 35.1], [-116.4, 35.1], [-116.4, 35.3], [-116.6, 35.3], [-116.6, 35.1]]]};

function texts(name: TacticalGraphicName, properties: object = {}): string[] {
    const graphic = buildPaintedGraphic(name, SQUARE as never, properties as never, 20)!;
    return paintGraphic(graphic, context).flatMap(p => (p.text?.text ? [p.text.text] : []));
}

afterEach(() => resetTacticalGraphicsConfig());

describe('submarine-generated action area 150503 (R-025)', () => {
    it('prints SGSA under MIL-STD-2525E, as its Template does', () => {
        expect(texts(TacticalGraphicName.SubmarineGeneratedActionArea, {designation: 'ALPHA'})).toContain('SGSA - ALPHA');
    });

    it('prints SGAA under APP-6(E)', () => {
        configureTacticalGraphics({standards: ['APP-6(E)']});
        expect(texts(TacticalGraphicName.SubmarineGeneratedActionArea, {designation: 'ALPHA'})).toContain('SGAA - ALPHA');
    });
});

describe('feint heads (R-017)', () => {
    const LINE = {type: 'LineString', coordinates: [[-116.6, 35.2], [-116.5, 35.21], [-116.4, 35.2]]};
    const longest = (name: TacticalGraphicName) => {
        const graphic = buildPaintedGraphic(name, LINE as never, {} as never, 20)!;
        const pointCounts = paintGraphic(graphic, context).flatMap(p => {
            const g = p.geometry;
            if (g.type === 'LineString') return [g.coordinates.length];
            if (g.type === 'MultiLineString') return (g.coordinates as unknown[][]).map(c => c.length);
            return [];
        });
        return pointCounts;
    };

    it('MainAxisOfAdvanceFeint draws the APP-6(E) head in every standard, since FM draws it the same', () => {
        for (const standard of ['FM 1-02.2', 'APP-6(E)'] as const) {
            configureTacticalGraphics({standards: [standard]});
            expect(longest(TacticalGraphicName.MainAxisOfAdvanceFeint)).not.toContain(9);
            expect(longest(TacticalGraphicName.MainAxisOfAdvanceFeint)).toContain(5);
        }
    });

    it("DirectionOfMainAttackFeint builds on 140602's double head under FM 1-02.2 and a single head under APP-6(E)", () => {
        configureTacticalGraphics({standards: ['FM 1-02.2']});
        expect(longest(TacticalGraphicName.DirectionOfMainAttackFeint)).toContain(7);
        configureTacticalGraphics({standards: ['APP-6(E)']});
        expect(longest(TacticalGraphicName.DirectionOfMainAttackFeint)).not.toContain(7);
        expect(longest(TacticalGraphicName.DirectionOfMainAttackFeint)).toContain(3);
    });
});

describe('weapons free zone block order (R-012)', () => {
    const props = {minAltitude: '100', maxAltitude: '900', startDate: '0600Z', endDate: '1600Z'};
    const order = () => {
        const block = texts(TacticalGraphicName.WeaponsFreeZone, props).join('\n');
        return [block.indexOf('TIME FROM'), block.indexOf('MIN ALT')];
    };

    it('puts the times first under MIL-STD-2525E and APP-6(E)', () => {
        const [time, alt] = order();
        expect(time).toBeGreaterThanOrEqual(0);
        expect(time).toBeLessThan(alt);
        configureTacticalGraphics({standards: ['APP-6(E)']});
        const [time6, alt6] = order();
        expect(time6).toBeLessThan(alt6);
    });

    it('keeps the altitudes first under FM 1-02.2', () => {
        configureTacticalGraphics({standards: ['FM 1-02.2']});
        const [time, alt] = order();
        expect(alt).toBeGreaterThanOrEqual(0);
        expect(alt).toBeLessThan(time);
    });
});

describe('trip wire foot under FM 1-02.2 and APP-6(E)', () => {
    it('turns through a smooth quarter circle rather than two chords', () => {
        configureTacticalGraphics({standards: ['FM 1-02.2']});
        const wire = buildPaintedGraphic(TacticalGraphicName.TripWire, {type: 'LineString', coordinates: [[-116.6, 35.2], [-116.5, 35.2]]} as never, {} as never, 20)!;
        const stake = paintGraphic(wire, context).find(p => p.geometry.type === 'MultiLineString')!.geometry.coordinates as number[][][];
        const stem = stake[0];
        expect(stem.length).toBeGreaterThanOrEqual(10);
        const heading = (a: number[], b: number[]) => Math.atan2(b[1] - a[1], b[0] - a[0]);
        const turns = stem.slice(2).map((p, i) => Math.abs(((heading(stem[i + 1], p) - heading(stem[i], stem[i + 1]) + 3 * Math.PI) % (2 * Math.PI)) - Math.PI));
        expect(Math.max(...turns)).toBeLessThan(Math.PI / 12);
        const total = Math.abs(((heading(stem[stem.length - 2], stem[stem.length - 1]) - heading(stem[0], stem[1]) + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
        // Chord headings fall short of the tangent turn by half a step, 1/16 of a right angle.
        expect(total).toBeCloseTo(Math.PI / 2 - Math.PI / 32, 5);
    });
});
