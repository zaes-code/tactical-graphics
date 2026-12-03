/**
 * # The scalloped lines, and the two arrowheaded crossings
 *
 * Forward line of own troops and line of contact wear half-circle scallops; fix,
 * tactical fix and ferry crossing carry a generator-drawn solid arrowhead that is
 * redrawn here at a screen size.
 *
 * Both groups exist because their decoration is *screen*-sized. Baked into the
 * geometry a scallop is fixed in meters, so a FLOT drawn zoomed out comes back as
 * a row of huge bulges; an arrowhead built off the drawn length grows every time
 * the graphic is resized. @see decorationScale
 */

import type {Paint, PaintContext, PaintFeature, ProjectedPosition} from '../core/paint';
import {paintGeometryMembers} from '../core/paint';
import {BASE_FONT_SIZE_PX, getDefaultLabelSize} from '../core/config';
import {
    HALO_WIDTH,
    LINE_WIDTH,
    RATIO_LOCKED_LABEL_FONT,
    fontStyle,
    getColorByHostility,
    getLabelHaloColor,
    maxGraphicLabelScale,
} from '../core/symbology';
import {TacticalGraphicHostility, getLabel} from '../core/type';
import {
    DECORATION_MIN_PX,
    LINE_OF_CONTACT_OFFSET_PX,
    WAVE_AMPLITUDE_PX,
    WAVE_WAVELENGTH_PX,
    decorationScale,
    pathLength,
    pathPointAt,
    screenSizedArrowHead,
    textWidth,
    upSign,
    uprightRotation,
    wavePath,
} from './decorations';
import {amplifierDash, lineColorOf, scaleOf, labelColorOf, showsEny} from './paintFunctions';
import {endAnchorInView} from './viewFollow';
import {labelGapPx} from './labelFit';

type LinePaint = (feature: PaintFeature, context: PaintContext) => Paint[];

/** A path's vertices, whatever line-ish geometry it arrived as. */
function vertices(feature: PaintFeature): ProjectedPosition[] {
    const geometry = feature.geometry;
    if (geometry.type === 'LineString' || geometry.type === 'MultiPoint') return geometry.coordinates;
    return [];
}

/**
 * The forward line of own troops: one scalloped line in the affiliation's color, with the configured
 * standard's literal outside each end (MIL-STD-2525E p477 prints `FLOT`; APP-6(E) and FM 1-02.2 print
 * none) and `ENY` above it on a hostile line, where 2525E boxes N.
 */
export function forwardLineOfOwnTroopsPaint(): LinePaint {
    return (feature, context) => {
        const coords = vertices(feature);
        if (coords.length < 2) return [];

        const scale = decorationScale(coords, false, context.resolution, WAVE_AMPLITUDE_PX);
        const literal = feature.properties?.name ? getLabel(feature.properties.name) : '';
        const text = [showsEny(feature) ? 'ENY' : '', literal].filter(Boolean).join('\n');
        return [{
            geometry: {
                type: 'LineString',
                coordinates: wavePath(
                    coords,
                    WAVE_WAVELENGTH_PX * scale * context.resolution,
                    WAVE_AMPLITUDE_PX * scale * context.resolution,
                    1,
                    0,
                    context.decorationBounds,
                ),
            },
            stroke: {color: lineColorOf(feature), widthPx: LINE_WIDTH(), dashPx: amplifierDash(feature)},
        }, ...endTextPaints(feature, context, coords, text, WAVE_AMPLITUDE_PX * scale * context.resolution)];
    };
}

/** Clearance between the line's end and the nearest edge of its "LC", in pixels. */
const LC_LABEL_PAD_PX = 10;

/**
 * `text` outside each end of a line, reading along it and kept upright; an end off screen takes its
 * text to where the line comes into the view, reading inward from there. `acrossMap` is how far the
 * line's decoration reaches either side of it, in map units, so the moved text clears it.
 * The line of contact's `LC` and the forward line of own troops' `FLOT` are both drawn this way.
 * @see endAnchorInView
 */
