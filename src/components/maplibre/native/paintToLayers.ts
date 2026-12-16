import {HALO_WIDTH} from '@zaes/tactical-graphics';
import type {Feature, FeatureCollection, Geometry} from 'geojson';
import type {ExpressionSpecification, LayerSpecification} from 'maplibre-gl';
import {hatchTileSegments, mapPaintGeometry, type HatchSpec, type Paint, type ProjectedGeometry, type StrokeSpec} from '@zaes/tactical-graphics';
import {toLonLat} from '../projection';

/**
 * # Path B — a paint list as native MapLibre sources and layers
 *
 * The declarative consumer. Where `../canvas/paintToCanvas.ts` draws each mark,
 * this turns each mark into a GeoJSON feature and lets MapLibre's own `line`,
 * `fill`, `circle` and `symbol` layers render it on the GPU.
 *
 * That buys what an overlay cannot: GPU labeling, label collision, and
 * everything MapLibre already does well. What it costs is recorded here, because
 * every item is a constraint the OpenLayers style layer does not have and a
 * finished renderer would have to live inside.
 *
 * ## Four things MapLibre cannot express per feature
 *
 * 1. **`line-dasharray` is not data-driven.** It is a paint property that takes a
 *    constant, so two graphics with different dash patterns cannot share a layer.
 *    Layers are therefore keyed by dash signature and created on demand — fine for
 *    the handful of patterns this library uses, and it means layer count grows
 *    with the *variety* of styling rather than with the number of graphics.
 * 2. **Dash units are line-widths, not pixels.** `[10, 8]` in MapLibre means ten
 *    line-widths on, eight off. Every dash in this repo is specified in screen
 *    pixels, so it is divided through by the stroke width on the way in — and any
 *    later change to `LINE_WIDTH` silently rescales every dash unless that
 *    division is redone.
 * 3. **`text-offset` is in ems, not pixels.** An 8 px gap has to be divided by the
 *    rendered font size, which means the offset has to be recomputed whenever the
 *    label scale changes. In the imperative renderer it is just 8.
 * 4. **`text-rotate` is degrees, clockwise, and does not participate in the
 *    upright flip.** The flip has to happen before the value is handed over, which
 *    is fine — but it means the paint function's radians are converted here rather
 *    than being a value MapLibre understands.
 *
 * ## And one it cannot do at all
 *
 * **Geometry is fixed once it is in the source.** MapLibre has no hook that
 * synthesizes geometry per frame, so an obstacle line's teeth have to be *realized
 * into the GeoJSON* at the current resolution, and re-realized whenever the zoom
 * changes. That is not a styling difference, it is a different rendering model —
 * and it is the cost `NativeLayerRenderer` exists to measure.
 */

/** A paint's marks, split by which MapLibre layer type can draw them. */
export interface LayerBuckets {
    lines: Map<string, Feature[]>;
    fills: Feature[];
    circles: Feature[];
    symbols: Feature[];
    /** Hatch images this list needs registered, by id. @see renderHatchImage */
    hatches: Map<string, HatchImage>;
    /** How much MapLibre will grow a pattern at the zoom these fills are for. @see hatchGrowth */
    hatchGrowth: number;
}

/** A hatch as `map.addImage` wants it: the spec, and the raster width to draw it at. */
export interface HatchImage {
    spec: HatchSpec;
    rasterPx: number;
}

/** EPSG:3857 → lon/lat, for a geometry on its way into a MapLibre source. */
function toGeoJson(geometry: ProjectedGeometry): Geometry {
    return mapPaintGeometry(geometry, toLonLat) as unknown as Geometry;
}

/**
 * The dash signature a line mark's layer is keyed by.
 *
 * Includes the width, because the dash array is expressed in line-widths: the
 * same pixel dash at two stroke widths needs two different arrays, so it needs
 * two layers.
 */
function dashKey(dashPx: number[] | undefined, widthPx: number, cap: StrokeSpec['cap']): string {
    if (!dashPx || !dashPx.length) return 'solid';
    return `${dashPx.map(d => (d / widthPx).toFixed(3)).join(',')}@${widthPx}@${cap ?? 'round'}`;
}

/**
 * The line cap a line layer's key names. A dash's cap is part of its key because a MapLibre
 * layer has one `line-cap` for everything in it, and a dash drawn with the wrong cap is a
 * different dash. @see withFittedDashes, which gives a dash square ends
 */
export function capOfKey(key: string): 'butt' | 'round' | 'square' {
    const cap = key.split('@')[2];
    return cap === 'butt' || cap === 'square' ? cap : 'round';
}

/** Anchor names MapLibre uses, from the paint list's align/baseline pair. */
function textAnchor(align: string | undefined, baseline: string | undefined): string {
    const vertical = baseline === 'top' || baseline === 'hanging' ? 'top'
        : baseline === 'bottom' || baseline === 'alphabetic' ? 'bottom'
            : 'center';
    const horizontal = align === 'left' ? 'left' : align === 'right' ? 'right' : 'center';
    if (vertical === 'center' && horizontal === 'center') return 'center';
    if (vertical === 'center') return horizontal;
    if (horizontal === 'center') return vertical;
    return `${vertical}-${horizontal}`;
}

/** Left for right: the alignment of a block turned a half turn about its anchor. */
function mirrorAlign(align: string | undefined): string | undefined {
    return align === 'left' ? 'right' : align === 'right' ? 'left' : align;
}

