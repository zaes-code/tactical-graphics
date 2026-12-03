// @vitest-environment node
import {buildPaintedGraphic, drawIsComplete, paintGraphic, renderTacticalGraphic, TacticalGraphicName} from '../index';
import type {PaintContext} from '../core/paint';
import type {Position} from 'geojson';

/**
 * 151204 contain: two points draw the semicircle, and a third adds the arrow from it into the
 * centre with `ENY` in a break of the shaft (MIL-STD-2525E p488).
 */
const context: PaintContext = {resolution: 20, measureText: (t: string) => t.length * 9};
const opening: Position[] = [[-116.5, 35.22], [-116.5, 35.18]];
const tail: Position = [-116.42, 35.2];

function painted(coordinates: Position[]) {
    const graphic = buildPaintedGraphic(TacticalGraphicName.Contain, {type: 'LineString', coordinates} as never, {} as never, 20)!;
    return paintGraphic(graphic, context);
}

const texts = (paints: ReturnType<typeof painted>) => paints.filter(p => p.text).map(p => p.text!.text);
const strokes = (paints: ReturnType<typeof painted>) =>
    paints.filter(p => p.stroke && p.geometry.type === 'MultiLineString').flatMap(p => p.geometry.coordinates as Position[][]);

describe('Contain (151204)', () => {
    it('draws the semicircle and its C from two points, with no arrow', () => {
        const paints = painted(opening);
        expect(texts(paints)).toEqual(['C']);
        // Two arcs and eleven tics.
        expect(strokes(paints)).toHaveLength(13);
    });

    it('adds the arrow and ENY from a third point', () => {
        const paints = painted([...opening, tail]);
        expect(texts(paints).sort()).toEqual(['C', 'ENY']);
        // The shaft is cut in two for the text, and the head is one more stroke.
        expect(strokes(paints)).toHaveLength(13 + 3);
    });

    it('puts the arrowhead at the centre of the opening', () => {
        const rendered = renderTacticalGraphic({
            type: 'Feature',
            geometry: {type: 'LineString', coordinates: [...opening, tail]},
            properties: {tacticalGraphic: {name: TacticalGraphicName.Contain}},
        } as never);
        const lines = (rendered.graphic.geometry as {coordinates: Position[][]}).coordinates;
        const shaft = lines[13];
        expect(shaft[0]).toEqual(tail);
        expect(shaft[1][0]).toBeCloseTo(-116.5, 6);
        expect(shaft[1][1]).toBeCloseTo(35.2, 3);
    });

    it('may end its draw on the second click or take a third', () => {
        expect(drawIsComplete(TacticalGraphicName.Contain, opening.slice(0, 1))).toBe(false);
        expect(drawIsComplete(TacticalGraphicName.Contain, opening)).toBe(true);
        expect(drawIsComplete(TacticalGraphicName.Contain, [...opening, tail])).toBe(true);
    });

    it('gives every placed point a grip', () => {
        const rendered = renderTacticalGraphic({
            type: 'Feature',
            geometry: {type: 'LineString', coordinates: [...opening, tail]},
            properties: {tacticalGraphic: {name: TacticalGraphicName.Contain}},
        } as never);
        expect((rendered.handles.geometry as {coordinates: Position[]}).coordinates).toHaveLength(3);
    });
});
