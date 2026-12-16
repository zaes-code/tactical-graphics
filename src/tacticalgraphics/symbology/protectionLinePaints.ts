/**
 * # The protection lines that carry a fixed mark
 *
 * Mineline, mine cluster, trip wire, raft site and fortified position — APP-06 290101,
 * 290400, 290500, 290800 and 291000. @see ProtectionLine.ts for the geometry half.
 *
 * Three of them hang a **fixed-size** mark off the drawn line: the trip wire's stake, the
 * raft site's crossed arrowheads, the fortified position's two legs. Their draw rules all
 * say the symbol *"varies only in length"*, which is the standard stating in words the
 * rule this library already has — a size that is not proportional to the graphic is a
 * screen size, and a screen size is computed here rather than baked into the geometry at
 * whatever zoom the operator drew at.
 *
 * The mark size comes from `endMarkScale` rather than `decorationScale`, for the reason
 * given where it is defined: a cap tuned for a pattern repeating twenty times along a line
 * is the wrong cap for one mark at its end.
 */

import type {Paint, PaintContext, PaintFeature, ProjectedBounds, ProjectedPosition} from '../core/paint';
import {HALO_WIDTH, LINE_WIDTH, fontStyle, getLabelHaloColor} from '../core/symbology';
import { TacticalGraphicMineType, TacticalGraphicName} from '../core/type';
import {getFullSizeDecorations} from '../core/config';
import {resolveStandard} from '../core/standards';
import {MINE_GLYPH_GAP_PX, mineGlyph, mineGlyphExtent, mineGlyphPitch} from './minePaints';
import {labelGapPx} from './labelFit';
import {
    DECORATION_MIN_PX,
    appendAll,
    endFrame,
    endMarkScale,
    itemsNear,
    offsetAbove,
    parallelPath,
    pathLength,
    splitPathAroundAll,
    uprightFlipped,
    uprightRotation,
    walkPath,
} from './decorations';
import {
    PLANNED_DASH_PX,
    amplifierDash,
    amplifierText,
    affiliationColorOf,
    lineColorOf,
    plannedStatusRing,
    scaleOf,
    labelColorOf,
    showsEny,
} from './paintFunctions';

type ProtectionPaint = (feature: PaintFeature, context: PaintContext) => Paint[];

/** Screen-pixel clearance between the line and the nearest edge of an amplifier. */
const LABEL_OFFSET_PX = 8;
/** Screen-pixel clearance between a mineline's end and the letter beyond it. */
const MINELINE_LABEL_GAP_PX = 10;
/**
 * How far a mine cluster's planned ring stands off its dome, as a multiple of the dome's
 * own radius.
 *
 * **A ratio, because the symbol is one.** The dome is half the chord and nothing about it
 * is a screen size, so a ring held a fixed number of pixels away comes apart from it the
 * moment the graphic is resized: the same symbol drawn four times as large wore a
 * standoff a quarter as deep, and at the sizes an operator actually draws one the ring
 * grazed the arc. Measured off 290400's own Planned Example — a fit of the black ring
 * against the green dome gives 1.16 — so the standard states the proportion too, in the
 * only place it can.
 */
const MINE_CLUSTER_RING_RATIO = 1.15;

/**
 * The least clearance between a mine cluster's dome and its ring, in screen pixels.
 *
 * A floor, not the rule: below about a 67-pixel dome the proportional standoff closes to
 * less than this, and two dash patterns that near each other read as one ragged arc.
 * The same shape of rule as a repeating decoration's minimum — the proportion governs,
 * and legibility puts a floor under it.
 */
const MINE_CLUSTER_RING_GAP_PX = 10;

/** The path a line graphic was drawn along. */
function drawnPath(feature: PaintFeature): ProjectedPosition[] {
    const geometry = feature.geometry;
    if (geometry.type === 'LineString' || geometry.type === 'MultiPoint') return geometry.coordinates;
    if (geometry.type === 'MultiLineString') return geometry.coordinates[0] ?? [];
    return [];
}