/** Top for bottom, likewise. */
function mirrorBaseline(baseline: string | undefined): string | undefined {
    if (baseline === 'top' || baseline === 'hanging') return 'bottom';
    if (baseline === 'bottom' || baseline === 'alphabetic') return 'top';
    return baseline;
}

/** The rendered px size of a font shorthand, times the mark's scale. */
function renderedFontPx(font: string, scale: number): number {
    const match = font.match(/(\d*\.?\d+)px/);
    return (match ? parseFloat(match[1]) : 16) * scale;
}

/**
 * A stable id for a hatch, used both as the MapLibre image name and as the
 * property a `fill-pattern` expression reads.
 *
 * Derived from the spec's own values so two areas asking for the same hatch share
 * one registered image, and two asking for different ones do not collide.
 */
export function hatchImageId(spec: HatchSpec, rasterPx = spec.sizePx): string {
    return `tg-hatch-${spec.kind}-${spec.color}-${spec.sizePx}-${spec.lineWidthPx}-${rasterPx}`.replace(/[^a-z0-9-]/gi, '_');
}

/**
 * The `pixelRatio` every hatch is registered at. Whole, because MapLibre stores a
 * pattern's ratio in a Uint16 vertex attribute and a fractional one truncates.
 */
export const HATCH_PIXEL_RATIO = 4;

/**
 * How much MapLibre grows a `fill-pattern` at `zoom`.
 *
 * It lays the pattern out in the pixels of the tile zoom, `floor(zoom)`, so between integer
 * zooms the pattern grows with the map: at 5.6 a 10 px tile repeats every 15 px, then snaps
 * back to 10 at 6. OpenLayers draws it at 10 at every zoom, and there is no paint property to
 * turn this off, so the raster is drawn that much smaller instead. @see hatchRasterPx
 */
export function hatchGrowth(zoom: number): number {
    return 2 ** (zoom - Math.max(0, Math.floor(zoom)));
}

/**
 * The raster width that shows a hatch at its own `sizePx` once MapLibre has grown it.
 *
 * Rounded to whole pixels at `HATCH_PIXEL_RATIO`, so it is off by at most 2.5% and a
 * 10 px hatch needs at most 21 images across a zoom level.
 */
export function hatchRasterPx(spec: HatchSpec, growth: number): number {
    return Math.round(spec.sizePx * HATCH_PIXEL_RATIO / growth);
}

/**
 * Rasterises a hatch to RGBA bytes for `map.addImage`.
 *
 * MapLibre has no pattern primitive — a `fill-pattern` names an image in the
 * style's sprite or one added at runtime — so the hatch this library describes as
 * four parameters has to become actual pixels here. That is the whole difference
 * between the two renderers on this feature: a canvas takes a `CanvasPattern`
 * directly, MapLibre needs the tile drawn and uploaded first.
 */
export function renderHatchImage(spec: HatchSpec, rasterPx = spec.sizePx): ImageData | null {
    const canvas = document.createElement('canvas');
    canvas.width = rasterPx;
    canvas.height = rasterPx;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // Drawn in the spec's own pixels and scaled to fit, so the stroke keeps its proportion.
    ctx.scale(rasterPx / spec.sizePx, rasterPx / spec.sizePx);
    ctx.strokeStyle = spec.color;
    ctx.lineWidth = spec.lineWidthPx;
    ctx.beginPath();
    for (const [x0, y0, x1, y1] of hatchTileSegments(spec)) {
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
    }
    ctx.stroke();

    return ctx.getImageData(0, 0, rasterPx, rasterPx);
}

/**
 * The property every emitted feature carries, naming the graphic it belongs to.
 *
 * Hit-testing is the reason: `queryRenderedFeatures` hands back the *marks* under
 * the cursor — a tooth, an arrowhead, a letter — and nothing about a mark says
 * which graphic drew it. Stamped on every feature of every layer so a click
 * anywhere on a symbol finds it, rather than only on whichever piece happened to
 * be the outline.
 */
export const GRAPHIC_ID_PROPERTY = 'tgId';

/**
 * The property carrying a graphic's display opacity, 0 to 1, on every feature it drew.
 * Absent means fully opaque, so a graphic the host never dimmed carries nothing extra.
 * @see NativeLayerRenderer.setOpacity
 */
export const OPACITY_PROPERTY = 'opacity';

/** Every layer's opacity: the feature's own, or opaque. @see OPACITY_PROPERTY */
const OPACITY: ExpressionSpecification = ['coalesce', ['get', OPACITY_PROPERTY], 1];

/**
 * Splits a paint list into per-layer-type GeoJSON features.
 *
 * `graphicId`, when given, is stamped on every feature so a rendered mark can be
 * traced back to its graphic. @see GRAPHIC_ID_PROPERTY
 *
 * `opacity`, when given and below 1, is stamped the same way, so every mark of a dimmed
 * graphic fades together. @see OPACITY_PROPERTY
 */
export function emptyBuckets(hatchGrowth = 1): LayerBuckets {
    return {lines: new Map(), fills: [], circles: [], symbols: [], hatches: new Map(), hatchGrowth};
}

export function bucketPaints(paints: Paint[], graphicId?: string, opacity?: number): LayerBuckets {
    return bucketPaintsInto(emptyBuckets(), paints, graphicId, opacity);
}

