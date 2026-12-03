/**
 * # Advance to contact's field A lands in the same place on both engines
 *
 * APP-06 342900's Template boxes A in the tail, between the rails at point N-1, and the
 * Example draws a unit symbol there. The library says where (`advanceToContactSymbol`), the
 * host's centre-symbol provider says what, and each engine reaches the placement its own way:
 * MapLibre through `centerSymbolPlacement`, OpenLayers through the holder's style function. A
 * fact read twice is a fact that can drift, so both are asked here for the same graphic.
 *
 * The providers here stand in for a host's; nothing in the package imports a symbol library.
 */
import Feature from 'ol/Feature';
import {MultiLineString, Point} from 'ol/geom';
import {Icon} from 'ol/style';
import {
    CENTER_SYMBOL_GRAPHICS,
    TACTICAL_GRAPHIC_KEY,
    TacticalGraphicName,
    axisWithWidthPoint,
    buildPaintedGraphic,
    resetTacticalGraphicsConfig,
    setSecuritySymbolProvider,
} from '@zaes/tactical-graphics';
import {centerSymbolPlacement} from './maplibre/native/NativeLayerRenderer';
import {advanceToContactStyleFunc} from './openlayers/openlayerStyles';

const NAME = TacticalGraphicName.AdvanceToContact;
const HALF_WIDTH = 1400;
const RESOLUTION = 20;
const CONTEXT = {resolution: RESOLUTION, measureText: (text: string) => text.length * 8};

/** lon/lat to projected metres. Local, so the suite compares in the frame OpenLayers draws in. */
function toMercator([lon, lat]: number[]): [number, number] {
    const R = 6378137;
    return [(lon * Math.PI * R) / 180, R * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))];
}

function painted() {
    const base = {type: 'LineString' as const, coordinates: axisWithWidthPoint(NAME, [[-0.42, 51.55], [-0.2, 51.55]], HALF_WIDTH)};
    return buildPaintedGraphic(NAME, base, {radius: HALF_WIDTH})!;
}

/** The OpenLayers styles for the same line work, in the projected metres the holder's feature carries. */
function openLayersIcons(): {src: string; at: number[]}[] {
    const graphic = painted();
    const parts = (graphic.graphic.geometry as {coordinates: number[][][]}).coordinates;
    const feature = new Feature(new MultiLineString(parts));
    feature.set(TACTICAL_GRAPHIC_KEY, {name: NAME, radius: HALF_WIDTH});
    feature.set('graphicName', NAME);
    feature.set('symbolId', graphic.id);
    const out = advanceToContactStyleFunc()(feature, RESOLUTION);
    const styles = Array.isArray(out) ? out : out ? [out] : [];
    return styles
        .filter(s => s.getImage?.() instanceof Icon)
        .map(s => ({src: (s.getImage() as Icon).getSrc()!, at: (s.getGeometry() as Point).getCoordinates()}));
}

/** The tail's two corners, its midpoint, the body width and the arrow's tip, in projected metres. */
function tailOf() {
    const parts = (painted().graphic.geometry as {coordinates: number[][][]}).coordinates;
    const left = parts[0][0];
    const right = parts[2][parts[2].length - 1];
    return {
        mid: [(left[0] + right[0]) / 2, (left[1] + right[1]) / 2],
        width: Math.hypot(right[0] - left[0], right[1] - left[1]),
        tip: parts[1][2],
    };
}

beforeEach(() => resetTacticalGraphicsConfig());
afterEach(() => setSecuritySymbolProvider(undefined));

describe('advance to contact, field A', () => {
    it('is one of the graphics that carry a host-supplied unit symbol', () => {
        expect(CENTER_SYMBOL_GRAPHICS.has(NAME)).toBe(true);
    });

    it('draws nothing on either engine when the host registers no provider', () => {
        expect(centerSymbolPlacement(painted(), CONTEXT)).toBeUndefined();
        expect(openLayersIcons()).toEqual([]);
    });

    it('sits in the tail, between the rails, on MapLibre', () => {
        setSecuritySymbolProvider(() => ({src: 'unit', sizePx: 25}));
        const placed = centerSymbolPlacement(painted(), CONTEXT)!;
        expect(placed).toBeDefined();
        expect(placed.sizePx).toBe(25);

        const at = toMercator(placed.at);
        const {mid, width, tip} = tailOf();
        // Inside the tail: closer to the tail's midpoint than half the body width, and ahead
        // of the tail line rather than behind it.
        const fromTail = Math.hypot(at[0] - mid[0], at[1] - mid[1]);
        expect(fromTail).toBeLessThan(width / 2);
        expect(fromTail).toBeGreaterThan(0);
        const forward = [tip[0] - mid[0], tip[1] - mid[1]];
        expect((at[0] - mid[0]) * forward[0] + (at[1] - mid[1]) * forward[1]).toBeGreaterThan(0);
        // At the rear of the symbol, nowhere near the head.
        expect(Math.hypot(at[0] - tip[0], at[1] - tip[1])).toBeGreaterThan(Math.hypot(tip[0] - mid[0], tip[1] - mid[1]) * 0.9);
    });

    it('lands on the same spot on OpenLayers as on MapLibre', () => {
        setSecuritySymbolProvider(() => ({src: 'unit', sizePx: 25}));
        const maplibre = toMercator(centerSymbolPlacement(painted(), CONTEXT)!.at);
        const icons = openLayersIcons();
        expect(icons).toHaveLength(1);
        expect(icons[0].src).toBe('unit');
        expect(icons[0].at[0]).toBeCloseTo(maplibre[0], 3);
        expect(icons[0].at[1]).toBeCloseTo(maplibre[1], 3);
    });

    it('shrinks to stay between the rails when the arrow is small on screen', () => {
        setSecuritySymbolProvider(() => 'unit');
        const {width} = tailOf();
        // A resolution at which the body is 20 px wide: the symbol may take 0.8 of it.
        const resolution = width / 20;
        const placed = centerSymbolPlacement(painted(), {...CONTEXT, resolution})!;
        expect(placed.sizePx).toBeCloseTo(16, 5);
    });
});
