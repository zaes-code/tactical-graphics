/**
 * # Boundaries that write their own label into a break in themselves
 *
 * Five graphics so far, and the mechanics are the same for all of them: shoot a ray from
 * the shape's centre at a given bearing, find where it leaves the outline, cut a gap there
 * and set the text in it.
 *
 * - The artillery manoeuvre and reserved areas break **four** times. APP-06 242400 says it
 *   outright: *"The letters AMA in[terrupting the] symbol bound[ary] are to be positioned
 *   at the four cardinal points of the boundary."*
 * - The radiation dose rate contour line breaks **once**, at the top, and the text is the
 *   dose the operator typed rather than a fixed abbreviation.
 * - The two minimum safe distance zones break each of their **two nested rings** on the
 *   same side, numbering them 1 and 2.
 *
 * **The gap is measured from the rendered glyph, not guessed.** `PaintContext.measureText`
 * is handed the same font the label is drawn with — a gap sized at one font and filled at
 * another is a bug this repository has shipped twice, which is why the context carries the
 * measurement at all.
 */

import type {Paint, PaintContext, PaintFeature, ProjectedPosition} from '../core/paint';
import {BASE_FONT_SIZE_PX} from '../core/config';
import {HALO_WIDTH, LINE_WIDTH, fontStyle, getLabelHaloColor} from '../core/symbology';
import {amplifierText, labelColorOf, lineColorOf, scaleOf} from './paintFunctions';
import {textWidth} from './decorations';
import {heldTextScale, labelGapPx, letterInGapScale} from './labelFit';
import {ringDirectionInView} from './viewFollow';

type CardinalPaint = (feature: PaintFeature, context: PaintContext) => Paint[];

/** North, east, south, west — the four the standard names, clockwise from up. */
const CARDINALS = [Math.PI / 2, 0, -Math.PI / 2, Math.PI] as const;

/**
 * Clear space either side of the text inside its break, in screen pixels, for text at full size.
 *
 * **Just enough to keep the glyphs off the stroke ends.** It was six, which on a
 * three-letter abbreviation opened a break half as wide again as the word it holds — the
 * outline read as broken rather than as lettered.
 */
const GAP_PADDING_PX = 2;

/** Centroid of a ring, good enough to shoot the rays from. */
export function ringCenter(ring: readonly ProjectedPosition[]): ProjectedPosition {
    let x = 0;
    let y = 0;
    for (const [px, py] of ring) {
        x += px;
        y += py;
    }
    return [x / ring.length, y / ring.length];
}

/**
 * Where a ray from `center` at `angle` leaves the ring, as a distance along the ring.
 *
 * Returned as an along-ring distance rather than a point because that is what cutting a
 * break needs: a gap is a span of the outline, and a span is only meaningful measured
 * along it.
 */
function crossingAt(
    ring: readonly ProjectedPosition[],
    center: ProjectedPosition,
    angle: number,
): number | undefined {
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    let traveled = 0;
    for (let i = 0; i + 1 < ring.length; i++) {
        const [ax, ay] = ring[i];
        const [bx, by] = ring[i + 1];
        const ex = bx - ax;
        const ey = by - ay;
        const segLen = Math.hypot(ex, ey);
        // Ray C + t*d against segment A + u*e, solved with the 2D cross product:
        //   t = ((A - C) x e) / (d x e)      u = ((A - C) x d) / (d x e)
        // Writing it out matters -- the first version negated `u`, which sent the test
        // for "is the hit on this segment" to the wrong segments and put every label in
        // roughly the same place.
        const denom = dx * ey - dy * ex;
        if (denom !== 0) {
            const rx = ax - center[0];
            const ry = ay - center[1];
            const t = (rx * ey - ry * ex) / denom;
            const u = (rx * dy - ry * dx) / denom;
            if (t > 0 && u >= 0 && u <= 1) return traveled + u * segLen;
        }
        traveled += segLen;
    }
    return undefined;
}

/** The point and heading at a given distance along the ring. */
function alongRing(
    ring: readonly ProjectedPosition[],
    distance: number,
): {point: ProjectedPosition; from: ProjectedPosition; to: ProjectedPosition} | undefined {
    let traveled = 0;
    for (let i = 0; i + 1 < ring.length; i++) {
        const [ax, ay] = ring[i];
        const [bx, by] = ring[i + 1];
        const segLen = Math.hypot(bx - ax, by - ay);
        if (traveled + segLen >= distance && segLen > 0) {
            const u = (distance - traveled) / segLen;
            return {point: [ax + u * (bx - ax), ay + u * (by - ay)], from: ring[i], to: ring[i + 1]};
        }
        traveled += segLen;
    }
    return undefined;
}