/**
 * Adds a paint list's marks to an existing bucket set.
 *
 * The accumulating form exists for the per-graphic pass: every feature has to be
 * stamped with the id of the graphic that produced it, which means calling this
 * once per graphic — and a version that allocated its own buckets each time made
 * 215 Maps and 645 arrays per frame, then merged them. At gallery scale that
 * *was* the frame: 24.8 ms of a 27.2 ms realization.
 */
export function bucketPaintsInto(buckets: LayerBuckets, paints: Paint[], graphicId?: string, opacity?: number): LayerBuckets {
    const owner = {
        ...(graphicId === undefined ? {} : {[GRAPHIC_ID_PROPERTY]: graphicId}),
        ...(opacity === undefined || opacity >= 1 ? {} : {[OPACITY_PROPERTY]: opacity}),
    };
    for (const paint of paints) {
        const {geometry, stroke, fill, text, circle, zIndex} = paint;

        if (stroke) {
            const key = dashKey(stroke.dashPx, stroke.widthPx, stroke.cap);
            const list = buckets.lines.get(key) ?? [];
            list.push({
                type: 'Feature',
                geometry: toGeoJson(geometry),
                properties: {...owner, color: stroke.color, width: stroke.widthPx},
            });
            buckets.lines.set(key, list);
        }

        if (fill) {
            const hatch = fill.pattern && {spec: fill.pattern, rasterPx: hatchRasterPx(fill.pattern, buckets.hatchGrowth)};
            buckets.fills.push({
                type: 'Feature',
                geometry: toGeoJson(geometry),
                properties: {
                    ...owner,
                    color: fill.color,
                    // Empty string, not absent: `fill-pattern` needs a value for every
                    // feature in the layer, and MapLibre treats an unknown image name
                    // as "no pattern" — which is exactly the flat-color fallback
                    // `FillSpec` documents.
                    pattern: hatch ? hatchImageId(hatch.spec, hatch.rasterPx) : '',
                },
            });
            if (hatch) buckets.hatches.set(hatchImageId(hatch.spec, hatch.rasterPx), hatch);
        }

        if (circle) {
            buckets.circles.push({
                type: 'Feature',
                geometry: toGeoJson(geometry),
                properties: {
                    ...owner,
                    radius: circle.radiusPx,
                    color: circle.fill?.color ?? 'transparent',
                    strokeColor: circle.stroke?.color ?? 'transparent',
                    strokeWidth: circle.stroke?.widthPx ?? 0,
                },
            });
        }

        if (text && text.text) {
            const size = renderedFontPx(text.font, text.scale ?? 1);
            const symbol: Feature = {
                type: 'Feature',
                geometry: toGeoJson(geometry),
                properties: {
                    ...owner,
                    label: text.text,
                    size,
                    // Draw order among labels: names over amplifiers. @see NAME_TEXT_Z_INDEX
                    sortKey: zIndex ?? 0,
                    // Radians counter-clockwise → degrees clockwise. MapLibre's
                    // `text-rotate` turns the glyph about its anchor, which is what the
                    // paint list means, so only the units and sign differ.
                    rotate: ((text.rotation ?? 0) * 180) / Math.PI,
                    // A paint that states a rotation lays its text along something on the
                    // map, a line or a symbol's axis, so it turns with the map. Zero is a
                    // horizontal line, not an upright label. @see turnedSymbolLayout
                    turned: text.rotation !== undefined,
                    // A letter of a run along a curve never flips on its own. @see TextSpec.glyph
                    glyph: text.glyph === true,
                    color: text.fill,
                    haloColor: text.halo?.color ?? 'transparent',
                    // Times the label's scale: OpenLayers renders a scaled label into a scaled
                    // canvas, halo and all, so a label drawn at half size wears half the halo.
                    // A fixed halo smothered the small labels a zoomed-out zone carries.
                    haloWidth: outwardHalo(text.halo?.widthPx) * (text.scale ?? 1),
                    anchor: textAnchor(text.align, text.baseline),
                    justify: text.justify ?? text.align ?? 'center',
                    // Pixels → ems, as one array property. Divided by the rendered size,
                    // so this has to be recomputed whenever the label scale moves — see
                    // the header note. It is a single property because `text-offset`
                    // wants one expression yielding a pair, not a pair of expressions.
                    offset: [(text.offsetXPx ?? 0) / size, (text.offsetYPx ?? 0) / size],
                    // The same block turned a half turn about its anchor, for when the map
                    // is turned far enough that the text would read upside down.
                    flippedAnchor: textAnchor(mirrorAlign(text.align), mirrorBaseline(text.baseline)),
                    flippedJustify: mirrorAlign(text.justify ?? text.align) ?? 'center',
                    flippedOffset: [-(text.offsetXPx ?? 0) / size, -(text.offsetYPx ?? 0) / size],
                },
            };
            const reversed = text.glyph ? text.reversed : undefined;
            if (!reversed) {
                buckets.symbols.push(symbol);
                continue;
            }
            // A letter of a run along a curve, twice: where the paint put it, and where it goes
            // when the run reads the other way round. The layout shows one of the pair, by the
            // run's own direction, so the whole run switches at once. @see turnedSymbolLayout
            const run = (reversed.run * 180) / Math.PI;
            buckets.symbols.push(
                {...symbol, properties: {...symbol.properties, run, side: 'read'}},
                {
                    ...symbol,
                    geometry: toGeoJson({type: 'Point', coordinates: reversed.at}),
                    properties: {...symbol.properties, run, side: 'reversed', rotate: (reversed.rotation * 180) / Math.PI},
                },
            );
        }
    }

    return buckets;
}

