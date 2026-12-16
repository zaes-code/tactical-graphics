import type {Paint, PaintContext, ProjectedPosition, TextSpec} from '../core/paint';
import {textAlongPath} from './curvedText';

// Every character 10 px wide at one meter per pixel, so the two layouts mirror exactly.
const context: PaintContext = {resolution: 1, measureText: (text: string) => text.length * 10};
const spec: TextSpec = {text: 'TM C', font: 'bold 16px sans-serif', fill: '#000', halo: {color: '#fff', widthPx: 2}};

// A bend in the middle, so the run cannot sit on one segment and is laid letter by letter.
const BENT: ProjectedPosition[] = [
    [0, 0],
    [20, 6],
    [40, 0],
];

const letters = (paints: Paint[]) => paints.filter(p => p.text && p.text.fill !== 'rgba(0,0,0,0)');
const at = (p: Paint) => (p.geometry as {coordinates: ProjectedPosition}).coordinates;

/** The letters as read on a screen turned by `turn` radians: left to right along the run's reading line. */
function readOnScreen(paints: Paint[], turn: number, useReversed: boolean): string {
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    return letters(paints)
        .map(p => {
            const [x, y] = useReversed ? p.text!.reversed!.at : at(p);
            return {char: p.text!.text, x: x * c - y * s};
        })
        .sort((a, b) => a.x - b.x)
        .map(l => l.char)
        .join('');
}

describe('textAlongPath, the run read the other way round', () => {
    const paints = textAlongPath(BENT, 20, 'center', spec, context)!;

    it('lays the run letter by letter on a bent path', () => {
        expect(paints).toBeDefined();
        expect(letters(paints).map(p => p.text!.text)).toEqual(['T', 'M', 'C']);
    });

    it('gives every letter, halo included, a reversed place that shares one run direction', () => {
        const runs = paints.map(p => p.text!.reversed?.run);
        expect(runs.every(r => r !== undefined && r === runs[0])).toBe(true);
        // As laid out on a north-up map, the run reads left to right.
        expect(Math.abs(runs[0]!)).toBeLessThanOrEqual(Math.PI / 2);
    });

    it('reads in order on a north-up screen as laid out, and on a half-turned one reversed', () => {
        expect(readOnScreen(paints, 0, false)).toBe('TMC');
        // Turned a half turn, the paint's own layout reads backward; the reversed one reads in order.
        expect(readOnScreen(paints, Math.PI, false)).toBe('CMT');
        expect(readOnScreen(paints, Math.PI, true)).toBe('TMC');
    });

    it('covers the same stretch of line, each letter turned the other half turn', () => {
        const ls = letters(paints);
        // Equal widths: letter i of one layout sits where letter n-1-i of the other does, in
        // character slots, and "TM C" has a space in slot 2.
        const slot = (i: number) => [0, 1, 3][i];
        ls.forEach((p, i) => {
            const mirror = ls.find((_, j) => slot(j) === 3 - slot(i));
            if (!mirror) return;
            expect(p.text!.reversed!.at[0]).toBeCloseTo(at(mirror)[0], 9);
            expect(p.text!.reversed!.at[1]).toBeCloseTo(at(mirror)[1], 9);
            const turn = Math.abs(
                Math.atan2(
                    Math.sin(p.text!.reversed!.rotation - mirror.text!.rotation!),
                    Math.cos(p.text!.reversed!.rotation - mirror.text!.rotation!),
                ),
            );
            expect(turn).toBeCloseTo(Math.PI, 9);
        });
    });

    it('works for a path drawn east to west as well', () => {
        const westward = textAlongPath([...BENT].reverse(), 20, 'center', spec, context)!;
        expect(readOnScreen(westward, 0, false)).toBe('TMC');
        expect(readOnScreen(westward, Math.PI, true)).toBe('TMC');
    });
});
