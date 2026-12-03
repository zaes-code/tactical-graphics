/**
 * # The air-coordinating corridors
 *
 * Air corridor, low-level transit route, minimum-risk route, safe lane, special
 * corridor, standard-use Army aircraft flight route, transit corridor and
 * unmanned-aircraft corridor. Eight names, one shape: a pair of rails with a
 * circle at each turning point, `ACP` over `n` in every circle, the designation along
 * each leg, and a block of properties above the first leg, between PT 1 and PT 2.
 * The circles are optional (`corridorControlPoints`); without them the rails meet at
 * each bend.
 *
 * **Every piece of text here stays in the label color, including on a hostile
 * corridor.** FM 1-02.2 colors the *lines* of a control measure by standard
 * identity — the rails and the circle strokes — while text amplifiers stay black.
 * Table 5-3's enemy boundary is the reference: red line, black labels.
 */

import type {Paint, PaintContext, PaintFeature, ProjectedPosition, TextKind} from '../core/paint';
import {paintGeometryMembers} from '../core/paint';
import {
    HALO_WIDTH,
    LINE_WIDTH,
    formatAltitude,
    formatDistance,
    fontStyle,
    getLabelHaloColor,
    graphicLabelScale,
} from '../core/symbology';
import {BASE_FONT_SIZE_PX, getCorridorControlPoints} from '../core/config';
import {TacticalGraphicName, getLabel} from '../core/type';
import {pathLength, textWidth} from './decorations';
import {getFullLabel, groundPixels, legibleDesignation, lineColorOf, scaleOf, labelColorOf} from './paintFunctions';
import {capLabelToSpan} from './labelFit';
import {insetView, midSegmentInView, visibleStretch} from './viewFollow';

/** Assumed circle radius when the real one is unknown, in screen pixels. */
const ACP_FALLBACK_RADIUS_PX = 12 * 0.95;
/** Share of the circle's diameter the "ACP n" label may span. */
const ACP_TEXT_FRACTION = 0.8;
const ACP_PADDING_PX = 4;
/**
 * Clear space between the first leg's rail and the amplifier block, in screen pixels at the
 * label's own scale, so the gap looks the same however large the text is.
 */
const INFO_BLOCK_GAP_PX = 14;

/**
 * Share of the corridor's width the designation's **height** may take.
 *
 * The text is drawn rotated along the corridor, so the dimension that has to fit between
 * the rails is its height — the length is held by the leg instead. This used to cap the
 * label's *width* at 1.4 of the corridor width and call that a proxy for the height, which
 * only works while the label's aspect ratio is bounded: a width cap divides by the text's
 * natural width, so the answer shrinks with every character added.
 *
 * At 7 characters (`AC BLUE`) the proxy gave a legible 0.79. At 15 (`AC CORRIDOR ONE`) on
 * a corridor 25 px wide it gave **0.23** — a four-pixel-tall label, correctly inside its
 * rails and impossible to read. The height is what the rule was always about, so it is
 * what is measured; the result no longer depends on how long the name is.
 */
const LEG_LABEL_HEIGHT_SHARE = 0.7;

/**
 * Scale for an "ACP n" label: as large as its circle holds, and no larger.
 *
 * - With the circle's real rendered radius, the label is fitted inside it and capped at the
 *   size-proportional scale, so a wide corridor gets a big label and a narrow one a small
 *   label, down to nothing. The legibility floor then takes away one too small to read.
 * - Without it, the label is fitted to an assumed circle, capped at the zoom-anchored scale.
 *
 * There used to be a floor here too, the assumed-circle fit, kept so a narrow corridor stayed
 * labeled at all. It let the label overrun a circle a few pixels across, and at a low zoom
 * its fit went **negative**, which MapLibre drew as an "ACP" the size of the world. A label
 * leaving its graphic is now the worse of the two. @see withLegibleText
 *
 * Pass `circleRadiusPx` / `proportionalScale` only when the graphic stamps a size.
 */
export function acpLabelScale(
    context: PaintContext,
    text: string,
    font: string,
    zoomScale: number,
    circleRadiusPx?: number,
    proportionalScale?: number,
): number {
    const textWidthAt1 = textWidth(context, text, font, 1);
    if (circleRadiusPx === undefined || proportionalScale === undefined) {
        return Math.max(0, Math.min(zoomScale, (ACP_FALLBACK_RADIUS_PX * zoomScale * 2.5 - ACP_PADDING_PX) / textWidthAt1));
    }

    const circleMaxWidth = Math.max(0, circleRadiusPx * 2 * ACP_TEXT_FRACTION - ACP_PADDING_PX);
    return Math.max(0, Math.min(proportionalScale, circleMaxWidth / textWidthAt1));
}