/** A text amplifier with the usual halo. */
function amplifier(
    feature: PaintFeature, at: ProjectedPosition,
    text: string,
    scale: number,
    rotation: number,
    align: 'left' | 'center' | 'right',
    baseline: 'top' | 'middle' | 'bottom' = 'middle',
): Paint {
    return {
        geometry: {type: 'Point', coordinates: at},
        text: {
            text,
            font: fontStyle,
            fill: labelColorOf(feature),
            halo: {color: getLabelHaloColor(), widthPx: HALO_WIDTH},
            rotation,
            align,
            baseline,
            scale,
        },
    };
}

/**
 * `ENY` beyond each end of `path`, level with it and reading outward, so the letters grow
 * away from the graphic rather than back across it. `clearPx` is the screen gap between
 * the end and the letter. Shared by the mineline and the static-depiction minefield.
 */
function enyBeyondEnds(
    feature: PaintFeature,
    path: ProjectedPosition[],
    scale: number,
    resolution: number,
    clearPx = MINELINE_LABEL_GAP_PX,
): Paint[] {
    const start = path[0];
    const afterStart = path[1];
    const end = path[path.length - 1];
    const beforeEnd = path[path.length - 2];
    const labelGap = labelGapPx(clearPx, scale) * resolution;
    const outward = (from: ProjectedPosition, to: ProjectedPosition): ProjectedPosition => {
        const dx = to[0] - from[0];
        const dy = to[1] - from[1];
        const len = Math.hypot(dx, dy) || 1;
        return [to[0] + (dx / len) * labelGap, to[1] + (dy / len) * labelGap];
    };
    return [
        amplifier(
            feature,
            outward(afterStart, start),
            'ENY',
            scale,
            uprightRotation(start, afterStart),
            !uprightFlipped(start, afterStart) ? 'right' : 'left',
        ),
        amplifier(
            feature,
            outward(beforeEnd, end),
            'ENY',
            scale,
            uprightRotation(beforeEnd, end),
            !uprightFlipped(beforeEnd, end) ? 'left' : 'right',
        ),
    ];
}

/**
 * Diameter of one mineline mine, in screen pixels, and the share of the line's own
 * on-screen length one of them may span before it shrinks.
 *
 * The pixel figure is a **ceiling**, reached on a line long enough to carry it; the share
 * is what decides the size on everything shorter, which is the shape-relative rule every
 * repeating decoration here follows.
 *
 * **Its own share, not `decorationScale`'s.** That function allows 5%, which suits an
 * obstacle's teeth — twenty small marks whose job is texture. A mine is the symbol rather
 * than texture on it, and 290101's Example draws about a dozen of them at 7% each. At 5% a
 * mineline came out as a dotted line, which is a different symbol. Same reasoning as
 * `endMarkScale`, one family over. @see decorationScale
 */
const MINELINE_MINE_PX = 18;
const MINELINE_MINE_SHARE = 0.07;

/**
 * Where the mines sit along the line, how big each is, and where the line is cut for them.
 *
 * A whole number of them, centred on the route, exactly as the obstacle teeth are fitted:
 * repeating at a fixed pitch instead would leave a ragged half-gap at one end that moves
 * as the line is dragged. @see antiTankDitchPaint
 *
 * **The spacing is the glyph's own width plus a fixed clear space**, not a multiple of the
 * disc, because the seven glyphs are not the same width — an antipersonnel mine with
 * directional effects reaches 2.2 radii one way and 1.5 the other. @see mineGlyphPitch
 */
