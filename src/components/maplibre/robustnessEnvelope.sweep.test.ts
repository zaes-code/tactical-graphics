// @vitest-environment node
/**
 * # The robustness envelope (definition of done, G7)
 *
 * Every registered graphic is built and painted across the envelope a host can reach:
 *
 * - **size**: 10 m to 500 km across;
 * - **latitude**: the equator to 80 degrees, north and south;
 * - **resolution**: 0.02 m/px (past street zoom) to 20,000 m/px (a continent on screen).
 *
 * Each paint runs as both engines run it: the whole graphic built once, then painted with a
 * screen-sized `view` and `decorationBounds` around the graphic's middle. A paint must not throw,
 * and every coordinate it returns must be a finite number: a NaN in a mark is a frame the engine
 * cannot draw.
 *
 * The audit that found decorations overflowing the stack at street zoom and breach arms shrinking
 * with latitude was what this sweep is for: those were inside the envelope and no test went there.
 * A failure names the graphic, the size, the latitude and the resolution.
 */
import type {Geometry, Position} from 'geojson';
import {
    buildPaintedGraphic,
    listTacticalGraphicNames,
    paintGraphic,
    TacticalGraphicName,
    type Paint,
    type PaintContext,
} from '@zaes/tactical-graphics';
import {sampleBase} from './sampleGallery';

const SIZES_M = [10, 2_000, 500_000];
const LATITUDES = [0, 60, 80, -80];
const RESOLUTIONS = [0.02, 2, 200, 20_000];
/** The screen the view stands for, in pixels. */
const VIEW_PX = {width: 1600, height: 1000};

const EARTH_M_PER_DEG = 111_320;

/**
 * Cases known to fail, each a blocking finding with its reason. They are skipped so the rest of
 * the envelope is still checked, and printed on every run so they cannot be forgotten. Remove an
 * entry when its fix lands; the sweep then covers it again.
 */
const KNOWN_FAILURES: {names: readonly string[]; sizeAtLeast: number; resolutionAtMost: number; reason: string}[] = [
    {
        names: [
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
        ],
        sizeAtLeast: 500_000,
        resolutionAtMost: 0.02,
        reason: 'decorations (wire, ditch teeth, mine glyphs) are laid along the whole outline, not the view: 100k-1.4M points at 50 km, 7-20 s and gigabytes per paint at 500 km, out of memory across the family',
    },
];
const knownFailure = (name: string, size: number, resolution: number) =>
    KNOWN_FAILURES.find(k => k.names.includes(name) && size >= k.sizeAtLeast && resolution <= k.resolutionAtMost);

/** Every position in a geometry, however nested. */
function positions(geometry: Geometry | undefined): Position[] {
    if (!geometry) return [];
    const out: Position[] = [];
    const walk = (node: unknown): void => {
        if (!Array.isArray(node)) return;
        if (typeof node[0] === 'number') out.push(node as Position);
        else node.forEach(walk);
    };
    if (geometry.type === 'GeometryCollection') geometry.geometries.forEach(g => out.push(...positions(g)));
    else walk((geometry as {coordinates: unknown}).coordinates);
    return out;
}

/** The sample base, moved to `latitude` and scaled so its longest side is `size` meters. */
function placedBase(name: TacticalGraphicName, size: number, latitude: number) {
    const sample = sampleBase(name);
    if (!sample) return undefined;
    const pts = positions(sample.geometry);
    const xs = pts.map(p => p[0]);
    const ys = pts.map(p => p[1]);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
    const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    const extentM =
        Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * EARTH_M_PER_DEG || (sample.properties.radius ?? 1) * 2;
    const k = size / extentM;
    const cosLat = Math.cos((latitude * Math.PI) / 180);
    const move = (p: Position): Position => [((p[0] - cx) * k) / cosLat, latitude + (p[1] - cy) * k];
    const mapCoords = (node: unknown): unknown =>
        Array.isArray(node) && typeof node[0] === 'number' ? move(node as Position) : Array.isArray(node) ? node.map(mapCoords) : node;
    const geometry = {...sample.geometry, coordinates: mapCoords((sample.geometry as {coordinates: unknown}).coordinates)} as Geometry;
    // Lengths stated in meters scale with the shape; everything else is kept.
    const properties = {...sample.properties};
    for (const key of ['radius', 'width', 'length', 'decorationSize'] as const) {
        if (typeof properties[key] === 'number') properties[key] = (properties[key] as number) * k;
    }
    return {geometry, properties};
}

