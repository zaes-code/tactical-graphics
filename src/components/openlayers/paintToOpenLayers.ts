import Feature, {FeatureLike} from 'ol/Feature';
import {Fill, Stroke, Style, Text} from 'ol/style';
import CircleStyle from 'ol/style/Circle';
import {intersects} from 'ol/extent';
import {Geometry, GeometryCollection, LineString, MultiLineString, MultiPoint, MultiPolygon, Point, Polygon} from 'ol/geom';
import RenderFeature from 'ol/render/Feature';
import {
    TACTICAL_GRAPHIC_KEY,
    TacticalGraphicEchelon,
    TacticalGraphicName,
    addGraphicLines,
    decorationBoundsFor,
    emptyLabelSpace,
    getAutoPlaceLabels,
    hatchTileSegments,
    placeAreaLabel,
    standardProperties,
    takeLabels,
    withClearance,
    withFadedPaints,
    withFittedDashes,
    withHiddenAmplifiers,
    withLegibleText,
    withUnobscuredNames,
} from '@zaes/tactical-graphics';
import type {
    FillSpec,
    HatchSpec,
    LabelSpace,
    Paint,
    PaintContext,
    PaintFeature,
    ProjectedBounds,
    ProjectedGeometry,
    ProjectedInputGeometry,
    ProjectedPosition,
    SecuritySymbolProvider,
    StrokeSpec,
    TacticalGraphicProperties,
} from '@zaes/tactical-graphics';
import {readGraphicLabels} from './graphicProperties';
import {graphicOpacityOf} from './graphicOpacity';
import {getTextWidth} from './textMeasure';
import {GraphicLinkRegistry} from '../../utils/graphicLinkRegistry';

/**
 * # Paint lists → OpenLayers styles
 *
 * The bridge that lets **one** implementation serve both renderers.
 *
 * A ported style function lives in `tacticalgraphics/symbology/` and returns
 * `Paint[]`. This turns that list into the `Style[]` OpenLayers wants, so a
 * graphic can be ported once and rendered by both. The alternative — leaving
 * `openlayerStyles.ts` alone and writing a second copy of each function for
 * MapLibre — is 69 functions maintained twice, and the two would drift on the
 * first bug fix that only landed in one.
 *
 * It also makes the port **self-verifying**, which is the real reason to do it
 * this way. There are ~4,000 existing tests that assert on what the OpenLayers
 * style functions produce, plus a sample gallery covering the registry. Route OpenLayers
 * through the paint functions and every one of those becomes a parity test for
 * the ported code, for free. A port that keeps the two renderers separate has
 * nothing checking that the new function still draws what the old one did.
 *
 * ## Why the conversion is this cheap
 *
 * `ProjectedGeometry` holds EPSG:3857 meters, which is exactly the frame an
 * OpenLayers `StyleFunction` already works in — so the geometry is a constructor
 * call, not a reprojection. The MapLibre side has to invert the Mercator on the
 * way out; this side has nothing to do. That asymmetry is why the paint layer
 * standardized on projected meters rather than lon/lat.
 *
 * Every spec field maps 1:1 onto an OpenLayers style option, because the `Paint`
 * shapes were derived from what these 69 functions actually use.
 */

/**
 * A hatch spec as a `CanvasPattern`.
 *
 * Cached on the spec's own values: the pattern is rebuilt on every style call
 * otherwise, and these run per feature per frame. A tiny record keyed on the four
 * parameters — hosts use one or two hatches, so it stays small.
 *
 * Returns the flat color when there is no DOM to build a canvas in, which keeps
 * this module importable in Node. @see FillSpec — `color` is the documented
 * fallback for exactly this.
 */
const hatchCache: Record<string, CanvasPattern> = {};

function toFillColor(spec: FillSpec): string | CanvasPattern {
    if (!spec.pattern) return spec.color;
    if (typeof document === 'undefined') return spec.color;

    const {kind, color, sizePx, lineWidthPx} = spec.pattern;
    const key = `${kind}|${color}|${sizePx}|${lineWidthPx}`;
    const cached = hatchCache[key];
    if (cached) return cached;

    const pattern = buildHatch(spec.pattern);
    if (!pattern) return spec.color;
    hatchCache[key] = pattern;
    return pattern;
}