/**
 * Renders the AM (width) amplifier.
 *
 * Stored as bare meters because the properties dialog's Width input accepts digits
 * only, so the unit is presentation and is added here. Anything non-numeric — feet,
 * free text, an imported value — is shown verbatim rather than mangled.
 *
 * **The same words as every other distance in this library**, which is a deliberate
 * departure from doctrine rather than an oversight. It used to print raw meters with
 * thousands separators, so a corridor read `391,357.585 M` — three decimal places of a
 * meter, in a number nobody measures a corridor in. It now goes through
 * `formatDistance`: meters below a kilometer, kilometers above.
 *
 * FM 1-02.2 defines field AM as "a numeric amplifier that displays a minimum, maximum,
 * or specific distance (range, radius, width, or length) **in meters or feet**", capped
 * at 7 characters, and table 5-23's plates render it `1200FT` / `300FT`. Kilometers are
 * not one of the two units it admits — the manual reaches for "km" once in the whole
 * document, in the *speed* amplifier's "kph". Readability won that trade on the operator's
 * call: a 391 km corridor written as `391358M` is a number nobody can take in at a
 * glance, and the quantity is unambiguous either way.
 */
export function formatWidthAmplifier(value: string): string {
    const meters = Number(value);
    return value.trim() !== '' && Number.isFinite(meters) ? formatDistance(meters) : value;
}

/** A text amplifier with the usual halo. */
function amplifier(
    feature: PaintFeature, at: ProjectedPosition,
    text: string,
    scale: number,
    extra: {
        rotation?: number;
        align?: 'left' | 'center' | 'right';
        baseline?: 'top' | 'middle' | 'bottom';
        offsetYPx?: number;
        kind?: TextKind;
    } = {},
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
            offsetYPx: extra.offsetYPx,
            kind: extra.kind,
            scale,
        },
    };
}

/**
 * The corridor's labels: the properties block, the designation on each leg, and
 * "ACP n" in every circle.
 *
 * Painted from the **labels** feature, whose geometry is the MultiPoint of
 * turning points — so `coords[i]` is a circle center and the midpoint of each
 * consecutive pair is a leg.
 */