function minelineMines(
    path: ProjectedPosition[],
    resolution: number,
    type: TacticalGraphicMineType,
    bounds?: ProjectedBounds,
): {centers: ProjectedPosition[]; tangents: ProjectedPosition[]; radius: number; gaps: {at: number; halfGap: number}[]} | undefined {
    const availablePx = pathLength(path) / resolution;
    const scale = Math.max(0, Math.min(1, (availablePx * MINELINE_MINE_SHARE) / MINELINE_MINE_PX));
    if (MINELINE_MINE_PX * scale < DECORATION_MIN_PX) return undefined;

    const radius = (MINELINE_MINE_PX * scale * resolution) / 2;
    if (radius <= 0) return undefined;

    const gap = MINE_GLYPH_GAP_PX * resolution;
    // Measured along the line in the glyph's own frame, arrow across. @see MineGlyphFrame
    const pitch = mineGlyphPitch(type, radius, gap, true);
    const total = pathLength(path);
    const count = Math.floor(total / pitch);
    if (count < 1) return undefined;

    // Half a pitch in from each end of the centred run, so the first and last mine sit
    // *on* the line rather than hanging off it.
    const lead = (total - (count - 1) * pitch) / 2;
    const extent = mineGlyphExtent(type, true);
    const centers: ProjectedPosition[] = [];
    const tangents: ProjectedPosition[] = [];
    const gaps: {at: number; halfGap: number}[] = [];
    // Only the mines near the view: past it the line is drawn whole. @see PaintContext.decorationBounds
    for (const i of itemsNear(path, {first: lead - pitch / 2, pitch, length: pitch, count}, radius * 3, bounds)) {
        const along = lead + i * pitch;
        const at = walkPath(path, along);
        if (!at) continue;
        centers.push(at.point);
        tangents.push(at.tangent);
        // Cut the line to the glyph's own reach, so a hollow disc reads hollow instead of
        // wearing the stroke as a diameter.
        gaps.push({at: along, halfGap: Math.max(extent.left, extent.right) * radius});
    }
    return centers.length ? {centers, tangents, radius, gaps} : undefined;
}

/**
 * APP-06 290101 mineline: the drawn line strung with mines, and `N` set beyond each end.
 *
 * **The mines are the symbol, and Modifier 1 says which mine.** The row's Example draws a
 * line of beads and its Template sets a `Modifier 1` box between the two `N`s — the same
 * slot the two mine areas fill from Table 8-24, and the only modifier a *pattern* can be
 * based on. So the bead is the Table 8-24 glyph rather than a plain disc, and the middle
 * box is that glyph repeated rather than a caption.
 *
 * **Table 8-24's mine-type rows are remarked *"Used with minefields & mined areas only"*,
 * and a mineline is a protection line.** Read strictly, the standard does not offer these
 * modifiers here — but it does draw a `Modifier 1` box on the row, and no other table
 * populates it. The constraint is recorded rather than silently broken.
 *
 * **The line is cut where each mine sits.** A stroke running through a hollow disc is a
 * disc with a diameter, which is not one of Table 8-24's seven. @see splitPathAroundAll
 *
 * **`N` prints nothing.** The Template's box marks where a hostile marker goes, so the
 * ends carry `ENY` when the mineline is the enemy's and stay bare otherwise. They sit
 * beyond the ends and level with the line — `[N] — [Modifier 1] — [N]` is one row.
 */
export function minelinePaint(_name: TacticalGraphicName): ProtectionPaint {
    return (feature, context) => {
        const path = drawnPath(feature);
        if (path.length < 2) return [];

        const scale = scaleOf(feature, context);
        const color = lineColorOf(feature);
        const type = feature.properties.mineType ?? TacticalGraphicMineType.unspecified;
        const stroke = {color, widthPx: LINE_WIDTH(), dashPx: amplifierDash(feature)};

        const mines = minelineMines(path, context.resolution, type, context.decorationBounds);
        const runs = mines ? splitPathAroundAll(path, mines.gaps) : [path];
        const paints: Paint[] = [{geometry: {type: 'MultiLineString', coordinates: runs}, stroke}];

        if (mines) {
            // Each mine turned to the line where it sits, its arrow (if any) across it.
            // @see MineGlyphFrame
            mines.centers.forEach((center, i) => {
                appendAll(paints, mineGlyph(center, mines.radius, type, color, context.resolution, {along: mines.tangents[i], arrowAcross: true}));
            });
        }

        // **`N` is a placeholder, not a letter.** The Template's box says *where the
        // hostile marker goes*, the way every other `N` box in the standard does — it is
        // not something to print. So the ends carry `ENY` when the mineline is the
        // enemy's and nothing at all otherwise.
        if (showsEny(feature)) paints.push(...enyBeyondEnds(feature, path, scale, context.resolution));
        return paints;
    };
}

/**
 * The static-depiction minefield's proportions, in mine radii, and the mine's radius at
 * full size in screen pixels. The frame stands {@link STATIC_MINEFIELD_HALF_HEIGHT} radii
 * either side of the drawn line, or further for a glyph that reaches further; mines repeat
 * every {@link STATIC_MINEFIELD_PITCH} radii; the first and last sit at least
 * {@link STATIC_MINEFIELD_MARGIN} radii in from the frame's ends, and less than half a pitch
 * more, so the end margin averages 3.3 radii.
 */