function endTextPaints(feature: PaintFeature, context: PaintContext, coords: ProjectedPosition[], text: string, acrossMap: number): Paint[] {
    if (!text) return [];
    const start = coords[0];
    const end = coords[coords.length - 1];
    const scale = scaleOf(feature, context);
    // `uprightRotation` flips through 180° to keep text upright, so a line drawn
    // right-to-left needs its anchors swapped to keep the labels outside the graphic.
    const reversed = end[0] < start[0];
    const widest = Math.max(...text.split('\n').map(line => textWidth(context, line, fontStyle, scale)));

    const paint = (at: ProjectedPosition, rotation: number, align: 'left' | 'right', sign: number): Paint => ({
        geometry: {type: 'Point', coordinates: at},
        text: {
            text,
            font: fontStyle,
            fill: labelColorOf(feature),
            halo: {color: getLabelHaloColor(), widthPx: HALO_WIDTH},
            rotation,
            align,
            baseline: 'middle',
            offsetXPx: sign * labelGapPx(LC_LABEL_PAD_PX, scale),
            scale,
        },
    });

    const at = (which: 'start' | 'end'): Paint => {
        const footprint = {alongPx: widest / 2 + labelGapPx(LC_LABEL_PAD_PX, scale), acrossPx: acrossMap / context.resolution};
        const moved = endAnchorInView(coords, which, footprint, context);
        if (!moved) {
            return which === 'start'
                ? paint(start, uprightRotation(start, end), reversed ? 'left' : 'right', reversed ? 1 : -1)
                : paint(end, uprightRotation(end, start), reversed ? 'right' : 'left', reversed ? -1 : 1);
        }
        const inward = which === 'start' ? (reversed ? 'right' : 'left') : reversed ? 'left' : 'right';
        return paint(moved.at, uprightRotation(moved.from, moved.to), inward, 0);
    };
    return [at('start'), at('end')];
}

/**
 * The line of contact: two mirrored scalloped lines — hostile above, friendly
 * below — with "LC" outside each end.
 *
 * **This is the one graphic that draws both identities at once**, so the enemy-side
 * wave goes through the palette rather than a literal red: the pair has to stay
 * balanced when a host recolors the library.
 *
 * Which side is which is a property of the map, not of the drawing gesture. The
 * enemy-side wave takes the upper side of the line however the operator drew it.
 *
 * **The scallops bulge toward each other**, which is why the amplitude goes in negated:
 * each wave sits on its own side and bows back across the gap, so its open side faces
 * its own unit. FM 1-02.2 Table 5-8 and MIL-STD-2525E Table L-VII ("the open side of the
 * arc reflects the reported unit") both draw it so. Until both bowed away.
 *
 * One scale drives the waves *and* their separation, so the symbol keeps its
 * proportions and simply gets smaller. This was exempt from `decorationScale`
 * on the grounds that the separation is what the graphic says.
 * What that produced was a 117 px line still wearing 8 px waves 16 px apart — two
 * separate squiggles rather than one symbol. The separation has its own floor
 * below which the waves are dropped: a shared scale of 0 would put the two lines
 * on top of each other, leaving one red line and no symbol at all.
 */
export function lineOfContactPaint(): LinePaint {
    return (feature, context) => {
        const coords = vertices(feature);
        if (coords.length < 2) return [];

        const res = context.resolution;
        const scale = decorationScale(coords, false, res, WAVE_AMPLITUDE_PX);
        const wavelengthMap = WAVE_WAVELENGTH_PX * scale * res;
        const amplitudeMap = WAVE_AMPLITUDE_PX * scale * res;

        const offsetScale = Math.max(scale, DECORATION_MIN_PX / WAVE_AMPLITUDE_PX);
        const offsetMap = LINE_OF_CONTACT_OFFSET_PX * offsetScale * res;

        const {dir} = pathPointAt(coords, pathLength(coords) / 2);
        const enemySign = upSign(dir);

        return [
            {
                geometry: {type: 'LineString', coordinates: wavePath(coords, wavelengthMap, -amplitudeMap, enemySign, offsetMap, context.decorationBounds)},
                stroke: {color: getColorByHostility(TacticalGraphicHostility.hostileFaker), widthPx: LINE_WIDTH()},
            },
            {
                geometry: {type: 'LineString', coordinates: wavePath(coords, wavelengthMap, -amplitudeMap, -enemySign, offsetMap, context.decorationBounds)},
                // **The friendly identity's colour, not the unaffiliated default.** This
                // wave *is* the friendly side of the symbol — the graphic draws both
                // identities at once — so painting it in the fallback line colour said
                // "unaffiliated" beside a wave that said "hostile", and a host that
                // re-coloured its affiliations re-coloured only half the symbol.
                stroke: {color: getColorByHostility(TacticalGraphicHostility.friend), widthPx: LINE_WIDTH()},
            },
            ...endTextPaints(feature, context, coords, 'LC', amplitudeMap + offsetMap),
        ];

    };
}

