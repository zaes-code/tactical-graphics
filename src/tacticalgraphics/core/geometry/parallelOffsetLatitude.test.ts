// @vitest-environment node
/**
 * # An offset holds its ground size at any latitude
 *
 * `computeParallelLineString` used `turf.lineOffset`, which offsets in degrees on a plane,
 * so an east-west offset shrank by cos(latitude). MIL-STD-2525E Table L-III defines Point12
 * as "Points 1 and 2 define the tips of the arrowheads": a breach whose opening was 40 km
 * wide drew 19 km wide at 70Â° N, its arms well short of the operator's points.
 *
 * Each case draws the same base, stated in meters, at the equator and at 60Â° N, running
 * east-west and north-south, and compares the drawn symbols in a local metric frame.
 */
import type {Feature, Position} from 'geojson';
import * as turf from '../turf';
import {renderTacticalGraphic} from '../render';
import {axisWithWidthPoint} from '../axisWidth';
import {TacticalGraphicName} from '../type';
import {computeParallelLineString} from './primitives';

const LON = 10;
const LATITUDES = [0, 60];

/** Local east/north meters about (LON, lat) to degrees, geodesically. */
function toLonLat([x, y]: number[], lat: number): Position {
    const d = Math.hypot(x, y);
    if (d === 0) return [LON, lat];
    const bearing = (Math.atan2(x, y) * 180) / Math.PI;
    return turf.destination(turf.point([LON, lat]), d, bearing, {units: 'meters'}).geometry.coordinates as Position;
}

/** Degrees back to local east/north meters about (LON, lat). */
function toLocal(p: Position, lat: number): number[] {
    const d = turf.distance(turf.point([LON, lat]), turf.point(p), {units: 'meters'});
    const b = (turf.bearing(turf.point([LON, lat]), turf.point(p)) * Math.PI) / 180;
    return [d * Math.sin(b), d * Math.cos(b)];
}

/** A quarter turn, so the same base runs north-south instead of east-west. */
const turn = ([x, y]: number[]) => [-y, x];

function draw(name: TacticalGraphicName, coords: Position[]): Position[] {
    const out = renderTacticalGraphic({
        type: 'Feature',
        properties: {tacticalGraphic: {name}},
        geometry: {type: 'LineString', coordinates: coords},
    } as Feature);
    const pts: Position[] = [];
    turf.coordEach(out.graphic as turf.AllGeoJSON, c => {
        pts.push(c as Position);
    });
    return pts;
}

function extent(pts: number[][]) {
    const xs = pts.map(p => p[0]);
    const ys = pts.map(p => p[1]);
    return [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)];
}

/** Opening 40 km across, rear 20 km behind it: points 1, 2 and 3 in local meters. */
const FRONT_EDGE: number[][] = [[-20000, 0], [20000, 0], [0, -20000]];

const FRONT_EDGE_GRAPHICS = [
    TacticalGraphicName.Breach,
    TacticalGraphicName.Canalize,
    TacticalGraphicName.Bypass,
    TacticalGraphicName.Clear,
];

const ORIENTATIONS: [string, (p: number[]) => number[]][] = [
    ['opening east-west', p => p],
    ['opening north-south', turn],
];