export function featureCollection(features: Feature[]): FeatureCollection {
    return {type: 'FeatureCollection', features};
}

/**
 * The MapLibre layer definitions the buckets are rendered through.
 *
 * Every visual property is data-driven off the feature (`['get', …]`), which is
 * what keeps the layer count proportional to the *variety* of styling rather than
 * to the number of graphics — the one place MapLibre's model is clearly better
 * than an overlay's.
 *
 * `text-font` names a stack the style's `glyphs` URL must serve. That URL is the
 * hard dependency an overlay does not have: MapLibre renders text from
 * pre-generated SDF glyph PBFs, so a deployment either self-hosts them or points
 * at someone else's server. There is no "just use the system font" option.
 */
/**
 * A dash pattern in **screen pixels** → the units MapLibre's `line-dasharray` wants.
 *
 * MapLibre scales a dash array by the line width; OpenLayers' `lineDash` is in raw
 * canvas pixels. So the same `[8, 6]` that draws an 8px dash on one engine draws a
 * 16px dash on the other at the default 2px stroke — the whole pattern comes out a
 * factor of `LINE_WIDTH()` too long, everywhere a dash appears.
 *
 * A graphic's dashes were already converted — `dashKey` divides on the way in and the
 * renderer parses the divided array back out of the layer key. **The editor's own
 * dashes were not**: `sketchLayer` takes a pixel array and a width and passed both
 * straight through, so the circle's radius read-out drew a 16px dash against
 * OpenLayers' 8px. Hence a named helper rather than a division at one call site — the
 * two paths reached the same property by different routes and only one had done the
 * arithmetic.
 */
export function dashInWidths(dashPx: readonly number[], widthPx: number): number[] {
    if (!(widthPx > 0)) return [...dashPx];
    return dashPx.map(segment => segment / widthPx);
}

/** How many dash corrections a zoom level is divided into. @see dashZoomStep */
export const DASH_ZOOM_STEPS = 4;

/**
 * The fractional zoom a dash layer is corrected for: `zoom`'s fraction rounded **up** to a
 * quarter. The layer's dash is divided by `2 ^ step`.
 *
 * MapLibre lays a dash out in **tile** space, so between two integer zoom levels it grows
 * with the map by `2 ^ (zoom - floor(zoom))`: measured on the running app, a 12 px dash drew
 * 12 at zoom 6, 18 at 6.5 and 21 at 6.75, then snapped back to 12 at 7. OpenLayers draws 12
 * at all of them. Every dash on this engine had that drift from 2.0.0 on, status dashes
 * included. Rounding up means the correction is never less than the stretch, so a dash never
 * draws past its cap; it draws at most 16% short, just below a step.
 *
 * Stepped because the correction cannot be applied continuously. Rewriting a live layer's
 * `line-dasharray` crashes MapLibre's line render (see `realize`), so each step is its own
 * layer with its pattern fixed, and four steps keep that a small constant per pattern.
 */
export function dashZoomStep(zoom: number): number {
    const fraction = zoom - Math.floor(zoom);
    return Math.ceil(fraction * DASH_ZOOM_STEPS) / DASH_ZOOM_STEPS;
}

export function lineLayer(id: string, source: string, dashPx: number[] | undefined, cap: 'butt' | 'round' | 'square' = 'round'): LayerSpecification {
    return {
        id,
        type: 'line',
        source,
        layout: {'line-cap': cap, 'line-join': 'round'},
        paint: {
            'line-color': ['get', 'color'],
            'line-width': ['get', 'width'],
            'line-opacity': OPACITY,
            // Already in line-widths: the layer key carries the divided array and the
            // renderer parses it back out of that key. @see dashKey, dashInWidths
            ...(dashPx && dashPx.length ? {'line-dasharray': dashPx} : {}),
        },
    } as LayerSpecification;
}

/**
 * Plain fills — everything with no hatch.
 *
 * **Two layers, not one, and this is not a tidiness choice.** A single layer
 * carrying both `fill-color` and a data-driven `fill-pattern` looked like it would
 * serve both cases, on the reasoning that an empty image name would fall back to
 * the color. It does not: MapLibre draws **nothing** for a feature whose
 * `fill-pattern` resolves to an unknown image, and the `fill-color` beside it is
 * ignored entirely.
 *
 * So every solid fill in this renderer was invisible — the ferry crossing's
 * arrowheads, fix, turn, the aviation direction of attack, area defense's teeth,
 * exploitation. Each still drew its *outline*, from the stroke on the same mark,
 * which is what made it look like a thin-line rendering choice rather than a
 * missing fill.
 *
 * Filtering on the property instead gives each case its own layer and neither can
 * silently swallow the other.
 *
 * **The price is that paint order no longer holds between the two.** Within one layer the
 * source's feature order decides, so a paint list's order survives; across the two it is the
 * order the layers were added, which applies to every graphic at once. `NativeLayerRenderer`
 * therefore adds the pattern layer **first**, so hatches sit under solid fills — see the note
 * there for why that is the right way round and what asserts it stays true.
 */
export function fillLayer(id: string, source: string): LayerSpecification {
    return {
        id,
        type: 'fill',
        source,
        filter: ['==', ['get', 'pattern'], ''],
        paint: {'fill-color': ['get', 'color'], 'fill-opacity': OPACITY},
    } as LayerSpecification;
}

