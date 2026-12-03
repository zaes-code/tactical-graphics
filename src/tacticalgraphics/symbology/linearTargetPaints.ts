/**
 * # The linear targets
 *
 * Linear target, linear smoke target and final protective fire: a stretchable
 * middle with a perpendicular cap at each end — an "H" lying on its side — with
 * the designation above the line and a stack of amplifiers below it.
 *
 * One builder, three names, differing only in what goes in the stack.
 */

import type {Paint, PaintContext, PaintFeature, ProjectedPosition} from '../core/paint';
import {BASE_FONT_SIZE_PX} from '../core/config';
import {HALO_WIDTH, LINE_WIDTH, fontStyle, getLabelHaloColor} from '../core/symbology';
import {TacticalGraphicName} from '../core/type';
import {offsetAbove, offsetBelow, uprightRotation} from './decorations';
import {midSegmentInView} from './viewFollow';
import {labelGapPx} from './labelFit';
import {amplifierDash, amplifierText, getFullLabel, lineColorOf, scaleOf, labelColorOf} from './paintFunctions';

/** Half-height of the end caps, in screen pixels **at the drawing resolution**. */
const BAR_HALF_PX = 14;
/** Gap between the line and the nearest edge of a label, at full size. @see labelGapPx */
const LABEL_GAP_PX = 8;
/**
 * Extra push on the first below-line label.
 *
 * `baseline: 'bottom'` — used by the name above the line — reserves descender
 * space below the baseline, so a name with no descenders floats further from the
 * line than its anchor suggests. The labels below use `baseline: 'top'`, which
 * sits right at the anchor with no equivalent reserve, so without this the gap
 * below looks tighter than the gap above.
 */
const DESCENDER_COMPENSATE_PX = 4;
/** Vertical spacing between stacked below-line labels. */
const LINE_HEIGHT_PX = 20;

/**
 * The shared body: the sideways H, the designation above, and a stack below.
 *
 * **The end caps are sized against `drawingResolution`, not the current one.**
 * That makes them a fixed size in *map units* once drawn, so they scale with the
 * map like the rest of the symbol rather than holding a constant screen size. It
 * is deliberately unlike the decorations elsewhere in this module, and matches
 * what the graphic did before the port.
 */
function linearTargetPaints(
    feature: PaintFeature,
    context: PaintContext,
    nameLabel: string,
    belowLines: string[],
): Paint[] {
    const geometry = feature.geometry;
    if (geometry.type !== 'LineString') return [];
    const coords = geometry.coordinates;
    if (coords.length < 2) return [];

    // MIL-STD-2525E Line1: two anchor points or more, so the line is the whole path and each
    // end bar stands square to its own end segment.
    const path = coords.filter((p, i) => i === 0 || p[0] !== coords[i - 1][0] || p[1] !== coords[i - 1][1]);
    if (path.length < 2) return [];

    const drawRes = feature.drawingResolution ?? context.resolution;
    const barHalfMap = BAR_HALF_PX * drawRes;
    const endBar = (at: ProjectedPosition, from: ProjectedPosition, to: ProjectedPosition): ProjectedPosition[] => {
        const len = Math.hypot(to[0] - from[0], to[1] - from[1]);
        // Counter-clockwise perpendicular unit vector.
        const px = -(to[1] - from[1]) / len;
        const py = (to[0] - from[0]) / len;
        return [[at[0] + px * barHalfMap, at[1] + py * barHalfMap], [at[0] - px * barHalfMap, at[1] - py * barHalfMap]];
    };
    const last = path.length - 1;

    // Posted once at the center of the line (2525E Table L-XIV), measured along the path.
    const lengths = path.slice(1).map((p, i) => Math.hypot(p[0] - path[i][0], p[1] - path[i][1]));
    let half = lengths.reduce((sum, l) => sum + l, 0) / 2;
    let index = 0;
    while (index < lengths.length - 1 && half > lengths[index]) half -= lengths[index++];
    // The middle of what is on screen when the line's own middle is not. @see midSegmentInView
    const scale = scaleOf(feature, context);
    const gapPx = labelGapPx(LABEL_GAP_PX, scale);
    const placed = midSegmentInView(path, {index, t: half / lengths[index]}, context, {
        alongPx: (context.measureText(nameLabel, fontStyle) * scale) / 2,
        acrossPx: gapPx + (BASE_FONT_SIZE_PX + belowLines.length * LINE_HEIGHT_PX) * scale,
    });
    const start = path[placed.index];
    const end = path[placed.index + 1] ?? path[placed.index];
    const center: ProjectedPosition = [start[0] + (end[0] - start[0]) * placed.t, start[1] + (end[1] - start[1]) * placed.t];

    const paints: Paint[] = [{
        geometry: {
            type: 'MultiLineString',
            coordinates: [path, endBar(path[0], path[0], path[1]), endBar(path[last], path[last - 1], path[last])],
        },
        stroke: {color: lineColorOf(feature), widthPx: LINE_WIDTH(), dashPx: amplifierDash(feature)},
    }];

    const rotation = uprightRotation(start, end);

    const text = (at: ProjectedPosition, value: string, baseline: 'top' | 'bottom'): Paint => ({
        geometry: {type: 'Point', coordinates: at},
        text: {
            text: value,
            font: fontStyle,
            fill: labelColorOf(feature),
            halo: {color: getLabelHaloColor(), widthPx: HALO_WIDTH},
            rotation,
            align: 'center',
            baseline,
            scale,
        },
    });

    if (nameLabel) {
        paints.push(text(offsetAbove(center, start, end, context.resolution, gapPx), nameLabel, 'bottom'));
    }

    belowLines.forEach((line, i) => {
        if (!line) return;
        const offsetPx = gapPx + DESCENDER_COMPENSATE_PX * scale + i * LINE_HEIGHT_PX * scale;
        paints.push(text(offsetBelow(center, start, end, context.resolution, offsetPx), line, 'top'));
    });

    return paints;
}

/** Linear target: designation above the line, nothing below. */
export function linearTargetPaint(name: TacticalGraphicName): (f: PaintFeature, c: PaintContext) => Paint[] {
    return (feature, context) =>
        linearTargetPaints(feature, context, getFullLabel(name, feature.properties.designation ?? ''), []);
}

/** Linear smoke target: as above, with "SMOKE" below the line. */
export function linearSmokeTargetPaint(name: TacticalGraphicName): (f: PaintFeature, c: PaintContext) => Paint[] {
    return (feature, context) =>
        linearTargetPaints(feature, context, getFullLabel(name, feature.properties.designation ?? ''), ['SMOKE']);
}

/**
 * Final protective fire: the **name alone** on top — no prefix — with "FPF", the
 * secondary designation and the weapon stacked underneath.
 *
 * The prefix placement is the one thing that distinguishes it from its two
 * siblings: `getLabel` returns "FPF", but the plate puts that word in the stack
 * below rather than beside the name, so the top line is the operator's text only.
 */
export function finalProtectiveFirePaint(): (f: PaintFeature, c: PaintContext) => Paint[] {
    return (feature, context) => {
        const {designation, secondDesignation, weapon} = feature.properties;
        // 'FPF' is the symbol and the second designation names the target; the weapon is
        // an annotation on both, so only it goes when the graphic is showing its name only.
        const belowLines = ['FPF', secondDesignation ?? '', amplifierText(feature, weapon ?? '')].filter(s => s.length > 0);
        // Not trimmed: matching the original exactly, so the port cannot change what
        // an operator's trailing space does.
        return linearTargetPaints(feature, context, designation ?? '', belowLines);
    };
}