export const STATIC_MINEFIELD_MINE_PX = 10;
export const STATIC_MINEFIELD_HALF_HEIGHT = 2.2;
export const STATIC_MINEFIELD_PITCH = 4.4;
export const STATIC_MINEFIELD_MARGIN = 2.2;
/** Least clear space between a glyph's reach and the frame, in mine radii. */
const STATIC_MINEFIELD_CLEARANCE = 0.5;

/** Where a static-depiction minefield's frame and mines go, in projected meters. */
export interface StaticMinefieldLayout {
    /** The closed frame: the left rail, the far end cap, the right rail back, the near cap. */
    frame: ProjectedPosition[];
    /** Mine radius. */
    radius: number;
    /** Frame half-height. */
    halfHeight: number;
    /** Where each glyph is centred, and the drawn line's direction there. */
    mines: {at: ProjectedPosition; along: ProjectedPosition}[];
}

/**
 * Lays out APP-06 270701 along a drawn line. `undefined` only for a line of no length.
 *
 * **Screen-constant, like the mineline.** The radius and the pitch are screen sizes, so the
 * mine count follows the zoom. A whole number of mines is centred on the line at a fixed
 * pitch, which leaves the same margin before the first as after the last; the frame spans
 * the whole drawn line, so its ends sit that margin beyond the end mines.
 *
 * **A short line keeps its frame.** Below the length one full-size mine and its two margins
 * need, everything shrinks together and a single mine sits in the middle; the mine is
 * dropped once it is under {@link DECORATION_MIN_PX} across, and the frame is drawn alone.
 * `fullSizeDecorations` keeps the full size however short the line.
 *
 * **Glyphs are centred across the frame by their reach**, so an antipersonnel mine's
 * antennae and an antihandling stem clear the rails the same way.
 *
 * With `bounds`, only the mines near them are listed; the frame is always whole.
 */
export function staticMinefieldLayout(
    path: ProjectedPosition[],
    resolution: number,
    type: TacticalGraphicMineType,
    bounds?: ProjectedBounds,
): StaticMinefieldLayout | undefined {
    const total = pathLength(path);
    if (!(total > 0) || !(resolution > 0)) return undefined;

    const fullPx = 2 * STATIC_MINEFIELD_MARGIN * STATIC_MINEFIELD_MINE_PX;
    const scale = getFullSizeDecorations() ? 1 : Math.min(1, total / resolution / fullPx);
    const radius = STATIC_MINEFIELD_MINE_PX * scale * resolution;

    const extent = mineGlyphExtent(type, true);
    const halfHeight = Math.max(STATIC_MINEFIELD_HALF_HEIGHT, (extent.top + extent.bottom) / 2 + STATIC_MINEFIELD_CLEARANCE) * radius;
    const left = parallelPath(path, halfHeight);
    const right = parallelPath(path, -halfHeight);
    const frame = [...left, ...[...right].reverse(), left[0]];

    const mines: StaticMinefieldLayout['mines'] = [];
    if (2 * radius >= DECORATION_MIN_PX * resolution) {
        const pitch = Math.max(STATIC_MINEFIELD_PITCH * radius, mineGlyphPitch(type, radius, MINE_GLYPH_GAP_PX * resolution * scale, true));
        const margin = STATIC_MINEFIELD_MARGIN * radius;
        const count = total >= 2 * margin ? Math.floor((total - 2 * margin) / pitch + 1e-9) + 1 : 1;
        const lead = (total - (count - 1) * pitch) / 2;
        // The glyph's own y runs to the left of the line; shift it so its reach is centred.
        const shift = ((extent.bottom - extent.top) / 2) * radius;
        for (const i of itemsNear(path, {first: lead - pitch / 2, pitch, length: pitch, count}, halfHeight, bounds)) {
            const step = walkPath(path, lead + i * pitch);
            if (!step) continue;
            const [ux, uy] = step.tangent;
            mines.push({at: [step.point[0] - uy * shift, step.point[1] + ux * shift], along: step.tangent});
        }
    }
    return {frame, radius, halfHeight, mines};
}