/** Hatched fills. @see fillLayer for why these are separate. */
export function patternFillLayer(id: string, source: string): LayerSpecification {
    return {
        id,
        type: 'fill',
        source,
        filter: ['!=', ['get', 'pattern'], ''],
        paint: {
            'fill-pattern': ['get', 'pattern'],
            // Kept as the documented degradation for a pattern that fails to
            // rasterise — a flat wash is wrong-looking, invisible is worse.
            'fill-color': ['get', 'color'],
            'fill-opacity': OPACITY,
        },
    } as LayerSpecification;
}

export function circleLayer(id: string, source: string): LayerSpecification {
    return {
        id,
        type: 'circle',
        source,
        paint: {
            'circle-radius': ['get', 'radius'],
            'circle-color': ['get', 'color'],
            'circle-stroke-color': ['get', 'strokeColor'],
            'circle-stroke-width': ['get', 'strokeWidth'],
            'circle-opacity': OPACITY,
            'circle-stroke-opacity': OPACITY,
        },
    } as LayerSpecification;
}

/**
 * A font stack as MapLibre's `text-font` wants it: font names tried in order against the
 * style's `glyphs` server. A single name is a one-entry stack.
 */
export type FontStack = string | readonly string[];

/** `text-font`'s value for a {@link FontStack}. A fresh array, so no layer shares one with the caller. */
export function textFont(fontStack: FontStack): string[] {
    return typeof fontStack === 'string' ? [fontStack] : [...fontStack];
}

/**
 * The upright labels: text a paint did not turn, which stays level on screen however the map
 * is turned or tilted. Turned text is in {@link turnedSymbolLayer}, from the same source.
 */
export function symbolLayer(id: string, source: string, fontStack: FontStack): LayerSpecification {
    return {
        id,
        type: 'symbol',
        source,
        filter: ['!', ['get', 'turned']],
        layout: {
            'text-field': ['get', 'label'],
            'text-font': textFont(fontStack),
            'text-size': ['get', 'size'],
            'text-rotate': ['get', 'rotate'],
            'text-anchor': ['get', 'anchor'],
            // Independent of the anchor in MapLibre, and center by default. @see TextSpec.justify
            'text-justify': ['get', 'justify'],
            // `['array', 'number', 2, …]` asserts the shape: `get` returns untyped
            // JSON, and `text-offset` will not accept it without the assertion.
            'text-offset': ['array', 'number', 2, ['get', 'offset']],
            // The paint functions place labels deliberately — in a gap cut for them,
            // or at a measured standoff from a line. Letting MapLibre drop one for
            // colliding would silently delete a doctrinal amplifier, so both the
            // collision box and the overlap rule are switched off. That discards the
            // main advantage of GPU labeling, which is worth saying out loud.
            'text-allow-overlap': true,
            'text-ignore-placement': true,
            // With overlap allowed, MapLibre otherwise stacks labels by their height on the
            // screen, so a lower graphic's dates could cover a higher one's name. The paint
            // list says which goes on top. @see NAME_TEXT_Z_INDEX
            'symbol-sort-key': ['get', 'sortKey'],
            'text-rotation-alignment': 'viewport',
            // **No automatic wrapping.** MapLibre breaks a label at 10 ems by default;
            // OpenLayers never breaks one. A designation joined to its date-time group
            // — "A1     011200ZJUL26 - 012359ZJUL26" — is comfortably past that, so
            // MapLibre stacked it over three lines while OpenLayers drew one, and the
            // whole axis-of-advance family measured two to three times the ink at a
            // close zoom. Labels that *are* multi-line say so with a newline, and an
            // explicit break is honored whatever this is set to.
            'text-max-width': NO_WRAP_EMS,
        },
        paint: {
            'text-color': ['get', 'color'],
            'text-halo-color': ['get', 'haloColor'],
            'text-halo-width': ['get', 'haloWidth'],
            'text-opacity': OPACITY,
        },
    } as LayerSpecification;
}

/**
 * Whether a label turned to `rotate` degrees reads upside down on a map at `bearing`. Its
 * angle on screen is `rotate - bearing`: the paint's angle is for a north-up map, and
 * turning the map turns the text with it.
 */
export function turnedLabelFlips(rotate: number, bearing: number): boolean {
    const onScreen = ((((rotate - bearing + 180) % 360) + 360) % 360) - 180;
    return Math.abs(onScreen) > 90;
}

/**
 * Below this pitch, in degrees, a map counts as flat: no label's angle moves by a tenth of a
 * degree, and the layout need not be set again as the map turns. @see tiltedTextRotate
 */
export const FLAT_PITCH = 0.5;

/** `pitch` to the step the turned layout is set at, so a tilt sets it once a step. */
export const layoutPitch = (pitch: number): number => (pitch < FLAT_PITCH ? 0 : Math.round(pitch * 2) / 2);

/**
 * The `text-rotate` that lays a turned label along its line on a map tilted to `pitch` and
 * turned to `bearing`, both in degrees. `rotate` is the paint's, degrees clockwise from east
 * on a north-up map.
 *
 * **Tilt foreshortens a line, and MapLibre does not.** With `text-rotation-alignment: map`
 * and `text-pitch-alignment: viewport`, MapLibre projects the map's east axis to the screen
 * and adds `text-rotate` there. That is right for a level line only: a tilt squeezes the
 * screen's vertical, so a diagonal line looks shallower than its map angle, and its label
 * stood steeper than the line, by up to 19 degrees at a 60 degree tilt. This asks what angle
 * the line has on screen and what angle the east axis has, and returns the difference. Exact
 * for the camera's own pitch; perspective adds a little towards the horizon.
 */