export function airCorridorLabelPaint(name: TacticalGraphicName): (f: PaintFeature, c: PaintContext) => Paint[] {
    return (feature, context) => {
        const geometry = feature.geometry;
        if (geometry.type !== 'MultiPoint') return [];
        const coords = geometry.coordinates;
        if (!coords.length) return [];

        const props = feature.properties;
        const text = getFullLabel(name, props.designation ?? '');
        const baseScale = scaleOf(feature, context);

        // The ACP labels track the circle rather than the zoom: `graphicSize` is the
        // corridor radius in map units, so dividing by the resolution gives the
        // circle's rendered pixel radius, and the size-proportional scale grows the
        // text from that same number.
        const circleRadiusPx =
            feature.graphicSize && feature.graphicSize > 0 ? groundPixels(feature.graphicSize, feature, context) : undefined;
        const acpScale = graphicLabelScale(feature.graphicSize, feature.drawingResolution, context.resolution);

        const paints: Paint[] = [];

        /*
         * **The designation as it is drawn along the corridor, per leg.**
         *
         * Worked out here rather than in the drawing loop below, because the amplifier
         * block is held to it and the block is drawn first. The block sits *outside* the
         * graphic and the designation sits *on* it, so the designation is the one a reader
         * measures everything else against — an amplifier larger than the symbol's own
         * name reads as the more important of the two, which it is not.
         *
         * **One size for the whole corridor, and only on the legs that can hold it.**
         *
         * Each leg used to get its own answer, because legs differ in length and a label
         * must not overrun the one it lies along. That drew a corridor's own name at as
         * many sizes as it had legs -- measured in the field, one four-leg corridor
         * rendered `AC CORRIDOR BLUE` at 53, 78, 121 and 163 px at a single zoom, which
         * reads as a rendering fault rather than as four labels each politely fitting.
         *
         * A corridor has one name, so it gets one size: the largest any leg can carry,
         * held to the corridor's width. A leg that cannot hold the label at that size is
         * **skipped**, the way a road name appears only where the road has room for it.
         * Sizing to the *shortest* leg instead would be worse -- one stub would shrink
         * the name along the whole corridor.
         *
         * At least one leg always draws: the size is capped by the widest leg's own
         * allowance, so that leg passes the test by construction.
         */
        const radiusPx = circleRadiusPx ?? ACP_FALLBACK_RADIUS_PX;
        const circles = getCorridorControlPoints();
        const legWidthPx = radiusPx * 2;
        // Two dimensions, two caps: the label's length against the leg it runs along --
        // per leg, since legs differ -- and its height against the gap between the rails,
        // which is one number for the whole corridor.
        const heightCap = (legWidthPx * LEG_LABEL_HEIGHT_SHARE) / BASE_FONT_SIZE_PX;
        /*
         * **The run between the circles, not the whole leg.**
         *
         * A leg's endpoints are turning points, and every turning point carries an `ACP n`
         * circle of `radiusPx`. The label is centred on the leg's midpoint, so measuring
         * it against the *whole* leg let it grow straight through the circles at either
         * end -- the closer the circles were to each other, the more of the label they
         * covered. What is actually available is the clear span between them.
         *
         * Zero for a leg whose circles already meet or overlap. `capLabelToSpan` returns
         * the desired scale unchanged for a non-positive span -- reasonable for it, wrong
         * here -- so that case is answered before it is asked: no room means this leg
         * cannot carry the label at any size, which is what a zero says.
         */
        const legClearCaps: number[] = [];
        const legClearPx: number[] = [];
        for (let i = 0; i < coords.length - 1; i++) {
            const legPx = Math.hypot(coords[i + 1][0] - coords[i][0], coords[i + 1][1] - coords[i][1]) / context.resolution;
            const clearPx = circles ? legPx - legWidthPx : legPx;
            legClearPx.push(clearPx);
            legClearCaps.push(clearPx > 0 ? capLabelToSpan(context, text, fontStyle, baseScale, clearPx) : 0);
        }
        const designationScale = legClearCaps.length ? Math.min(heightCap, Math.max(...legClearCaps)) : baseScale;

        /*
         * **`WIDTH` is not on its own a reason to draw the block.**
         *
         * The other five lines are things somebody typed. `width` is not: the holder
         * mirrors the corridor's drawn half-width into the amplifier on every rebuild,
         * and typing a width resizes the corridor to match — so the value can never
         * disagree with the shape, and a block containing nothing else says nothing the
         * corridor does not already say. A freshly drawn corridor got one anyway,
         * reading `WIDTH: 391 km` back at the person who had just dragged it.
         *
         * So the width is counted as a *supporting* line: printed whenever the block is
         * drawn, never the cause of it. Enter a name, an altitude or a DTG and the block
         * appears with the width alongside.
         */
        const corridorName = props.designation?.trim();
        /** The lines somebody typed. One of these is what makes the block worth drawing. */
        const authoredLines: string[] = [];
        if (corridorName) authoredLines.push(`NAME:       ${corridorName}`);
        if (props.minAltitude) authoredLines.push(`MIN ALT:    ${formatAltitude(props.minAltitude, props.altitudeDatum)}`);
        if (props.maxAltitude) authoredLines.push(`MAX ALT:    ${formatAltitude(props.maxAltitude, props.altitudeDatum)}`);
        if (props.startDate) authoredLines.push(`DTG START:  ${props.startDate}`);
        if (props.endDate) authoredLines.push(`DTG END:    ${props.endDate}`);

        // Width keeps its doctrinal place under the name, so the block reads in the same
        // order it always did — it just no longer brings the block into being on its own.
        const infoLines = authoredLines.length ? [...authoredLines] : [];
        if (props.width && infoLines.length) {
            infoLines.splice(corridorName ? 1 : 0, 0, `WIDTH:      ${formatWidthAmplifier(String(props.width))}`);
        }

        if (infoLines.length) {
            const infoText = infoLines.join('\n');
            /*
             * Held to the designation so the block never reads as the more important of
             * the two -- but not to a *zero* designation. When the circles leave no leg
             * able to carry the name, no name is drawn, and the block is the only thing
             * still saying what the corridor is. It sits outside the graphic and cannot
             * collide with anything, so it keeps its own cap instead.
             */
            const blockCeiling = designationScale > 0 ? designationScale : Math.min(heightCap, baseScale);
            const blockScale = Math.min(
                blockCeiling,
                capLabelToSpan(context, infoText, fontStyle, baseScale, pathLength(coords) / context.resolution),
            );
            /*
             * **Above the first leg, between PT 1 and PT 2**, as 2525E p498 and APP-06 draw it.
             * A leg running more east-west than north-south has the block over its upper rail,
             * centred on the leg; a steeper one has it west of the leg, since text over a near
             * vertical leg would sit across it. The clearance follows the rail's slope so a
             * corner of the block never reaches it. A later leg that bends back over the block can
             * still meet it, as it would on the plate.
             */
            const res = context.resolution;
            const [p0, p1] = [coords[0], coords[1] ?? coords[0]];
            const [dx, dy] = [p1[0] - p0[0], p1[1] - p0[1]];
            const legLength = Math.hypot(dx, dy);
            const mid: ProjectedPosition = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2];
            const r = radiusPx * res;
            const halfWidth = (Math.max(...infoLines.map(line => textWidth(context, line, fontStyle, blockScale))) / 2) * res;
            const halfHeight = (infoLines.length * BASE_FONT_SIZE_PX * 1.2 * blockScale * res) / 2;
            const gap = INFO_BLOCK_GAP_PX * blockScale * res;
            const steep = Math.abs(dy) > Math.abs(dx);
            let at: ProjectedPosition;
            let align: 'center' | 'right' = 'center';
            let baseline: 'bottom' | 'middle' = 'bottom';
            if (legLength === 0 || !steep) {
                const cos = legLength === 0 ? 1 : Math.abs(dx) / legLength;
                const tan = legLength === 0 ? 0 : Math.abs(dy) / Math.abs(dx);
                at = [mid[0], mid[1] + r / cos + halfWidth * tan + gap];
            } else {
                const sin = Math.abs(dy) / legLength;
                const cot = Math.abs(dx) / Math.abs(dy);
                at = [mid[0] - r / sin - halfHeight * cot - gap, mid[1]];
                align = 'right';
                baseline = 'middle';
            }
            /*
             * **Zoomed in past the block's place, it comes to the view's west edge** and grows
             * east into it, at its own height held inside the view: the corridor is on screen
             * and its reference detail would otherwise be nowhere. @see PaintContext.view
             */
            const view = insetView(context);
            const offScreen = view && !(at[0] >= view.minX && at[0] <= view.maxX && at[1] >= view.minY && at[1] <= view.maxY);
            const pinned = offScreen && visibleStretch(coords, view)
                ? ([view.minX, Math.min(view.maxY - halfHeight, Math.max(view.minY + halfHeight, at[1]))] as ProjectedPosition)
                : undefined;
            paints.push(amplifier(feature, pinned ?? at, infoText, blockScale, {
                align: pinned ? 'left' : align,
                baseline: pinned ? 'middle' : baseline,
                // The whole block, `NAME:` line included: the corridor already carries its
                // designation along each leg, so hiding the block loses nothing but the
                // reference detail.
                kind: 'amplifier',
            }));
        }

        // `ACP` over `n`, inside the circle, as the plates stack them. Fitted by `ACP`'s width and by
        // the two lines' height, whichever is tighter.
        const acpTwoLineCap = circleRadiusPx === undefined ? Infinity : Math.max(0, (circleRadiusPx * 2 * ACP_TEXT_FRACTION - ACP_PADDING_PX) / (2 * 1.2 * BASE_FONT_SIZE_PX));
        const acpScaleFor = Math.min(acpLabelScale(context, 'ACP', fontStyle, baseScale, circleRadiusPx, acpScale), acpTwoLineCap);
        const acpAt = (index: number): Paint => {
            const labelText = `ACP\n${index + 1}`;
            return {
                geometry: {type: 'Point', coordinates: coords[index]},
                stroke: {color: lineColorOf(feature), widthPx: LINE_WIDTH()},
                text: {
                    text: labelText,
                    font: fontStyle,
                    fill: labelColorOf(feature),
                    halo: {color: getLabelHaloColor(), widthPx: HALO_WIDTH},
                    align: 'center',
                    baseline: 'middle',
                    scale: acpScaleFor,
                },
            };
        };

        for (let i = 0; i < coords.length - 1; i++) {
            const [x0, y0] = coords[i];
            const [x1, y1] = coords[i + 1];
            let rotation = -Math.atan2(y1 - y0, x1 - x0);
            if (rotation > Math.PI / 2 || rotation < -Math.PI / 2) rotation += Math.PI;

            // One size for the whole corridor, and only on the legs that can hold it
            // clear of their own ACP circles. @see designationScale
            if (designationScale > 0 && legClearCaps[i] >= designationScale) {
                // Too small to read, the name goes and `AC` stays, legible, on each leg whose
                // clear run is at least twice it. The prefix's scale does not depend on the
                // leg, so the corridor still reads at one size. @see legibleDesignation
                // Held to the rails as the whole label is (`heightCap`): a prefix taller than the
                // space between them would sit outside the corridor, so it goes instead.
                const shown = legibleDesignation(text, getLabel(name), designationScale, fontStyle, context, legClearPx[i]);
                if (shown.text && shown.scale <= heightCap) {
                    // A leg whose middle is off screen carries its name at the middle of what is
                    // in view of it, clear of other labels. @see midSegmentInView
                    const footprint = {alongPx: textWidth(context, shown.text, fontStyle, shown.scale) / 2, acrossPx: (BASE_FONT_SIZE_PX * shown.scale) / 2};
                    const {t} = midSegmentInView([coords[i], coords[i + 1]], {index: 0, t: 0.5}, context, footprint);
                    paints.push(amplifier(feature, [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t], shown.text, shown.scale, {rotation}));
                }
            }
            if (circles) paints.push(acpAt(i));
        }

        // The last turning point has no leg after it, so it is added on its own.
        if (circles) paints.push(acpAt(coords.length - 1));
        return paints;
    };
}