describe('parallel offsets hold their ground size at any latitude', () => {
    describe.each(FRONT_EDGE_GRAPHICS.map(n => [String(n), n] as const))('%s', (_label, name) => {
        it.each(ORIENTATIONS)('%s: the symbol ends on points 1 and 2, at 0Â° and 60Â° N', (_o, orient) => {
            const sizes: number[][] = [];
            for (const lat of LATITUDES) {
                const base = FRONT_EDGE.map(p => toLonLat(orient(p), lat));
                const drawn = draw(name, base);
                for (const anchor of base.slice(0, 2)) {
                    const nearest = Math.min(
                        ...drawn.map(p => turf.distance(turf.point(p), turf.point(anchor), {units: 'meters'})),
                    );
                    expect(nearest).toBeLessThan(400); // 1% of the 40 km opening
                }
                sizes.push(extent(drawn.map(p => toLocal(p, lat))));
            }
            expect(Math.abs(sizes[1][0] / sizes[0][0] - 1)).toBeLessThan(0.01);
            expect(Math.abs(sizes[1][1] / sizes[0][1] - 1)).toBeLessThan(0.01);
        });
    });

    describe('MainAxisOfAdvance', () => {
        const name = TacticalGraphicName.MainAxisOfAdvance;
        // Tip first, a bend, then the rear: 50 km long, 8 km half-width.
        const AXIS: number[][] = [[25000, 0], [0, 5000], [-25000, 0]];

        it.each(ORIENTATIONS)('%s: the same ground size at 0Â° and 60Â° N', (_o, orient) => {
            const sizes: number[][] = [];
            for (const lat of LATITUDES) {
                const axis = AXIS.map(p => toLonLat(orient(p), lat));
                const base = axisWithWidthPoint(name, axis, 8000);
                sizes.push(extent(draw(name, base).map(p => toLocal(p, lat))));
            }
            expect(Math.abs(sizes[1][0] / sizes[0][0] - 1)).toBeLessThan(0.01);
            expect(Math.abs(sizes[1][1] / sizes[0][1] - 1)).toBeLessThan(0.01);
        });
    });

    /*
     * Decorations laid out in Web Mercator meters (the solid arrowheads, the difficult ford's
     * zigzag) took a size in ground meters and shrank by cos(latitude): half at 60Â° N.
     */
    const SOLID_HEADS: [TacticalGraphicName, number[][]][] = [
        [TacticalGraphicName.FerryCrossing, [[-10000, 0], [10000, 0]]],
        [TacticalGraphicName.Fix, [[-10000, 0], [10000, 0]]],
        [TacticalGraphicName.TacticalFix, [[-10000, 0], [10000, 0]]],
        [TacticalGraphicName.Turn, [[-10000, 0], [10000, 0], [0, 6000]]],
    ];
    const DIAGONAL = (p: number[]) => [(p[0] - p[1]) * Math.SQRT1_2, (p[0] + p[1]) * Math.SQRT1_2];
    const HEAD_ORIENTATIONS: [string, (p: number[]) => number[]][] = [...ORIENTATIONS, ['diagonal', DIAGONAL]];

    /** Each solid head as [length tip to base, width across the base, bearing tip to base], in ground terms. */
    function heads(name: TacticalGraphicName, coords: Position[]) {
        const out = renderTacticalGraphic({
            type: 'Feature',
            properties: {tacticalGraphic: {name}},
            geometry: {type: 'LineString', coordinates: coords},
        } as Feature);
        const found: number[][] = [];
        const geom = out.graphic.geometry as {type: string; geometries?: {type: string; coordinates: Position[][]}[]};
        for (const g of geom.geometries ?? []) {
            if (g.type !== 'Polygon') continue;
            const [tip, left, right] = g.coordinates[0];
            const mid = turf.midpoint(turf.point(left), turf.point(right));
            found.push([
                turf.distance(turf.point(tip), mid, {units: 'meters'}),
                turf.distance(turf.point(left), turf.point(right), {units: 'meters'}),
                turf.bearing(turf.point(tip), mid),
            ]);
        }
        return found;
    }

    describe.each(SOLID_HEADS.map(([n, b]) => [String(n), n, b] as const))('%s solid arrowhead', (_label, name, local) => {
        it.each(HEAD_ORIENTATIONS)('%s: the same ground size and heading at 0Â° and 60Â° N', (_o, orient) => {
            const at = LATITUDES.map(lat => heads(name, local.map(p => toLonLat(orient(p), lat))));
            expect(at[0].length).toBeGreaterThan(0);
            expect(at[1]).toHaveLength(at[0].length);
            at[0].forEach(([length, width, bearing], i) => {
                const [length60, width60, bearing60] = at[1][i];
                expect(Math.abs(length60 / length - 1)).toBeLessThan(0.01);
                expect(Math.abs(width60 / width - 1)).toBeLessThan(0.01);
                // Bearings at different latitudes are comparable here because the base is
                // built from local east/north axes at each latitude.
                expect(Math.abs(((bearing60 - bearing + 540) % 360) - 180)).toBeLessThan(0.5);
            });
        });
    });

    it.each(ORIENTATIONS)("FordDifficult's zigzag keeps its ground width: %s", (_o, orient) => {
        const name = TacticalGraphicName.FordDifficult;
        const widths = LATITUDES.map(lat => {
            const lines = (
                renderTacticalGraphic({
                    type: 'Feature',
                    properties: {tacticalGraphic: {name}},
                    geometry: {type: 'LineString', coordinates: [[-10000, 0], [10000, 0]].map(p => toLonLat(orient(p), lat))},
                } as Feature).graphic.geometry as {coordinates: Position[][]}
            ).coordinates;
            const zigzag = lines[lines.length - 1].map(p => toLocal(p, lat));
            // Across the line: y for east-west, x for north-south.
            const across = orient === turn ? zigzag.map(p => p[0]) : zigzag.map(p => p[1]);
            return Math.max(...across) - Math.min(...across);
        });
        expect(Math.abs(widths[1] / widths[0] - 1)).toBeLessThan(0.01);
    });

    it('stays on the globe near the pole', () => {
        const breach = draw(TacticalGraphicName.Breach, [[0, 80], [40, 80], [20, 89.5]]);
        for (const [, lat] of breach) expect(Math.abs(lat)).toBeLessThanOrEqual(90);
    });

    it('offsets by the requested ground distance in every direction', () => {
        for (const lat of [0, 45, 70]) {
            for (const bearing of [0, 45, 90, 135]) {
                const a = turf.point([LON, lat]);
                const b = turf.destination(a, 10000, bearing, {units: 'meters'});
                const line = [a.geometry.coordinates, b.geometry.coordinates] as Position[];
                for (const offset of [500, -500]) {
                    const out = computeParallelLineString(line, offset);
                    out.forEach((p, i) => {
                        const d = turf.distance(turf.point(p), turf.point(line[i]), {units: 'meters'});
                        expect(d).toBeCloseTo(500, 1);
                    });
                }
            }
        }
    });
});