/**
 * APP-06 270701 minefield, static depiction: a closed rectangular frame that follows the
 * drawn line, with the mine type's glyph repeated along the line inside it.
 *
 * **Anchored to a line, which the point symbol is not.** The plate's draw rule is
 * one static point, and a unit symbol library draws it so: a fixed-size box holding three Sector 1
 * glyphs (codes 13-19 only). A minefield laid along a feature needs its frame to follow the
 * ground, so here the drawn line is the long axis and the mine count follows its length.
 *
 * The glyphs are Table 8-24's, the same ones the mineline and the mine areas draw.
 * `ENY` sits beyond each end of the frame when the minefield is the enemy's, as on the
 * mineline; field H is set above the frame and W below it. There is no designation.
 */
export function minefieldStaticPaint(): ProtectionPaint {
    return (feature, context) => {
        const path = drawnPath(feature);
        if (path.length < 2) return [];

        const type = feature.properties.mineType ?? TacticalGraphicMineType.unspecified;
        const layout = staticMinefieldLayout(path, context.resolution, type, context.decorationBounds);
        if (!layout) return [];

        const color = lineColorOf(feature);
        const paints: Paint[] = [
            {geometry: {type: 'LineString', coordinates: layout.frame}, stroke: {color, widthPx: LINE_WIDTH(), dashPx: amplifierDash(feature)}},
        ];
        for (const mine of layout.mines) {
            paints.push(...mineGlyph(mine.at, layout.radius, type, color, context.resolution, {along: mine.along, arrowAcross: true}));
        }
        const scale = scaleOf(feature, context);
        if (showsEny(feature)) paints.push(...enyBeyondEnds(feature, path, scale, context.resolution));

        // Field H above the frame and W below it, at the middle of the line, as the
        // Template sets them.
        const mid = walkPath(path, pathLength(path) / 2);
        if (!mid) return paints;
        const a = mid.point;
        const b: ProjectedPosition = [a[0] + mid.tangent[0], a[1] + mid.tangent[1]];
        const up = offsetAbove([0, 0], a, b, 1, 1);
        const reach = layout.halfHeight + labelGapPx(LABEL_OFFSET_PX, scale) * context.resolution;
        const rotation = uprightRotation(a, b);
        const texts: [string, number, 'bottom' | 'top'][] = [
            [amplifierText(feature, (feature.properties.additionalInfo ?? '').trim()), 1, 'bottom'],
            [amplifierText(feature, (feature.properties.startDate ?? '').trim()), -1, 'top'],
        ];
        for (const [text, side, baseline] of texts) {
            if (!text) continue;
            const at: ProjectedPosition = [a[0] + up[0] * reach * side, a[1] + up[1] * reach * side];
            paints.push(amplifier(feature, at, text, scale, rotation, 'center', baseline));
        }
        return paints;
    };
}

/**
 * A planned mine cluster's ring: the dome itself, pushed outward from the chord's midpoint
 * and closed by its own reflection in the chord.
 *
 * **Not a circle, because the dome is not one.** The dome is generated geodesically — real
 * distances on the ground, which is what the symbol means — and Mercator does not carry a
 * geodesic circle to a circle. It is within a tenth of a percent for a cluster a few tens
 * of kilometres across and out by 9% at 38°N once the chord runs to a thousand miles, at
 * which point a perfect ring drawn around a squashed dome reads as two symbols. Scaling
 * the dome's own points takes the distortion with it, so the standoff is even at every
 * latitude and size, and where the projection *does* make the dome a circle — which is
 * every size anyone draws one at — this is the same circle as before, to the pixel.
 *
 * The push is one factor for the whole curve: the ratio, or whatever larger factor the
 * floor demands at the dome's tightest point. @see MINE_CLUSTER_RING_RATIO
 */