function buildHatch(spec: HatchSpec): CanvasPattern | null {
    const canvas = document.createElement('canvas');
    canvas.width = spec.sizePx;
    canvas.height = spec.sizePx;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.strokeStyle = spec.color;
    ctx.lineWidth = spec.lineWidthPx;
    ctx.beginPath();
    // The tile's strokes come from the library, so `cross` cannot silently render as
    // `diagonal` here while looking right somewhere else. @see hatchTileSegments
    for (const [x0, y0, x1, y1] of hatchTileSegments(spec)) {
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
    }
    ctx.stroke();

    return ctx.createPattern(canvas, 'repeat');
}

function toStroke(spec: StrokeSpec): Stroke {
    return new Stroke({
        color: spec.color,
        width: spec.widthPx,
        lineDash: spec.dashPx,
        lineCap: spec.cap,
        lineJoin: spec.join,
    });
}

/** A paint geometry as the matching OpenLayers geometry. Coordinates pass through unchanged. */
export function toOlGeometry(geometry: ProjectedGeometry): Geometry {
    switch (geometry.type) {
        case 'Point':
            return new Point(geometry.coordinates);
        case 'MultiPoint':
            return new MultiPoint(geometry.coordinates);
        case 'LineString':
            return new LineString(geometry.coordinates);
        case 'MultiLineString':
            return new MultiLineString(geometry.coordinates);
        case 'Polygon':
            return new Polygon(geometry.coordinates);
        case 'MultiPolygon':
            return new MultiPolygon(geometry.coordinates);
    }
}

/**
 * One mark as one `Style`.
 *
 * **`geometry` is always set explicitly**, even when it is the feature's own.
 * A paint function may return a mark whose geometry it synthesized — teeth, a cut
 * arc, a label anchor — and that is the whole point of the layer; letting a mark
 * fall back to the feature's geometry would silently draw the undecorated shape.
 */
export function paintToOlStyle(paint: Paint): Style {
    const {geometry, stroke, fill, text, circle, zIndex} = paint;

    return new Style({
        geometry: toOlGeometry(geometry),
        zIndex,
        stroke: stroke ? toStroke(stroke) : undefined,
        fill: fill ? new Fill({color: toFillColor(fill)}) : undefined,
        image: circle
            ? new CircleStyle({
                radius: circle.radiusPx,
                fill: circle.fill ? new Fill({color: toFillColor(circle.fill)}) : undefined,
                stroke: circle.stroke ? toStroke(circle.stroke) : undefined,
            })
            : undefined,
        text: text
            ? new Text({
                text: text.text,
                font: text.font,
                fill: new Fill({color: text.fill}),
                stroke: text.halo ? new Stroke({color: text.halo.color, width: text.halo.widthPx}) : undefined,
                scale: text.scale,
                rotation: text.rotation,
                textAlign: text.align,
                justify: text.justify,
                textBaseline: text.baseline,
                // Raw screen pixels, and OpenLayers does not multiply them by `scale` —
                // measured, not assumed. A paint function whose label scale varies has
                // to fold the scale into the offset itself, which is why these pass
                // through untouched.
                offsetX: text.offsetXPx,
                offsetY: text.offsetYPx,
                placement: text.placement,
            })
            : undefined,
    });
}

/** A whole paint list as OpenLayers styles, in paint order. */
export function paintToOlStyles(paints: Paint[]): Style[] {
    return paints.map(paintToOlStyle);
}

/**
 * An OpenLayers geometry as a paint geometry. Coordinates pass through unchanged —
 * both sides are EPSG:3857 meters.
 *
 * **`GeometryCollection` has to be handled, not skipped.** Several mission-task
 * generators pack their arcs, arrowheads and solid teeth into one, and returning
 * `undefined` for those made every arc graphic render nothing at all. The existing
 * hostility tests caught it the moment OpenLayers started rendering through this
 * bridge, which is the argument for routing it this way in one line.
 *
 * `Circle` is still `undefined`: it is a live editing geometry the holders resolve
 * to a Polygon before styling, so a paint function should return an empty list
 * rather than guess at a segment count.
 */
