/**
 * # Bad input is refused by name, and one bad record does not cost a file
 *
 * Before: a string snapshot version read as version 1 and reversed the
 * direction-of-attack arrows; one `null` in a file's features threw a raw TypeError and lost
 * every good graphic; `NaN`, `Infinity`, zero and negative sizes either blamed the control
 * points or drew a collapsed or flipped symbol as a success; and an empty line or a one-spot
 * area came back as success.
 */
import type {Feature, FeatureCollection, Geometry, Position} from 'geojson';
import {renderTacticalGraphic, TacticalGraphicError} from './render';
import {restoreSnapshotGraphics, type SkippedSnapshotFeature} from './restoreGraphic';
import {declaredSnapshotVersion, SNAPSHOT_VERSION, snapshotVersionOf, UnsupportedSnapshotVersionError} from './snapshot';
import {TacticalGraphicName} from './type';
import {readdirSync, readFileSync} from 'fs';
import {join} from 'path';

const RES = 1200;
const ARROW: Position[] = [[11.6, 41], [12, 41.1], [12.4, 41]];

const lineFeature = (name: string, coordinates: Position[], bag: object = {}): Feature => ({
    type: 'Feature',
    geometry: {type: 'LineString', coordinates},
    properties: {tacticalGraphic: {name, ...bag}},
});

const pointFeature = (name: string, bag: object = {}): Feature => ({
    type: 'Feature',
    geometry: {type: 'Point', coordinates: [12, 41]},
    properties: {tacticalGraphic: {name, ...bag}},
});

const file = (features: unknown[], version?: unknown): FeatureCollection =>
    ({type: 'FeatureCollection', ...(version === undefined ? {} : {tacticalGraphicsVersion: version}), features}) as FeatureCollection;

const baseOf = (fc: FeatureCollection): Position[] =>
    (restoreSnapshotGraphics(fc, RES)[0].graphic.base.geometry as {coordinates: Position[]}).coordinates;

const errorOf = (fn: () => unknown): Error | undefined => {
    try {
        fn();
    } catch (e) {
        return e as Error;
    }
    return undefined;
};

describe('snapshot version', () => {
    it('reads a whole number written as a string', () => {
        expect(declaredSnapshotVersion({tacticalGraphicsVersion: '3'})).toBe(3);
        expect(declaredSnapshotVersion({tacticalGraphicsVersion: ' 2 '})).toBe(2);
        expect(snapshotVersionOf({tacticalGraphicsVersion: '3'})).toBe(3);
        expect(declaredSnapshotVersion({tacticalGraphicsVersion: 'three'})).toBeUndefined();
        expect(declaredSnapshotVersion({tacticalGraphicsVersion: ''})).toBeUndefined();
    });

    it('does not reverse a direction-of-attack arrow filed under "3"', () => {
        const asNumber = baseOf(file([lineFeature(TacticalGraphicName.DirectionOfMainAttack, ARROW)], 3));
        const asString = baseOf(file([lineFeature(TacticalGraphicName.DirectionOfMainAttack, ARROW)], '3'));
        expect(asString).toEqual(asNumber);
    });

    it('refuses a file newer than the library, naming the version', () => {
        const newer = file([lineFeature(TacticalGraphicName.PhaseLine, ARROW)], SNAPSHOT_VERSION + 96);
        const error = errorOf(() => restoreSnapshotGraphics(newer, RES));
        expect(error).toBeInstanceOf(UnsupportedSnapshotVersionError);
        expect(error).toBeInstanceOf(TacticalGraphicError);
        expect((error as UnsupportedSnapshotVersionError).version).toBe(SNAPSHOT_VERSION + 96);
        expect(error?.message).toContain(String(SNAPSHOT_VERSION + 96));
    });
});

describe('restoreSnapshotGraphics on a malformed file', () => {
    const good = lineFeature(TacticalGraphicName.PhaseLine, ARROW);

    it('refuses something that is not a collection with a clear error', () => {
        expect(errorOf(() => restoreSnapshotGraphics(null as unknown as FeatureCollection, RES))).toBeInstanceOf(TacticalGraphicError);
        expect(errorOf(() => restoreSnapshotGraphics({features: {}} as unknown as FeatureCollection, RES))).toBeInstanceOf(TacticalGraphicError);
    });

    it('still reads a collection with no features list as empty', () => {
        expect(restoreSnapshotGraphics({type: 'FeatureCollection'} as FeatureCollection, RES)).toEqual([]);
    });

    it('skips bad entries, keeps the good ones and reports each skip', () => {
        const skipped: SkippedSnapshotFeature[] = [];
        const restored = restoreSnapshotGraphics(
            file([null, good, 7, {type: 'Feature', geometry: null, properties: {tacticalGraphic: {name: 'PhaseLine'}}}, {type: 'Feature', properties: null}]),
            RES,
            {onSkip: s => skipped.push(s)},
        );
        expect(restored).toHaveLength(1);
        expect(skipped.map(s => s.index)).toEqual([0, 2, 3, 4]);
        expect(skipped[2]).toMatchObject({name: 'PhaseLine', reason: 'feature has no geometry'});
        expect(skipped[3].reason).toBe('feature has no graphic name');
    });

    it('reports a point graphic it cannot size at a zero, NaN or negative resolution', () => {
        for (const resolution of [0, NaN, -5]) {
            const skipped: SkippedSnapshotFeature[] = [];
            const restored = restoreSnapshotGraphics(file([pointFeature(TacticalGraphicName.Destroy), good]), resolution, {onSkip: s => skipped.push(s)});
            expect(restored).toHaveLength(1);
            expect(skipped).toHaveLength(1);
            expect(skipped[0]).toMatchObject({index: 0, name: TacticalGraphicName.Destroy});
            expect(skipped[0].reason).toContain('radius');
        }
    });
});

