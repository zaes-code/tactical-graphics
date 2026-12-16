/**
 * # The OpenLayers paint frame
 *
 * OpenLayers styles one feature at a time with only a resolution, so the manager opens a frame
 * around each map render that hands the style functions the view and the labels styled before.
 * These pin that a phase line's label follows the view inside a frame, that two labels styled in
 * one frame keep clear of each other, and that a style call outside a frame paints as before.
 * @see beginPaintFrame
 */

import {Feature} from 'ol';
import {LineString, Point} from 'ol/geom';
import type {Style} from 'ol/style';
import {TACTICAL_GRAPHIC_KEY, TacticalGraphicName, addGraphicLines, configureTacticalGraphics, emptyLabelSpace, resetTacticalGraphicsConfig} from '@zaes/tactical-graphics';
import {beginPaintFrame, endPaintFrame, graphicsNearView, toPaintFeature} from './paintToOpenLayers';
import {getAreaLabelStylesFn, phaseLineStyleFunc} from './openlayerStyles';

const RESOLUTION = 100;

const phaseLine = (id: string, y: number, designation: string) =>
    new Feature({
        geometry: new LineString([
            [-200_000, y],
            [200_000, y],
        ]),
        symbolId: id,
        role: 'graphic',
        [TACTICAL_GRAPHIC_KEY]: {name: TacticalGraphicName.PhaseLine, designation},
    });

/** Where a styled feature's text is drawn. */
const textAt = (styles: Style[]) =>
    styles
        .filter(s => s.getText()?.getText())
        .map(s => (s.getGeometry() as {getCoordinates(): number[]} | null)?.getCoordinates?.())
        .filter((c): c is number[] => !!c);

const style = phaseLineStyleFunc(TacticalGraphicName.PhaseLine);

beforeEach(() => configureTacticalGraphics({autoPlaceLabels: true}));
afterEach(() => {
    endPaintFrame();
    resetTacticalGraphicsConfig();
});

describe('the OpenLayers paint frame', () => {
    // Only the middle of the line is on screen: both ends, and their labels, are off it.
    const view = {minX: -50_000, minY: -40_000, maxX: 50_000, maxY: 40_000};

    it('puts an off-screen label onto the view inside a frame, and nowhere else', () => {
        const line = phaseLine('a', 0, 'BLUE');
        const outside = textAt(style(line, RESOLUTION) as Style[]);
        expect(outside.length).toBeGreaterThan(0);
        expect(outside.every(([x]) => x < view.minX || x > view.maxX)).toBe(true);

        beginPaintFrame(view, RESOLUTION, () => [{id: 'a', feature: toPaintFeature(line)!}]);
        const inside = textAt(style(line, RESOLUTION) as Style[]);
        expect(inside.some(([x, y]) => x >= view.minX && x <= view.maxX && y >= view.minY && y <= view.maxY)).toBe(true);
    });

    it('leaves the label at its usual place when the host turns auto placement off', () => {
        configureTacticalGraphics({autoPlaceLabels: false});
        const line = phaseLine('a', 0, 'BLUE');
        const outside = textAt(style(line, RESOLUTION) as Style[]);
        beginPaintFrame(view, RESOLUTION, () => [{id: 'a', feature: toPaintFeature(line)!}]);
        expect(textAt(style(line, RESOLUTION) as Style[])).toEqual(outside);
    });

    it('keeps two labels styled in one frame off each other', () => {
        // Close enough that the moved labels would overlap, far enough apart that the second
        // label has room clear of the first line. (Closer, there is no clear place at all, and
        // a label with none keeps its usual one.)
        const [a, b] = [phaseLine('a', 0, 'BLUE'), phaseLine('b', 1_500, 'RED')];
        const graphics = () => [a, b].map(f => ({id: f.get('symbolId') as string, feature: toPaintFeature(f)!}));

        beginPaintFrame(view, RESOLUTION, graphics);
        const first = textAt(style(a, RESOLUTION) as Style[]);
        const crowded = textAt(style(b, RESOLUTION) as Style[]);
        endPaintFrame();

        // Styled alone in a frame, the second label lands where the first one sits.
        beginPaintFrame(view, RESOLUTION, graphics);
        const alone = textAt(style(b, RESOLUTION) as Style[]);
        endPaintFrame();

        expect(alone).not.toEqual(crowded);
        expect(first.length).toBeGreaterThan(0);
    });

    it('ignores a frame drawn at another resolution, as a hit test at a different zoom would be', () => {
        const line = phaseLine('a', 0, 'BLUE');
        const plain = textAt(style(line, RESOLUTION) as Style[]);
        beginPaintFrame(view, RESOLUTION * 2, () => [{id: 'a', feature: toPaintFeature(line)!}]);
        expect(textAt(style(line, RESOLUTION) as Style[])).toEqual(plain);
    });
});