/**
 * The ring split into the runs that survive after the breaks are removed.
 *
 * Each run is the ring's own vertices between two break ends, plus the exact points where the
 * breaks start and stop. Breaks are spans of along-ring distance and do not wrap past the
 * ring's closing vertex; overlapping spans merge.
 */
function ringWithBreaks(
    ring: readonly ProjectedPosition[],
    breaks: ReadonlyArray<readonly [number, number]>,
): ProjectedPosition[][] {
    // Distance along the ring to every vertex.
    const at: number[] = [0];
    for (let i = 0; i + 1 < ring.length; i++) at.push(at[i] + Math.hypot(ring[i + 1][0] - ring[i][0], ring[i + 1][1] - ring[i][1]));
    const total = at[at.length - 1];

    // The drawn spans: [0, total] minus the union of the breaks.
    const cuts = breaks
        .map(([from, to]) => [Math.max(0, from), Math.min(total, to)] as const)
        .filter(([from, to]) => to >= from)
        .sort((a, b) => a[0] - b[0]);
    const drawn: Array<[number, number]> = [];
    let cursor = 0;
    for (const [from, to] of cuts) {
        if (from > cursor) drawn.push([cursor, from]);
        cursor = Math.max(cursor, to);
    }
    if (cursor < total) drawn.push([cursor, total]);

    const pointAt = (d: number, i: number): ProjectedPosition => {
        const span = at[i + 1] - at[i];
        const u = span > 0 ? (d - at[i]) / span : 0;
        return [ring[i][0] + (ring[i + 1][0] - ring[i][0]) * u, ring[i][1] + (ring[i + 1][1] - ring[i][1]) * u];
    };

    const runs: ProjectedPosition[][] = [];
    let i = 0;
    for (const [from, to] of drawn) {
        while (i + 2 < at.length && at[i + 1] < from) i++;
        const run: ProjectedPosition[] = [pointAt(from, i)];
        while (i + 2 < at.length && at[i + 1] < to) {
            i++;
            if (at[i] > from) run.push(ring[i]);
        }
        run.push(pointAt(to, i));
        if (run.length >= 2 && to > from) runs.push(run);
    }
    return runs;
}

function outerRing(feature: PaintFeature): ProjectedPosition[] | undefined {
    if (feature.geometry.type !== 'Polygon') return undefined;
    const ring = feature.geometry.coordinates[0];
    return ring && ring.length >= 4 ? ring : undefined;
}

/** A ring's larger side on screen. */
function ringPx(ring: readonly ProjectedPosition[], context: PaintContext): number {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const [x, y] of ring) {
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
    }
    return Math.max(maxX - minX, maxY - minY) / context.resolution;
}

/**
 * The scale text set in a break of an outline is drawn at, or `0`, when the outline is drawn
 * whole. The outline and its text are separate features on OpenLayers, so both halves ask this
 * from the same ring; the break used to be cut at whatever size the zoom gave while the
 * legibility floor took the text, leaving empty breaks in the outline.
 *
 * `held` text is floored at the legibility minimum and goes only once the ring is too small to
 * carry it (the abbreviation, the dose); otherwise it keeps its own size and goes, break and
 * all, below the floor (the zone numbers, like the letters in a ring task). @see heldTextScale
 */
function breakTextScale(feature: PaintFeature, context: PaintContext, text: string, ring: readonly ProjectedPosition[], held: boolean): number {
    const rule = held ? heldTextScale : letterInGapScale;
    return rule(scaleOf(feature, context), textWidth(context, text, fontStyle, 1), BASE_FONT_SIZE_PX, ringPx(ring, context));
}

/**
 * Half the break each label needs, in projected meters. The padding shrinks with the text, as
 * every gap beside a label does. @see labelGapPx
 */
function halfBreak(context: PaintContext, label: string, scale: number): number {
    return ((textWidth(context, label, fontStyle, scale) + labelGapPx(GAP_PADDING_PX, scale) * 2) / 2) * context.resolution;
}


/**
 * A ring cut at each of `angles`, with the point in the middle of each gap.
 *
 * The single primitive under all of this: everything below differs only in how many
 * bearings it passes and what text it sets in the resulting gaps.
 *
 * Each run is the ring's own vertices between two gaps, plus the exact points where each gap
 * starts and stops, so a run holds no more points than the ring does.
 */
export function breakRingAt(
    ring: readonly ProjectedPosition[],
    center: ProjectedPosition,
    angles: readonly number[],
    halfGapMap: number,
): {runs: ProjectedPosition[][]; spots: ProjectedPosition[]} {
    const crossings = angles
        .map(angle => crossingAt(ring, center, angle))
        .filter((d): d is number => d !== undefined);

    const spots = crossings
        .map(d => alongRing(ring, d)?.point)
        .filter((p): p is ProjectedPosition => p !== undefined);

    const breaks = crossings.map(d => [d - halfGapMap, d + halfGapMap] as const);
    return {runs: ringWithBreaks(ring, breaks), spots};
}

