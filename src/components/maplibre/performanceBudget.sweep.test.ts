// @vitest-environment node
/**
 * # The performance budget (definition of done, G8)
 *
 * Two costs a host pays on every redraw, each held to a budget:
 *
 * - **one graphic at street zoom**: every graphic, 20 km across, painted at 0.3 m/px with a view;
 *   the slowest one must stay under `SINGLE_PAINT_MS`;
 * - **a whole scene**: N graphics drawn from the whole catalog on a grid, rebuilt the way MapLibre
 *   rebuilds on `moveend`, with labels kept clear of each other (`paintWithClearance`,
 *   `autoPlaceLabels` on); each size must stay under its budget in `SCENE_MS`.
 *
 * The budgets were set from a measured baseline with headroom for a slower machine. Raising one
 * is a decision to accept a slower library, so it goes with a reason. The graphics the robustness
 * envelope lists as known failures (decorations not bounded by the view) are measured but held to
 * no budget until that is fixed.
 */
import type {Geometry, Position} from 'geojson';
import {
    buildPaintedGraphic,
    configureTacticalGraphics,
    listTacticalGraphicNames,
    paintGraphic,
    paintWithClearance,
    TacticalGraphicName,
    type ClearanceItem,
    type PaintContext,
    type PaintedGraphic,
} from '@zaes/tactical-graphics';
import {sampleBase} from './sampleGallery';

/*
 * Baseline (Windows workstation, Node 22): slowest single paint 9.1 ms (antitank wall); scenes of
 * 200, 800 and 1,600 graphics 19, 88 and 161 ms, linear since label clearance was indexed. The
 * budgets are about four times that. Before the index, 800 graphics took 1.9 s and 1,600 took 8.7 s,
 * which these budgets fail by a wide margin.
 */
/** Slowest single paint of any graphic at street zoom, in ms. */
const SINGLE_PAINT_MS = 40;
/** Whole-scene rebuild with label clearance, in ms, by number of graphics. */
const SCENE_MS: Record<number, number> = {200: 100, 800: 400, 1600: 750};
/** Measured, not budgeted, until the decorations are bounded by the view. @see robustnessEnvelope.sweep.test.ts */
const UNBOUNDED = new Set([
    'WireUnspecified',
    'WireSingleFence',
    'WireDoubleFence',
    'WireDoubleApronFence',
    'WireLowWireFence',
    'WireHighWireFence',
    'WireSingleConcertina',
    'WireDoubleStrandConcertina',
    'WireTripleStrandConcertina',
    'AntiTankDitchUnderConstruction',
    'AntiTankDitchCompleted',
    'AntiTankDitchReinforcedWithMines',
    'MinedAreaFenced',
    'Mineline',
    'MinefieldStaticDepiction',
]);

const EARTH_M_PER_DEG = 111_320;

function positions(geometry: Geometry | undefined): Position[] {
    if (!geometry) return [];
    const out: Position[] = [];
    const walk = (node: unknown): void => {
        if (!Array.isArray(node)) return;
        if (typeof node[0] === 'number') out.push(node as Position);
        else node.forEach(walk);
    };
    walk((geometry as {coordinates?: unknown}).coordinates);
    return out;
}

/** The sample base, `size` meters across, centred on `[lon, lat]`. */
function placedGraphic(name: TacticalGraphicName, size: number, lon: number, lat: number) {
    const sample = sampleBase(name);
    if (!sample) return undefined;
    const pts = positions(sample.geometry);
    const xs = pts.map(p => p[0]);
    const ys = pts.map(p => p[1]);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
    const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    const extent =
        Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * EARTH_M_PER_DEG || (sample.properties.radius ?? 1) * 2;
    const k = size / extent;
    const cos = Math.cos((lat * Math.PI) / 180);
    const map = (node: unknown): unknown =>
        Array.isArray(node) && typeof node[0] === 'number'
            ? [lon + (((node as Position)[0] - cx) * k) / cos, lat + ((node as Position)[1] - cy) * k]
            : Array.isArray(node)
              ? node.map(map)
              : node;
    const geometry = {...sample.geometry, coordinates: map((sample.geometry as {coordinates: unknown}).coordinates)} as Geometry;
    const properties = {...sample.properties};
    for (const key of ['radius', 'width', 'length', 'decorationSize'] as const) {
        if (typeof properties[key] === 'number') properties[key] = (properties[key] as number) * k;
    }
    return buildPaintedGraphic(name, geometry as never, properties);
}