/**
 * Fix, tactical fix and ferry crossing: a zigzag with a solid arrowhead, and
 * optionally a letter beside its first segment.
 *
 * The head arrives from the generator as a polygon inside a collection and is
 * redrawn here at a screen size — @see screenSizedArrowHead. Everything else in
 * the collection is line work.
 *
 * `label` is the doctrinal letter: "F" for the mission task, empty for the table
 * 5-19 obstacle effect, which is the same zigzag with no glyph.
 *
 * `openHead` strokes the head's two barbs instead of filling it. Fix and the tactical fix
 * take it: APP-06 270503 / 341100 and MIL-STD-2525E Tables L-XVI and L-XXI all draw their
 * head open (FM 1-02.2 alone fills it). Ferry crossing keeps its solid head. **Unlike the block
 * family this cuts no gap for it**, so an empty label simply draws nothing.
 */
export function arrowheadedLinePaint(label = '', {openHead = false}: {openHead?: boolean} = {}): LinePaint {
    return (feature, context) => {
        const color = lineColorOf(feature);
        const dashPx = amplifierDash(feature);
        const members = paintGeometryMembers(feature.geometry);

        // The zigzag itself, which is also what the head is measured against.
        const line = members.find(m => m.type === 'LineString');
        const linePath = line?.type === 'LineString' ? line.coordinates : [];

        const paints: Paint[] = [];
        for (const member of members) {
            if (member.type === 'Polygon') {
                // **`reach`, not the traversal.** Fix and the tactical fix draw a zigzag,
                // which travels about twice its own run — so a share of the traversal put
                // a full-size head on a symbol half that wide. Ferry crossing's line is
                // straight and reads the same either way. @see screenSizedArrowHead
                const head = screenSizedArrowHead(member.coordinates[0], linePath, context.resolution, 'reach');
                if (head && openHead) {
                    // The two barbs alone, meeting at the tip the zigzag runs into.
                    const [tip, left, right] = head;
                    paints.push({geometry: {type: 'LineString', coordinates: [left, tip, right]}, stroke: {color, widthPx: LINE_WIDTH(), dashPx}});
                } else if (head) {
                    paints.push({
                        geometry: {type: 'Polygon', coordinates: [head]},
                        fill: {color},
                        stroke: {color, widthPx: LINE_WIDTH()},
                    });
                }
            } else {
                paints.push({geometry: member, stroke: {color, widthPx: LINE_WIDTH(), dashPx}});
            }
        }

        if (!label || linePath.length < 2) return paints;

        // The first segment runs from the line start to the first triangle's first
        // vertex, so its midpoint is a fixed feature of the geometry. Anchoring there
        // keeps the letter glued in place across zooms; the earlier `25 × resolution`
        // offset drifted as the zoom changed.
        const segStart = linePath[0];
        const segEnd = linePath[1];
        const anchor: ProjectedPosition = [(segStart[0] + segEnd[0]) / 2, (segStart[1] + segEnd[1]) / 2];

        // Rotation and scale come from the *full* line, so the letter is upright with
        // the graphic and its size tracks the operator-drawn length.
        const start = linePath[0];
        const end = linePath[linePath.length - 1];
        const len = Math.hypot(end[0] - start[0], end[1] - start[1]);
        if (len === 0) return paints;

        // Sized to render ~22.5 px tall at the 145 px minimum line length, matching the
        // block family's label at *its* minimum — and capped at the same ceiling, so a
        // long fix does not grow an outsized letter.
        const sizeFactor = getDefaultLabelSize() / BASE_FONT_SIZE_PX;
        const K = 0.1;
        const scale = Math.min(maxGraphicLabelScale(), (sizeFactor * K * (len / context.resolution)) / BASE_FONT_SIZE_PX);

        paints.push({
            geometry: {type: 'Point', coordinates: anchor},
            text: {
                text: label,
                font: RATIO_LOCKED_LABEL_FONT,
                fill: labelColorOf(feature),
                halo: {color: getLabelHaloColor(), widthPx: HALO_WIDTH},
                rotation: uprightRotation(start, end),
                align: 'center',
                baseline: 'middle',
                scale,
            },
        });
        return paints;
    };
}