/** The label mark this family sets in a gap, always upright. @see cardinalLabelPaint */
function breakLabel(at: ProjectedPosition, text: string, color: string, scale: number): Paint {
    return {
        geometry: {type: 'Point', coordinates: at},
        text: {
            text,
            font: fontStyle,
            fill: color,
            halo: {color: getLabelHaloColor(), widthPx: HALO_WIDTH},
            align: 'center',
            baseline: 'middle',
            scale,
        },
    };
}

/** Straight up: the one break the contour line cuts sits at the top of the shape. */
const NORTH = [Math.PI / 2] as const;

/**
 * APP-06 272200 radiation dose rate contour line: an ordinary area outline broken once at
 * the top, with the dose set in the break.
 *
 * The text is the operator's, not a fixed abbreviation — the Example reads "30 CGH" — so
 * an unlabelled contour draws an unbroken ring rather than an empty notch.
 */
export function contourLineBoundaryPaint(): CardinalPaint {
    return (feature, context) => {
        const ring = outerRing(feature);
        if (!ring) return [];

        const color = lineColorOf(feature);
        const stroke = {color, widthPx: LINE_WIDTH()};
        const text = contourDose(feature);
        if (!text) return [{geometry: {type: 'LineString', coordinates: ring}, stroke}];

        const scale = breakTextScale(feature, context, text, ring, true);
        if (scale === 0) return [{geometry: {type: 'LineString', coordinates: ring}, stroke}];
        const {runs} = breakRingAt(ring, ringCenter(ring), NORTH, halfBreak(context, text, scale));
        return [{geometry: {type: 'MultiLineString', coordinates: runs}, stroke}];
    };
}

/**
 * The dose that goes in the break, from field **H**.
 *
 * 272200's Template carries one lettered box and it is `H`; the Example fills it with
 * `30 CGH`. It read `designation`, which put an amplifier on the symbol
 * that no plate asks for and left the one it does ask for with nowhere to go.
 *
 * **Both halves of the symbol read this**, because one sizes the gap in the outline and the
 * other fills it: if they ever read different fields the ring breaks around text that is
 * not there. That is the whole reason it is a function and not two expressions.
 */
/**
 * The dose a contour line prints in its break: field T, the only box MIL-STD-2525E Change 1
 * Table L-XVIII gives 272200 (its example reads `30cGy`, `100cGy`, `300cGy`).
 *
 * APP-06 Table 8-19 boxes it H, and earlier versions of this library offered H, so a file may
 * carry the dose there; H is still read when T is empty.
 */
function contourDose(feature: PaintFeature): string {
    const dose = (feature.properties.designation ?? '').trim() || (feature.properties.additionalInfo ?? '').trim();
    return amplifierText(feature, dose);
}

/** The dose in that break, over whatever the area's ordinary label paint drew. */
export function contourLineLabelPaint(base: CardinalPaint): CardinalPaint {
    return (feature, context) => {
        const paints = base(feature, context);
        const ring = feature.ring;
        const text = contourDose(feature);
        if (!ring || ring.length < 4 || !text) return paints;

        const scale = breakTextScale(feature, context, text, ring, true);
        if (scale === 0) return paints;
        const {spots} = breakRingAt(ring, ringCenter(ring), NORTH, halfBreak(context, text, scale));
        // The dose is what the operator typed, so it is an amplifier and follows the
        // host's "label text uses hostility" choice. It was taking the line colour, which
        // made it red on a hostile contour whatever the host had set. @see labelColorOf
        for (const at of spots) paints.push(breakLabel(at, text, labelColorOf(feature), scale));
        return paints;
    };
}

/** Straight out to the right: where both zone rings carry their number. */
const EAST = [0] as const;

/**
 * APP-06 272100 minimum safe distance zone and 272101 its multiple-strike form: two nested
 * rings, each broken on the **same side** with its number in the gap.
 *
 * The generator hands both graphics over in the same shape — a two-part MultiLineString,
 * inner ring first — so one paint serves both, which is the point of building them
 * together. The numbers are the symbol rather than an amplifier: they say which ring is
 * which, and a zone drawn without them is two anonymous outlines.
 */