export function fromOlGeometry(geometry: Geometry | RenderFeature | undefined): ProjectedInputGeometry | undefined {
    if (!geometry || geometry instanceof RenderFeature) return undefined;
    const type = geometry.getType();
    switch (type) {
        case 'Point':
            return {type, coordinates: (geometry as Point).getCoordinates() as ProjectedPosition};
        case 'MultiPoint':
            return {type, coordinates: (geometry as MultiPoint).getCoordinates() as ProjectedPosition[]};
        case 'LineString':
            return {type, coordinates: (geometry as LineString).getCoordinates() as ProjectedPosition[]};
        case 'MultiLineString':
            return {type, coordinates: (geometry as MultiLineString).getCoordinates() as ProjectedPosition[][]};
        case 'Polygon':
            return {type, coordinates: (geometry as Polygon).getCoordinates() as ProjectedPosition[][]};
        case 'MultiPolygon':
            return {type, coordinates: (geometry as MultiPolygon).getCoordinates() as ProjectedPosition[][][]};
        case 'GeometryCollection':
            return {
                type,
                // Nested collections are flattened away by the recursion returning only
                // non-collection members — no generator emits one, and a mark cannot
                // hold a collection anyway.
                geometries: (geometry as GeometryCollection)
                    .getGeometries()
                    .map(fromOlGeometry)
                    .filter((g): g is ProjectedGeometry => !!g && g.type !== 'GeometryCollection'),
            };
        default:
            return undefined;
    }
}

/**
 * An OpenLayers feature as a `PaintFeature`.
 *
 * The stamped values (`graphicSize`, `drawingResolution`, `graphicCenter`,
 * `graphicLabelPoint`) are read off the feature exactly as the style functions
 * always read them; the holders that stamp them are unchanged.
 *
 * `name` comes from the amplifier bag first and the loose `graphicName` key
 * second, mirroring `readHostility`'s precedence: the bag is what
 * `writeGraphicProperties` sets and what survives a save, and the loose key is
 * what the demo's draw path stamps.
 */
/**
 * The graphic's extent, from the four keys `AreaGraphicBase` stamps on its label
 * feature. All four or nothing — a partial extent would place a corner anchor
 * somewhere arbitrary, which is worse than not placing it.
 */
function readBounds(feature: FeatureLike): PaintFeature['bounds'] {
    const minX = feature.get('polygonMinX') as number | undefined;
    const minY = feature.get('polygonMinY') as number | undefined;
    const maxX = feature.get('polygonMaxX') as number | undefined;
    const maxY = feature.get('polygonMaxY') as number | undefined;
    if (minX !== undefined && minY !== undefined && maxX !== undefined && maxY !== undefined) {
        return {minX, minY, maxX, maxY};
    }
    return ownBounds(feature) ?? holderBounds(feature);
}

/**
 * The feature's own extent, when the feature *is* the shape.
 *
 * Most paints are handed the drawn geometry rather than a label anchor — the relief in
 * place carves its own gap, the block family draws its letter into its own arrow — and a
 * feature carrying real line or area geometry is the most reliable statement of its size
 * there is. Asked before the holder, which is bookkeeping and can be missing; a bare
 * `Point` or `MultiPoint` is an anchor rather than a shape and answers nothing, so those
 * fall through.
 */
function ownBounds(feature: FeatureLike): PaintFeature['bounds'] {
    const geometry = feature.getGeometry();
    const type = geometry?.getType();
    if (!geometry || !type || type === 'Point' || type === 'MultiPoint') return undefined;
    const extent = geometry.getExtent();
    if (!extent || !extent.every((n: number) => Number.isFinite(n))) return undefined;
    const [minX, minY, maxX, maxY] = extent;
    return {minX, minY, maxX, maxY};
}