function domeRing(chord: ProjectedPosition[], dome: ProjectedPosition[], resolution: number): ProjectedPosition[] | undefined {
    const [c0, c1] = chord;
    const mid: ProjectedPosition = [(c0[0] + c1[0]) / 2, (c0[1] + c1[1]) / 2];
    const radii = dome.map(p => Math.hypot(p[0] - mid[0], p[1] - mid[1]));
    const tightest = Math.min(...radii);
    if (!(tightest > 0)) return undefined;

    const push = Math.max(MINE_CLUSTER_RING_RATIO, 1 + (MINE_CLUSTER_RING_GAP_PX * resolution) / tightest);
    const out = dome.map(p => [mid[0] + (p[0] - mid[0]) * push, mid[1] + (p[1] - mid[1]) * push] as ProjectedPosition);

    // The far half is the near half reflected in the chord — the axis a ring centred on the
    // chord's midpoint is symmetric about, whatever the projection did to the dome.
    const len = Math.hypot(c1[0] - c0[0], c1[1] - c0[1]) || 1;
    const u: ProjectedPosition = [(c1[0] - c0[0]) / len, (c1[1] - c0[1]) / len];
    const mirrored = out.map(p => {
        const dx = p[0] - mid[0];
        const dy = p[1] - mid[1];
        const along = dx * u[0] + dy * u[1];
        const across = dx * -u[1] + dy * u[0];
        return [mid[0] + along * u[0] + across * u[1], mid[1] + along * u[1] - across * u[0]] as ProjectedPosition;
    }).reverse();

    return [...out, ...mirrored.slice(1)];
}

/**
 * APP-06 290400 mine cluster: the dome and its chord, both broken.
 *
 * **Always dashed, whatever the status.** The row's own note settles it — *"the dashed
 * lines in this symbol shall be displayed in present and anticipated status"* — so the
 * break is part of the symbol and not a reading of `status`, exactly as it is on the zone
 * of fire. @see dashedOutlinePaint
 *
 * Which is precisely why the row is also *"CM Status Type: Circled"*: with the symbol's
 * own dashes spent, a planned mine cluster has nothing left to say it with, so it says it
 * by wearing a dash-dot ring. @see plannedStatusRing
 *
 * **The ring is the dome itself, pushed outward from the chord's midpoint.** It stands off
 * by {@link MINE_CLUSTER_RING_RATIO} of the dome's own radius, so the two cannot come apart
 * under a rotate, a resize, a zoom *or* a change of latitude — every term is read from the
 * line work the generator produced. @see domeRing for why it is not drawn as a circle
 *
 * The generic bounding-box ring left a wide gap above the apex and a wider one below the
 * chord, which read as two symbols rather than one; drawn exactly on the dome the two dash
 * patterns interleave into a ragged arc.
 */
export function mineClusterPaint(): ProtectionPaint {
    return (feature, context) => {
        const geometry = feature.geometry;
        if (geometry.type !== 'MultiLineString') return [];
        const paints: Paint[] = [{
            geometry,
            stroke: {color: lineColorOf(feature), widthPx: LINE_WIDTH(), dashPx: PLANNED_DASH_PX},
        }];

        // Part 0 is the chord — points 1 and 2 as drawn — and part 1 the dome on it.
        // @see MineCluster
        const [chord, dome] = geometry.coordinates;
        const path = chord?.length >= 2 && dome?.length >= 2
            ? domeRing(chord, dome, context.resolution)
            : undefined;

        const ring = plannedStatusRing(paints, feature, context, path);
        if (ring) paints.push(ring);
        return paints;
    };
}

/**
 * The trip wire's stake, at scale 1 in units of the mark size — a stem crossing the wire,
 * a short bar above it, and a tail hooking away below.
 *
 * Written as `[along, left]` against the frame at point 1, `along` running toward point 2.
 * Taken off the template, where the wire between the two anchor points measures one unit.
 */
const TRIP_WIRE_STEM: readonly ProjectedPosition[] = [[0, 0.99], [0, -0.74]];
/**
 * The stake's foot: a quarter circle leaving the stem straight down and ending level, toward point 2.
 * The template's two chords from (0, -0.74) to (0.61, -1.22) trace the same turn.
 */
const TRIP_WIRE_TAIL_RADIUS = 0.5;
const TRIP_WIRE_TAIL: readonly ProjectedPosition[] = Array.from({length: 9}, (_, i): ProjectedPosition => {
    const a = Math.PI - (i / 8) * (Math.PI / 2);
    return [TRIP_WIRE_TAIL_RADIUS + TRIP_WIRE_TAIL_RADIUS * Math.cos(a), -0.74 - TRIP_WIRE_TAIL_RADIUS * Math.sin(a)];
});
const TRIP_WIRE_BAR: readonly ProjectedPosition[] = [[-0.44, 0.65], [0.51, 0.65]];

