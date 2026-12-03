/**
 * # The host's unit symbol on Search Area, the swept-arc tasks and Advance to Contact
 *
 * Five graphics whose plates draw a unit symbol (field A) the operator does not type: Search Area's
 * *"tactical symbol indicator is centred over point 1"*, the vertex; Capture, Evacuate and
 * Recover's circle, *"adjusted as needed to contain the unit assigned the task"*, whose centre is
 * point 1; and Advance to Contact's A box at the tail, between the two rails at point N-1. Like
 * the security operations', the symbol is the host's (`resolveSecuritySymbol`): this says only
 * where it goes and how big, and the provider's answer is the picture.
 *
 * None of them leaves a gap for it. Search Area's symbol sits on the vertex, over the arms, as
 * the Example draws it; the swept-arc tasks' sits inside the circle, which is what the circle is
 * for; Advance to Contact's sits in the open tail.
 */
import type {PaintContext, PaintFeature, ProjectedPosition} from '../core/paint';
import {getSecuritySymbolSize, MIN_SYMBOL_SIZE_PX, resolveSecuritySymbol, securitySymbolSidc, symbolGraphicId} from '../core/securitySymbol';
import {TacticalGraphicHostility, TacticalGraphicName} from '../core/type';
import type {GraphicLabels} from '../core/render';

/** Where a unit symbol goes and how big, and the provider's picture for it. */
export interface UnitSymbolPlacement {
    at: ProjectedPosition;
    sizePx: number;
    src: string;
}

/**
 * How much of the circle's radius the symbol's larger side takes. A land unit frame is about 1.5
 * times as wide as it is tall, so its corners reach 0.6 of its width from its centre: at 1.5 radii
 * wide they stay inside the circle with room for its line.
 */
const SYMBOL_SHARE_OF_RADIUS = 1.5;

/** The provider's picture at `at`, `wantedPx` across, or undefined when no provider gives one. */
function placed(feature: PaintFeature, context: PaintContext, at: ProjectedPosition, wantedPx: number): UnitSymbolPlacement | undefined {
    if (!(wantedPx >= MIN_SYMBOL_SIZE_PX)) return undefined;
    const hostility = (feature.properties.hostility as TacticalGraphicHostility) ?? TacticalGraphicHostility.pending;
    const image = resolveSecuritySymbol(
        {
            name: feature.properties.name as TacticalGraphicName,
            graphicId: symbolGraphicId(feature),
            hostility,
            sidc: securitySymbolSidc(hostility, feature.properties.name as TacticalGraphicName),
            sizePx: wantedPx,
            labels: feature.properties as unknown as GraphicLabels,
        },
        context.centerSymbolProvider,
    );
    if (!image) return undefined;
    return {at, sizePx: image.sizePx ?? wantedPx, src: image.src};
}

/** The first waypoint the arms were built with when each started a step out from the vertex. */
const OLD_FIRST_STEP: readonly [number, number] = [0.06, 0.044];

/**
 * Search Area's symbol: on the vertex, point 1, at the center-symbol size.
 *
 * Both arms start at the vertex, so it is their shared first point. A graphic built before the
 * arms met there starts each arm a step out from it instead, at
 * {@link OLD_FIRST_STEP} (a share of the arm's length along it and across it), which is the gap
 * the symbol sits in. So the vertex is recovered from the arms: an arm's first point is the
 * vertex plus a fixed similarity (scale and turn) of the vector to its tip, and solving that for
 * each arm, with the turn either way, gives two answers per arm of which one pair agrees.
 * Taking an arm's first point instead put the symbol on that arm's start, off the vertex.
 */
export function searchAreaSymbol(feature: PaintFeature, context: PaintContext): UnitSymbolPlacement | undefined {
    const g = feature.geometry;
    if (g.type !== 'MultiLineString' || !g.coordinates[0]?.length) return undefined;
    const vertex = searchAreaVertex(g.coordinates) ?? g.coordinates[0][0];
    return placed(feature, context, [vertex[0], vertex[1]], getSecuritySymbolSize());
}

/**
 * The vertex Search Area's two arms were built from, or undefined without two arms to read.
 *
 * With `m` the arm's first waypoint as a complex factor (`along + i * across`, turned either
 * way), `start = vertex + m (tip - vertex)`, so `vertex = (start - m tip) / (1 - m)`. Mercator is
 * conformal, so the similarity the generator applies on the ground holds in projected metres.
 * @see OLD_FIRST_STEP
 */