describe('the graphics a frame reads for its labels', () => {
    const view = {minX: -50_000, minY: -40_000, maxX: 50_000, maxY: 40_000};

    it('skips every graphic far off screen without reading its shape', () => {
        const near = phaseLine('near', 0, 'BLUE');
        const far = Array.from({length: 50}, (_, i) => phaseLine(`far-${i}`, 1_000_000 + i * 1_000, 'RED'));
        const reads = far.map(f => vi.spyOn(f.getGeometry()!, 'getCoordinates'));
        expect(graphicsNearView([...far, near], view).map(g => g.id)).toEqual(['near']);
        expect(reads.every(read => read.mock.calls.length === 0)).toBe(true);
    });

    it('leaves out only lines the labels never kept clear of', () => {
        // Either side of the margin `addGraphicLines` keeps, half a view past the edge at y = 80,000.
        const features = [0, 60_000, 79_000, 81_000, -79_000, -81_000, 500_000].map((y, i) => phaseLine(`${i}`, y, 'A'));
        const kept = (graphics: Array<{id: string; feature: NonNullable<ReturnType<typeof toPaintFeature>>}>) => {
            const space = emptyLabelSpace();
            for (const {id, feature} of graphics) addGraphicLines(space, id, feature, view);
            return space.lines;
        };
        const all = features.map(f => ({id: f.get('symbolId') as string, feature: toPaintFeature(f)!}));
        expect(kept(graphicsNearView(features, view))).toEqual(kept(all));
        expect(kept(all)).toHaveLength(4);
    });
});

describe('an area label in the OpenLayers paint frame', () => {
    // An objective far wider than the view, whose centered name is off to the west of it.
    const ring = [
        [-200_000, -100_000],
        [200_000, -100_000],
        [200_000, 100_000],
        [-200_000, 100_000],
        [-200_000, -100_000],
    ];
    const label = () =>
        new Feature({
            geometry: new Point([0, 0]),
            symbolId: 'obj',
            role: 'label',
            polygonRing: ring,
            [TACTICAL_GRAPHIC_KEY]: {name: TacticalGraphicName.ObjectiveArea, designation: 'SWORD'},
        });
    const view = {minX: 100_000, minY: -40_000, maxX: 180_000, maxY: 40_000};
    const areaStyle = getAreaLabelStylesFn(TacticalGraphicName.ObjectiveArea);

    it('moves into the visible part of the area, as the other engines move it', () => {
        const feature = label();
        const outside = textAt(areaStyle(feature, RESOLUTION) as Style[]);
        expect(outside.length).toBeGreaterThan(0);
        expect(outside.every(([x]) => x < view.minX)).toBe(true);

        beginPaintFrame(view, RESOLUTION, () => []);
        const inside = textAt(areaStyle(feature, RESOLUTION) as Style[]);
        expect(inside.length).toBeGreaterThan(0);
        expect(inside.every(([x, y]) => x >= view.minX && x <= view.maxX && y >= view.minY && y <= view.maxY)).toBe(true);
    });
});

describe('an area label OpenLayers would not style', () => {
    it('is styled with the area, onto the view, when its own point is past the render buffer', () => {
        const ring = [
            [-200_000, -100_000],
            [200_000, -100_000],
            [200_000, 100_000],
            [-200_000, 100_000],
            [-200_000, -100_000],
        ];
        const label = new Feature({
            geometry: new Point([0, 0]),
            symbolId: 'obj',
            role: 'label',
            polygonRing: ring,
            [TACTICAL_GRAPHIC_KEY]: {name: TacticalGraphicName.ObjectiveArea, designation: 'SWORD'},
        });
        label.setStyle(getAreaLabelStylesFn(TacticalGraphicName.ObjectiveArea));
        // The outline, which does meet the view; styled through the same wrapper as any graphic.
        const outline = new Feature({geometry: new LineString(ring), symbolId: 'obj', role: 'graphic'});
        const outlineStyle = phaseLineStyleFunc(TacticalGraphicName.PhaseLine);
        const view = {minX: 100_000, minY: -40_000, maxX: 180_000, maxY: 40_000};

        beginPaintFrame(view, RESOLUTION, () => [], {labelOf: id => (id === 'obj' ? label : undefined), bufferPx: 100});
        const drawn = (outlineStyle(outline, RESOLUTION) as Style[]).filter(
            s => s.getText()?.getText() === 'SWORD' || s.getText()?.getText()?.includes('SWORD'),
        );
        expect(drawn.length).toBeGreaterThan(0);
        const at = (drawn[0].getGeometry() as unknown as {getCoordinates(): number[]}).getCoordinates();
        expect(at[0] >= view.minX && at[0] <= view.maxX && at[1] >= view.minY && at[1] <= view.maxY).toBe(true);
    });

    it('is left to its own feature when its point is within the render buffer', () => {
        const label = new Feature({geometry: new Point([150_000, 0]), symbolId: 'obj', role: 'label'});
        label.setStyle(() => {
            throw new Error('styled twice');
        });
        const outline = new Feature({
            geometry: new LineString([
                [-200_000, 0],
                [200_000, 0],
            ]),
            symbolId: 'obj',
            role: 'graphic',
        });
        beginPaintFrame({minX: 100_000, minY: -40_000, maxX: 180_000, maxY: 40_000}, RESOLUTION, () => [], {labelOf: () => label, bufferPx: 100});
        expect(() => phaseLineStyleFunc(TacticalGraphicName.PhaseLine)(outline, RESOLUTION)).not.toThrow();
    });
});
