/**
 * # The bespoke line graphics
 *
 * The Lines-category graphics whose symbol is more than a stroke and two end
 * labels: direction arrows, routes with traffic markers, linear targets, and the
 * rest of `LineGraphicBase`'s style switch.
 *
 * Same rules as everywhere in `symbology/`: planar Euclidean math in EPSG:3857
 * meters, no DOM, screen sizes as `px x resolution`.
 */

import type {Paint, PaintContext, PaintFeature, ProjectedPosition} from '../core/paint';
import {HALO_WIDTH, LINE_WIDTH, fontStyle, getLabelHaloColor} from '../core/symbology';
import {BASE_FONT_SIZE_PX} from '../core/config';
import { TacticalGraphicName} from '../core/type';
import {cutGapAlongPath, offsetBelow, pathLength, splitAtCorners, textWidth, uprightFlipped, uprightRotation} from './decorations';
import {amplifierDash, asAmplifier, getFullLabel, showsEny, legibleDesignation, lineColorOf, scaleOf, labelColorOf} from './paintFunctions';
import {areaDateLabel} from './areaLabelPaints';
import {strokeParts} from './dashFit';
import {distanceAlongPath, offsetPath, textOnPath} from './curvedText';
import {distanceInView, pointAlong} from './viewFollow';
import {labelGapPx} from './labelFit';

type LinePaint = (feature: PaintFeature, context: PaintContext) => Paint[];

/** A text mark, with the halo every label carries. */
function label(
    feature: PaintFeature, at: ProjectedPosition,
    text: string,
    scale: number,
    extra: {rotation?: number; align?: 'left' | 'right' | 'center'; baseline?: 'top' | 'middle' | 'bottom'} = {},
): Paint {
    return {
        geometry: {type: 'Point', coordinates: at},
        text: {
            text,
            font: fontStyle,
            fill: labelColorOf(feature),
            halo: {color: getLabelHaloColor(), widthPx: HALO_WIDTH},
            align: extra.align ?? 'center',
            baseline: extra.baseline ?? 'middle',
            rotation: extra.rotation,
            scale,
        },
    };
}

/** The segment and fraction `distance` along `path`, clamped to its ends. */
function locateAlong(path: ProjectedPosition[], distance: number): {index: number; t: number} {
    let left = Math.max(0, distance);
    for (let i = 0; i < path.length - 1; i++) {
        const length = Math.hypot(path[i + 1][0] - path[i][0], path[i + 1][1] - path[i][1]);
        if (left <= length || i === path.length - 2) return {index: i, t: length === 0 ? 0 : Math.min(1, left / length)};
        left -= length;
    }
    return {index: 0, t: 0};
}

/** Clearance between the arrowhead's wing base and the start of the text. */
const ARROW_LABEL_CLEARANCE_PX = 10;
/** Gap between the designation and an "ENY" prefix set behind it. */
const ARROW_ENY_GAP_PX = 36;
/** Clearance either side of the text in the break cut for it, in screen pixels. */
const ARROW_TEXT_BREAK_PAD_PX = 4;
/** How far below the line the date-time group sits, before the label scale is applied. */
const ARROW_DTG_OFFSET_PX = 20;
/** How far below the first the second line of a stacked date pair sits, before the label scale is applied. */
const ARROW_DTG_LINE_PX = BASE_FONT_SIZE_PX * 1.2;

/**
 * The four direction-of-attack arrows: main, supporting, aviation, and the main
 * attack's feint.
 *
 * Sub-line `[0]` is the drawn route and dashes when planned; everything after it —
 * the arrowhead, the feint's dashes, the aviation bow-tie — is drawn solid,
 * because those are *symbol*, not status. Aviation's two bow-tie rings are closed
 * and filled.
 *
 * **The labels sit behind the arrowhead and read away from it.** The anchor is a
 * fixed clearance back from the midpoint of the arrowhead's wing base, and the
 * text alignment is chosen from which way the arrow points on screen, so the text
 * extends backward along the line whether the operator drew left-to-right or
 * right-to-left. Without that the designation runs over its own arrowhead.
 *
 * "ENY" is set further back still, cleared by the designation's own measured
 * width, on every hostile variant: each of APP-06 140601, 140602, 140603 and 140605 boxes
 * N behind T, and their Enemy examples read `ENY MAIN`. It used to be the supporting
 * attack's alone.
 *
 * **The text sits in a break of the line**, as each of the four templates draws its T box:
 * the shaft is cut from just ahead of the designation to just behind `ENY`.
 */