export function searchAreaVertex(arms: ProjectedPosition[][]): ProjectedPosition | undefined {
    if (arms.length < 2 || arms[0].length < 2 || arms[1].length < 2) return undefined;
    const [s0, s1] = [arms[0][0], arms[1][0]];
    const reach = Math.hypot(arms[0][arms[0].length - 1][0] - s0[0], arms[0][arms[0].length - 1][1] - s0[1]);
    if (Math.hypot(s0[0] - s1[0], s0[1] - s1[1]) <= reach * 1e-9) return s0;
    const [along, across] = OLD_FIRST_STEP;
    const candidates = (arm: ProjectedPosition[]): ProjectedPosition[] => {
        const start = arm[0];
        const tip = arm[arm.length - 1];
        return [1, -1].map(turn => {
            const [mr, mi] = [along, turn * across];
            // start - m * tip
            const nr = start[0] - (mr * tip[0] - mi * tip[1]);
            const ni = start[1] - (mr * tip[1] + mi * tip[0]);
            // divided by (1 - m)
            const [dr, di] = [1 - mr, -mi];
            const d = dr * dr + di * di;
            return [(nr * dr + ni * di) / d, (ni * dr - nr * di) / d] as ProjectedPosition;
        });
    };
    let best: {at: ProjectedPosition; gap: number} | undefined;
    for (const a of candidates(arms[0])) {
        for (const b of candidates(arms[1])) {
            const gap = Math.hypot(a[0] - b[0], a[1] - b[1]);
            if (!best || gap < best.gap) best = {at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], gap};
        }
    }
    return best?.at;
}

/** Capture, Evacuate and Recover's symbol: in the middle of the circle, sized to stay inside it. */
export function sweptArcTaskSymbol(feature: PaintFeature, context: PaintContext): UnitSymbolPlacement | undefined {
    const g = feature.geometry;
    if (g.type !== 'MultiLineString') return undefined;
    // The circle is the first part, a closed ring: its centre is the mean of its points, the
    // closing repeat left out, and its radius their mean distance from it.
    const ring = g.coordinates[0] ?? [];
    const points = ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1] ? ring.slice(0, -1) : ring;
    if (points.length < 3) return undefined;
    const cx = points.reduce((s, p) => s + p[0], 0) / points.length;
    const cy = points.reduce((s, p) => s + p[1], 0) / points.length;
    const radius = points.reduce((s, p) => s + Math.hypot(p[0] - cx, p[1] - cy), 0) / points.length;
    return placed(feature, context, [cx, cy], (SYMBOL_SHARE_OF_RADIUS * radius) / context.resolution);
}

/**
 * How much of Advance to Contact's body width the symbol may take at most, so it stays between the
 * rails. The plate draws it at about 0.4 of the width; the symbol is the center-symbol size below
 * this cap, as on Search Area.
 */
const ADVANCE_TO_CONTACT_SYMBOL_SHARE_OF_BODY = 0.8;

/**
 * Advance to Contact's symbol: field A, in the tail, between the two rails at the rear of the
 * symbol (point N-1).
 *
 * 342900's Template boxes A just inside the open tail, between the rails' rear ends, and the
 * Example draws a framed unit there. So the symbol is centred on the tail's midpoint and moved
 * forward by half its own height, which puts its back edge on the line across the tail.
 *
 * The generator's parts are `[left body, head, right body, ...]`: the left body runs rear to tip
 * and the right body tip to rear, so the tail's two corners are the first point of one and the
 * last point of the other. Forward is square to the tail line, toward the arrow's tip.
 */
export function advanceToContactSymbol(feature: PaintFeature, context: PaintContext): UnitSymbolPlacement | undefined {
    const g = feature.geometry;
    if (g.type !== 'MultiLineString' || g.coordinates.length < 3) return undefined;
    const left = g.coordinates[0][0];
    const right = g.coordinates[2][g.coordinates[2].length - 1];
    const tip = g.coordinates[1][2];
    if (!left || !right || !tip) return undefined;

    const across = [right[0] - left[0], right[1] - left[1]];
    const bodyLength = Math.hypot(across[0], across[1]);
    if (!(bodyLength > 0)) return undefined;
    const mid = [(left[0] + right[0]) / 2, (left[1] + right[1]) / 2];
    // Square to the tail line, turned whichever way faces the tip.
    let forward = [-across[1] / bodyLength, across[0] / bodyLength];
    if (forward[0] * (tip[0] - mid[0]) + forward[1] * (tip[1] - mid[1]) < 0) forward = [-forward[0], -forward[1]];

    const sizePx = Math.min(getSecuritySymbolSize(), (ADVANCE_TO_CONTACT_SYMBOL_SHARE_OF_BODY * bodyLength) / context.resolution);
    // A land unit frame is about 1.5 times as wide as it is tall; half its height is a third of its width.
    const step = (sizePx / 3) * context.resolution;
    return placed(feature, context, [mid[0] + forward[0] * step, mid[1] + forward[1] * step], sizePx);
}

/** The five graphics this module places a symbol on. */
export const UNIT_SYMBOL_GRAPHICS: ReadonlySet<TacticalGraphicName> = new Set([
    TacticalGraphicName.SearchArea,
    TacticalGraphicName.Capture,
    TacticalGraphicName.Evacuate,
    TacticalGraphicName.Recover,
    TacticalGraphicName.AdvanceToContact,
]);
