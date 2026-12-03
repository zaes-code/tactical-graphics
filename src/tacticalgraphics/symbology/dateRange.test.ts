import type {PaintContext} from '../core/paint';
import {textOnPath} from './curvedText';
import {formatDateRange, oneLineDateRange} from './dateRange';

describe('W - W1', () => {
    it('breaks after the hyphen', () => {
        expect(formatDateRange('D1', 'D2')).toBe('D1 -\nD2');
    });

    it('draws a lone end alone, or nothing when both are required', () => {
        expect(formatDateRange('D1', '')).toBe('D1');
        expect(formatDateRange('', 'D2')).toBe('D2');
        expect(formatDateRange('D1', '', true)).toBe('');
    });

    it('joins back onto one line where the text runs along a path', () => {
        expect(oneLineDateRange('D1 -\nD2')).toBe('D1 - D2');
        const context = {resolution: 1, measureText: (t: string) => t.length * 8} as unknown as PaintContext;
        const marks = textOnPath([[0, 0], [1000, 0]], 500, 'center', {text: 'D1 -\nD2', font: 'bold 16px sans-serif', fill: '#000', scale: 1}, context);
        expect(marks.map(m => m.text!.text).join('')).not.toContain('\n');
    });
});
