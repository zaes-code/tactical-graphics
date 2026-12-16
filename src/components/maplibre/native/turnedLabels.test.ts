/**
 * # Turned labels on a turned map
 *
 * A paint that states a rotation lays its text along something on the map, so on MapLibre
 * that text turns with the map, and past a quarter turn from level it is turned the other
 * half turn and anchored at the opposite corner, so it reads the right way up and stays on
 * the same side of its line. The rule is stated twice, once as a function the renderer
 * uses to decide when to lay the text out again and once as the expression MapLibre
 * draws with, so the two are checked against each other.
 */
import {expression} from '@maplibre/maplibre-gl-style-spec';
import {TacticalGraphicName} from '@zaes/tactical-graphics';
import {buildTacticalGraphic, paintTacticalGraphic} from '../maplibreAdapter';
import {bucketPaintsInto, emptyBuckets, symbolLayer, turnedLabelFlips, turnedSymbolLayer, turnedSymbolLayout} from './paintToLayers';

const RES = 2445.98;

describe('turnedLabelFlips', () => {
    it('keeps a label as painted on a north-up map', () => {
        for (const rotate of [-90, -60, -1, 0, 1, 45, 90]) expect(turnedLabelFlips(rotate, 0)).toBe(false);
    });

    it('flips a label the map has turned past a quarter turn from level', () => {
        expect(turnedLabelFlips(0, 180)).toBe(true);
        expect(turnedLabelFlips(20, 120)).toBe(true);
        expect(turnedLabelFlips(-80, 30)).toBe(true);
        expect(turnedLabelFlips(80, -30)).toBe(true);
        expect(turnedLabelFlips(20, 100)).toBe(false);
        expect(turnedLabelFlips(0, 359)).toBe(false);
    });

    it('agrees with the expression MapLibre draws with, all the way round', () => {
        for (let bearing = -180; bearing <= 360; bearing += 7.5) {
            const rotate = expression.createExpression(turnedSymbolLayout(bearing)['text-rotate'], {
                type: 'number',
                'property-type': 'data-driven',
                expression: {interpolated: false, parameters: ['zoom', 'feature']},
            } as never);
            if (rotate.result !== 'success') throw new Error(JSON.stringify(rotate.value));
            for (let r = -90; r <= 90; r += 5) {
                const drawn = rotate.value.evaluate({zoom: 0}, {type: 'Point', properties: {rotate: r}} as never);
                expect(drawn).toBe(turnedLabelFlips(r, bearing) ? r + 180 : r);
            }
        }
    });
});

describe('which labels turn with the map', () => {
    const limitOfAdvance = (coordinates: number[][]) => {
        const graphic = buildTacticalGraphic(TacticalGraphicName.LimitOfAdvance, {type: 'LineString', coordinates}, {}, RES)!;
        return bucketPaintsInto(emptyBuckets(), paintTacticalGraphic(graphic, {resolution: RES, measureText: (text: string) => text.length * 10})).symbols;
    };

    it('turns a line label drawn exactly east to west, whose rotation is zero', () => {
        const labels = limitOfAdvance([[0, 0], [3, 0]]).filter(f => f.properties!.label === 'LOA');
        expect(labels).toHaveLength(2);
        for (const label of labels) {
            expect(Math.abs(label.properties!.rotate as number)).toBe(0);
            expect(label.properties!.turned).toBe(true);
        }
    });

    it('mirrors a turned label about its anchor for when it flips', () => {
        const [label] = limitOfAdvance([[0, 0], [3, 1]]).filter(f => f.properties!.label === 'LOA');
        const mirror: Record<string, string> = {left: 'right', right: 'left', top: 'bottom', bottom: 'top', center: 'center'};
        const anchor = String(label.properties!.anchor);
        expect(label.properties!.flippedAnchor).toBe(anchor.split('-').map(part => mirror[part]).join('-'));
        const [x, y] = label.properties!.offset as number[];
        const [fx, fy] = label.properties!.flippedOffset as number[];
        expect(fx + x).toBeCloseTo(0, 12);
        expect(fy + y).toBeCloseTo(0, 12);
    });

    it('leaves a label no paint turned on the upright layer', () => {
        const bucket = emptyBuckets();
        bucketPaintsInto(bucket, [{geometry: {type: 'Point', coordinates: [0, 0]}, text: {text: 'NAME', font: 'bold 16px sans-serif', fill: '#000'}}]);
        expect(bucket.symbols[0].properties!.turned).toBe(false);
    });

    it('draws the two kinds on two layers from one source, only the turned one tied to the map', () => {
        const upright = symbolLayer('u', 's', 'f') as {filter: unknown; layout: Record<string, unknown>};
        const turned = turnedSymbolLayer('t', 's', 'f', 0) as {filter: unknown; layout: Record<string, unknown>};
        expect(upright.filter).toEqual(['!', ['get', 'turned']]);
        expect(turned.filter).toEqual(['get', 'turned']);
        expect(upright.layout['text-rotation-alignment']).toBe('viewport');
        expect(turned.layout['text-rotation-alignment']).toBe('map');
        expect(turned.layout['text-pitch-alignment']).toBe('viewport');
    });
});

