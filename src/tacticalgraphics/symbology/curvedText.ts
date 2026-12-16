/**
 * # Text that bends with its line
 *
 * A label laid along an arrow used to be one straight run of text turned to the segment it
 * was anchored on. That holds while the label fits on that segment. A name and two date-time
 * groups do not, and past the segment's end the text kept going straight while the arrow
 * turned, so it ran out through the wall. Smooth lines made it common, since a rounded arrow
 * has no long straight segment left except the one under its head.
 *
 * **Glyph by glyph, as point text, so every engine draws it the same.** OpenLayers and MapLibre
 * can each lay text along a line, but differently, and both refuse one that does not fit;
 * Cesium and ArcGIS cannot bend text at all. A run of single characters, each standing on the
 * path and turned to it, is something all four already draw.
 */

import type {Paint, PaintContext, ProjectedPosition, TextSpec} from '../core/paint';
import {oneLineDateRange} from './dateRange';

/** Where the run sits on the path: from `at` onward, back from `at`, or centered on it. */
export type PathTextAlign = 'start' | 'end' | 'center';

interface Walk {
    points: ProjectedPosition[];
    /** Distance along the path to each point, in map units. */
    distances: number[];
    length: number;
}

function walk(path: ProjectedPosition[]): Walk {
    const distances = [0];
    for (let i = 1; i < path.length; i++) {
        distances.push(distances[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
    }
    return {points: path, distances, length: distances[distances.length - 1]};
}

function segmentAt(w: Walk, s: number): number {
    for (let i = 1; i < w.distances.length; i++) if (s <= w.distances[i]) return i - 1;
    return w.distances.length - 2;
}

function pointAt(w: Walk, s: number): ProjectedPosition {
    const clamped = Math.max(0, Math.min(w.length, s));
    const i = segmentAt(w, clamped);
    const span = w.distances[i + 1] - w.distances[i];
    const t = span === 0 ? 0 : (clamped - w.distances[i]) / span;
    const [a, b] = [w.points[i], w.points[i + 1]];
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

/** How far along the path the point nearest `p` lies. */
export function distanceAlongPath(path: ProjectedPosition[], p: ProjectedPosition): number {
    const w = walk(path);
    let best = 0;
    let bestDistance = Infinity;
    for (let i = 0; i < path.length - 1; i++) {
        const [a, b] = [path[i], path[i + 1]];
        const dx = b[0] - a[0];
        const dy = b[1] - a[1];
        const lengthSquared = dx * dx + dy * dy;
        const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lengthSquared));
        const d = Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
        if (d < bestDistance) {
            bestDistance = d;
            best = w.distances[i] + t * Math.sqrt(lengthSquared);
        }
    }
    return best;
}

/**
 * Whether text laid from `start` to `end` along a path reads that way round: the run reads
 * from whichever end lies further west, and an exactly vertical run reads bottom to top, as
 * straight text does. @see uprightFlipped
 */
export function readsAlongPath(start: ProjectedPosition, end: ProjectedPosition): boolean {
    const dx = end[0] - start[0];
    return dx > 0 || (dx === 0 && end[1] >= start[1]);
}

/**
 * The run of text along `path`, or `undefined` when the caller's own straight label is right:
 * the run lies on one segment of the path, where a straight label already follows it.
 *
 * `path` is in map units and runs the way the graphic does; `at` is a distance along it, and
 * `align` says which end of the run sits there. The text reads left to right on screen whichever
 * way the path runs. A run longer than the whole path is shrunk to fit it, which is what lets the
 * legibility floor take it away on a short arrow rather than letting it overhang.
 *
 * Halos are painted in a pass of their own, before any glyph. One label drawn as one string
 * gets that for free; drawn as many, each glyph's halo would otherwise cover the edge of the
 * one before it.
 */
export function textAlongPath(
    path: ProjectedPosition[],
    at: number,
    align: PathTextAlign,
    spec: TextSpec,
    context: PaintContext,
): Paint[] | undefined {
    if (path.length < 2 || !spec.text) return undefined;
    const w = walk(path);
    if (w.length === 0) return undefined;

    let scale = spec.scale ?? 1;
    const chars = Array.from(spec.text);
    const widthsAt1 = chars.map(c => context.measureText(c, spec.font) * context.resolution);
    const totalAt1 = widthsAt1.reduce((sum, x) => sum + x, 0);
    if (totalAt1 <= 0) return undefined;
    if (totalAt1 * scale > w.length) scale = w.length / totalAt1;
    const total = totalAt1 * scale;

    const wanted = align === 'start' ? at : align === 'end' ? at - total : at - total / 2;
    const start = Math.max(0, Math.min(w.length - total, wanted));
    const end = start + total;
    if (start === wanted && scale === (spec.scale ?? 1) && segmentAt(w, start) === segmentAt(w, end)) return undefined;

    // Left to right on screen: the run is read from whichever end lies further west.
    const forward = readsAlongPath(pointAt(w, start), pointAt(w, end));
    // Each letter's place and turn with the run read from `fromStart`'s end of the path.
    const lay = (fromStart: boolean) => {
        let offset = 0;
        return chars.map((_, i) => {
            const width = widthsAt1[i] * scale;
            const middle = fromStart ? start + offset + width / 2 : end - offset - width / 2;
            offset += width;
            // Turned to the chord the glyph spans rather than to one segment, so a glyph sitting on
            // a vertex of the rounded path takes the curve's direction there.
            const a = pointAt(w, middle - width / 2);
            const b = pointAt(w, middle + width / 2);
            const [dx, dy] = fromStart ? [b[0] - a[0], b[1] - a[1]] : [a[0] - b[0], a[1] - b[1]];
            return {at: pointAt(w, middle), rotation: -Math.atan2(dy, dx)};
        });
    };
    const read = lay(forward);
    // The run read the other way round, for a renderer whose view can turn it upside down.
    // @see TextSpec.reversed
    const other = lay(!forward);
    const [runFrom, runTo] = forward ? [pointAt(w, start), pointAt(w, end)] : [pointAt(w, end), pointAt(w, start)];
    const run = -Math.atan2(runTo[1] - runFrom[1], runTo[0] - runFrom[0]);
    const halos: Paint[] = [];
    const glyphs: Paint[] = [];
    for (let i = 0; i < chars.length; i++) {
        if (!chars[i].trim()) continue;
        const reversed = {at: other[i].at, rotation: other[i].rotation, run};
        const glyph: TextSpec = {...spec, text: chars[i], scale, rotation: read[i].rotation, align: 'center', baseline: 'middle', glyph: true, reversed};
        const geometry = {type: 'Point' as const, coordinates: read[i].at};
        // A transparent fill, not the halo's color: MapLibre sorts overlapping symbols by their
        // place on screen, so a halo glyph can be drawn after a letter, and a filled one hides it.
        if (spec.halo) halos.push({geometry, text: {...glyph, fill: 'rgba(0,0,0,0)'}});
        glyphs.push({geometry, text: {...glyph, halo: undefined}});
    }
    return [...halos, ...glyphs];
}

/**
 * `path` moved sideways, segment by segment, to the side `toward` points from `segment`
 * (the last by default) and by its length, so a run of text can follow the route at a fixed distance.
 * Each vertex is mitered, so the offset holds round a bend.
 */
export function offsetPath(path: ProjectedPosition[], toward: [number, number], segment = path.length - 2): ProjectedPosition[] {
    const distance = Math.hypot(toward[0], toward[1]);
    const n = path.length;
    if (n < 2 || distance === 0) return path;
    const normals = path.slice(1).map((b, i) => {
        const a = path[i];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        return [-(b[1] - a[1]) / len, (b[0] - a[0]) / len] as [number, number];
    });
    const ref = normals[Math.max(0, Math.min(normals.length - 1, segment))];
    const side = ref[0] * toward[0] + ref[1] * toward[1] >= 0 ? distance : -distance;
    return path.map((p, i) => {
        const [a, b] = [normals[Math.max(0, i - 1)], normals[Math.min(normals.length - 1, i)]];
        // A miter: the mean normal stretched by 1 / cos(half the turn), capped at twice the
        // distance so a hairpin does not throw the vertex far out.
        const [mx, my] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        const k = Math.min(2, 1 / Math.max(mx * mx + my * my, 0.25));
        return [p[0] + mx * k * side, p[1] + my * k * side] as ProjectedPosition;
    });
}

/**
 * Text on `path` whatever its length: {@link textAlongPath} where the run crosses a vertex,
 * else one straight label stood on the segment it falls on, turned to that segment. A caller's
 * own straight label is turned to the segment it was anchored on, which need not be the one
 * the text ends up on once the path turns short of it.
 */
export function textOnPath(path: ProjectedPosition[], at: number, align: PathTextAlign, spec: TextSpec, context: PaintContext): Paint[] {
    // A run along a path has one line, so a stacked date pair is joined back onto it. @see oneLineDateRange
    spec = {...spec, text: oneLineDateRange(spec.text)};
    const bent = textAlongPath(path, at, align, spec, context);
    if (bent) return bent;
    const w = walk(path);
    const s = Math.max(0, Math.min(w.length, at));
    const i = segmentAt(w, s);
    const [a, b] = [path[i], path[i + 1]];
    const forward = readsAlongPath(a, b);
    const [dx, dy] = forward ? [b[0] - a[0], b[1] - a[1]] : [a[0] - b[0], a[1] - b[1]];
    const textAlign = align === 'center' ? 'center' : (align === 'end') === forward ? 'right' : 'left';
    return [{geometry: {type: 'Point', coordinates: pointAt(w, s)}, text: {...spec, rotation: -Math.atan2(dy, dx), align: textAlign, baseline: 'middle'}}];
}