/**
 * The extent of the graphic this feature belongs to, found through its holder.
 *
 * **MapLibre has always had this and OpenLayers has not.** Its adapter derives
 * `bounds` from the graphic's own geometry for every graphic; here it came from four keys
 * that only `AreaGraphicBase` stamps, so every general rule measured against a graphic's
 * size worked on one engine and quietly did nothing on the other — and the label size cap
 * is exactly such a rule.
 *
 * A label feature is a bare anchor point, so the extent has to come from somewhere else.
 * The registry already maps every feature to its holder for the properties dialog, and the
 * holder publishes the drawn feature. Nothing to stamp, nothing for a new holder to
 * remember, and a graphic that is not registered simply gets no bounds — the same as
 * before.
 */
function holderBounds(feature: FeatureLike): PaintFeature['bounds'] {
    if (!(feature instanceof Feature)) return undefined;
    const holder = GraphicLinkRegistry.getFromFeature(feature);
    const drawn = holder?.getFeatures?.().find((f: Feature) => f.get('role') === 'graphic') ?? undefined;
    const extent = drawn?.getGeometry()?.getExtent();
    if (!extent || !extent.every((n: number) => Number.isFinite(n))) return undefined;
    const [minX, minY, maxX, maxY] = extent;
    return {minX, minY, maxX, maxY};
}

/** The segment a label lies along, from the pair `AreaGraphicBase` stamps. */
function readLabelSegment(feature: FeatureLike): PaintFeature['labelSegment'] {
    const a = feature.get('labelSegmentA') as ProjectedPosition | undefined;
    const b = feature.get('labelSegmentB') as ProjectedPosition | undefined;
    return a && b ? [a, b] : undefined;
}

export function toPaintFeature(feature: FeatureLike, name?: TacticalGraphicName): PaintFeature | undefined {
    const geometry = fromOlGeometry(feature.getGeometry());
    if (!geometry) return undefined;

    const bag = readGraphicLabels(feature) as Partial<TacticalGraphicProperties>;
    const resolvedName = (bag.name ?? name ?? feature.get('graphicName')) as TacticalGraphicName;
    const graphicId = feature.get('symbolId') as string | undefined;

    return {
        geometry,
        // The configured standard's version: values it does not box are left out. @see standardProperties
        properties: standardProperties(resolvedName, {...bag, name: resolvedName}),
        // The holder's id, so a center-symbol provider bound to this graphic reaches the
        // paint that places the symbol. @see PaintFeature.graphicId
        ...(graphicId ? {graphicId} : {}),
        // A host's view state, stamped on the feature rather than stored in the bag —
        // saving a graphic must not save someone's display preference with it.
        // @see PaintFeature.hideAmplifiers
        hideAmplifiers: feature.get('hideAmplifiers') as boolean | undefined,
        graphicSize: feature.get('graphicSize') as number | undefined,
        drawingResolution: feature.get('drawingResolution') as number | undefined,
        graphicCenter: feature.get('graphicCenter') as ProjectedPosition | undefined,
        graphicLabelPoint: feature.get('graphicLabelPoint') as ProjectedPosition | undefined,
        bounds: readBounds(feature),
        ring: feature.get('polygonRing') as ProjectedPosition[] | undefined,
        labelSegment: readLabelSegment(feature),
        // The demo's properties dialog, sample sweep and basemap re-color all stamp a
        // *resolved* color here. Carried so a feature colored by that route keeps
        // its color; paint functions fall back to the affiliation when it is absent.
        hostilityColor: feature.get('hostilityColor') as string | undefined,
        // Stamped straight onto the feature by the properties dialog, never into the
        // bag — @see PaintFeature.echelon.
        echelon: feature.get('echelon') as TacticalGraphicEchelon | undefined,
        // Stamped on the label feature by RangeFanGraphicBase — @see PaintFeature.
        rangeFanBands: feature.get('rangeFanBands') as PaintFeature['rangeFanBands'],
        rangeFanShape: feature.get('rangeFanShape') as PaintFeature['rangeFanShape'],
    };
}

/**
 * The paint context for one OpenLayers style call.
 *
 * `measureText` is the module's existing canvas measurer, so a ported function
 * measures with exactly the ruler it did before the port — which is what makes a
 * before/after screenshot comparison meaningful.
 *
 * `centerSymbolProvider` is the OpenLayers center-symbol provider in image form, when a
 * host has registered one, so the paints that place the symbol and leave room for it
 * consult the same providers the style functions draw from. @see PaintContext.centerSymbolProvider
 */