export function nestedZonePaint(): CardinalPaint {
    return (feature, context) => {
        const geometry = feature.geometry;
        if (geometry.type !== 'MultiLineString') return [];

        const color = lineColorOf(feature);
        const stroke = {color, widthPx: LINE_WIDTH()};
        const paints: Paint[] = [];
        // Both numbers are asked against the inner ring, so they go together and the zone
        // closes into two plain rings rather than keeping one number.
        const inner = geometry.coordinates[0];

        geometry.coordinates.slice(0, 2).forEach((ring, index) => {
            const text = String(index + 1);
            const scale = breakTextScale(feature, context, '2', inner, false);
            if (scale === 0) {
                paints.push({geometry: {type: 'LineString', coordinates: ring}, stroke});
                return;
            }
            // Both rings are shot from the *inner* ring's centre, so the two gaps line up
            // radially and the numbers read outward as a pair rather than drifting apart
            // on an off-centre outer ring.
            const center = ringCenter(geometry.coordinates[0]);
            // East, unless that part of the ring is off screen: then the nearest part in view,
            // the gap and its number together. @see ringDirectionInView
            const [dx, dy] = ringDirectionInView(ring, center, [1, 0], context);
            const angles = dx === 1 && dy === 0 ? EAST : [Math.atan2(dy, dx)];
            const {runs, spots} = breakRingAt(ring, center, angles, halfBreak(context, text, scale));
            paints.push({geometry: {type: 'MultiLineString', coordinates: runs}, stroke});
            // `color` is the LINE colour and belongs to the ring, not to the number set
            // in its gap. The zone numbers are text, so they follow the host's setting like
            // every other label; passing the line colour made them red on a hostile zone
            // with the setting off.
            for (const at of spots) paints.push(breakLabel(at, text, labelColorOf(feature), scale));
        });
        return paints;
    };
}

/** The outline, broken at the four cardinal points. */
export function cardinalBoundaryPaint(label: string): CardinalPaint {
    return (feature, context) => {
        const ring = outerRing(feature);
        const color = lineColorOf(feature);
        if (!ring) return [];

        const scale = breakTextScale(feature, context, label, ring, true);
        if (scale === 0) return [{geometry: {type: 'LineString', coordinates: ring}, stroke: {color, widthPx: LINE_WIDTH()}}];
        const center = ringCenter(ring);
        const half = halfBreak(context, label, scale);

        const breaks = CARDINALS
            .map(angle => crossingAt(ring, center, angle))
            .filter((d): d is number => d !== undefined)
            .map(d => [d - half, d + half] as const);

        return [{
            geometry: {type: 'MultiLineString', coordinates: ringWithBreaks(ring, breaks)},
            stroke: {color, widthPx: LINE_WIDTH()},
        }];
    };
}

/**
 * Where a ray from the ring's centre at `angle` meets the outline, as a point.
 *
 * The two halves — the distance along the ring, then the point at that distance — are
 * what `cardinalLabelPaint` walks below. Exported whole because the action areas want the
 * same crossing for a mark of their own, and duplicating the ray/segment solve is how two
 * marks end up in slightly different places. @see actionAreaLabelPaint
 */
export function ringCrossingPoint(
    ring: readonly ProjectedPosition[],
    center: ProjectedPosition,
    angle: number,
): ProjectedPosition | undefined {
    const at = crossingAt(ring, center, angle);
    return at === undefined ? undefined : alongRing(ring, at)?.point;
}

/**
 * The abbreviation in each of the four breaks, over whatever the area's ordinary label
 * paint already drew in the middle.
 *
 * The text is **horizontal**, not laid along the outline it interrupts. Rotating it to
 * the edge looks like the obvious choice and is not what the plate draws: APP-06's own
 * example puts all four upright, and on a shape with vertical sides the rotated version
 * reads bottom-to-top, which no other label in this library does.
 */
export function cardinalLabelPaint(label: string, base: CardinalPaint): CardinalPaint {
    return (feature, context) => {
        const paints = base(feature, context);
        const ring = feature.ring;
        if (!ring || ring.length < 4) return paints;

        const scale = breakTextScale(feature, context, label, ring, true);
        if (scale === 0) return paints;
        const center = ringCenter(ring);
        // The label colour, not the line colour: the abbreviation is text, and follows the
        // host's label-colour setting as the zone numbers and the dose do. @see labelColorOf
        const color = labelColorOf(feature);

        for (const angle of CARDINALS) {
            const at = crossingAt(ring, center, angle);
            if (at === undefined) continue;
            const spot = alongRing(ring, at);
            if (!spot) continue;
            paints.push({
                geometry: {type: 'Point', coordinates: spot.point},
                text: {
                    text: label,
                    font: fontStyle,
                    fill: color,
                    halo: {color: getLabelHaloColor(), widthPx: HALO_WIDTH},
                    align: 'center',
                    baseline: 'middle',
                    scale,
                },
            });
        }
        return paints;
    };
}