describe('a run of letters along a curve on a turned map', () => {
    // A run laid letter by letter, as textAlongPath does, carrying its reversed layout.
    const bucket = emptyBuckets();
    const letter = (text: string, x: number, rx: number) => ({
        geometry: {type: 'Point' as const, coordinates: [x, 0] as [number, number]},
        text: {text, font: 'bold 16px sans-serif', fill: '#000', rotation: 0, glyph: true, reversed: {at: [rx, 0] as [number, number], rotation: Math.PI, run: 0}},
    });
    bucketPaintsInto(bucket, [letter('A', 0, 20), letter('B', 10, 10), letter('C', 20, 0)]);

    const shown = (bearing: number) => {
        const field = expression.createExpression(turnedSymbolLayout(bearing)['text-field'], {
            type: 'formatted',
            'property-type': 'data-driven',
            expression: {interpolated: false, parameters: ['zoom', 'feature']},
        } as never);
        if (field.result !== 'success') throw new Error(JSON.stringify(field.value));
        return bucket.symbols
            .map(f => ({f, text: String(field.value.evaluate({zoom: 0}, {type: 'Point', properties: f.properties} as never) ?? '')}))
            .filter(({text}) => text !== '');
    };

    it('publishes each letter twice, once for each way the run can read', () => {
        expect(bucket.symbols).toHaveLength(6);
        expect(bucket.symbols.filter(f => f.properties!.side === 'reversed').map(f => f.properties!.rotate)).toEqual([180, 180, 180]);
    });

    it("shows the paint's letters on a north-up map and the reversed ones on a half-turned map", () => {
        const northUp = shown(0);
        expect(northUp.map(s => s.f.properties!.side)).toEqual(['read', 'read', 'read']);
        const turned = shown(180);
        expect(turned.map(s => s.f.properties!.side)).toEqual(['reversed', 'reversed', 'reversed']);
        // Never flips a letter on its own: the reversed letters keep the rotation they were laid at.
        const rotate = expression.createExpression(turnedSymbolLayout(180)['text-rotate'], {
            type: 'number',
            'property-type': 'data-driven',
            expression: {interpolated: false, parameters: ['zoom', 'feature']},
        } as never);
        if (rotate.result !== 'success') throw new Error(JSON.stringify(rotate.value));
        for (const {f} of turned) expect(rotate.value.evaluate({zoom: 0}, {type: 'Point', properties: f.properties} as never)).toBe(180);
    });

    it('switches the whole run at the bearing a straight label along it would flip', () => {
        for (let bearing = -180; bearing <= 360; bearing += 7.5) {
            const sides = new Set(shown(bearing).map(s => s.f.properties!.side));
            expect(sides.size).toBe(1);
            expect([...sides][0]).toBe(turnedLabelFlips(0, bearing) ? 'reversed' : 'read');
        }
    });

    it('leaves a label that is not part of a run as it was', () => {
        const plain = emptyBuckets();
        bucketPaintsInto(plain, [{geometry: {type: 'Point', coordinates: [0, 0]}, text: {text: 'LOA', font: 'bold 16px sans-serif', fill: '#000', rotation: 0}}]);
        expect(plain.symbols).toHaveLength(1);
        expect(plain.symbols[0].properties!.side).toBeUndefined();
    });
});
