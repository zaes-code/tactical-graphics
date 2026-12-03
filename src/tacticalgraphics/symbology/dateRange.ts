/**
 * # How a graphic sets its W - W1 pair
 *
 * `W -` over `W1`, on two lines, wherever the pair is drawn as a block of its own: MIL-STD-2525E
 * boxes it that way on most plates, and one rule everywhere reads better than a mix of one and
 * two lines across neighboring symbols. Text laid along a path cannot take a second line, so
 * `textOnPath` joins the pair back onto one line there. @see R-009
 */

/**
 * The pair as text: `W -` and `W1` on two lines. A lone end is drawn alone; `requireBoth` draws
 * nothing unless both are set, as the default lines do.
 */
export function formatDateRange(start: string, end: string, requireBoth = false): string {
    const [w, w1] = [start.trim(), end.trim()];
    if (w && w1) return `${w} -\n${w1}`;
    return requireBoth ? '' : w || w1;
}

/** The same pair on one line, for text that cannot break: `W - W1`. */
export function oneLineDateRange(text: string): string {
    return text.replace(/ -\n/g, ' - ');
}