export function tiltedTextRotate(rotate: number, bearing: number, pitch: number): number {
    if (pitch < FLAT_PITCH) return rotate;
    const squeeze = Math.cos((pitch * Math.PI) / 180);
    // Counter-clockwise on screen: the east axis, less the line, each turned by `bearing` and squeezed.
    return onScreenAngle(bearing, squeeze) - onScreenAngle(bearing - rotate, squeeze);
}

/**
 * What perspective adds to {@link tiltedTextRotate} for one label, in degrees: the label's line
 * as it really lands on screen, less what the camera's pitch alone predicts.
 *
 * **A tilted camera is a perspective one.** Lines running away from the viewer lean toward a
 * vanishing point, so a north-south line left of center leans one way and right of center the
 * other, by ten degrees and more at the edges of a 60 degree tilt. Nothing in a layout can know
 * where a label is on screen, so the renderer works this out for each label from three points
 * it projects when the camera settles, and the layout adds it. Between settles it is the
 * last one's, close for a small move and exact again when the camera stops.
 *
 * Points are screen pixels, y down: the label's anchor, a point a short way along its line, and
 * a point a short way east of it. Zero for a point seen end-on or off the view.
 */
export function perspectiveCorrection(
    anchor: {x: number; y: number},
    along: {x: number; y: number},
    east: {x: number; y: number},
    rotate: number,
    bearing: number,
    pitch: number,
): number {
    const angle = (to: {x: number; y: number}) => (Math.atan2(to.y - anchor.y, to.x - anchor.x) * 180) / Math.PI;
    if (Math.hypot(along.x - anchor.x, along.y - anchor.y) < 1e-6 || Math.hypot(east.x - anchor.x, east.y - anchor.y) < 1e-6) return 0;
    // MapLibre draws a turned label at the east axis plus `text-rotate`, clockwise, y down.
    const exact = angle(along) - angle(east);
    // A line has no direction: the nearest reading of it to the predicted angle.
    const residual = (((exact - tiltedTextRotate(rotate, bearing, pitch)) % 180) + 270) % 180 - 90;
    return Number.isFinite(residual) ? residual : 0;
}

/**
 * How far, in degrees, a line's real direction on screen leans from what the camera's pitch
 * alone predicts for it, for deciding which way its label reads. Unlike
 * {@link perspectiveCorrection} this keeps the line's direction: a label reads upside down once
 * its line points left on screen, and perspective can carry a line that the map shows as
 * vertical, or nearly, past that.
 *
 * Points are screen pixels, y down: the label's anchor and a point a short way along `rotate`
 * (degrees clockwise from east on a north-up map). Zero for a point seen end-on or off the view.
 */
export function screenLean(anchor: {x: number; y: number}, along: {x: number; y: number}, rotate: number, bearing: number, pitch: number): number {
    if (pitch < FLAT_PITCH || Math.hypot(along.x - anchor.x, along.y - anchor.y) < 1e-6) return 0;
    const real = (Math.atan2(along.y - anchor.y, along.x - anchor.x) * 180) / Math.PI;
    const lean = normalizeDegrees(real - predictedScreenDirection(rotate, bearing, pitch));
    return Number.isFinite(lean) ? lean : 0;
}

/**
 * Whether a label on a line at `rotate` reads upside down unless it is turned the other half
 * turn: whether the line, as it lies on screen, points left. `lean` is {@link screenLean}'s;
 * on a flat map this is {@link turnedLabelFlips}.
 */
export function tiltedLabelFlips(rotate: number, bearing: number, pitch: number, lean = 0): boolean {
    if (pitch < FLAT_PITCH) return turnedLabelFlips(rotate, bearing);
    return Math.abs(normalizeDegrees(predictedScreenDirection(rotate, bearing, pitch) + lean)) > 90;
}

/** A line's direction on screen, degrees clockwise from screen right, y down, as the pitch alone lays it. */
function predictedScreenDirection(rotate: number, bearing: number, pitch: number): number {
    return -onScreenAngle(bearing - rotate, Math.cos((pitch * Math.PI) / 180));
}

/** `degrees` in [-180, 180). */
const normalizeDegrees = (degrees: number): number => ((((degrees + 180) % 360) + 360) % 360) - 180;

/** {@link tiltedTextRotate} as an expression of the feature's `rotate`, for literal `bearing` and `pitch`. */
function tiltedTextRotateExpression(bearing: number, pitch: number): unknown {
    if (pitch < FLAT_PITCH) return ['get', 'rotate'];
    const squeeze = Math.cos((pitch * Math.PI) / 180);
    const predicted = ['-', onScreenAngle(bearing, squeeze), onScreenAngleExpression(['-', bearing, ['get', 'rotate']], squeeze)];
    // Plus what perspective adds where the label stands, as of the camera's last settle.
    return ['+', predicted, ['to-number', ['get', 'perspective'], 0]];
}

/** {@link tiltedLabelFlips} as an expression of a line's angle, with the lean stamped on the feature. */
function tiltedFlipsExpression(angle: unknown, bearing: number, pitch: number): unknown {
    const direction = ['+', ['-', 0, onScreenAngleExpression(['-', bearing, angle], Math.cos((pitch * Math.PI) / 180))], ['to-number', ['get', 'lean'], 0]];
    return ['>', ['abs', ['-', ['%', ['+', ['%', ['+', direction, 180], 360], 360], 360], 180]], 90];
}