export function paintContext(resolution: number): PaintContext {
    return {
        resolution,
        measureText: (text, font) => getTextWidth(text, font, 1),
        ...(centerSymbolProvider ? {centerSymbolProvider} : {}),
    };
}

let centerSymbolProvider: SecuritySymbolProvider | undefined;

/**
 * Hands the paint context this engine's own center-symbol provider.
 *
 * A slot filled from `securityOperationSymbol.ts` whenever the OpenLayers provider is set,
 * rather than an import of it: that module already imports this one, and the provider is
 * only ever set through it. Internal; not on the barrel.
 */
export function setPaintCenterSymbolProvider(next: SecuritySymbolProvider | undefined): void {
    centerSymbolProvider = next;
}

/**
 * Wraps a paint function as an OpenLayers `StyleFunction`.
 *
 * The one call every ported style function is replaced by:
 *
 * ```ts
 * export const phaseLineStyleFunc = (name: TacticalGraphicName): StyleFunction =>
 *     asStyleFunction(phaseLinePaint(name), name);
 * ```
 */
export function asStyleFunction(
    paint: (feature: PaintFeature, context: PaintContext) => Paint[],
    name?: TacticalGraphicName,
) {
    return (feature: FeatureLike, resolution: number): Style[] => {
        const paintFeature = toPaintFeature(feature, name);
        if (!paintFeature) return [];
        // Every OpenLayers paint passes through here, so the hide-amplifiers toggle, the
        // legibility floor, the dash fit and a host's dimming are applied once rather than
        // per family. @see withHiddenAmplifiers, withLegibleText, withUnobscuredNames,
        // withFittedDashes, withFadedPaints
        // Inside a map frame, the view is known and the labels painted earlier in it are
        // kept clear of. @see beginPaintFrame
        const framed = frame && Math.abs(frame.resolution - resolution) <= resolution * 1e-9 ? frame : undefined;
        const inFrame = framed && getAutoPlaceLabels() ? framed : undefined;
        // Repeated decorations reach one view past each edge, further than OpenLayers' render
        // buffer, so whatever it draws from this frame is decorated. @see PaintContext.decorationBounds
        const base = framed ? {...paintContext(resolution), decorationBounds: decorationBoundsFor(boundsOf(feature), framed.view)} : paintContext(resolution);
        const context = inFrame
            ? withClearance({...base, view: inFrame.view}, spaceOf(inFrame), paintFeature.graphicId ?? '')
            : base;
        // OpenLayers styles an area's label as a feature of its own, so it is placed here, as the
        // other engines place it while painting the whole graphic. A no-op for any other feature.
        const placed = inFrame ? placeAreaLabel(paintFeature, context) : paintFeature;
        const paints = withFittedDashes(withUnobscuredNames(withLegibleText(withHiddenAmplifiers(paint(placed, context), paintFeature.hideAmplifiers)), context), context);
        if (inFrame) takeLabels(spaceOf(inFrame), paints, context);
        const styles = paintToOlStyles(withFadedPaints(paints, graphicOpacityOf(feature)));
        if (inFrame && feature.get('role') === 'graphic') styles.push(...culledLabelStyles(inFrame, paintFeature.graphicId, resolution));
        return styles;
    };
}

/**
 * **An area's label whose own point OpenLayers will not style.** OpenLayers styles only the
 * features whose geometry meets the view and its render buffer, and an area's label is a feature
 * of its own whose geometry is the one point it usually sits on. Zoomed in on a part of the area,
 * that point is off screen, so its style function, which is what would bring the label onto the
 * view, never runs. The area's own outline still meets the view, so the label is styled with it:
 * every style here carries its own geometry, so it lands where the label's paint puts it.
 */