/**
 * The corridor's line work: the rails and the circle at each turning point.
 *
 * The generator emits a collection, and every member of it is stroked in the
 * affiliation color with no fill — a filled circle would hide whatever the
 * corridor passes over, and the ACP label inside it.
 */
export function airCorridorPaint(): (f: PaintFeature, c: PaintContext) => Paint[] {
    return feature => {
        const stroke = {color: lineColorOf(feature), widthPx: LINE_WIDTH()};
        const circles = getCorridorControlPoints();
        return paintGeometryMembers(feature.geometry)
            .filter(member => member.type !== 'Point' && member.type !== 'MultiPoint')
            .filter(member => circles || (member.type !== 'Polygon' && member.type !== 'MultiPolygon'))
            .map(member => ({geometry: circles || member.type !== 'MultiLineString' ? member : {type: 'MultiLineString' as const, coordinates: joinedRails(member.coordinates)}, stroke}));
    };
}

/**
 * How far a joined corner may reach from the end of the rail it extends, as a multiple of the gap
 * it closes. A bend of about 170 degrees reaches 6 times its gap; anything sharper is left open.
 */
const RAIL_MITER_LIMIT = 8;

/**
 * The rails as two continuous lines, for a corridor drawn without its circles.
 *
 * The generator emits each leg's two rails as separate segments, top then bottom, tangent to
 * the circles. Without the circles those segments leave a gap on the outside of every bend and
 * cross on the inside, so consecutive segments on each side are run to the point where their
 * lines meet. A bend so sharp that point runs far off is cut at the miter limit instead.
 */