/** {@link onScreenAngle} as an expression of `angle`, in degrees, for a literal `squeeze`. */
function onScreenAngleExpression(angle: unknown, squeeze: number): unknown {
    const radians = ['*', angle, Math.PI / 180];
    // `atan2`, which the style spec lacks, from `atan` and the quadrant.
    const atan2 = [
        'case',
        ['>', ['var', 'x'], 0],
        ['atan', ['/', ['var', 'y'], ['var', 'x']]],
        ['<', ['var', 'x'], 0],
        ['case', ['>=', ['var', 'y'], 0], ['+', ['atan', ['/', ['var', 'y'], ['var', 'x']]], Math.PI], ['-', ['atan', ['/', ['var', 'y'], ['var', 'x']]], Math.PI]],
        ['case', ['>=', ['var', 'y'], 0], Math.PI / 2, -Math.PI / 2],
    ];
    return ['let', 'y', ['*', ['sin', radians], squeeze], 'x', ['cos', radians], ['*', atan2, 180 / Math.PI]];
}

/**
 * The screen angle, degrees counter-clockwise, of a direction `angle` degrees counter-clockwise
 * from screen right on a flat map, once a tilt has squeezed the vertical by `squeeze`.
 */
function onScreenAngle(angle: number, squeeze: number): number {
    const radians = (angle * Math.PI) / 180;
    return (Math.atan2(Math.sin(radians) * squeeze, Math.cos(radians)) * 180) / Math.PI;
}

/**
 * The layout that keeps turned text along its line and the right way up on a map at
 * `bearing`. Past a quarter turn from level, a label is turned the other half turn and
 * anchored at the opposite corner, with its offset reversed, so the block stays exactly
 * where it was and only reads the other way: what the paint layer's upright rule does on a
 * north-up map. MapLibre's own `text-keep-upright` is for line placement only.
 *
 * The bearing and pitch are literals: layout cannot read the camera. The renderer sets these
 * again when a turn changes which labels flip, and on a tilted map whenever the turn or the
 * tilt moves. Squeezing the vertical never moves a line across it, but perspective does, so on
 * a tilted map a label flips by its line's direction on screen, with the lean the renderer
 * stamps when the camera settles. @see turnedLabelFlips, tiltedLabelFlips
 */
export function turnedSymbolLayout(bearing: number, pitch = 0): Record<string, unknown> {
    // The expression form of turnedLabelFlips.
    // On a tilted map, by the line's direction on screen: perspective can carry a line the map
    // shows as vertical past it. @see tiltedLabelFlips
    const flipsAt = (angle: unknown) =>
        pitch < FLAT_PITCH
            ? ['>', ['abs', ['-', ['%', ['+', ['%', ['+', ['-', angle, bearing], 180], 360], 360], 360], 180]], 90]
            : tiltedFlipsExpression(angle, bearing, pitch);
    const flips = ['all', ['!', ['to-boolean', ['get', 'glyph']]], flipsAt(['get', 'rotate'])];
    // A run along a curve reads upside down when its own direction would flip, and then shows
    // its reversed letters in place of the paint's. On a tilted map every letter of a run carries
    // the run's one lean, so they still switch together. @see TextSpec.reversed
    const runFlips = flipsAt(['to-number', ['get', 'run'], 0]);
    const hidden = [
        'any',
        ['all', ['==', ['get', 'side'], 'read'], runFlips],
        ['all', ['==', ['get', 'side'], 'reversed'], ['!', runFlips]],
    ];
    return {
        'text-field': ['case', hidden, '', ['get', 'label']],
        'text-rotate': ['let', 'along', tiltedTextRotateExpression(bearing, pitch), ['case', flips, ['+', ['var', 'along'], 180], ['var', 'along']]],
        'text-anchor': ['case', flips, ['get', 'flippedAnchor'], ['get', 'anchor']],
        'text-justify': ['case', flips, ['get', 'flippedJustify'], ['get', 'justify']],
        'text-offset': ['case', flips, ['array', 'number', 2, ['get', 'flippedOffset']], ['array', 'number', 2, ['get', 'offset']]],
    };
}

/**
 * The turned labels: text a paint laid along a line or a symbol's axis. They turn with the
 * map, so a line's label stays on the line when the map is turned, and face the camera
 * when it is tilted, so they stay legible. @see turnedSymbolLayout
 */
export function turnedSymbolLayer(id: string, source: string, fontStack: FontStack, bearing: number, pitch = 0): LayerSpecification {
    const upright = symbolLayer(id, source, fontStack) as LayerSpecification & {layout: Record<string, unknown>};
    return {
        ...upright,
        filter: ['get', 'turned'],
        layout: {
            ...upright.layout,
            ...turnedSymbolLayout(bearing, pitch),
            'text-rotation-alignment': 'map',
            'text-pitch-alignment': 'viewport',
        },
    } as unknown as LayerSpecification;
}

/**
 * The editor's handle layer — always the same color, never the affiliation's.
 *
 * A handle is chrome: it says "you can drag this", and that meaning must not change
 * with a graphic's standard identity. Tinting them also made a hostile graphic's
 * handles the same red as its own strokes, so they stopped reading as handles.
 * @see createHandleFeature, which makes the same argument on the OpenLayers side.
 */