export function directionArrowPaint(name: TacticalGraphicName): LinePaint {
    const paint = directionArrowPaintWithShaft(name);
    if (name !== TacticalGraphicName.AviationDirectionOfAttack) return paint;
    return (feature, context) => {
        const paints = paint(feature, context);
        const rings = feature.geometry.type === 'MultiLineString' ? feature.geometry.coordinates.slice(2, 4) : [];
        if (paints.length > 0 && rings.length === 2 && rings.every(ring => ring.length >= 3)) {
            paints[0] = {...paints[0], geometry: shaftOutsideBowtie(paints[0].geometry, rings[0], rings[1])};
        }
        return paints;
    };
}

/**
 * The shaft with the stretch through 140601's bow-tie taken out. Both Templates draw the bow-tie
 * hollow with the line meeting it at the two bases and not running on between them, so a shaft
 * drawn through would show inside both triangles. Each ring starts with its base, `[top, bottom,
 * apex]`, so the span to drop runs from the middle of one base to the middle of the other.
 */
export function shaftOutsideBowtie(geometry: Paint['geometry'], left: ProjectedPosition[], right: ProjectedPosition[]): Paint['geometry'] {
    const runs: ProjectedPosition[][] =
        geometry.type === 'LineString' ? [geometry.coordinates] : geometry.type === 'MultiLineString' ? geometry.coordinates : [];
    if (runs.length === 0) return geometry;
    const a: ProjectedPosition = [(left[0][0] + left[1][0]) / 2, (left[0][1] + left[1][1]) / 2];
    const b: ProjectedPosition = [(right[0][0] + right[1][0]) / 2, (right[0][1] + right[1][1]) / 2];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length === 0) return geometry;
    const ux = (b[0] - a[0]) / length;
    const uy = (b[1] - a[1]) / length;
    // Off the axis by more than this, a point is not on the bow-tie's stretch of the shaft.
    const tolerance = length * 1e-3;
    const along = (p: ProjectedPosition) => ((p[0] - a[0]) * ux + (p[1] - a[1]) * uy) / length;
    const across = (p: ProjectedPosition) => Math.abs((p[0] - a[0]) * uy - (p[1] - a[1]) * ux);
    // A stretch is hidden when it runs along the axis inside the span; one that only crosses it is not.
    const hidden = (from: ProjectedPosition, to: ProjectedPosition) => {
        const middle = along([(from[0] + to[0]) / 2, (from[1] + to[1]) / 2]);
        return across(from) <= tolerance && across(to) <= tolerance && middle > 1e-9 && middle < 1 - 1e-9;
    };

    const out: ProjectedPosition[][] = [];
    for (const run of runs) {
        let current: ProjectedPosition[] = [];
        const close = () => {
            if (current.length > 1) out.push(current);
            current = [];
        };
        for (let i = 0; i < run.length - 1; i++) {
            const p = run[i];
            const q = run[i + 1];
            // Split the segment where it crosses either end of the span, then keep what is outside.
            const tp = along(p);
            const tq = along(q);
            const cuts = [0, 1]
                .filter(t => (tp - t) * (tq - t) < 0)
                .map(t => (t - tp) / (tq - tp))
                .sort((x, y) => x - y);
            const stops = [0, ...cuts, 1];
            for (let k = 0; k < stops.length - 1; k++) {
                const lerp = (f: number): ProjectedPosition => [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f];
                const from = lerp(stops[k]);
                const to = lerp(stops[k + 1]);
                if (hidden(from, to)) {
                    close();
                    continue;
                }
                if (current.length === 0) current.push(from);
                current.push(to);
            }
        }
        close();
    }
    return out.length === 1 ? {type: 'LineString', coordinates: out[0]} : {type: 'MultiLineString', coordinates: out};
}