/**
 * APP-06 290500 trip wire: the wire from the mine to its far end, with the stake glyph at
 * point 1.
 *
 * Point 1 is the far end and point 2 sits at the mine — the mine itself is drawn grey in
 * the standard's Example column, which is its notation for *"here is how the measure is
 * used, this is not part of it"*, so nothing is drawn there.
 */
export function tripWirePaint(): ProtectionPaint {
    const tripWire2525E = tripWire2525EPaint();
    return (feature, context) => {
        if (resolveStandard(TacticalGraphicName.TripWire) === 'MIL-STD-2525E') return tripWire2525E(feature, context);
        const path = drawnPath(feature);
        if (path.length < 2) return [];

        const stroke = {color: lineColorOf(feature), widthPx: LINE_WIDTH(), dashPx: amplifierDash(feature)};
        const paints: Paint[] = [{geometry: {type: 'LineString', coordinates: path}, stroke}];

        const frame = endFrame(path, true);
        if (!frame) return paints;

        // **One unit is the distance between the two anchor points**, which is what the
        // glyph table above is written in and what the template draws: its crossbar
        // measures 0.97 of point 1 → point 2, and the whole wire measures 1.94 of the
        // crossbar. Sizing the stake as a screen constant instead broke that ratio at
        // every zoom but one — on a long wire the crossbar came out a seventh of it.
        // This symbol is not the "varies only in length" kind; 290500 makes both its
        // length *and* its proportions the two points' business.
        const size = Math.hypot(path[1][0] - path[0][0], path[1][1] - path[0][1]);
        if (!(size > 0)) return paints;
        const at = ([along, left]: ProjectedPosition): ProjectedPosition => [
            frame.origin[0] + (frame.u[0] * along + frame.v[0] * left) * size,
            frame.origin[1] + (frame.u[1] * along + frame.v[1] * left) * size,
        ];

        // **The wire runs as far past point 1 as point 2 is beyond it**, so the stake
        // stands at its middle rather than a third of the way along it.
        const far: ProjectedPosition = [
            frame.origin[0] - frame.u[0] * size,
            frame.origin[1] - frame.u[1] * size,
        ];

        paints.push({
            geometry: {
                type: 'MultiLineString',
                coordinates: [
                    [...TRIP_WIRE_STEM, ...TRIP_WIRE_TAIL.slice(1)].map(at),
                    TRIP_WIRE_BAR.map(at),
                    [far, frame.origin],
                ],
            },
            stroke,
        });
        return paints;
    };
}

/** Clear space between MIL-STD-2525E's trip wire and the foot of its `t`, in screen pixels. */
const TRIP_WIRE_LETTER_GAP_PX = 4;

/**
 * MIL-STD-2525E's trip wire (p588): a straight line from point 1 to point 2 with a lowercase `t`
 * printed above its middle, in the color of the standard identity ("trip wire colour shall match the
 * standard identity"), not the obstacle green APP-6(E) draws its stake glyph in. The mine at the end
 * is the Example's, not part of the symbol, as under APP-6(E).
 */
function tripWire2525EPaint(): ProtectionPaint {
    return (feature, context) => {
        const path = drawnPath(feature);
        if (path.length < 2) return [];
        const a = path[0];
        const b = path[path.length - 1];
        const color = affiliationColorOf(feature);
        const scale = scaleOf(feature, context);
        const middle: ProjectedPosition = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        return [
            {geometry: {type: 'LineString', coordinates: [a, b]}, stroke: {color, widthPx: LINE_WIDTH(), dashPx: amplifierDash(feature)}},
            {
                geometry: {type: 'Point', coordinates: offsetAbove(middle, a, b, context.resolution, labelGapPx(TRIP_WIRE_LETTER_GAP_PX, scale))},
                text: {
                    text: 't',
                    font: fontStyle,
                    fill: color,
                    halo: {color: getLabelHaloColor(), widthPx: HALO_WIDTH},
                    rotation: uprightRotation(a, b),
                    align: 'center',
                    baseline: 'bottom',
                    scale,
                },
            },
        ];
    };
}