function culledLabelStyles(current: PaintFrame, graphicId: string | undefined, resolution: number): Style[] {
    const label = graphicId ? current.labelOf?.(graphicId) : undefined;
    const at = label?.getGeometry()?.getExtent();
    if (!label || !at) return [];
    const reach = current.bufferPx * resolution;
    const view = current.view;
    const reached = at[2] >= view.minX - reach && at[0] <= view.maxX + reach && at[3] >= view.minY - reach && at[1] <= view.maxY + reach;
    if (reached) return [];
    const produced = label.getStyleFunction()?.(label, resolution);
    return Array.isArray(produced) ? produced : produced ? [produced] : [];
}

/** The map frame whose features are being styled right now. @see beginPaintFrame */
interface PaintFrame {
    view: ProjectedBounds;
    resolution: number;
    /** The graphics whose line work labels keep off, asked for once per frame. */
    graphics: () => Array<{id: string; feature: PaintFeature}>;
    /** A graphic's label feature, by graphic id, for one OpenLayers will not style itself. @see culledLabelStyles */
    labelOf?: (graphicId: string) => Feature | undefined;
    /** The layer's render buffer: how far past the view OpenLayers still styles a feature. */
    bufferPx: number;
    space?: LabelSpace;
}

let frame: PaintFrame | undefined;

function spaceOf(current: PaintFrame): LabelSpace {
    if (!current.space) {
        current.space = emptyLabelSpace();
        for (const {id, feature} of current.graphics()) addGraphicLines(current.space, id, feature, current.view);
    }
    return current.space;
}

/**
 * Opens a map frame: the style calls until {@link endPaintFrame} paint against `view`, so a label
 * whose place is off screen moves onto it, and keep each label clear of the ones styled before it
 * and of the other graphics' lines.
 *
 * OpenLayers styles a frame's features in one synchronous run between the map's `precompose` and
 * `postcompose`, so a manager opens the frame on the first and closes it on the second. A style
 * call outside a frame (a hit test, an export) paints as if no view were known.
 */
export function beginPaintFrame(
    view: ProjectedBounds,
    resolution: number,
    graphics: PaintFrame['graphics'],
    labels: {labelOf?: PaintFrame['labelOf']; bufferPx?: number} = {},
): void {
    frame = {view, resolution, graphics, labelOf: labels.labelOf, bufferPx: labels.bufferPx ?? DEFAULT_RENDER_BUFFER_PX};
}

/** A feature's extent as the paint layer's bounds, or undefined for one with no geometry. */
function boundsOf(feature: FeatureLike): ProjectedBounds | undefined {
    const extent = feature.getGeometry()?.getExtent();
    if (!extent || !extent.every(n => Number.isFinite(n))) return undefined;
    return {minX: extent[0], minY: extent[1], maxX: extent[2], maxY: extent[3]};
}

/**
 * The graphics whose line work labels in `view` could land on, in the order given: those that meet
 * the view grown by half of itself on every side, as far as `addGraphicLines` keeps a line. This
 * runs on every frame of a pan, so a graphic far off screen is passed over on its extent alone.
 */
export function graphicsNearView(features: readonly Feature[], view: ProjectedBounds): Array<{id: string; feature: PaintFeature}> {
    const padX = (view.maxX - view.minX) / 2;
    const padY = (view.maxY - view.minY) / 2;
    const near = [view.minX - padX, view.minY - padY, view.maxX + padX, view.maxY + padY];
    const out: Array<{id: string; feature: PaintFeature}> = [];
    for (const feature of features) {
        if (feature.get('role') !== 'graphic') continue;
        const extent = feature.getGeometry()?.getExtent();
        if (!extent || !intersects(extent, near)) continue;
        const painted = toPaintFeature(feature);
        if (painted) out.push({id: (feature.get('symbolId') as string | undefined) ?? '', feature: painted});
    }
    return out;
}

/** OpenLayers' own default render buffer, for a frame opened without the layer's. */
const DEFAULT_RENDER_BUFFER_PX = 100;

/** Closes the frame {@link beginPaintFrame} opened. */
export function endPaintFrame(): void {
    frame = undefined;
}

/** Re-exported for holders that build a `Feature` and want its paint form. */
export type {PaintFeature};
export {TACTICAL_GRAPHIC_KEY, Feature};