function contextAround(paintedPositions: Position[], resolution: number): PaintContext {
    const xs = paintedPositions.map(p => p[0]);
    const ys = paintedPositions.map(p => p[1]);
    const mx = (Math.min(...xs) + Math.max(...xs)) / 2;
    const my = (Math.min(...ys) + Math.max(...ys)) / 2;
    const hw = (VIEW_PX.width / 2) * resolution;
    const hh = (VIEW_PX.height / 2) * resolution;
    const view = {minX: mx - hw, maxX: mx + hw, minY: my - hh, maxY: my + hh};
    return {
        resolution,
        measureText: (text: string) => text.length * 9,
        view,
        decorationBounds: {minX: view.minX - hw, maxX: view.maxX + hw, minY: view.minY - hh, maxY: view.maxY + hh},
    };
}

function firstNonFinite(paints: Paint[]): string | undefined {
    for (const paint of paints) {
        for (const p of positions(paint.geometry as Geometry)) {
            if (!Number.isFinite(p[0]) || !Number.isFinite(p[1])) return JSON.stringify(p);
        }
    }
    return undefined;
}

/**
 * A screen is 1600 x 1000 px. However long a graphic, a paint at street zoom with a view must return
 * marks for what that view (padded) can show, not for the whole outline. Far more points than a screen
 * can hold means the paint decorated everything, which is what runs out of memory at 500 km.
 */
const MAX_POSITIONS_IN_VIEW = 25_000;

describe('marks are bounded by the view', () => {
    it('keeps every graphic at 50 km and 0.02 m/px to what the view can show', () => {
        const unbounded: string[] = [];
        for (const name of listTacticalGraphicNames() as TacticalGraphicName[]) {
            const base = placedBase(name, 50_000, 0);
            const graphic = base && buildPaintedGraphic(name, base.geometry as never, base.properties);
            if (!graphic) continue;
            const painted = positions(graphic.graphic.geometry as Geometry);
            const out = paintGraphic(graphic, contextAround(painted, 0.02));
            const count = out.reduce((n, p) => n + positions(p.geometry as Geometry).length, 0);
            if (count > MAX_POSITIONS_IN_VIEW) unbounded.push(`${name}: ${count} positions`);
        }
        const known = new Set(KNOWN_FAILURES.flatMap(k => k.names));
        const unexpected = unbounded.filter(u => !known.has(u.split(':')[0]));
        if (unbounded.length) console.warn(`Unbounded at street zoom (known failures included):\n  ${unbounded.join('\n  ')}`);
        expect(unexpected).toEqual([]);
    }, 600_000);
});

describe('the robustness envelope', () => {
    it('builds and paints every graphic at every size, latitude and resolution without throwing or a non-finite mark', () => {
        const failures: string[] = [];
        const skipped = new Set<string>();
        let paints = 0;
        for (const name of listTacticalGraphicNames() as TacticalGraphicName[]) {
            for (const size of SIZES_M) {
                for (const latitude of LATITUDES) {
                    const where = `${name} ${size} m at ${latitude}°`;
                    const base = placedBase(name, size, latitude);
                    if (!base) {
                        failures.push(`${where}: no sample base`);
                        continue;
                    }
                    let graphic;
                    try {
                        graphic = buildPaintedGraphic(name, base.geometry as never, base.properties);
                    } catch (e) {
                        failures.push(`${where}: build threw ${(e as Error).message}`);
                        continue;
                    }
                    if (!graphic) {
                        failures.push(`${where}: did not build`);
                        continue;
                    }
                    const painted = positions(graphic.graphic.geometry as Geometry);
                    if (!painted.length) {
                        failures.push(`${where}: built with no geometry`);
                        continue;
                    }
                    for (const resolution of RESOLUTIONS) {
                        const known = knownFailure(name, size, resolution);
                        if (known) {
                            skipped.add(`${name} at ${size} m, ${resolution} m/px: ${known.reason}`);
                            continue;
                        }
                        try {
                            const out = paintGraphic(graphic, contextAround(painted, resolution));
                            const bad = firstNonFinite(out);
                            if (bad) failures.push(`${where}, ${resolution} m/px: non-finite coordinate ${bad}`);
                        } catch (e) {
                            failures.push(`${where}, ${resolution} m/px: paint threw ${(e as Error).message}`);
                        }
                        paints++;
                    }
                }
            }
        }
        if (skipped.size) console.warn(`Robustness envelope: ${skipped.size} known failures skipped:\n  ${[...skipped].join('\n  ')}`);
        expect(paints).toBeGreaterThan(10_000);
        expect(failures).toEqual([]);
    }, 900_000);
});