/**
 * The radius read-out's text, laid **along** the measure line.
 *
 * `symbol-placement: 'line'` is what OpenLayers' `placement: 'line'` does: the text
 * takes the line's own angle and stays upright relative to it as the operator swings the
 * handle round, with no rotation to compute and none to keep in step.
 */
export function measureLabelLayer(id: string, source: string, fontStack: FontStack): LayerSpecification {
    return {
        id,
        type: 'symbol',
        source,
        layout: {
            'text-field': ['get', 'label'],
            'text-font': textFont(fontStack),
            // One line, like the other engine's. A read-out naming two numbers carries a
            // separator MapLibre will happily break at, and the two engines then say the
            // same thing in a different shape. @see NO_WRAP_EMS
            'text-max-width': NO_WRAP_EMS,
            // The feature's own size when it carries one — the read-out shrinks to the line
            // it reports, the same way OpenLayers' does. @see measureReadoutScale
            'text-size': ['coalesce', ['get', 'textSize'], MEASURE_LABEL_PX],
            // **Point placement on a midpoint feature, not a line placement.** Both of
            // MapLibre's line placements refuse a label that does not fit inside the
            // geometry's length, which silently dropped the read-out on every small
            // radius; and plain `line` spaced labels 250 px apart from a half-spacing
            // offset, which put the single label near the rim. A point always draws and
            // is exactly halfway. @see measureFeatures
            'text-rotate': ['get', 'rotation'],
            'text-rotation-alignment': 'map',
            'text-offset': [0, -0.6],
            'text-allow-overlap': true,
            'text-ignore-placement': true,
        },
        paint: {
            'text-color': ['get', 'labelColor'],
            'text-halo-color': ['get', 'haloColor'],
            'text-halo-width': MEASURE_HALO_PX,
        },
    };
}

/**
 * `text-max-width` in ems, set high enough that MapLibre never inserts a break of
 * its own. Zero would be the obvious way to say "never wrap" and is not: MapLibre
 * treats it as "break at every opportunity". @see symbolLayer
 */
const NO_WRAP_EMS = 1e4;

/** Rendered size of the read-out, matching `fontStyle`'s 16px base. */
export const MEASURE_LABEL_PX = 16;
const MEASURE_HALO_PX = outwardHalo(HALO_WIDTH);

/**
 * A halo width in **MapLibre's** units, from the shared one.
 *
 * The two renderers measure it differently and the shared number is written in
 * OpenLayers' terms. OpenLayers draws a halo with `strokeText`, and a canvas stroke
 * straddles the path it follows — half inside the glyph, half outside — so a width of
 * 4 shows as 2px of halo. MapLibre's `text-halo-width` is the distance the halo
 * extends *outward*, all of it.
 *
 * Passing the number through unchanged therefore drew every label with twice the
 * halo, which is a lot of ink: eight of the air zones measured 14-16% more ink than
 * OpenLayers at close zoom on text alone, and the labels read visibly heavier
 * side by side.
 */
function outwardHalo(sharedWidth: number | undefined): number {
    return (sharedWidth ?? 0) / 2;
}

export function handleLayer(id: string, source: string): LayerSpecification {
    return {
        id,
        type: 'circle',
        source,
        paint: {
            'circle-radius': ['get', 'radius'],
            'circle-color': ['get', 'color'],
            'circle-opacity': 0.8,
        },
    } as LayerSpecification;
}

/**
 * The marker for a vertex a drag would create — OpenLayers' Modify draws one by
 * default and it is the only thing that announces the gesture exists.
 *
 * Styled to `createEditingStyle()` exactly, because the two engines should hint the
 * same edit the same way: a radius-6 dot in OpenLayers' editing blue with a 1.5px
 * white ring. Deliberately **not** the configured handle color — this is not a handle
 * that exists, it is an offer to make one, and OpenLayers distinguishes them the same
 * way.
 */
export function vertexHintLayer(id: string, source: string): LayerSpecification {
    return {
        id,
        type: 'circle',
        source,
        paint: {
            'circle-radius': 6,
            'circle-color': 'rgba(0, 153, 255, 1)',
            'circle-stroke-color': 'rgba(255, 255, 255, 1)',
            'circle-stroke-width': 1.5,
        },
    } as LayerSpecification;
}

/** The line being drawn — dashed, because a sketch is not a graphic yet. */
export function sketchLayer(id: string, source: string, dashPx: number[], widthPx: number): LayerSpecification {
    return {
        id,
        type: 'line',
        source,
        layout: {'line-cap': 'round', 'line-join': 'round'},
        paint: {
            'line-color': ['get', 'color'],
            'line-width': widthPx,
            'line-dasharray': dashInWidths(dashPx, widthPx),
        },
    } as LayerSpecification;
}

/**
 * The center-symbol layer.
 *
 * `icon-allow-overlap` is on because this symbol *is* the graphic's center: MapLibre's
 * default collision behavior would drop it whenever a label happened to sit nearby,
 * which reads as the symbol being missing rather than as decluttering.
 */
export function iconLayer(id: string, source: string): LayerSpecification {
    return {
        id,
        type: 'symbol',
        source,
        layout: {
            'icon-image': ['get', 'icon'],
            'icon-size': ['get', 'scale'],
            'icon-allow-overlap': true,
            'icon-ignore-placement': true,
        },
        paint: {'icon-opacity': OPACITY},
    } as LayerSpecification;
}