/** Half the angle between a raft site's two barbs. */
const RAFT_HALF_ANGLE_DEG = 38;
/** Length of a raft site barb, in screen pixels before `endMarkScale`. */
const RAFT_BARB_PX = 30;

/**
 * APP-06 290800 raft site: a shaft with a crossed arrowhead at each end, tips on the
 * anchor points.
 *
 * **The barbs stop at the tip.** They used to run a quarter of their length past it, which
 * put a cross on each end of the shaft — and the template draws a plain Y: two strokes
 * leaving the tip outward, and nothing on the shaft side of it. The overshoot was the only
 * thing making this read as an arrowhead rather than as the open fork it is. `RAFT_HALF_ANGLE_DEG` keeps the pair inside the acute angle the draw rule
 * calls for.
 */
export function raftSitePaint(): ProtectionPaint {
    return (feature, context) => {
        const path = drawnPath(feature);
        if (path.length < 2) return [];

        const stroke = {color: lineColorOf(feature), widthPx: LINE_WIDTH(), dashPx: amplifierDash(feature)};
        const paints: Paint[] = [{geometry: {type: 'LineString', coordinates: path}, stroke}];

        const scale = endMarkScale(path, context.resolution, RAFT_BARB_PX);
        if (scale <= 0) return paints;

        const size = RAFT_BARB_PX * scale * context.resolution;
        const spread = Math.tan((RAFT_HALF_ANGLE_DEG * Math.PI) / 180);
        const barbs: ProjectedPosition[][] = [];

        for (const atStart of [true, false]) {
            const frame = endFrame(path, atStart);
            if (!frame) continue;
            // A barb leaves the tip outward at `-along` and stops there; the two sides
            // differ only in which way `left` points, so one loop states both.
            for (const side of [-1, 1]) {
                const point = (along: number): ProjectedPosition => [
                    frame.origin[0] + (frame.u[0] * along + frame.v[0] * along * spread * side) * size,
                    frame.origin[1] + (frame.u[1] * along + frame.v[1] * along * spread * side) * size,
                ];
                barbs.push([frame.origin, point(-1)]);
            }
        }

        if (barbs.length) paints.push({geometry: {type: 'MultiLineString', coordinates: barbs}, stroke});
        return paints;
    };
}

/** Depth of a fortified position's legs, in screen pixels before `endMarkScale`. */
const FORTIFIED_POSITION_LEG_PX = 48;

/**
 * APP-06 291000 fortified position: the drawn front edge, with a leg running back from
 * each end — an open bracket, closed on the enemy side.
 *
 * The legs go to the **right of `PT1 → PT2`**, the side the template puts them on, so the
 * note *"the symbol typically faces enemy forces"* becomes a rule the operator can act on:
 * draw the front left-to-right across the enemy's approach and the back opens behind you.
 */
export function fortifiedPositionPaint(): ProtectionPaint {
    return (feature, context) => {
        const path = drawnPath(feature);
        if (path.length < 2) return [];

        const stroke = {color: lineColorOf(feature), widthPx: LINE_WIDTH(), dashPx: amplifierDash(feature)};
        const scale = endMarkScale(path, context.resolution, FORTIFIED_POSITION_LEG_PX);
        if (scale <= 0) return [{geometry: {type: 'LineString', coordinates: path}, stroke}];

        const depth = FORTIFIED_POSITION_LEG_PX * scale * context.resolution;
        const start = endFrame(path, true);
        const end = endFrame(path, false);
        if (!start || !end) return [{geometry: {type: 'LineString', coordinates: path}, stroke}];

        // Both legs run to the right of travel, which is `-v` at the start and `+v` at the
        // end because the end frame's `u` points back along the line.
        const behind = (frame: NonNullable<ReturnType<typeof endFrame>>, sign: number): ProjectedPosition => [
            frame.origin[0] - frame.v[0] * depth * sign,
            frame.origin[1] - frame.v[1] * depth * sign,
        ];

        return [{
            geometry: {type: 'LineString', coordinates: [behind(start, 1), ...path, behind(end, -1)]},
            stroke,
        }];
    };
}