describe('renderTacticalGraphic names the bad field', () => {
    const point = (bag: object) => () => renderTacticalGraphic(pointFeature(TacticalGraphicName.Destroy, {radius: 5000, ...bag}));
    const line = (bag: object) => () => renderTacticalGraphic(lineFeature(TacticalGraphicName.DirectionOfMainAttack, ARROW, bag));

    it.each([
        ['rotation', NaN],
        ['rotation', Infinity],
        ['radius', Infinity],
        ['radius', 0],
        ['radius', -30000],
        ['radius', 'wide'],
    ])('%s = %s', (field, value) => {
        const error = errorOf(point({[field]: value}));
        expect(error).toBeInstanceOf(TacticalGraphicError);
        expect(error?.message).toContain(`"${field}"`);
        expect(error?.message).not.toContain('control points');
        expect(error?.message).toContain(typeof value === 'string' ? `"${value}"` : String(value));
    });

    it.each([
        ['width', -20000],
        ['width', 0],
        ['decorationSize', NaN],
        ['length', -1],
    ])('%s = %s on a line', (field, value) => {
        const error = errorOf(line({[field]: value}));
        expect(error).toBeInstanceOf(TacticalGraphicError);
        expect(error?.message).toContain(`"${field}"`);
    });

    it('reads a numeric string as its number', () => {
        const fromNumbers = renderTacticalGraphic(pointFeature(TacticalGraphicName.Destroy, {radius: 5000, rotation: 90}));
        const fromStrings = renderTacticalGraphic(pointFeature(TacticalGraphicName.Destroy, {radius: '5000', rotation: '90'}));
        expect(fromStrings.graphic.geometry).toEqual(fromNumbers.graphic.geometry);
        expect((fromStrings.graphic.properties as {tacticalGraphic: {radius: unknown}}).tacticalGraphic.radius).toBe(5000);
    });

    it('leaves valid input alone', () => {
        const feature = pointFeature(TacticalGraphicName.Destroy, {radius: 5000, rotation: 30});
        const bag = feature.properties!.tacticalGraphic;
        expect((renderTacticalGraphic(feature).graphic.properties as {tacticalGraphic: unknown}).tacticalGraphic).toBe(bag);
    });
});

describe('renderTacticalGraphic refuses a base nothing can be drawn from', () => {
    const render = (name: string, geometry: Geometry) => () =>
        renderTacticalGraphic({type: 'Feature', geometry, properties: {tacticalGraphic: {name}}});
    const refused = (fn: () => unknown, words: string) => {
        const error = errorOf(fn);
        expect(error).toBeInstanceOf(TacticalGraphicError);
        expect(error?.message).toContain(words);
    };

    it('a line with no positions', () => {
        refused(render(TacticalGraphicName.PhaseLine, {type: 'LineString', coordinates: []}), 'no positions');
        refused(render(TacticalGraphicName.Cover, {type: 'LineString', coordinates: []}), 'no positions');
    });

    it('but not a draw in progress: one click, or the same click twice', () => {
        // The engines render on every pointer move. @see wireDegenerate.test.ts
        for (const coordinates of [[[12, 41]], [[12, 41], [12, 41]]]) {
            expect(() => render(TacticalGraphicName.PhaseLine, {type: 'LineString', coordinates})()).not.toThrow();
            expect(() => render(TacticalGraphicName.Cover, {type: 'LineString', coordinates})()).not.toThrow();
        }
    });

    it('a ring of fewer than four positions', () => {
        refused(render(TacticalGraphicName.AssemblyArea, {type: 'Polygon', coordinates: [[[12, 41], [12.1, 41], [12, 41]]]}), 'at least 4 positions');
        refused(render(TacticalGraphicName.AssemblyArea, {type: 'Polygon', coordinates: []}), 'no ring');
    });

    it('an area with every vertex on one spot', () => {
        const ring = [[12, 41], [12, 41], [12, 41], [12, 41]];
        refused(render(TacticalGraphicName.AssemblyArea, {type: 'Polygon', coordinates: [ring]}), 'same spot');
    });

    it('a latitude off the globe or a position that is not numbers', () => {
        refused(render(TacticalGraphicName.PhaseLine, {type: 'LineString', coordinates: [[12, 95], [12.4, 41]]}), 'latitude 95');
        refused(render(TacticalGraphicName.PhaseLine, {type: 'LineString', coordinates: [[12, NaN], [12.4, 41]]}), 'finite numbers');
    });

    it('still draws a line that runs past 180 degrees of longitude', () => {
        expect(() => render(TacticalGraphicName.PhaseLine, {type: 'LineString', coordinates: [[179.5, 41], [180.5, 41.1]]})()).not.toThrow();
    });
});

describe('the library does not write to the console', () => {
    it('has no console calls outside its tests', () => {
        const root = join(__dirname, '..');
        const files = (readdirSync(root, {recursive: true}) as string[]).filter(f => f.endsWith('.ts'));
        expect(files.length).toBeGreaterThan(100);
        const offenders = files
            .filter(f => !f.endsWith('.test.ts'))
            .filter(f => /\bconsole\.(log|warn|error|info|debug)\(/.test(readFileSync(join(root, f), 'utf8')));
        expect(offenders).toEqual([]);
    });
});