function directionArrowPaintWithShaft(name: TacticalGraphicName): LinePaint {
    return (feature, context) => {
        if (feature.geometry.type !== 'MultiLineString') return [];
        const allCoords = feature.geometry.coordinates;
        const baseCoords = allCoords[0];
        const arrowCoords = allCoords[1];
        if (!baseCoords) return [];

        const color = lineColorOf(feature);
        const shaft: Paint = {
            geometry: {type: 'LineString', coordinates: baseCoords},
            stroke: {color, widthPx: LINE_WIDTH(), dashPx: amplifierDash(feature)},
        };
        const paints: Paint[] = [shaft];

        if (allCoords.length > 1) {
            // The feint's chevron is dashed as the symbol. @see DASHED_PARTS
            paints.push(...strokeParts(name, allCoords.slice(1), {color, widthPx: LINE_WIDTH()}, 1));
        }

        // The aviation bow-tie (the two closed rings at indices 2 and 3) is outlined, not filled:
        // both Templates draw it hollow (MIL-STD-2525E p492, APP-6(E) p478), and so does 2525E's
        // Example. Only APP-6(E)'s Examples fill it, and an Example does not override its Template.

        if (baseCoords.length < 2 || !arrowCoords || arrowCoords.length < 3) return paints;

        const p1 = baseCoords[baseCoords.length - 2];
        const p2 = baseCoords[baseCoords.length - 1];
        const dx = p2[0] - p1[0];
        const dy = p2[1] - p1[1];
        const lineLen = Math.hypot(dx, dy);
        if (lineLen === 0) return paints;

        const ux = dx / lineLen;
        const uy = dy / lineLen;

        // `computeArrowheadPoints` returns [leftWing, tip, rightWing].
        const leftWing = arrowCoords[0];
        const rightWing = arrowCoords[2];
        const rotation = uprightRotation(p1, p2);
        const scale = scaleOf(feature, context);
        // Gaps beside the text shrink with it. @see labelGapPx
        const clearance = labelGapPx(ARROW_LABEL_CLEARANCE_PX, scale) * context.resolution;
        const enyGapPx = labelGapPx(ARROW_ENY_GAP_PX, scale);
        const behindHead: ProjectedPosition = [
            (leftWing[0] + rightWing[0]) / 2 - ux * clearance,
            (leftWing[1] + rightWing[1]) / 2 - uy * clearance,
        ];
        const align: 'left' | 'right' = !uprightFlipped(p1, p2) ? 'right' : 'left';

        const nameText = getFullLabel(name, feature.properties.designation ?? '');
        const dateText = areaDateLabel(feature);
        const showEny = showsEny(feature);

        /*
         * `ENY` is the only prefix these arrows carry, and it is set apart from the name rather
         * than joined to it. Too small to read, the name goes and `ENY` takes its place at the
         * anchor, legible, while the arrow is at least twice it. @see legibleDesignation
         */
        const enyFull = ['ENY', nameText].filter(Boolean).join(' ');
        const shown = showEny
            ? legibleDesignation(enyFull, 'ENY', scale, fontStyle, context, pathLength(baseCoords) / context.resolution)
            : {text: enyFull, scale};
        const prefixOnly = shown.text !== enyFull;
        /*
         * **Behind the head, unless that is off screen**, when the words come along the shaft to
         * the nearest place in view; the breaks and the dates are measured from the same place,
         * so they come with them. @see distanceInView
         */
        const labelPx = prefixOnly
            ? (shown.text ? textWidth(context, shown.text, fontStyle, shown.scale) : 0)
            : (nameText ? textWidth(context, nameText, fontStyle, scale) : 0) +
              (showEny ? enyGapPx + textWidth(context, 'ENY', fontStyle, scale) : 0);
        const total = pathLength(baseCoords);
        const naturalFromEnd = (p2[0] - behindHead[0]) * ux + (p2[1] - behindHead[1]) * uy;
        const naturalCenter = total - naturalFromEnd - (labelPx * context.resolution) / 2;
        const center = distanceInView(baseCoords, naturalCenter, labelPx / 2, context);
        const fromEnd = total - center - (labelPx * context.resolution) / 2;
        const anchor: ProjectedPosition = center === naturalCenter ? behindHead : pointAlong(baseCoords, total - fromEnd).at;
        /*
         * **On the shaft, bending with it.** A word ending `backPx` behind the anchor is laid
         * along the drawn route, so on a short last leg it follows the turn rather than running
         * straight off the line. Where it fits on the last leg, the straight
         * label is kept. @see textAlongPath
         */
        const onShaft = (straight: Paint, backPx: number): Paint[] =>
            textOnPath(baseCoords, pathLength(baseCoords) - fromEnd - backPx * context.resolution, 'end', straight.text!, context);
        if (prefixOnly) {
            if (shown.text) paints.push(...onShaft(label(feature, anchor, shown.text, shown.scale, {rotation, align}), 0));
        } else if (nameText) {
            paints.push(...onShaft(label(feature, anchor, nameText, scale, {rotation, align}), 0));
        }

        const pad = labelGapPx(ARROW_TEXT_BREAK_PAD_PX, scale) * context.resolution;
        // One break in the shaft, `widthPx` of text ending `backPx` behind the anchor, on `path`
        // whose far end is the shaft's end.
        const cut = (path: ProjectedPosition[], backPx: number, widthPx: number) => {
            const middle = pathLength(path) - fromEnd - (backPx + widthPx / 2) * context.resolution;
            const {index, t} = locateAlong(path, middle);
            return cutGapAlongPath(path, index, t, (widthPx * context.resolution) / 2 + pad);
        };

        if (showEny && !prefixOnly) {
            const nameWidthPx = nameText ? textWidth(context, nameText, fontStyle, scale) : 0;
            const enyWidthPx = textWidth(context, 'ENY', fontStyle, scale);
            const back = (nameWidthPx + enyGapPx) * context.resolution;
            paints.push(...onShaft(label(feature, [anchor[0] - ux * back, anchor[1] - uy * back], 'ENY', scale, {rotation, align}), nameWidthPx + enyGapPx));
            /*
             * **Two breaks, with the shaft running between them.** Each of 140601-140605 boxes
             * N and T separately on the line, `A —N—T—>`, so `ENY` and the name are two words
             * on the shaft rather than one gap with nothing in its middle.
             */
            const eny = cut(baseCoords, nameWidthPx + enyGapPx, enyWidthPx);
            const outline = [...splitAtCorners(eny.before)];
            if (nameText) outline.push(...cut(eny.after, 0, nameWidthPx).outline);
            else outline.push(eny.after);
            shaft.geometry = {type: 'MultiLineString', coordinates: outline.filter(run => run.length > 1 && pathLength(run) > 0)};
        } else {
            const textPx = prefixOnly
                ? (shown.text ? textWidth(context, shown.text, fontStyle, shown.scale) : 0)
                : (nameText ? textWidth(context, nameText, fontStyle, scale) : 0);
            if (textPx > 0) shaft.geometry = {type: 'MultiLineString', coordinates: cut(baseCoords, 0, textPx).outline};
        }

        if (dateText) {
            // Measured from the anchor's place on the route, which a short last leg can put on an
            // earlier leg than the one `below` was offset from.
            const {index, t} = locateAlong(baseCoords, pathLength(baseCoords) - fromEnd);
            const [ra, rb] = [baseCoords[index], baseCoords[index + 1]];
            const onRoute: ProjectedPosition = [ra[0] + (rb[0] - ra[0]) * t, ra[1] + (rb[1] - ra[1]) * t];
            /*
             * **`W -` over `W1`, each line following the route** (R-009). A run along a path
             * cannot break, so the pair is laid as two runs, the second one line further below.
             * Each is offset to the middle of its text, since the glyphs are centred on their path.
             */
            dateText.split('\n').forEach((line, i) => {
                const at = offsetBelow(anchor, p1, p2, context.resolution, (ARROW_DTG_OFFSET_PX + i * ARROW_DTG_LINE_PX) * scale);
                const straight = asAmplifier(label(feature, at, line, scale, {rotation, align, baseline: 'top'}));
                const offsetPx = (ARROW_DTG_OFFSET_PX + i * ARROW_DTG_LINE_PX + BASE_FONT_SIZE_PX / 2) * scale;
                const below = offsetBelow(anchor, p1, p2, context.resolution, offsetPx);
                const under = offsetPath(baseCoords, [below[0] - anchor[0], below[1] - anchor[1]]);
                paints.push(...textOnPath(under, distanceAlongPath(under, onRoute), 'end', straight.text!, context));
            });
        }

        return paints;
    };
}