export function joinedRails(segments: ProjectedPosition[][]): ProjectedPosition[][] {
    if (segments.length < 4) return segments;
    const sides: ProjectedPosition[][] = [[], []];
    for (let side = 0; side < 2; side++) {
        const legs = segments.filter((_, i) => i % 2 === side);
        const line = sides[side];
        line.push(legs[0][0]);
        for (let i = 0; i < legs.length - 1; i++) {
            const [a0, a1] = [legs[i][0], legs[i][legs[i].length - 1]];
            const [b0, b1] = [legs[i + 1][0], legs[i + 1][legs[i + 1].length - 1]];
            const meet = lineIntersection(a0, a1, b0, b1);
            const limit = RAIL_MITER_LIMIT * Math.hypot(b0[0] - a1[0], b0[1] - a1[1]);
            if (meet && Math.hypot(meet[0] - a1[0], meet[1] - a1[1]) <= limit) line.push(meet);
            else line.push(a1, b0);
        }
        const last = legs[legs.length - 1];
        line.push(last[last.length - 1]);
    }
    return sides;
}

function lineIntersection(a0: ProjectedPosition, a1: ProjectedPosition, b0: ProjectedPosition, b1: ProjectedPosition): ProjectedPosition | undefined {
    const [rx, ry] = [a1[0] - a0[0], a1[1] - a0[1]];
    const [sx, sy] = [b1[0] - b0[0], b1[1] - b0[1]];
    const den = rx * sy - ry * sx;
    if (Math.abs(den) < 1e-12 * Math.hypot(rx, ry) * Math.hypot(sx, sy)) return undefined;
    const t = ((b0[0] - a0[0]) * sy - (b0[1] - a0[1]) * sx) / den;
    return [a0[0] + rx * t, a0[1] + ry * t];
}