function viewAround(points: Position[], resolution: number, widthPx = 1600, heightPx = 1000): PaintContext {
    const xs = points.map(p => p[0]);
    const ys = points.map(p => p[1]);
    const mx = (Math.min(...xs) + Math.max(...xs)) / 2;
    const my = (Math.min(...ys) + Math.max(...ys)) / 2;
    const hw = (widthPx / 2) * resolution;
    const hh = (heightPx / 2) * resolution;
    const view = {minX: mx - hw, maxX: mx + hw, minY: my - hh, maxY: my + hh};
    return {
        resolution,
        measureText: (t: string) => t.length * 9,
        view,
        decorationBounds: {minX: view.minX - hw, maxX: view.maxX + hw, minY: view.minY - hh, maxY: view.maxY + hh},
    };
}

/** Median of `runs` timings of `fn`, in ms, after one warm-up. */
function timed(fn: () => void, runs = 3): number {
    fn();
    const times: number[] = [];
    for (let i = 0; i < runs; i++) {
        const t0 = performance.now();
        fn();
        times.push(performance.now() - t0);
    }
    return times.sort((a, b) => a - b)[Math.floor(times.length / 2)];
}

const report: string[] = [];
afterAll(() => console.warn(`Performance budget:\n  ${report.join('\n  ')}`));

describe('the performance budget', () => {
    it('paints any one graphic at street zoom within the single-paint budget', () => {
        let slowest = {name: '', ms: 0};
        const unbounded: string[] = [];
        for (const name of listTacticalGraphicNames() as TacticalGraphicName[]) {
            const graphic = placedGraphic(name, 20_000, 10, 50);
            if (!graphic) continue;
            const context = viewAround(positions(graphic.graphic.geometry as Geometry), 0.3);
            const ms = timed(() => paintGraphic(graphic, context), 1);
            if (UNBOUNDED.has(name)) unbounded.push(`${name} ${ms.toFixed(0)} ms`);
            else if (ms > slowest.ms) slowest = {name, ms};
        }
        report.push(`slowest single paint at 0.3 m/px: ${slowest.name} ${slowest.ms.toFixed(1)} ms (budget ${SINGLE_PAINT_MS} ms)`);
        report.push(`not budgeted (unbounded decorations): ${unbounded.join(', ')}`);
        expect(slowest.ms).toBeLessThanOrEqual(SINGLE_PAINT_MS);
    }, 600_000);

    it.each(Object.keys(SCENE_MS).map(Number))(
        'rebuilds a scene of %i graphics with label clearance within budget',
        count => {
            configureTacticalGraphics({autoPlaceLabels: true});
            try {
                const names = (listTacticalGraphicNames() as TacticalGraphicName[]).filter(n => !UNBOUNDED.has(n));
                const side = Math.ceil(Math.sqrt(count));
                const items: ClearanceItem<PaintedGraphic>[] = [];
                for (let i = 0; i < count; i++) {
                    const name = names[i % names.length];
                    // 15 km graphics on a 20 km grid around 50° N.
                    const graphic = placedGraphic(
                        name,
                        15_000,
                        5 + ((i % side) * 20_000) / (EARTH_M_PER_DEG * Math.cos((50 * Math.PI) / 180)),
                        48 + (Math.floor(i / side) * 20_000) / EARTH_M_PER_DEG,
                    );
                    if (graphic) items.push({id: `g${i}`, feature: graphic.graphic, item: graphic});
                }
                const all = items.flatMap(i => positions(i.feature.geometry as Geometry));
                // A view that holds the whole scene, at the resolution that fits it on a 1600 px screen.
                const xs = all.map(p => p[0]);
                const resolution = (Math.max(...xs) - Math.min(...xs)) / 1600;
                const context = viewAround(all, resolution);
                const ms = timed(() => paintWithClearance(items, context, (graphic, ctx) => paintGraphic(graphic, ctx)));
                report.push(`scene of ${items.length} graphics with clearance: ${ms.toFixed(0)} ms (budget ${SCENE_MS[count]} ms)`);
                expect(ms).toBeLessThanOrEqual(SCENE_MS[count]);
            } finally {
                configureTacticalGraphics({autoPlaceLabels: false});
            }
        },
        600_000,
    );
});
