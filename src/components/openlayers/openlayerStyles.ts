import {Map, View} from 'ol';
import TileLayer from 'ol/layer/Tile';
import Feature, {FeatureLike} from 'ol/Feature';
import {Fill, Stroke, Style, Text} from 'ol/style';
import CircleStyle from 'ol/style/Circle';
import {LineString, MultiLineString, Point} from 'ol/geom';
import {Coordinate} from 'ol/coordinate';
import {defaults, ScaleLine} from 'ol/control';
import {StyleFunction} from 'ol/style/Style';
// The wire and anti-tank tables moved with their paint functions — they describe
// what those symbols *are*, and `obstaclePaints.ts` reads them directly now.
import {getPaintFunction} from '@zaes/tactical-graphics';
import {
    getLabel,
    TacticalGraphicHostility,
    TacticalGraphicName,
} from '@zaes/tactical-graphics';
import {GraphicLabels} from '../../utils/graphicLinkRegistry';
import {assignRole, readGraphicGeometryState, readGraphicLabels} from './graphicProperties';
import {escortSymbolStyle, followTaskSymbolStyle, securityOperationCentreSymbolStyle, unitSymbolStyle} from './securityOperationSymbol';
/**
 * The color table, the line weight and the three label-scale formulas now live in the
 * map-agnostic half (`core/symbology.ts`) — none of them mentions OpenLayers, and a
 * second renderer that cannot reach them has to reinvent the palette and then drift from
 * it. Imported here and re-exported below, so this module's public surface is unchanged
 * and there is exactly one implementation of each.
 *
 * The three scale functions are aliased on import because this module exports
 * feature-reading wrappers of the same names.
 */
import {
    graphicLabelScale as graphicLabelScaleOf,
    labelScale as labelScaleOf,
    ratioLockedLabelScale as ratioLockedLabelScaleOf,
} from '@zaes/tactical-graphics';
import {
    ANCHOR_CONNECTOR_DASH_PX,
    CAP_HEIGHT_FRACTION,
    HALO_WIDTH,
    LINE_WIDTH,
    anchorConnectorRuns,
    RATIO_LOCKED_LABEL_FONT,
    RATIO_LOCKED_LABEL_FONT_PX,
    RATIO_LOCKED_LABEL_FRACTION,
    fontStyle,
    formatAltitude,
    formatDistance,
    measureReadout,
    measureReadoutScale,
    type MeasurePart,
    getColorByHostility,
    getColorByIdentity,
    statesUnknownIdentity,
    getDefaultLineColor,
    getDoctrinalHostilityColor,
    getDrawMarkerColor,
    getDrawMarkerOutlineColor,
    getHandleColor,
    getInertHandleColor,
    getLabelFillColor,
    getLabelUsesHostilityColor,
    getLabelHaloColor,
    labelZoomMultiplier,
    maxGraphicLabelScale,
    withOpacity,
} from '@zaes/tactical-graphics';

export {
    formatAltitude,
    formatDistance,
    CAP_HEIGHT_FRACTION,
    HALO_WIDTH,
    LINE_WIDTH,
    RATIO_LOCKED_LABEL_FONT,
    RATIO_LOCKED_LABEL_FONT_PX,
    RATIO_LOCKED_LABEL_FRACTION,
    fontStyle,
    getColorByHostility,
    getDefaultLineColor,
    getDoctrinalHostilityColor,
    getDrawMarkerColor,
    getDrawMarkerOutlineColor,
    getHandleColor,
    getInertHandleColor,
    getLabelFillColor,
    getLabelHaloColor,
    labelZoomMultiplier,
    maxGraphicLabelScale,
};
import {OSM} from 'ol/source';
/**
 * The ported style functions, and the adapter that renders their output here.
 *
 * A ported function is deleted from this file and replaced by a one-line
 * `asStyleFunction(...)` wrapper, so there is exactly one implementation and the
 * ~1,600 tests that assert on this module's output become parity tests for it.
 * @see paintToOpenLayers.ts
 */
import {
    antiTankDitchPaint,
    antiTankWallPaint,
    arcMissionTaskPaint,
    airCoordinatingAreaLabelPaint,
    airfieldPaint,
    airfieldPointLabelPaint,
    airfieldPointPaint,
    plainOutlinePaint,
    areaDefaultLabelPaint,
    airCorridorLabelPaint,
    airspaceCoordinationAreaLabelPaint,
    airCorridorPaint,
    arrowheadedLinePaint,
    attackHelicopterAxisLabelPaint,
    bridgeLabelPaint,
    envelopmentGraphicPaint,
    infiltrationGraphicPaint,
    mobileDefenseGraphicPaint,
    coordinatedFireLinePaint,
    engineerWorkLinePaint,
    fieldsOfFirePaint,
    forwardLineOfOwnTroopsPaint,
    lineOfContactPaint,
    munitionFlightPathPaint,
    passageLanePaint,
    barSymbolPaint,
    securityOperationLabelPaint,
    securityOperationPaint,
    boundaryPaint,
    rangeFanLabelPaint,
    battlePositionPaint,
    strongPointPaint,
    unexplodedOrdnanceAreaPaint,
    exfiltratePaint,
    reliefInPlacePaint,
    turnPaint,
    baseDefenseZoneLabelPaint,
    movementToContactPaint,
    pursuitPaint,
    CROSSED_HALF_WIDTH_PX,
    crossedMissionTaskLabelPaint,
    missionTaskLabelPaint,
    crossedMissionTaskLabelScale,
    aegisSingleTargetPaint,
    bearingLinePaint,
    navigationalLinePaint,
    DEFENDED_AREA_COLOR,
    DEFENDED_AREA_FILL,
    LAUNCH_AREA_COLOR,
    LAUNCH_AREA_FILL,
    activeManeuverAreaPaint,
    maritimeFilledAreaPaint,
    cuedAcquisitionDoctrinePaint,
    radarSearchDoctrinePaint,
    convoyPaint,
    searchAreaPaint,
    crossedMissionTaskPaint,
    defeatPaint,
    rhumbLinePaint,
    blockPaint,
    breachPaint,
    clearPaint,
    aviationAxisLabelPaint,
    axisOfAdvanceLabelPaint,
    avenueOfApproachLabelPaint,
    counterattackLabelPaint,
    directionArrowPaint,
    envelopmentLabelPaint,
    frontalAttackLabelPaint,
    infiltrationLabelPaint,
    mobileDefenseLabelPaint,
    advanceToContactLabelPaint,
    movementLabelPaint,
    turningMovementLabelPaint,
    retrogradeTaskPaint,
    finalProtectiveFirePaint,
    linearSmokeTargetPaint,
    linearTargetPaint,
    areaFillPaint,
    areaLabelStackPaint,
    groupOrSeriesOfTargetsLabelPaint,
    positionAreaArtilleryLabelPaint,
    fortifiedLinePaint,
    decisionLinePaint,
    fortifiedPositionPaint,
    mobilityCorridorPaint,
    obstacleBypassPaint,
    demonstrationPaint,
    escortPaint,
    followTaskPaint,
    sweptArcTaskPaint,
    sweptArcTaskSymbol,
    searchAreaSymbol,
    advanceToContactPaint,
    advanceToContactSymbol,
    mineClusterPaint,
    minefieldStaticPaint,
    minelinePaint,
    raftSitePaint,
    tripWirePaint,
    smokeObscurantLabelPaint,
    wireObstaclePaint,
    zoneLabelPaint,
    areaOutlinePaint,
    defaultLinePaint,
    overheadWirePaint,
    safeLaneOrGapPaint,
    encirclementPaint,
    CARDINAL_LABEL_AREAS,
    CBRN_AREAS,
    CBRN_TOXIC_AREAS,
    cardinalBoundaryPaint,
    cardinalLabelPaint,
    contourLineBoundaryPaint,
    contourLineLabelPaint,
    nestedZonePaint,
    PSYOPS_ZONES,
    psyOpsZonePaint,
    mineFillPaint,
    minedAreaPaint,
    minedAreaFencedPaint,
    minefieldAreaPaint,
    cbrnContaminatedAreaPaint,
    cbrnMarkPaint,
    zoneOfFirePaint,
    fortifiedAreaPaint,
    restrictedTerrainPaint,
    freeFireAreaCircularPaint,
    groupOrSeriesOfTargetsPaint,
    limitedAccessAreaPaint,
    obstacleAreaPaint,
    obstacleLinePaint,
    phaseLinePaint,
    routeControlMeasurePaint,
} from '@zaes/tactical-graphics';
import {asStyleFunction} from './paintToOpenLayers';
import type {Paint, PaintContext, PaintFeature} from '@zaes/tactical-graphics';
// Moved to its own leaf module so `paintToOpenLayers` can share it without an
// import cycle back through this file. Re-exported: it is public API.
import {getTextWidth} from './textMeasure';
export {getTextWidth};

const centerCoordinates = [0, 0];

/**
 * ## One palette, and where a host changes it
 *
 * Every accessor below is the same two lines: the host's override if there is one,
 * otherwise the value from `DEFAULT_PALETTE`. The defaults live in the config module
 * rather than as literals here so that "what does this library look like unconfigured"
 * has exactly one answer, and so a host composing its own set can start from it —
 * `{...DEFAULT_PALETTE, ...myColors}`.
 *
 * A host that wants different line work on a dark basemap supplies it through
 * `configureTacticalGraphics`. The library has no mode of its own to consult: only the
 * host knows what its basemap looks like and which state it is in, so a library-side
 * second palette could only guess. There was once a
 * dark set, and it was the measured output of a CSS filter rather than anything anyone
 * designed.
 */

/**
 * ## Reading a graphic's affiliation
 *
 * **The amplifier bag first, the loose feature key second.** `writeGraphicProperties`
 * — the documented way to set amplifiers, and the only way the library itself sets them
 * — writes `properties.tacticalGraphic` and nothing else. The `hostility` /
 * `hostilityColor` keys are stamped by three paths in the *demo* (the properties dialog,
 * the sample sweep, and the basemap re-color in `OpenLayers.tsx`), so a style function
 * that reads only those keys is correct only while a human is driving this app.
 *
 * Two things it was wrong for, both silent:
 *
 * - **Restore.** `restoreTacticalGraphics` rebuilds a graphic from its saved
 *   `tacticalGraphic` bag and sets no loose key, so every saved hostile graphic came
 *   back in the neutral default. Nothing throws; the map is just wrong, and only for
 *   graphics that have been round-tripped.
 * - **Consumers.** The README tells a host to call
 *   `writeGraphicProperties(features, name, {hostility: 'Hostile/Faker'})` and says the
 *   strokes turn red. They did not.
 *
 * The key is kept as a fallback rather than deleted: the demo paths above still set it,
 * and a host may be coloring features by some route of its own.
 */
export function readHostility(feature: FeatureLike): TacticalGraphicHostility {
    return readGraphicLabels(feature).hostility
        ?? feature.get('hostility')
        ?? TacticalGraphicHostility.unknown;
}

/**
 * The line color for a feature: an explicit `hostilityColor` override if something set
 * one, otherwise the affiliation's color. `getColorByHostility` already resolves
 * `unknown` to the default line color, so this covers the unaffiliated case too.
 */
/**
 * The fill a text amplifier takes.
 *
 * `getLabelFillColor()` unless the host opted the library into affiliation-coloured text,
 * in which case the label follows exactly the rule its line work follows — including the
 * exemptions `readHostilityColor` applies, so a graphic that does not take a hostility
 * colour does not take one on its text either. The map-agnostic half states the same rule
 * once, in `labelColorOf`; this is the OpenLayers-only style functions reading it.
 *
 * Falls back to the configured fill when no feature is in scope, which is what the
 * editor's own read-outs want — they are chrome and belong to no affiliation.
 */
export function labelFillFor(feature?: FeatureLike): string {
    return getLabelUsesHostilityColor() && feature ? readHostilityColor(feature) : getLabelFillColor();
}

export function readHostilityColor(feature: FeatureLike): string {
    return feature.get('hostilityColor') || getColorByIdentity(readHostility(feature), readsAsStated(feature));
}

/** Whether the feature states Unknown as its identity. @see statesUnknownIdentity */
function readsAsStated(feature: FeatureLike): boolean {
    const labels = readGraphicLabels(feature);
    // Not `readHostility`, which reads an absent identity as Unknown.
    return statesUnknownIdentity({...labels, hostility: labels.hostility ?? feature.get('hostility')});
}

/** Radius in px of the dot under the cursor while drawing. */
const DRAW_MARKER_RADIUS = 6;
const DRAW_MARKER_OUTLINE_WIDTH = 1.5;

/**
 * The dot drawn at the cursor while a graphic is being placed.
 *
 * Built fresh on each call rather than cached, so a host changing `drawMarkerColor`
 * mid-session sees it on the next frame — the same reason `getHaloStroke` is a function.
 */
export function drawMarkerStyle(): Style {
    return new Style({
        image: new CircleStyle({
            radius: DRAW_MARKER_RADIUS,
            fill: new Fill({color: getDrawMarkerColor()}),
            stroke: new Stroke({color: getDrawMarkerOutlineColor(), width: DRAW_MARKER_OUTLINE_WIDTH}),
        }),
    });
}

/**
 * The draw-time style for **every** graphic — the manager installs it on the `Draw`
 * interaction for any controller that does not supply a `drawStyleFunc` of its own.
 *
 * Before this existed only `MissionTaskController` styled its draw, so the draw-marker
 * colors reached point-anchored graphics and nothing else: every line, polygon and area
 * fell through to OpenLayers' built-in editing style, which is hardcoded and ignores the
 * config entirely. A host could set `drawMarkerColor` and watch it apply to a handful of
 * graphics.
 *
 * OpenLayers renders a draw in two features — the sketch geometry, and a separate Point
 * for the cursor. Both arrive here, which is why the `Point` branch is the marker and
 * everything else is the sketch line. The sketch is dashed and drawn over an outline in
 * the marker's outline color, so it stays legible over both the basemap and any graphic
 * already on the map.
 */
export function defaultDrawStyleFunc(): StyleFunction {
    return (feature) => {
        if (feature.getGeometry()?.getType() === 'Point') return drawMarkerStyle();
        return [
            new Style({
                stroke: new Stroke({
                    color: getDrawMarkerOutlineColor(),
                    width: LINE_WIDTH() + 2,
                }),
            }),
            new Style({
                stroke: new Stroke({
                    color: getDrawMarkerColor(),
                    width: LINE_WIDTH(),
                    lineDash: [10, 8],
                }),
            }),
        ];
    };
}

/**
 * Halo used for the label background.
 *
 * A function, not a `const`. As a module-level const the halo color was frozen at
 * import and could never follow a later change — harmless while it was always white,
 * a silent bug the moment a host overrode it. Cached so the ~75 call sites don't
 * allocate a `Stroke` per style call.
 *
 * Keyed on the resolved color rather than on the mode: the halo now comes from the
 * config, which a host may change at any time, so the mode flag is no longer a
 * complete cache key. In practice a host uses one or two halo colors, so the cache
 * stays tiny. (A plain record, not a `Map` — `Map` is OpenLayers' in this module.)
 */
const haloStrokeCache: Record<string, Stroke> = {};

export function getHaloStroke(): Stroke {
    const color = getLabelHaloColor();
    return haloStrokeCache[color] ??= new Stroke({color, width: HALO_WIDTH});
}

/**
 * Zoom-anchored label scale — the default, and the one that does **not** react to a
 * resize. Reads `drawingResolution` off the feature and hands the formula to the
 * map-agnostic `labelScale`.
 */
export function featureLabelScale(feature: FeatureLike, resolution: number): number {
    return labelScaleOf(feature.get('drawingResolution') as number | undefined, resolution);
}

/**
 * Size-proportional label scale: grows with both user resize and zoom-in. Requires
 * the feature to stamp `graphicSize`; falls back to `featureLabelScale` otherwise.
 */
export function featureGraphicLabelScale(feature: FeatureLike, resolution: number): number {
    return graphicLabelScaleOf(
        feature.get('graphicSize') as number | undefined,
        feature.get('drawingResolution') as number | undefined,
        resolution,
    );
}

/**
 * Whether to add the OpenStreetMap basemap layers. On everywhere, including the
 * hosted demo; set `REACT_APP_BASEMAP=off` at build time to leave them out.
 *
 * `new OSM()` points at tile.openstreetmap.org, so the OSM Foundation's Tile
 * Usage Policy applies: it permits *modest* use, and requires that the
 * attribution stay visible. A niche library demo is modest use — but if traffic
 * ever stops being modest, that is the moment to move to a provider rather than
 * lean harder on donated tiles. The escape hatch is this flag plus a swap of the
 * `source` below.
 *
 * The dark/light toggle in `OpenLayers.tsx` bails out when the layers are
 * absent, so the off path needs nothing else.
 */
const basemapEnabled = () => {
    // Read here rather than at module load. `process` is a Node and bundler-time global
    // with no equivalent in a plain browser bundle, and this module is published, so a
    // top-level read threw `process is not defined` on import for any consumer whose
    // bundler does not shim it. Same rule as the DOM access that moved into measureCtx().
    //
    // Caught rather than guarded with `typeof process`. A bundler replaces `process.env`
    // (CRA) or `process.env.REACT_APP_BASEMAP` (a Vite `define`) with a literal, so this
    // is normally constant-folded and no global is read at all — but neither of them
    // substitutes a bare `typeof process`, so guarding that way would depend on a
    // `process` shim the demo build is not guaranteed to have, and `off` would silently
    // stop working. The expression below is left exactly as a bundler expects to match it:
    // an index or an optional chain is not replaced.
    try {
        return process.env.REACT_APP_BASEMAP !== 'off';
    } catch {
        return true; // no bundler substitution and no `process`: a plain browser bundle
    }
};

const createBasemapLayers = () => basemapEnabled() ? [
    new TileLayer({
        properties: {name: 'darkBaseMap'},
        source: new OSM({wrapX: false}),
        visible: true,
    }),
    new TileLayer({
        properties: {name: 'lightBaseMap'},
        source: new OSM({wrapX: false}),
        className: '-',
        visible: false,
    }),
] : [];

/**
 * The backing store never gets *smaller* than the element it fills.
 *
 * OpenLayers sizes its canvas at `devicePixelRatio` and scales it to the container
 * with a CSS transform. Above 1 that transform shrinks — the ordinary HiDPI path,
 * and fine. Below 1 it **enlarges**, and a browser zoomed to 90% (`devicePixelRatio`
 * 0.9) gets a 1920x866 canvas stretched over a 2133x962 box by
 * `transform: matrix(1.11111, …)`. Chrome's compositor can drop that layer
 * entirely: the canvas paints correctly — its pixels read back as the basemap, every
 * tile loaded, no error anywhere — and simply never reaches the screen, until any
 * interaction invalidates the layer and it appears. Diagnosed from a boot recording
 * of a live blank map; `Ctrl+0` cured it, and a clamp here prevents it.
 *
 * Clamping only ever affects a zoomed-*out* page. A real HiDPI display (2), or
 * Windows at 125% or 150% (1.25, 1.5), passes through untouched and keeps its
 * sharpness — those downscale, which is the path every retina browser exercises
 * constantly. This costs a zoomed-out viewer about 20% more pixels per frame.
 *
 * Read once at construction, because OL fixes `pixelRatio` there; changing the
 * browser zoom afterwards has always needed a reload to re-derive it.
 */
const canvasPixelRatio = () => Math.max(1, window.devicePixelRatio || 1);

export const createMap = (target: HTMLElement) => {
    let controls = defaults({zoom: false}).extend([
        new ScaleLine({
            units: 'metric',
        }),
    ]);
    return new Map({
        controls: controls,
        target: target,
        pixelRatio: canvasPixelRatio(),
        layers: [
            ...createBasemapLayers(),
        ],
        view: new View({
            center: centerCoordinates,
            zoom: 4,
            extent: [                // ← This is the key
                -20037508.34, -20037508.34,   // left, bottom  (approx. full world in Web Mercator)
                20037508.34, 20037508.34,    // right, top
            ],
            /**
             * **Let the view zoom out until the whole extent is visible.**
             *
             * The default is false, which stops the zoom at the point where the extent
             * *fills* the viewport — a hard floor at `worldWidth / viewportWidth`, which
             * on a 1500 px window is 26 717 m/px. The sample sweep lays 273 graphics out
             * across 46 million metres, wider than the Earth, so `view.fit` asked for
             * 39 842 and was silently clamped: the gallery zoomed, and still ran off both
             * sides of the window. MapLibre has no such constraint and framed the same
             * sweep correctly, which is how the clamp was found.
             */
            showFullExtent: true,
        }),
    });
};

/**
 * The hashed construction line drawn along a graphic's base.
 *
 * `geometry` overrides which run it follows, for the demolition family whose stored base
 * ends in a width point rather than in an anchor. @see anchorConnectorRun
 */
export const modifyStyle = (color: string, geometry?: LineString | MultiLineString) => {
    return new Style({
        fill: undefined,
        geometry,
        stroke: new Stroke({
            color: color,
            width: LINE_WIDTH(),
            lineDash: [...ANCHOR_CONNECTOR_DASH_PX],
        }),
    });
};

function setOpacity(rgba: string, opacity: number): string {
    return rgba.replace(/rgba?\(([^)]+)\)/, (_, values) => {
        const parts = values.split(',').map((v: string) => v.trim());
        parts[3] = opacity.toString(); // replace or add alpha value
        return `rgba(${parts.join(', ')})`;
    });
}

/**
 * The underlying geometry for each tactical graphic — what the operator drew, and what the
 * `Modify` interaction edits.
 *
 * **It is a construction line, and it draws in the inert-handle color.** On the families
 * built from a centreline the symbol never draws — the corridors, the axes, the crossings,
 * the convoys, the demolition bar symbols — it is the only thing on screen saying where the
 * anchor points went, which makes it the same class of chrome as a handle dot or the radius
 * read-out. So it must stay legible *as* chrome: it took the hostility color at 35% opacity
 * and a hostile graphic then drew a pale red construction line straight
 * along its own red casing. FM 1-02.2's color rule reddens a control measure's *lines*;
 * this is not one of them. @see drawsAnchorConnector, getInertHandleColor
 *
 * The mark follows `anchorConnectorRun`, so the demolition family hashes its centreline
 * rather than running a spur out to the width point stored beyond it.
 */
export const createBaseFeature = () => {
    let feature = new Feature();
    feature.setStyle((feature) => {
        let isHidden = feature.get('hidden');

        if (isHidden) return new Style({});

        const name = feature.get('graphicName') as TacticalGraphicName | undefined;
        const geometry = feature.getGeometry();
        // Only a LineString has a run to reshape; a polygon or a point base draws whole. The
        // runs are the shared rule's, so this hashes what every other engine does: trimmed
        // back to a centreline, or closed for a ring stored as a line. @see anchorConnectorRuns
        const coordinates = geometry instanceof LineString ? geometry.getCoordinates() : undefined;
        const width = readGraphicGeometryState(feature).width;
        const runs = name && coordinates ? anchorConnectorRuns<Coordinate>(name, {type: 'LineString', coordinates}, width) : [];
        const unchanged = runs.length === 1 && runs[0].length === coordinates?.length;
        const geometryOf = () => (runs.length === 1 ? new LineString(runs[0]) : new MultiLineString(runs));
        return modifyStyle(getInertHandleColor(), runs.length && !unchanged ? geometryOf() : undefined);
    });

    feature.set('base', true);
    feature.set('hidden', true);
    return assignRole(feature, 'base');
};

/**
 * Base feature for a point-anchored graphic — the center it is generated around.
 *
 * Two things it must get right, and a plain `new Feature()` gets neither:
 *
 * - **A style function.** A feature with no style falls through to OpenLayers' own
 *   default, which paints a dot — and that default cannot consult `hidden`, so the
 *   center showed in every mode. `createBaseFeature`'s style returns an empty `Style`
 *   while hidden, which is what makes the flag mean anything.
 * - **`base` cleared.** That flag means "has vertices the Modify interaction may drag".
 *   A point-anchored graphic has none — it is reshaped by rotate / resize / translate —
 *   so leaving it set would put a draggable vertex on the center. Same reasoning as
 *   `mobileDefense` in `controllerRegistry.ts`. `role` still marks it as the base.
 */
export const createCenterBaseFeature = (): Feature<Point> => {
    const feature = createBaseFeature() as Feature<Point>;
    feature.setGeometry(new Point([]));
    feature.set('base', false);
    return feature;
};

/**
 * Draw order within the single rendering layer.
 *
 * Everything shares one `VectorLayer`, so without an explicit `zIndex` features
 * paint in source order — which is the order the holders happened to be added
 * in. That let a label's background plate, or a graphic's own fill, cover the
 * handle you were trying to grab: the range-fan band labels sat on their rim
 * handles, and a large centered label ("BDZ", and the crossed mission tasks'
 * letters) hid the center dot.
 *
 * **Handles are editor chrome and always paint last.** A handle you cannot see
 * is a handle you cannot use, and hit-testing follows draw order too, so
 * lifting them also makes `forEachFeatureAtPixel` reach them first.
 */
export const HANDLE_Z_INDEX = 1000;

// used for adding markers to a tactical graphics to let an operator know where they can drag the graphic to modify
/**
 * A distance for an operator to read, from meters.
 *
 * Meters below a kilometer — a 400 m radius shown as "0.4 km" is both harder to read and
 * less precise than the number it came from. Above that, kilometers: one decimal while
 * the figure is small enough for it to mean something, whole numbers beyond 10 km where
 * it is noise.
 *
 * Exported so the measure line and the properties dialog cannot drift apart; they are
 * reporting the same quantity and an operator will compare them.
 */


/**
 * The radius read-out shown while a circular graphic is drawn or resized: a hashed line
 * from center to edge with the radius in km on it.
 *
 * Editor chrome, not symbology — `role: 'handle'` keeps it out of `serializeTacticalGraphics`
 * and out of anything that counts rendered graphics. It draws only when the holder has put
 * a geometry on it, and the holder clears that when the gesture ends, so it never appears
 * in the sample gallery or a restored map.
 *
 * Dashes are in screen pixels via `resolution`, so the hatching stays the same density at
 * every zoom.
 *
 * The distance is measured in EPSG:3857 meters by default — Euclidean, no turf — which is
 * what the radius read-out has always shown. **A holder that knows the real ground
 * distance can say so** by setting `measureMeters` on the feature, and the rectangular
 * zones do: their width amplifier is filed geodesically, and a hashed line reporting the
 * projected figure beside it would show two different numbers for one edge (at 51° the
 * projected one is 1.6x larger).
 */
export const createMeasureFeature = () => {
    const feature = new Feature();
    assignRole(feature, 'handle');
    feature.set('measure', true);

    feature.setStyle((f, resolution) => {
        const geom = f.getGeometry() as LineString | undefined;
        const coords = geom?.getCoordinates();
        if (!coords || coords.length < 2) return new Style({});

        const [a, b] = coords;
        const stated = f.get('measureMeters') as number | undefined;
        const metres = typeof stated === 'number' && isFinite(stated) ? stated : Math.hypot(b[0] - a[0], b[1] - a[1]);
        /*
         * **A gesture that swings an angle reports the angle.** The radar search doctrine's
         * axis and its sector opening are both stated in degrees by its plate, and the
         * read-out used to switch itself off for those two rather than print a distance
         * nobody was dragging. @see measureAngle
         */
        const degrees = f.get('measureDegrees') as number | undefined;
        /*
         * **A graphic with more than one dimension has to say which one this is.** A radius
         * read-out needs no caption — a circle has one number — but the rectangular target
         * has a length and a width on two separate grips, and an unlabelled figure beside
         * one of them does not say which the drag is changing. @see measureCaption
         */
        const caption = f.get('measureLabel') as string | undefined;
        /*
         * A holder that sets more than one number with one gesture states its own parts;
         * everything else is the single figure this read-out has always shown.
         * @see MissionTaskGraphicBase.measureParts
         */
        const parts = (f.get('measureParts') as MeasurePart[] | undefined) ?? [{caption, meters: metres, degrees}];
        const text = measureReadout(parts);

        /*
         * **Shrunk to the room it has, and moved off the line when there is not enough.**
         *
         * `placement: 'line'` lays the text along the geometry and OpenLayers drops it when
         * the glyphs run past the ends — so a 201 px label appeared only once the drag
         * passed 201 px, and every shorter gesture was blind. The text now fits itself to
         * the line down to `MEASURE_READOUT_MIN_SCALE`; below that it stops riding the line
         * and sits at the midpoint instead, turned to the line's own angle, which is the one
         * placement that cannot be dropped for want of room.
         */
        const linePx = Math.hypot(b[0] - a[0], b[1] - a[1]) / resolution;
        const naturalPx = getTextWidth(text, fontStyle, 1);
        const scale = measureReadoutScale(naturalPx, linePx);
        const ridesTheLine = naturalPx * scale <= linePx;
        // Upright, however the gesture swung: past a quarter turn the glyphs would read
        // upside down, and a half turn puts them the right way up along the very same line.
        let rotation = -Math.atan2(b[1] - a[1], b[0] - a[0]);
        if (rotation > Math.PI / 2) rotation -= Math.PI;
        if (rotation < -Math.PI / 2) rotation += Math.PI;

        const label = new Text({
            text,
            font: fontStyle,
            placement: ridesTheLine ? 'line' : 'point',
            // Along the line it takes the geometry's own angle; off it, the angle has to be
            // supplied, which is what `rotation` is for here.
            rotation: ridesTheLine ? 0 : rotation,
            scale,
            // The label color, not the handle color: this reads as an amplifier on
            // the graphic, and a host that re-themes its labels expects this to move
            // with them. @see getLabelFillColor
            fill: new Fill({color: getLabelFillColor()}),
            stroke: getHaloStroke(),
            textBaseline: 'bottom',
            offsetY: -4,
        });

        // `lineDash` is in canvas pixels, so the hatching holds its density at any zoom.
        const line = new Style({
            // The inert-handle color: this is a passive read-out, the same class of
            // chrome as the center dot you cannot drag — not a live handle.
            stroke: new Stroke({color: getInertHandleColor(), width: LINE_WIDTH(), lineDash: [8, 6]}),
            text: ridesTheLine ? label : undefined,
        });
        if (ridesTheLine) return line;

        // A point-placed label needs a point to sit on, and a Style's geometry is where that
        // is said — `Text` has no geometry of its own.
        const midpoint = new Style({
            geometry: new Point([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]),
            text: label,
        });
        return [line, midpoint];
    });
    return feature;
};

export const createHandleFeature = () => {
    let feature = new Feature();

    feature.setStyle((feature) => {
        let isHidden = feature.get('hidden');

        if (isHidden) return new Style({});

        // Always red, never the hostility color. A handle is a piece of editor
        // chrome, not part of the symbol: it says "you can drag this", and that
        // meaning must not change with the graphic's affiliation. Tinting them
        // also made a hostile graphic's handles the same red as its own strokes,
        // so they stopped reading as handles at all. Gray stays reserved for
        // `createInertHandleFeature` — see it for why the colors must not blur.
        return new Style({
            zIndex: HANDLE_Z_INDEX,
            image: new CircleStyle({
                radius: 5,
                fill: new Fill({
                    color: setOpacity(getHandleColor(), .8),
                }),
            }),
        });
    });
    feature.set('handle', true);
    feature.set('hidden', true);

    return assignRole(feature, 'handle');
};

// used to adjust the width of graphics such as Movement graphics (adjusting the road size)
export const createOffsetHandleFeature = () => {
    let feature = createHandleFeature();
    feature.set('offsetHandler', true);
    return feature;
};

/**
 * The center dot on a point-anchored graphic.
 *
 * **Gray means "you cannot drag this right now", and it has to stay honest.** The
 * center is refused as a drag origin for resize (the scale ratio divides by
 * distance-to-center, which is ~0 there) and for rotate (a point on the axis carries
 * no angle) — but it *is* the natural grab point for a move, so
 * `TacticalGraphicsManager.handleDownEvent` accepts it in translate mode. This style
 * follows that: red like every other live handle while a move is possible, gray
 * otherwise. A gray dot that silently accepted a drag would teach the color to mean
 * nothing, which is the trap this comment used to warn about when the center was
 * genuinely never draggable.
 *
 * Deliberately ignores hostility either way: a hostile graphic's line work is red, and
 * editor chrome has to stay readable as chrome.
 */
export const createInertHandleFeature = () => {
    let feature = new Feature();

    feature.setStyle((feature) => {
        if (feature.get('hidden')) return new Style({});
        const grabbable = feature.get('grabbable');
        return new Style({
            zIndex: HANDLE_Z_INDEX,
            image: new CircleStyle({
                radius: 5,
                fill: new Fill({
                    color: grabbable
                        ? setOpacity(getHandleColor(), .8)
                        : getInertHandleColor(),
                }),
            }),
        });
    });
    // `handle` so it hides and shows with the rest of the handle set.
    feature.set('handle', true);
    feature.set('hidden', true);
    feature.set('inert', true);

    return assignRole(feature, 'handle');
};

/**
 * The default style for a graphic feature — used by every holder that does not
 * install a dedicated style function of its own.
 *
 * **Reads the hostility off the feature.** It used to hardcode
 * `getDefaultLineColor()`, which meant changing a graphic's hostility recolored
 * nothing for anything on this style: all the circle graphics (base defense
 * zone, the circular kill boxes and fire areas), bridge, and every other
 * movement graphic without a bespoke style. Only the graphics with their own
 * style function ever honored it.
 *
 * `hostilityColor` is what the properties dialog stamps; `hostility` is the raw
 * enum, kept as a fallback for features colored by some other path.
 *
 * **Stroke only, no fill.** There used to be a translucent blue fill here, left over
 * from a selection highlight that never tracked selection — it painted every
 * default-styled area graphic all the time, which is not what FM 1-02.2 draws and not
 * what any of the graphics with a bespoke style do.
 */
export const createFeature = () => {
    let feature = new Feature();

    feature.setStyle((feature) => {
        const color = readHostilityColor(feature);
        return new Style({
            stroke: new Stroke({
                color,
                width: LINE_WIDTH(),
            }),
            image: new CircleStyle({
                radius: 5,
                fill: new Fill({
                    color: setOpacity(getHandleColor(), .8),
                }),
            }),
        });
    });

    return assignRole(feature, 'graphic');
};

/**
 * ## The air-coordinating corridors — ported
 *
 * `formatWidthAmplifier`, the ACP label-fitting scale and both style functions
 * moved to `symbology/corridorPaints.ts`. Nothing about a corridor's layout is an
 * OpenLayers fact; these are the adapters over the shared implementation.
 */

/** **Ported.** @see corridorPaints.ts, `airCorridorLabelPaint`. */
export function airCoordinatingCorridorStyleFunc(name: TacticalGraphicName): StyleFunction {
    return asStyleFunction(airCorridorLabelPaint(name), name);
}

/**
 * **Ported.** @see corridorPaints.ts, `airCorridorPaint`.
 *
 * Takes a resolution it does not use, because the holder calls it with the feature
 * alone. The paint function needs a context, so one is built from a nominal value;
 * nothing in the corridor's line work is resolution-dependent.
 */
export const airCorridorCircleStyleFunc = (feature: FeatureLike, resolution = 1) =>
    asStyleFunction(airCorridorPaint())(feature, resolution);

export const phaseLineStyle = (feature: FeatureLike, resolution: number, labelText: string) => {
    let featureGeometry = feature.getGeometry();
    const coords = (featureGeometry as LineString).getCoordinates();
    if (coords.length < 2) return []; // need at least 2 pts

    const hostilityColor = readHostilityColor(feature);
    // Test the affiliation, not the color string. `hostilityColor` is a color resolved
    // at stamp time, so once the palette became mode-dependent a string compare would
    // both miss a feature stamped in the other mode and be one refactor away from
    // matching some unrelated red.
    if (readHostility(feature) === TacticalGraphicHostility.hostileFaker) {
        labelText = `ENY ${labelText}`;
    }

    /* ---------- end‑points & direction vectors ---------- */
    const start = coords[0];
    const startNext = coords[1];
    const end = coords[coords.length - 1];
    const endPrev = coords[coords.length - 2];

    function vecAngle(p: number[], q: number[]) {
        return Math.atan2(q[1] - p[1], q[0] - p[0]); // map‑space angle (CCW+)
    }

    const aStart = vecAngle(start, startNext);
    const aEnd = vecAngle(endPrev, end);

    /* ---------- convert to screen rotation (CW+) ---------- */
    function toScreen(angle: number) {
        let rot = -angle; // flip y‑axis
        // keep text upright
        if (rot > Math.PI / 2 || rot < -Math.PI / 2) rot += Math.PI;
        return rot;
    }

    const rotStart = toScreen(aStart);
    const rotEnd = toScreen(aEnd);

    /* ---------- stroke ---------- */
    const lineStroke = new Stroke({
        color: hostilityColor,
        width: LINE_WIDTH(),
        lineCap: 'butt',
        lineJoin: 'round',
    });

    /* ---------- label builders ---------- */
    const scale = featureLabelScale(feature, resolution);
    const GAP_PX = 8;
    const textWidth = getTextWidth(labelText, fontStyle, scale);

    // Determine which screen-x side is "outside" each endpoint.
    // offsetX is in screen pixels and is NOT rotated with the text, so we must check
    // the actual x-component of each segment to avoid placing the label through the line
    // when the "keep upright" flip makes the rotation appear the same for both directions.
    const startOutsideRight = (start[0] - startNext[0]) >= 0;
    const endOutsideRight   = (end[0]   - endPrev[0])   >= 0;

    return [
        new Style({stroke: lineStroke}),

        // START LABEL — sits outside the start endpoint along the line direction
        new Style({
            geometry: new Point(start),
            text: new Text({
                text: labelText,
                font: fontStyle,
                rotation: rotStart,
                textAlign: 'left',
                textBaseline: 'middle',
                offsetX: startOutsideRight ? GAP_PX : -GAP_PX - textWidth,
                stroke: getHaloStroke(),
                fill: new Fill({color: labelFillFor(feature)}),
                scale: scale,
            }),
        }),

        // END LABEL — sits outside the end endpoint along the line direction
        new Style({
            geometry: new Point(end),
            text: new Text({
                text: labelText,
                font: fontStyle,
                rotation: rotEnd,
                rotateWithView: false,
                textAlign: 'right',
                textBaseline: 'middle',
                offsetX: endOutsideRight ? GAP_PX + textWidth : -GAP_PX,
                stroke: getHaloStroke(),
                fill: new Fill({color: labelFillFor(feature)}),
                scale: scale,
            }),
        }),
    ];
};

/**
 * Feature-reading wrapper over {@link phaseLineStyle}, which takes an
 * already-formatted label string. Every graphic routed through
 * `phaseLineStyle` shares this entry point.
 */
/**
 * **Ported.** The body lives in `tacticalgraphics/symbology/paintFunctions.ts` and
 * this is the OpenLayers adapter over it, so the same implementation draws in both
 * renderers. @see paintToOpenLayers.ts for why the port works this way round.
 *
 * `phaseLineStyle` above is kept: it takes an already-formatted label string and
 * several other style functions call it directly.
 */
export function phaseLineStyleFunc(name: TacticalGraphicName): StyleFunction {
    return asStyleFunction(phaseLinePaint(name), name);
}

/** **Ported.** @see movementPaints.ts, `bridgeLabelPaint`. */
export function bridgeGraphicStyleFunc(): StyleFunction {
    return asStyleFunction(bridgeLabelPaint());
}

/** **Ported.** @see mobilityPaints.ts, `passageLanePaint`. */
export function passageLaneGraphicStyle(): StyleFunction {
    return asStyleFunction(passageLanePaint());
}

/** **Ported.** @see overheadWirePaints.ts, `safeLaneOrGapPaint`. */
export function safeLaneOrGapStyle(name: TacticalGraphicName): StyleFunction {
    return asStyleFunction(safeLaneOrGapPaint(), name);
}

/** **Ported.** @see overheadWirePaints.ts, `overheadWirePaint`. */
export function overheadWireStyle(name: TacticalGraphicName): StyleFunction {
    return asStyleFunction(overheadWirePaint(), name);
}


/**
 * Graphic StyleFunction for the Infiltration line feature.
 * Recomputes the gap around the "IN" label on every render using the live
 * resolution, keeping the gap constant in screen pixels regardless of zoom.
 *
 * NOTE: OL geometry is in EPSG:3857 (projected meters), so gap math must use
 * plain Euclidean vectors — NOT turf/GeometryService geographic helpers.
 */
/** **Ported.** @see movementPaints.ts, `infiltrationGraphicPaint`. */
export function infiltrationGraphicStyleFunc(): StyleFunction {
    return asStyleFunction(infiltrationGraphicPaint());
}

/**
 * Graphic StyleFunction for the Envelopment line feature.
 * Renders: straight part with zoom-invariant gap around "E" label, arc, open arrowhead.
 */
// MobileDefense: multi-line-string geometry where triangle rings (closed 4-point
// sub-arrays) are rendered as filled polygons and every other sub-array is a
// stroked line (arcs, arrow shaft, arrow head).
/** **Ported.** @see movementPaints.ts, `mobileDefenseGraphicPaint`. */
export function mobileDefenseGraphicStyleFunc(): StyleFunction {
    return asStyleFunction(mobileDefenseGraphicPaint());
}

/** **Ported.** @see movementPaints.ts, `envelopmentGraphicPaint`. */
export function envelopmentGraphicStyleFunc(): StyleFunction {
    return asStyleFunction(envelopmentGraphicPaint());
}

/**
 * Create a single feature with a style function
 * that draws labels at each segment midpoint with rotation.
 */
export function movementGraphicPathStyleFunc(name: TacticalGraphicName): StyleFunction {
    return asStyleFunction(movementLabelPaintFor(name), name);
}

/**
 * **Ported.** @see movementPaints.ts.
 *
 * The dispatch that used to be a 340-line switch in here is now a table: each
 * member of the family names the paint function that draws its amplifier.
 */
const MOVEMENT_LABEL_PAINTS: Partial<Record<TacticalGraphicName, () => (f: PaintFeature, c: PaintContext) => Paint[]>> = {
    [TacticalGraphicName.Infiltration]: infiltrationLabelPaint,
    [TacticalGraphicName.Envelopment]: envelopmentLabelPaint,
    [TacticalGraphicName.MobileDefense]: mobileDefenseLabelPaint,
    [TacticalGraphicName.TurningMovement]: turningMovementLabelPaint,
    [TacticalGraphicName.FrontalAttack]: frontalAttackLabelPaint,
    [TacticalGraphicName.AvenueOfApproach]: avenueOfApproachLabelPaint,
    [TacticalGraphicName.Counterattack]: counterattackLabelPaint,
    // The by-fire variant carries the same `CATK` amplifier; only the line work differs.
    [TacticalGraphicName.CounterattackByFire]: counterattackLabelPaint,
    [TacticalGraphicName.AviationAxisOfAdvance]: aviationAxisLabelPaint,
    [TacticalGraphicName.AttackHelicopterAxisOfAdvance]: attackHelicopterAxisLabelPaint,
    [TacticalGraphicName.AdvanceToContact]: advanceToContactLabelPaint,
};

/** The four that share the axis-of-advance layout, which needs its own name. */
const AXIS_OF_ADVANCE_LABELS: readonly TacticalGraphicName[] = [
    TacticalGraphicName.MainAxisOfAdvance,
    TacticalGraphicName.MainAxisOfAdvanceFeint,
    TacticalGraphicName.SupportingAxisOfAdvance,
    TacticalGraphicName.InfiltrationLane,
];

function movementLabelPaintFor(name: TacticalGraphicName) {
    if (AXIS_OF_ADVANCE_LABELS.includes(name)) return axisOfAdvanceLabelPaint(name);
    return (MOVEMENT_LABEL_PAINTS[name] ?? movementLabelPaint)();
}

/** **Ported.** @see blockPaints.ts, `clearPaint`. */
export function clearStyleFunc(textLabel: string, t1: number = 0.6): StyleFunction {
    return asStyleFunction(clearPaint(textLabel, t1));
}

/**
 * ## Route / MSR / ASR traffic-direction block (FM 1-02.2 Table 5-17)
 *
 * The plates stack three things above the route line, in this order going up:
 * the line itself, then the traffic arrow(s), then the identifier. Each variant
 * has its own arrow figure:
 *
 * - **one-way** — a single arrow.
 * - **two-way** — two arrows on separate rows, the upper pointing forward and
 *   the lower pointing back.
 * - **alternating** — one row reading `←— ALT —→`: the word sits *between* two
 *   outward-pointing arrows, not beside them.
 * - **general** — no arrow at all, identifier only.
 *
 * Everything below is screen-pixel geometry multiplied by `resolution` once, so
 * the block keeps its proportions at every zoom. It is drawn rather than blitted
 * from the 24 px `routeDirectionIcons` sprites, which could not carry the ALT
 * text and rendered a fixed size no matter how big the label beside them grew.
 * (Those constants stay exported — they are published API.)
 *
 * The arrow span tracks the measured identifier width, which is what makes the
 * figure read as one unit the way the plates do.
 *
 * Every constant below is a screen-pixel figure **at label scale 1**, i.e.
 * against a 16 px `fontStyle` glyph — the whole block is multiplied by the
 * identifier's own scale so the figure and the word it belongs to grow
 * together. The ratios are read off the plate: arrowhead ≈ 0.6 of the
 * identifier's cap height, the line-to-arrow gap ≈ 1.2 of it, and the
 * arrow-to-identifier gap ≈ 1.0.
 */

/**
 * Traffic arrows are decoration on the route, so they draw thinner than it.
 *
 * Half the route's width rather than a fixed 2px, because the route's width is a host
 * setting now (`lineWidth`, 1–8). A pinned 2 kept the intended look only at the default
 * 4 — at `lineWidth: 1` the "thinner" decoration came out *thicker* than the line it
 * decorates. Floors at 1 so it never vanishes, which also stops it from crossing over.
 */
/** Centerline of the arrow row nearest the route. */
/** Row-to-row pitch for the two-way pair. */
/** Clear space either side of the ALT word before its arrows start. */
/**
 * Shortest an alternating arm may be, head included. The plate draws each arm at
 * roughly two-thirds the width of the word between them, so a bare `ROUTE` — the
 * narrowest identifier there is — still gets an arm that reads as an arrow
 * rather than a head with a stub behind it.
 */
/** Shortest a traffic arrow may get when the identifier is short or empty. */


/** **Ported.** @see routePaints.ts, `routeControlMeasurePaint`. */
export function routeControlMeasureStyle(name: TacticalGraphicName): StyleFunction {
    return asStyleFunction(routeControlMeasurePaint(name), name);
}

/** **Ported.** @see paintFunctions.ts, `defaultLinePaint`. */
export function defaultLineStyle(name: TacticalGraphicName): StyleFunction {
    return asStyleFunction(defaultLinePaint(name), name);
}


/** **Ported.** @see linearTargetPaints.ts. */
export function linearTargetStyleFunc(name: TacticalGraphicName): StyleFunction {
    return asStyleFunction(linearTargetPaint(name), name);
}

/** **Ported.** @see linearTargetPaints.ts. */
export function linearSmokeTargetStyleFunc(name: TacticalGraphicName): StyleFunction {
    return asStyleFunction(linearSmokeTargetPaint(name), name);
}

/** **Ported.** @see linearTargetPaints.ts. */
export function finalProtectiveFireStyleFunc(name: TacticalGraphicName): StyleFunction {
    return asStyleFunction(finalProtectiveFirePaint(), name);
}

/**
 * ProbableLineOfDeployment is always dashed (present and anticipated), and carries
 * no date-time group. **Ported.** @see paintFunctions.ts, `defaultLinePaint`.
 */
export function probableLineOfDeploymentStyleFunc(): StyleFunction {
    const name = TacticalGraphicName.ProbableLineOfDeployment;
    return asStyleFunction(defaultLinePaint(name, {alwaysDashed: true, showDates: false}), name);
}

/** Line of Contact: two mirrored half-circle waves — red on top, black on bottom. */
/** **Ported.** @see scallopPaints.ts, `lineOfContactPaint`. */
export function lineOfContactStyleFunc(): StyleFunction {
    return asStyleFunction(lineOfContactPaint());
}


/** **Ported.** @see retrogradePaints.ts, `retrogradeTaskPaint`. */
export function retroGradeTaskStyleFunc(label: string, name?: TacticalGraphicName): StyleFunction {
    return asStyleFunction(retrogradeTaskPaint(label, name));
}

/**
 * Exfiltrate — the whole drawn route with a gap in the middle of its FIRST segment
 * for the "EX" label, plus the arrowhead on the far end.
 *
 * Geometry from `Exfiltrate.generateGraphics`: `[0]` is the route, `[1]` the
 * arrowhead. Only the first segment is split; everything past the first bend
 * renders as one continuous piece.
 *
 * Not `retroGradeTaskStyleFunc`, which this graphic used to share. That one
 * discards sub-line 0 and rebuilds it from `baseLine[0]`/`baseLine[1]` alone, so
 * a multi-vertex route would lose every segment after the first — fine for the
 * cane arrows, which are fixed at two points, wrong here.
 */
/** **Ported.** @see routedTaskPaints.ts, `exfiltratePaint`. */
export function exfiltrateStyleFunc(label: string): StyleFunction {
    return asStyleFunction(exfiltratePaint(label));
}

// ReliefInPlace: top line + curve + bottom line + arrowhead, with the "RIP"
// label carved into a gap on the top line near the non-arrow end.
/** **Ported.** @see routedTaskPaints.ts, `reliefInPlacePaint`. */
export function reliefInPlaceStyleFunc(label: string): StyleFunction {
    return asStyleFunction(reliefInPlacePaint(label));
}

/** **Ported.** @see blockPaints.ts, `breachPaint`. */
export function breachStyleFunc(label: string): StyleFunction {
    return asStyleFunction(breachPaint(label));
}

/** **Ported.** @see blockPaints.ts, `blockPaint`. */
export function blockStyleFunc(label: string): StyleFunction {
    return asStyleFunction(blockPaint(label));
}

/**
 * The whole geometry in one hostility-colored stroke, no label. Both
 * fire-position symbols are shape-only in FM 1-02.2 table 6-1 — the bracket and
 * the arrows *are* the symbol, there is no letter to render — and every sub-line
 * they emit is part of the same pen line, so a single Style keeps the bar, the
 * feathers and the arrowheads in lock-step at any weight.
 */
function firePositionStyles(f: FeatureLike): Style[] {
    const geom = f.getGeometry();
    if (!(geom instanceof MultiLineString)) return [];
    const hostility = readHostility(f);
    return [new Style({
        geometry: geom,
        stroke: new Stroke({color: getColorByIdentity(hostility, readsAsStated(f)), width: LINE_WIDTH()}),
    })];
}

/**
 * AttackByFire — the position bracket at the start plus one shaft out of the
 * bar's midpoint ending in an arrowhead. Geometry comes from
 * `getAttackByFireSymbol` as a MultiLineString:
 *   [0] bracket (feather → bar → feather), [1] shaft, [2] arrowhead.
 */
/** **Ported.** @see paintFunctions.ts, `plainOutlinePaint`. */
export function attackByFireStyleFunc(name: TacticalGraphicName): StyleFunction {
    return asStyleFunction(plainOutlinePaint(), name);
}

/**
 * SupportByFire — the same position bracket, with two arrows diverging off the
 * bar's ends instead of one shaft from its middle. Geometry comes from
 * `getSupportByFireSymbol` as a MultiLineString:
 *   [0] bracket, [1] upper arrow, [2] upper head, [3] lower arrow, [4] lower head.
 *
 * Kept as its own exported function rather than reusing `attackByFireStyleFunc`
 * so the two can diverge — a hostility or status rule that applies to one of
 * them should not silently reach the other.
 */
export function supportByFireStyleFunc(): StyleFunction {
    return f => firePositionStyles(f);
}

/** **Ported.** @see midLabelLinePaints.ts, `coordinatedFireLinePaint`. */
export function coordinatedFireLineStyle(name: TacticalGraphicName): StyleFunction {
    return asStyleFunction(coordinatedFireLinePaint(name), name);
}


/** **Ported.** @see midLabelLinePaints.ts, `engineerWorkLinePaint`. */
export function engineerWorkLineStyle(name: TacticalGraphicName): StyleFunction {
    return asStyleFunction(engineerWorkLinePaint(name), name);
}



/** **Ported.** @see paintFunctions.ts, `obstacleLinePaint`. */
export function obstacleLineStyle(name: TacticalGraphicName): StyleFunction {
    return asStyleFunction(obstacleLinePaint(name), name);
}

/** **Ported.** @see scallopPaints.ts, `arrowheadedLinePaint` — the no-letter case. */
export function ferryCrossingStyleFunc(name: TacticalGraphicName): StyleFunction {
    return asStyleFunction(arrowheadedLinePaint(), name);
}


/**
 * TacticalFix — same fill/stroke treatment as `ferryCrossingStyleFunc`, plus
 * an "F" label rendered 15px past the line start in screen pixels, oriented
 * with the line and kept upright. Label scale tracks the operator-drawn line
 * length so it grows/shrinks with the graphic and matches the block-family
 * label size at the 100px minimum.
 */
/**
 * @param label the doctrinal letter. Defaults to "F" so the published signature
 *   stays source-compatible; the table 5-19 obstacle effect passes '' and gets
 *   the same zigzag with no glyph.
 */
/**
 * **Ported.** @see scallopPaints.ts, `arrowheadedLinePaint`.
 *
 * @param label the doctrinal letter. Defaults to "F" so the published signature
 *   stays source-compatible; the table 5-19 obstacle effect passes '' and gets
 *   the same zigzag with no glyph.
 */
export function tacticalFixStyleFunc(label: string = 'F'): StyleFunction {
    return asStyleFunction(arrowheadedLinePaint(label, {openHead: true}));
}


/** **Ported.** @see paintFunctions.ts, `areaFillPaint`. */
export function defaultStyleFunc(): StyleFunction {
    return asStyleFunction(areaFillPaint());
}

/**
 * BaseDefenseZone label: hardcoded "BDZ" centered on the circle, scaled so
 * the text grows/shrinks with the circle. The circle's radius (in meters)
 * is read from `feature.get('graphicSize')` — `MissionTaskGraphicBase`
 * stamps it on the label feature each time the geometry updates.
 *
 * Scale formula: `radiusPx / SCALE_DIVISOR`, floored so a tiny circle still
 * renders something and capped at `maxGraphicLabelScale()` like every other
 * size-proportional label. Lower the divisor for a larger label, raise it for a
 * smaller one; past a ~68 px radius the cap is what decides, so the divisor
 * only shapes how the label grows on the way there.
 */
/** **Ported.** @see missionTaskPaints.ts, `baseDefenseZoneLabelPaint`. */
export function baseDefenseZoneLabelStyleFn(): StyleFunction {
    return asStyleFunction(baseDefenseZoneLabelPaint());
}

/** **Ported.** @see missionTaskPaints.ts, `pursuitPaint`. */
export function pursuitStyleFunc(name: TacticalGraphicName): StyleFunction {
    return asStyleFunction(pursuitPaint(name), name);
}

/** **Ported.** @see missionTaskPaints.ts, `movementToContactPaint`. */
export function movementToContactStyleFunc(): StyleFunction {
    return asStyleFunction(movementToContactPaint());
}

/**
 * Abatis: a drawn route carrying one fixed-size chevron. The whole symbol is in the
 * geometry, so a plain stroke draws it.
 *
 * It cannot fall through to `defaultLineStyle`, which returns nothing at all for a
 * MultiLineString — that is what left the obstacle invisible when it stopped being
 * point-anchored. **Ported.** @see paintFunctions.ts, `plainOutlinePaint`.
 */
export function abatisStyleFunc(name: TacticalGraphicName): StyleFunction {
    return asStyleFunction(plainOutlinePaint(), name);
}

/**
 * FortifiedLine: a continuous baseline plus rectangular teeth (merlons)
 * bumping up from it. Geometry is a MultiLineString — sub-line [0] is the
 * baseline, sub-lines [1..N] are each tooth as 4 points (leftBase, leftTop,
 * rightTop, rightBase). All sub-lines share one stroke; the name label
 * (when set) sits below the baseline midpoint so the teeth above don't
 * overlap it.
 */
/** The two minimum safe distance zones. @see boundaryBreakPaints.ts, `nestedZonePaint` */
export function nestedZoneStyleFunc(name: TacticalGraphicName): StyleFunction {
    return asStyleFunction(nestedZonePaint(), name);
}

/** The point airfield's crossed arms. @see airfieldPaints.ts, `airfieldPointPaint` */
export function airfieldPointStyleFunc(): StyleFunction {
    return asStyleFunction(airfieldPointPaint(), TacticalGraphicName.Airfield);
}

/** Its designation, beside the runway rather than through it. */
export function airfieldPointLabelStyleFn(name: TacticalGraphicName): StyleFunction {
    return asStyleFunction(airfieldPointLabelPaint(name), name);
}

/** The three obstacle bypasses. @see obstacleBypassPaints.ts */
export function obstacleBypassStyleFunc(name: TacticalGraphicName): StyleFunction {
    return asStyleFunction(obstacleBypassPaint(name), name);
}

/**
 * Escort and demonstration. @see escortAndDemonstrationPaints.ts
 *
 * The escort carries a host-injected unit symbol in the break in its bar, like the security
 * operations carry one between their arms — but sized from the bar rather than from the
 * global setting, so the graphic and the symbol scale together. @see escortSymbolStyle
 */
export function escortOrDemonstrationStyleFunc(name: TacticalGraphicName): StyleFunction {
    const paint = name === TacticalGraphicName.Escort
        ? escortPaint(getLabel(name))
        : demonstrationPaint(getLabel(name));
    const styled = asStyleFunction(paint, name);
    if (name !== TacticalGraphicName.Escort) return styled;

    return (feature, resolution) => {
        const drawn = styled(feature, resolution);
        const styles = Array.isArray(drawn) ? drawn : drawn ? [drawn] : [];
        const symbol = escortSymbolStyle(feature, resolution);
        return symbol ? [...styles, symbol] : styles;
    };
}

/** Capture, evacuate and recover, and the host's unit symbol in the circle. @see sweptArcTaskPaints.ts, unitSymbolPaints.ts */
export function sweptArcTaskStyleFunc(name: TacticalGraphicName): StyleFunction {
    return withUnitSymbol(asStyleFunction(sweptArcTaskPaint(getLabel(name)), name), sweptArcTaskSymbol);
}

/**
 * Advance to contact's line work, with its filled bolt heads, and the host's unit symbol (field A)
 * in the tail. @see advanceToContactPaint, advanceToContactSymbol
 */
export function advanceToContactStyleFunc(): StyleFunction {
    return withUnitSymbol(asStyleFunction(advanceToContactPaint(), TacticalGraphicName.AdvanceToContact), advanceToContactSymbol);
}

/** A style function with the host's unit symbol appended, placed by `place`. @see unitSymbolStyle */
function withUnitSymbol(styled: StyleFunction, place: typeof searchAreaSymbol): StyleFunction {
    return (feature, resolution) => {
        const drawn = styled(feature, resolution);
        const styles = Array.isArray(drawn) ? drawn : drawn ? [drawn] : [];
        const symbol = unitSymbolStyle(feature, resolution, place);
        return symbol ? [...styles, symbol] : styles;
    };
}

/**
 * Follow and assume, follow and support. @see followTaskPaints.ts
 *
 * Each carries a host-injected unit symbol where field T would go, like the escort carries
 * one in the break in its bar. The paint has already left the space and skipped the
 * designation; this appends the picture. @see followTaskSymbolStyle
 */
export function followTaskStyleFunc(name: TacticalGraphicName): StyleFunction {
    const styled = asStyleFunction(followTaskPaint(name === TacticalGraphicName.FollowAndAssume ? 'assume' : 'support'), name);
    return (feature, resolution) => {
        const drawn = styled(feature, resolution);
        const styles = Array.isArray(drawn) ? drawn : drawn ? [drawn] : [];
        const symbol = followTaskSymbolStyle(feature, resolution);
        return symbol ? [...styles, symbol] : styles;
    };
}

/**
 * Cover, guard and screen: the arms, the two letters, and the host's unit symbol between
 * them.
 *
 * The symbol is placed by `securityOperationSymbol` rather than from anything here — the
 * gap it sits in is cut by the same calculation, and a symbol placed from a second one does
 * not sit in its own hole. @see followTaskStyleFunc, which is the same arrangement.
 */
/** The three the dispatcher above routes here. */
const SECURITY_OPERATION_STYLES: ReadonlySet<TacticalGraphicName> = new Set([
    TacticalGraphicName.Cover,
    TacticalGraphicName.Guard,
    TacticalGraphicName.Screen,
]);

export function securityOperationStyleFunc(name: TacticalGraphicName): StyleFunction {
    const styled = asStyleFunction(securityOperationPaint(getLabel(name)), name);
    return (feature, resolution) => {
        const drawn = styled(feature, resolution);
        const styles = Array.isArray(drawn) ? drawn : drawn ? [drawn] : [];
        const symbol = securityOperationCentreSymbolStyle(feature, resolution);
        return symbol ? [...styles, symbol] : styles;
    };
}

/** The two APP-06 lines that stand a glyph on each anchor point. @see endGlyphLinePaints.ts */
export function endGlyphLineStyleFunc(name: TacticalGraphicName): StyleFunction {
    return asStyleFunction(
        name === TacticalGraphicName.DecisionLine ? decisionLinePaint() : mobilityCorridorPaint(),
        name,
    );
}

/**
 * APP-06's five protection lines. @see protectionLinePaints.ts
 *
 * One entry point rather than five: the holder switch names the graphic, and every one
 * of these is `asStyleFunction` over a paint of the same name, so a per-graphic wrapper
 * would be five identical lines.
 */
export function protectionLineStyleFunc(name: TacticalGraphicName): StyleFunction {
    switch (name) {
        case TacticalGraphicName.MineCluster:
            return asStyleFunction(mineClusterPaint(), name);
        case TacticalGraphicName.TripWire:
            return asStyleFunction(tripWirePaint(), name);
        case TacticalGraphicName.RaftSite:
            return asStyleFunction(raftSitePaint(), name);
        case TacticalGraphicName.FortifiedPosition:
            return asStyleFunction(fortifiedPositionPaint(), name);
        case TacticalGraphicName.MinefieldStaticDepiction:
            return asStyleFunction(minefieldStaticPaint(), name);
        default:
            return asStyleFunction(minelinePaint(name), name);
    }
}

/** **Ported.** @see obstaclePaints.ts, `fortifiedLinePaint`. */
export function fortifiedLineStyleFunc(name: TacticalGraphicName): StyleFunction {
    return asStyleFunction(fortifiedLinePaint(name), name);
}


/**
 * The nine wire obstacles: a stroked route carrying repeating marks, in screen pixels.
 *
 * The marks live here rather than in the geometry because they are a *decoration* — the
 * same reason the fortified merlons and the obstacle teeth do. They go through
 * `decorationScale`, so they shrink once they would swamp a short line and drop out
 * entirely below `DECORATION_MIN_PX`, leaving the plain wire behind.
 *
 * All the maths is Euclidean on EPSG:3857 meters. Nothing here may call turf.
 */

/**
 * The bar symbols: parallel leaning bars, dashed per the plate.
 *
 * Two graphics use it - the three demolition readiness states (a pair) and roadblock
 * complete (two overlapping crosses, four bars, all solid).
 *
 * `BAR_SYMBOL_DASHES` is the entire difference between the readiness states, and it lives
 * beside the generator so a second renderer reads the same table. Dashing cannot be
 * expressed in the geometry, which is why this is a style function at all: a
 * MultiLineString has one stroke for every part.
 */

/**
 * How far inside its notch an anti-tank mine is drawn, as a share of the largest disc that
 * would fit. Drawn to the limit the disc meets the two teeth bounding it, and with the
 * teeth filled the three merge into one black mass.
 */

/**
 * The three anti-tank ditches: triangular teeth along the drawn route, with a mine nested
 * in each notch on the reinforced state.
 *
 * Teeth are screen-sized and capped by `decorationScale`, like the wire marks and the
 * fortified merlons - so they hold their size at every zoom and drop out on a route too
 * short to carry them, leaving the bare line.
 *
 * They **touch**: consecutive bases share a corner, and the notch between two teeth is what
 * a mine sits in. The run is centered on the route and always starts and ends with a tooth,
 * because a mine with no tooth beside it has no notch to nest in.
 *
 * All the maths is Euclidean on EPSG:3857 meters. Nothing here may call turf.
 */
/** **Ported.** @see obstaclePaints.ts, `antiTankDitchPaint`. */
export function antiTankDitchStyleFunc(name: TacticalGraphicName): StyleFunction {
    return asStyleFunction(antiTankDitchPaint(name), name);
}

/** **Ported.** @see obstaclePaints.ts, `antiTankWallPaint`. */
export function antiTankWallStyleFunc(name: TacticalGraphicName): StyleFunction {
    return asStyleFunction(antiTankWallPaint(), name);
}

/** **Ported.** @see missionTaskPaints.ts, `barSymbolPaint`. */
export function barSymbolStyleFunc(name: TacticalGraphicName): StyleFunction {
    return asStyleFunction(barSymbolPaint(name), name);
}

/** **Ported.** @see obstaclePaints.ts, `wireObstaclePaint`. */
export function wireObstacleStyleFunc(name: TacticalGraphicName): StyleFunction {
    return asStyleFunction(wireObstaclePaint(name), name);
}


/** **Ported.** @see linePaints.ts, `directionArrowPaint`. */
export function directionArrowStyleFunc(name: TacticalGraphicName): StyleFunction {
    return asStyleFunction(directionArrowPaint(name), name);
}

/** **Ported.** @see scallopPaints.ts, `forwardLineOfOwnTroopsPaint`. */
export function forwardLineOfOwnTroopsStyleFunc(name: TacticalGraphicName): StyleFunction {
    return asStyleFunction(forwardLineOfOwnTroopsPaint(), name);
}


/** **Ported.** @see mobilityPaints.ts, `fieldsOfFirePaint`. */
export function fieldOfFireStyleFunc(name: TacticalGraphicName = TacticalGraphicName.FieldsOfFire): StyleFunction {
    return asStyleFunction(fieldsOfFirePaint(name), name);
}


/** **Ported.** @see midLabelLinePaints.ts, `munitionFlightPathPaint`. */
export function munitionFlightPathStyleFunc(): StyleFunction {
    return asStyleFunction(munitionFlightPathPaint());
}

/** **Ported.** @see boundaryPaints.ts, `boundaryPaint`. */
export function boundariesStyleFunc(): StyleFunction {
    return asStyleFunction(boundaryPaint(), TacticalGraphicName.Boundary);
}


export function getFullLabel(graphicName: TacticalGraphicName, customName: string): string {
    const prefix = getLabel(graphicName);
    return formatFullLabel(prefix, customName);
}

export function formatFullLabel(prefix: string, name: string): string {
    return prefix ? `${prefix} ${name}`.trim() : name;

}

export function getDateLabel(graphicLabels: GraphicLabels): string {
    let start = graphicLabels.startDate;
    let end = graphicLabels.endDate;
    const hasStart = !!start && start.trim() !== '';
    const hasEnd = !!end && end.trim() !== '';

    if (hasStart && hasEnd) {
        return `${start} - ${end}`;
    }

    if (hasStart) return start!;
    if (hasEnd) return end!;

    return '';
}

/**
 * The area families whose label layout lives **only** in the shared paint layer.
 *
 * `getAreaLabelStylesFromLabels` below is this engine's own switch, and it is still the
 * route for most areas — the port is not finished. But a layout written for the paint
 * registry and not also written here renders on MapLibre and not on OpenLayers, which is
 * exactly the asymmetry the shared layer exists to prevent: measured on a hostile joint
 * tactical action area, MapLibre drew `JTAA - 02` with `ENY` on both flanks and this
 * engine drew `JTAA 02` with neither.
 *
 * So these names are read from the registry instead. The list is the porting front, and it
 * shrinks to nothing when the switch does. @see areaLabelPainterFor
 */
const PAINT_LAYER_AREA_LABELS: readonly TacticalGraphicName[] = [
    // The three PsyOps zones were the first graphic this list was written for and the
    // first one it missed: the case here passed `psyOpsMarkPaint(() => [])`, an empty
    // base, so the speaker and its amplifiers drew and the date-time group outside the
    // upper-left corner — which the registry's base draws — never appeared on this engine.
    // The airhead line joined for the same reason: its label is the literal "AIRHEAD LINE"
    // set under the shape, which only the paint layer knows how to draw. Left out, this
    // engine fell through to the legacy switch and drew a designation the graphic no longer
    // offers. Registering a paint takes two edits — the registry, and this list.
    TacticalGraphicName.AirheadLine,
    // Their H, dates and flank ENY follow the standards order, which only the paint layer reads.
    TacticalGraphicName.BaseCamp,
    TacticalGraphicName.GuerrillaBase,
    /*
     * The maritime areas. Their label blocks exist only in the paint layer, and each of the
     * three arrangements is one this engine's switch cannot express: `LA - T` joins with a
     * hyphen where `getFullLabel` joins with a space, `AOI` is a bare literal *under* the
     * shape with no designation at all, and 200300 stacks a fixed `N` over `W - W1`.
     * Falling through would have drawn `LA 1`, `AOI 1` and a bare date on this engine and
     * the plates' own text on the other. @see areaLabelPainterFor
     */
    TacticalGraphicName.LaunchAreaEllipse,
    TacticalGraphicName.DefendedAreaEllipse,
    TacticalGraphicName.DefendedAreaRectangle,
    TacticalGraphicName.ShipAreaOfInterestEllipse,
    TacticalGraphicName.ShipAreaOfInterestRectangle,
    TacticalGraphicName.NoAttackZone,
    /*
     * **240802, and the sixth time this list has been the missing half.** Its Example prints
     * `AM = 60 Metres`, `AM1 = 112 Metres`, `AN = 1200 mils` under the box, which only the
     * paint layer draws; without this line the block appeared on MapLibre, in the thumbnail
     * and in the catalog, while the app drew a bare designation. Every generated picture was
     * right and the running renderer was wrong, which is exactly the shape this trap has.
     * @see axisAmplifierPaint
     */
    TacticalGraphicName.TargetAreaRectangular,
    TacticalGraphicName.PsyOpsZoneIrregular,
    TacticalGraphicName.PsyOpsZoneRectangular,
    TacticalGraphicName.PsyOpsZoneCircular,
    TacticalGraphicName.JointTacticalActionArea,
    TacticalGraphicName.SubmarineActionArea,
    TacticalGraphicName.SubmarineGeneratedActionArea,
    TacticalGraphicName.AreaGeneric,
    // 310800's Template boxes an `N` on each flank beside `CSA T` and `W - W1`. Only the
    // paint layer draws those; without this line OpenLayers fell through to the legacy
    // switch and drew the name and dates with no hostile marks, while MapLibre drew all
    // three. Registering a paint takes two edits — the registry, and this list.
    TacticalGraphicName.CorpsSupportArea,
    TacticalGraphicName.HumanTerrain,
    TacticalGraphicName.EnemyPrisonerOfWarHoldingArea,
    // The Sector 1 / Sector 2 / field H stack. @see sectorModifierPaints
    TacticalGraphicName.LimitedAccessArea,
    TacticalGraphicName.RestrictedTerrain,
    TacticalGraphicName.SeverelyRestrictedTerrain,
];

export function getAreaLabelStylesFn(name: TacticalGraphicName): StyleFunction {
    const painted = PAINT_LAYER_AREA_LABELS.includes(name) ? getPaintFunction(name)?.label : undefined;
    if (painted) return asStyleFunction(painted, name);
    return (f, resolution) => getAreaLabelStylesFromLabels(name, readGraphicLabels(f))(f, resolution);
}

function getAreaLabelStylesFromLabels(name: TacticalGraphicName, _labels: GraphicLabels): StyleFunction {
    switch (name) {
        case TacticalGraphicName.HighDensityAirspaceControlZone:
        case TacticalGraphicName.RestrictedOperationsZone:
        case TacticalGraphicName.AirToAirRefuelingRestrictedOperationsZone:
        case TacticalGraphicName.UnmannedAircraftRestrictedOperationsZone:
        case TacticalGraphicName.WeaponEngagementZone:
        // **171400 was missing from this list**, so the fighter
        // engagement zone alone among the eleven fell through to `default:` and drew the
        // ordinary area block — `FEZ ALPHA` over a date range, with the altitudes its own
        // dialog collects rendered nowhere. MapLibre had it right the whole time, because
        // it reads `AIR_COORDINATING_ZONES` from the registry. @see airZoneParity.test.ts
        case TacticalGraphicName.FighterEngagementZone:
        case TacticalGraphicName.JointEngagementZone:
        case TacticalGraphicName.MissileEngagementZone:
        case TacticalGraphicName.LowAltitudeMissileEngagementZone:
        case TacticalGraphicName.HighAltitudeMissileEngagementZone:
        case TacticalGraphicName.ShortRangeAirDefenseEngagementZone:
            return airCoordinatingAreaStyleFunc(name);
        case TacticalGraphicName.WeaponsFreeZone:
            return airCoordinatingAreaStyleFunc(name);
        case TacticalGraphicName.AirSpaceCoordinationAreaRectangular:
        case TacticalGraphicName.AirSpaceCoordinationAreaIrregular:
        case TacticalGraphicName.AirSpaceCoordinationAreaCircular:
            return airspaceCoordinationAreaStyle(name);
        case TacticalGraphicName.AirfieldZone:
            return getAirfieldStyle(name);
        // **The second of the two edits.** Registering `aegisSingleTargetPaint` in
        // `symbology/registry.ts` gets MapLibre, the thumbnails and the catalog; without
        // this arm OpenLayers falls through to the ordinary area label and draws 240804 as
        // 240802 -- two symbols, one picture. @see paintParity.test.ts
        case TacticalGraphicName.TargetAreaSingleTargetAegis:
            return asStyleFunction(aegisSingleTargetPaint(), name);
        // The row of mines rides the label feature, like the loudspeaker below it.
        case TacticalGraphicName.MinefieldDynamicDepiction:
        case TacticalGraphicName.MinedArea:
        case TacticalGraphicName.MinedAreaFenced:
            return asStyleFunction(mineFillPaint(), name);
        // The loudspeaker rides the label feature; the outline belongs to the polygon.
        // The dose goes in the break and nowhere else, so there is no centre block under
        // it — the base painter draws nothing rather than repeating the text.
        case TacticalGraphicName.RadiationDoseRateContourLine:
            return asStyleFunction(contourLineLabelPaint(() => []), name);
        case TacticalGraphicName.ArtilleryManeuverArea:
        case TacticalGraphicName.ArtilleryReservedArea:
            return asStyleFunction(
                cardinalLabelPaint(
                    CARDINAL_LABEL_AREAS.find(([area]) => area === name)![1],
                    // No literal in the middle: it is already in the boundary, four times
                    // over. @see areaDefaultLabelPaint
                    areaDefaultLabelPaint(name, false),
                ),
                name,
            );
        case TacticalGraphicName.BiologicalContaminatedArea:
        case TacticalGraphicName.ChemicalContaminatedArea:
        case TacticalGraphicName.NuclearContaminatedArea:
        case TacticalGraphicName.RadiologicalContaminatedArea:
            return asStyleFunction(
                cbrnMarkPaint(
                    CBRN_AREAS.find(([cbrn]) => cbrn === name)![1],
                    areaDefaultLabelPaint(name),
                ),
                name,
            );
        // The three toxic-industrial-material subtypes: the same triangle with a T in the
        // bottom of it. @see CBRN_TOXIC_AREAS
        case TacticalGraphicName.BiologicalContaminatedAreaToxicIndustrialMaterial:
        case TacticalGraphicName.ChemicalContaminatedAreaToxicIndustrialMaterial:
        case TacticalGraphicName.RadiologicalContaminatedAreaToxicIndustrialMaterial:
            return asStyleFunction(
                cbrnMarkPaint(
                    CBRN_TOXIC_AREAS.find(([cbrn]) => cbrn === name)![1],
                    areaDefaultLabelPaint(name),
                    {toxic: true},
                ),
                name,
            );
        case TacticalGraphicName.NoFireAreaRectangular:
        case TacticalGraphicName.NoFireAreaCircular:
        case TacticalGraphicName.NoFireAreaIrregular:
            return asStyleFunction(areaLabelStackPaint(name), name);
        case TacticalGraphicName.PositionAreaArtilleryCircular:
        case TacticalGraphicName.PositionAreaArtilleryIrregular:
        case TacticalGraphicName.PositionAreaArtilleryRectangular:
            return asStyleFunction(positionAreaArtilleryLabelPaint(name), name);
        case TacticalGraphicName.ObstacleFreeArea:
        case TacticalGraphicName.ObstacleRestrictedArea:
            // "FREE" is a line of its own above the designation, not a `getLabel`
            // prefix — a prefix would set it beside the name, and the plate stacks it.
            return asStyleFunction(
                areaLabelStackPaint(name, {
                    before: name === TacticalGraphicName.ObstacleFreeArea ? ['FREE'] : [],
                }),
                name,
            );
        case TacticalGraphicName.FireSupportAreaIrregular:
            return asStyleFunction(areaLabelStackPaint(name), name);
        case TacticalGraphicName.FireSupportAreaRectangular:
        case TacticalGraphicName.FireSupportAreaCircular:
        case TacticalGraphicName.ArtilleryTargetIntelligenceZoneRectangular:
        case TacticalGraphicName.ArtilleryTargetIntelligenceZoneCircular:
        case TacticalGraphicName.CriticalFriendlyZoneRectangular:
        case TacticalGraphicName.CriticalFriendlyZoneCircular:
        // **Six more that were missing from this list**, found by the
        // routing comparison the fighter engagement zone prompted. @see areaLabelRouting.test.ts
        case TacticalGraphicName.TargetBuildUpAreaRectangular:
        case TacticalGraphicName.TargetBuildUpAreaCircular:
        case TacticalGraphicName.TargetValueAreaRectangular:
        case TacticalGraphicName.TargetValueAreaCircular:
        case TacticalGraphicName.ZoneOfResponsibilityRectangular:
        case TacticalGraphicName.ZoneOfResponsibilityCircular:
        case TacticalGraphicName.CensorZoneRectangular:
        case TacticalGraphicName.CensorZoneCircular:
        case TacticalGraphicName.CallForFireZoneRectangular:
        case TacticalGraphicName.CallForFireZoneCircular:
        case TacticalGraphicName.DeadSpaceAreaRectangular:
        case TacticalGraphicName.DeadSpaceAreaCircular:
        case TacticalGraphicName.BlueKillBoxRectangular:
        case TacticalGraphicName.BlueKillBoxCircular:
        case TacticalGraphicName.PurpleKillBoxRectangular:
        case TacticalGraphicName.PurpleKillBoxCircular:
            // Prefix over name, centered; the two DTGs on one line outside the shape's
            // upper-left corner. Which corner that is depends on the shape rather than on
            // the variant — a rectangle keeps the angle it was drawn on, so its bounding
            // box's top edge is the highest corner's height and not its top-left one's.
            // @see outsideCornerAnchor
            return asStyleFunction(zoneLabelPaint(name, false), name);
        case TacticalGraphicName.ArtilleryTargetIntelligenceZoneIrregular:
        case TacticalGraphicName.CriticalFriendlyZoneIrregular:
        // The irregular half of the same six.
        case TacticalGraphicName.TargetBuildUpAreaIrregular:
        case TacticalGraphicName.TargetValueAreaIrregular:
        case TacticalGraphicName.ZoneOfResponsibilityIrregular:
        case TacticalGraphicName.CensorZoneIrregular:
        case TacticalGraphicName.CallForFireZoneIrregular:
        case TacticalGraphicName.DeadSpaceAreaIrregular:
        case TacticalGraphicName.BlueKillBoxIrregular:
        case TacticalGraphicName.PurpleKillBoxIrregular:
            // Same layout; the anchor lands on the real upper-left *vertex* here, since a
            // bounding-box corner can sit far outside an irregular shape. @see outsideCornerAnchor
            return asStyleFunction(zoneLabelPaint(name, true), name);
        case TacticalGraphicName.GroupOrSeriesOfTargets:
            return asStyleFunction(groupOrSeriesOfTargetsLabelPaint(name), name);
        case TacticalGraphicName.SmokeObscurant:
            return asStyleFunction(smokeObscurantLabelPaint(), name);
        case TacticalGraphicName.FreeFireAreaCircular:
        case TacticalGraphicName.FreeFireAreaIrregular:
        case TacticalGraphicName.FreeFireAreaRectangular:
        case TacticalGraphicName.RestrictiveFireAreaCircular:
        case TacticalGraphicName.RestrictiveFireAreaIrregular:
        case TacticalGraphicName.RestrictiveFireAreaRectangular:
            return asStyleFunction(areaLabelStackPaint(name), name);
        // **Ported.** This branch is where ~60 area graphics land, and it used to
        // call `getAreaLabelFn`, an OpenLayers-only pair of `Text` styles. MapLibre had been
        // reading `areaDefaultLabelPaint` all along, so the two engines were drawing the same
        // label through two implementations — and only one of them could be given the cap
        // that keeps a designation inside its own outline. @see fitLabelScale
        default:
            return asStyleFunction(areaDefaultLabelPaint(name), name);
    }
}

/**
 * How much to scale the crossed-runway symbol so it is proportional to the area
 * it marks rather than a fixed number of meters — a USA-sized airfield used to
 * carry the same ~400 km cross as a runway-sized one, which read as a tiny "x".
 *
 * Two stages, because the bounding box is not the polygon:
 *
 *  1. Fit the bounding box — the largest uniform scale keeping the cross within
 *     `AIRFIELD_FIT_SHARE` of the **shorter** side, so the 5:3 shape is kept.
 *  2. Shrink until it is inside the *actual* outline. Areas may be concave, and
 *     a bounding-box fit will happily push an arm out through the notch of an
 *     L-shape. `AreaGraphicBase` stamps `polygonRing`, so the real edges are here.
 */

/** **Ported.** @see airfieldPaints.ts, `airfieldPaint`. */
export function getAirfieldStyle(name: TacticalGraphicName): StyleFunction {
    return asStyleFunction(airfieldPaint(areaDefaultLabelPaint(name)), name);
}

/**
 * Generates an array of OpenLayers Style objects to position and format
 * the complex text labels on a polygon feature.
 * * The function uses multiple ol/style/Text objects with calculated pixel
 * offsets to create the multi-line, multi-column layout shown in the diagram.
 * Text is omitted if the corresponding value is not provided in the data.
 *
 * @param identifier
 * @param {GraphicLabels} labels The parameterized label values (A, T, X, X1, W, W1).
 * @returns {StyleFunction} An array of OpenLayers Style objects for the labels.
 */
/** **Ported.** @see airPaints.ts, `airspaceCoordinationAreaLabelPaint`. */
export function airspaceCoordinationAreaStyle(name: TacticalGraphicName): StyleFunction {
    return asStyleFunction(airspaceCoordinationAreaLabelPaint(name), name);
}


/**
 * The designation a point-anchored mission task carries, at its own anchor.
 *
 * **Ported** — one function for the whole family, because the split between the
 * ratio-locked letters and the ordinary 16px ones is a property of the graphic and
 * now lives on `RATIO_LOCKED_MISSION_TASKS` in the core library. There used to be a
 * second style function here for the ratio-locked half and a holder branch choosing
 * between the two; the second renderer could not see either, so it drew the whole
 * family ratio-locked.
 *
 * `rotation` is for Envelopment's "E", which lies along its approach. @see
 * paintFunctions.ts, `missionTaskLabelPaint`.
 */
export function getMissionTaskStyleFn(name: TacticalGraphicName, rotation: number = 0): StyleFunction {
    return asStyleFunction(missionTaskLabelPaint(name, rotation), name);
}





/**
 * The arc-and-arrowhead mission tasks — Secure, Isolate, Retain, Occupy,
 * Control, Contain, Cordon and Search — with the gap for their one-letter label
 * **cut from the rendered glyph** rather than left as a fixed slice of the
 * circle.
 *
 * The generator is asked for no gap at all (`labelGapDegrees: 0`), so its two
 * arcs run right up to the label axis and this function takes back exactly what
 * the letter needs. A fixed angular gap could not do that: 30° of a 100 px
 * circle is a comfortable hole around a 22 px letter, and 30° of a 400 px circle
 * is a hole four times too big around the *same* letter, since the label scale
 * is capped. @see maxGraphicLabelScale
 *
 * **The gap is tangential, so it comes off the glyph's height as much as its
 * width.** The label is drawn horizontally wherever it sits on the circle: with
 * the label due east the letter's *height* is what runs along the arc, and with
 * it due north, its width. Projecting the glyph box onto the tangent covers both
 * and everything between — measuring the width alone left the east/west labels,
 * which is most of them, sitting in a hole far wider than the letter.
 *
 * Sub-lines `[0]` and `[1]` are the two arcs (`MissionTask.labelGapArcs`);
 * everything after them — arrowheads, teeth, radials — is drawn untouched.
 */
export function arcMissionTaskStyleFunc(name: TacticalGraphicName, ratioLocked: boolean): StyleFunction {
    return asStyleFunction(arcMissionTaskPaint(name, ratioLocked), name);
}

/**
 * Scale of a ratio-locked mission task's label. Exported because the graphic
 * style functions that open a gap for that label have to size the gap from the
 * same number the label is drawn at.
 *
 * The formula is `ratioLockedLabelScale` in `core/symbology.ts`; this reads the
 * two inputs off the feature.
 */
export function ratioLockedLabelScale(feature: FeatureLike, resolution: number): number {
    return ratioLockedLabelScaleOf(
        feature.get('graphicSize') as number | undefined,
        feature.get('drawingResolution') as number | undefined,
        resolution,
    );
}

/**
 * Re-exported from the map-agnostic half — see `symbology/missionTaskPaints.ts`.
 *
 * The controller seeds a graphic's stored size from `CROSSED_HALF_WIDTH_PX`, and the
 * scale is the one the label renders at, so both have to be the same number the
 * paint function uses.
 */
export {CROSSED_HALF_WIDTH_PX, crossedMissionTaskLabelScale};

/** **Ported.** @see missionTaskPaints.ts, `crossedMissionTaskLabelPaint`. */
export function crossedMissionTaskLabelStyleFn(name: TacticalGraphicName): StyleFunction {
    return asStyleFunction(crossedMissionTaskLabelPaint(name), name);
}

/**
 * Destroy / Interdict / Neutralize / Suppress — two straight lines crossing at
 * a one-letter label, per FM 1-02.2 table 6-1.
 *
 * Sub-line layout, written by `CrossedMissionTask.generateGraphics`:
 *   `[0]` first arm, `[1]` second arm, `[2…]` arrowheads.
 * The arms arrive whole, running right through the center; the gap for the
 * label is opened here, sized from the glyph that actually renders. Baking it
 * into the geometry would be a second place to keep in step with the label's
 * scale formula.
 *
 * The whole symbol is also **scaled about its center onto the screen**, so it
 * renders `CROSSED_HALF_WIDTH_PX × 2` wide at every zoom level — it neither
 * grows on zoom-in nor recedes on zoom-out. Nothing about the stored `size`
 * survives that: the scale factor divides it straight back out. It has to
 * happen here rather than in the geometry because it is a function of the live
 * `resolution`, which the generator never sees.
 *
 * Euclidean EPSG:3857 maths only — no turf, no GeometryService.
 */
/**
 * **Ported.** @see missionTaskPaints.ts, `defeatPaint`.
 *
 * Registering the paint in `symbology/registry.ts` is only half of it: MapLibre reads that
 * registry and OpenLayers reads this dispatch, so a paint wired in one place draws on one
 * engine and falls through to the default on the other. Defeat shipped that way for the
 * length of one review — its arrows came out as outlines here and filled on MapLibre and in
 * the picker thumbnail, which is generated through the registry.
 */
export function defeatStyleFunc(): StyleFunction {
    return asStyleFunction(defeatPaint(), TacticalGraphicName.Defeat);
}

/** **Ported.** @see maritimeAreaPaints.ts, `activeManeuverAreaPaint`. */
export function activeManeuverAreaStyleFunc(): StyleFunction {
    return asStyleFunction(activeManeuverAreaPaint(), TacticalGraphicName.ActiveManeuverArea);
}

/** **Ported.** @see maritimeAreaPaints.ts, `maritimeFilledAreaPaint`. */
export function maritimeFilledAreaStyleFunc(name: TacticalGraphicName, color: string, fill: string): StyleFunction {
    return asStyleFunction(maritimeFilledAreaPaint(color, fill), name);
}

/** **Ported.** @see maritimeAreaPaints.ts, `cuedAcquisitionDoctrinePaint`. */
export function cuedAcquisitionDoctrineStyleFunc(): StyleFunction {
    return asStyleFunction(cuedAcquisitionDoctrinePaint(), TacticalGraphicName.CuedAcquisitionDoctrine);
}

/** **Ported.** @see maritimeAreaPaints.ts, `radarSearchDoctrinePaint`. */
export function radarSearchDoctrineStyleFunc(): StyleFunction {
    return asStyleFunction(radarSearchDoctrinePaint(), TacticalGraphicName.RadarSearchDoctrine);
}

/** **Ported.** @see convoyPaints.ts, `convoyPaint`. */
export function convoyStyleFunc(name: TacticalGraphicName): StyleFunction {
    return asStyleFunction(convoyPaint(name), name);
}

/** **Ported.** @see searchAreaPaints.ts, `searchAreaPaint`; and the host's unit symbol on the vertex. */
export function searchAreaStyleFunc(): StyleFunction {
    return withUnitSymbol(asStyleFunction(searchAreaPaint(), TacticalGraphicName.SearchArea), searchAreaSymbol);
}

/** **Ported.** @see maritimeLinePaints.ts, `bearingLinePaint`. */
export function bearingLineStyleFunc(name: TacticalGraphicName): StyleFunction {
    return asStyleFunction(bearingLinePaint(name), name);
}

/** **Ported.** @see maritimeLinePaints.ts, `navigationalLinePaint`. */
export function navigationalLineStyleFunc(): StyleFunction {
    return asStyleFunction(navigationalLinePaint(), TacticalGraphicName.NavigationalLine);
}

/** **Ported.** @see maritimeLinePaints.ts, `rhumbLinePaint`. */
export function rhumbLineStyleFunc(): StyleFunction {
    return asStyleFunction(rhumbLinePaint(), TacticalGraphicName.NavigationalRhumbLine);
}

/** **Ported.** @see missionTaskPaints.ts, `crossedMissionTaskPaint`. */
export function crossedMissionTaskStyleFunc(name: TacticalGraphicName): StyleFunction {
    return asStyleFunction(crossedMissionTaskPaint(name), name);
}

/**
 * Turn — the bowed curve and its filled arrowhead. The geometry is a
 * GeometryCollection (`[MultiLineString, Polygon]`), so one fill + stroke pair
 * covers both: OpenLayers strokes the sub-lines and fills the arrowhead.
 * The "T" comes off the separate label feature.
 */
/** **Ported.** @see routedTaskPaints.ts, `turnPaint`. */
export function turnStyleFunc(name: TacticalGraphicName): StyleFunction {
    return asStyleFunction(turnPaint(getLabel(name)), name);
}

/** **Ported.** @see boundaryPaints.ts, `rangeFanLabelPaint`. */
export function getRangeFanLabelStyleFn(name: TacticalGraphicName): StyleFunction {
    return asStyleFunction(rangeFanLabelPaint(name), name);
}

/** **Ported.** @see securityPaints.ts, `securityOperationLabelPaint`. */
export function getSecurityOperationLabelStyle(textLabel: string, rotation: number = 0, position: 'left' | 'right' = 'left'): StyleFunction {
    return asStyleFunction(securityOperationLabelPaint(textLabel, rotation, position));
}

export const createFeatureWithDashedLines = () => {
    let feature = new Feature();

    const style = new Style({
        stroke: new Stroke({
            color: getDefaultLineColor(),
            width: LINE_WIDTH(),
            lineDash: [4, 4],
        }),
    });

    feature.setStyle(style);
    return feature;
};


// Complete style function for OpenLayers
/** **Ported.** @see echelonPaints.ts, `strongPointPaint` — the strong point. */
function railroadStyleFunction(feature: FeatureLike, resolution: number) {
    return asStyleFunction(strongPointPaint())(feature, resolution);
}

/** **Ported.** @see echelonPaints.ts, `battlePositionPaint`. */
export function battlePositionStyleFunction(labels: GraphicLabels, feature: FeatureLike, resolution: number): Style[] {
    return asStyleFunction(battlePositionPaint())(feature, resolution) as Style[];
}

/**
 * The affiliation color table, the doctrinal lookup and `withOpacity` now live in the
 * map-agnostic half (`core/symbology.ts`) and are re-exported from the import block at
 * the top of this file. Nothing about "hostile line work is red" is an OpenLayers fact,
 * and a second renderer that cannot reach the table has to restate it.
 */

export function createDiagonalHatchPattern(
    hostility: TacticalGraphicHostility,
    size: number = 8,
    lineWidth: number = 1,
): CanvasPattern {

    let hostilityColor = getColorByHostility(hostility);
    let color = withOpacity(hostilityColor, .25);

    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;

    const ctx = canvas.getContext('2d')!;
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;

    ctx.beginPath();
    ctx.moveTo(0, size);
    ctx.lineTo(size, 0);
    ctx.stroke();

    return ctx.createPattern(canvas, 'repeat')!;
}



// FreeFireAreaCircular: present = solid stroke with no fill; planned = dashed
// stroke with diagonal hatch fill. Mirrors the polygon FFA rendering so all
// three FFA variants read the same when their status is set.
/** **Ported.** @see areaPaints.ts, `freeFireAreaCircularPaint`. */
export function freeFireAreaCircularStyleFunc(): StyleFunction {
    return asStyleFunction(freeFireAreaCircularPaint());
}



/**
 * ## The ported area styles, as OpenLayers style functions
 *
 * Each is `asStyleFunction(...)` over a paint function in `areaPaints.ts`, so one
 * implementation draws in both renderers.
 *
 * **The exported names are kept deliberately.** `openlayerStyles.test.ts` asserts
 * on three of them — the obstacle teeth's winding correction, the shape-relative
 * decoration cap, the fortified merlons — and `MissionTaskGraphicBase` calls a
 * fourth for the circular no-fire areas. Deleting the exports would have deleted
 * the coverage that proves the port did not change what these draw, which is the
 * opposite of what the port is for.
 */

/** Belt / group / zone (outward), free (inward), restricted (inward + hatched). */
export function obstacleAreaStyles(feature: FeatureLike, resolution: number, opts: {outward: boolean; hatched?: boolean}): Style[] {
    return asStyleFunction(obstacleAreaPaint(opts))(feature, resolution);
}

export function obstacleRestrictedZoneStyle(feature: FeatureLike, resolution: number): Style[] {
    return obstacleAreaStyles(feature, resolution, {outward: false, hatched: true});
}

export function fortifiedAreaStyle(feature: FeatureLike, resolution: number): Style[] {
    return asStyleFunction(fortifiedAreaPaint())(feature, resolution);
}

/** The limited-access family, including the circular no-fire area a mission-task holder draws. */
export function limitedAccessAreaStyleFunc(feature: FeatureLike, resolution: number): Style[] {
    return asStyleFunction(limitedAccessAreaPaint())(feature, resolution);
}

export function getStyle(name: TacticalGraphicName, feature: FeatureLike, resolution: number) {
    return getStyleFromLabels(name, readGraphicLabels(feature), feature, resolution);
}

function getStyleFromLabels(name: TacticalGraphicName, labels: GraphicLabels, feature: FeatureLike, resolution: number) {
    // Cover, guard and screen. They were placed rather than drawn and had
    // no entry here at all, so a host calling `getStyle` for one got nothing back and had
    // to reach past this function. They are ordinary drawn graphics now, and this is where
    // a caller looks. @see securityOperationStyleFunc
    if (SECURITY_OPERATION_STYLES.has(name)) return securityOperationStyleFunc(name)(feature, resolution);
    if (name === TacticalGraphicName.StrongPoint) return railroadStyleFunction(feature, resolution);
    if (name === TacticalGraphicName.BattlePosition) return battlePositionStyleFunction(labels, feature, resolution);
    // APP-06 151202 — the same outline and echelon, broken whatever the status says.
    if (name === TacticalGraphicName.BattlePositionPreparedButNotOccupied) {
        return asStyleFunction(battlePositionPaint({alwaysDashed: true}), name)(feature, resolution);
    }
    if (name === TacticalGraphicName.UnexplodedExplosiveOrdnanceArea) return unexplodedExplosiveOrdenanceStyle(feature, resolution);
    // ── Ported to the paint layer ────────────────────────────────────────────
    // Every branch below is `asStyleFunction(...)` over a paint function, so the
    // same implementation draws in OpenLayers and MapLibre. @see areaPaints.ts
    if (name === TacticalGraphicName.ObstacleRestrictedArea) {
        return asStyleFunction(obstacleAreaPaint({outward: false, hatched: true}), name)(feature, resolution);
    }
    if (name === TacticalGraphicName.ObstacleFreeArea) {
        return asStyleFunction(obstacleAreaPaint({outward: false}), name)(feature, resolution);
    }
    if (name === TacticalGraphicName.FortifiedArea) {
        return asStyleFunction(fortifiedAreaPaint(), name)(feature, resolution);
    }
    // APP-06 242600 note 1: broken line in *all* status depictions, so the dash belongs
    // to the symbol rather than to `plannedDash`. Note 2: it can be switched off.
    if (name === TacticalGraphicName.ZoneOfFire) {
        return asStyleFunction(zoneOfFirePaint(), name)(feature, resolution);
    }
    // The yellow hatch; the triangle and its letter ride the label feature below. The
    // toxic-industrial-material subtypes hatch identically — the T is on the label.
    if (CBRN_AREAS.some(([cbrn]) => cbrn === name) || CBRN_TOXIC_AREAS.some(([cbrn]) => cbrn === name)) {
        return asStyleFunction(cbrnContaminatedAreaPaint(), name)(feature, resolution);
    }
    if (name === TacticalGraphicName.MinefieldDynamicDepiction) {
        return asStyleFunction(minefieldAreaPaint(), name)(feature, resolution);
    }
    if (name === TacticalGraphicName.MinedArea) {
        return asStyleFunction(minedAreaPaint(), name)(feature, resolution);
    }
    if (name === TacticalGraphicName.MinedAreaFenced) {
        return asStyleFunction(minedAreaFencedPaint(), name)(feature, resolution);
    }
    /*
     * The three maritime areas whose plate names a colour. **The second of the two edits:**
     * registered in `symbology/registry.ts` they draw on MapLibre, in the thumbnails and in
     * the catalog, and fall through to the plain affiliation outline here -- so 200500
     * would be an ordinary black circle on this engine and amber on the other, which is a
     * parity defect that looks like a rendering bug. @see paintParity.test.ts
     */
    if (name === TacticalGraphicName.ActiveManeuverArea) {
        return asStyleFunction(activeManeuverAreaPaint(), name)(feature, resolution);
    }
    /*
     * 200101 in orange, 200201 and 200202 in grey -- the "may be depicted as" colours, drawn.
     * **The second of the two edits, caught by `paintParity` for the sixth
     * time:** registered in `symbology/registry.ts` they fill on MapLibre, in the thumbnails
     * and in the catalog, and fall through to the plain affiliation outline here. The guard
     * names the graphic and which side is wrong, which is why this took one run to find.
     */
    if (name === TacticalGraphicName.LaunchAreaEllipse) {
        return asStyleFunction(maritimeFilledAreaPaint(LAUNCH_AREA_COLOR, LAUNCH_AREA_FILL), name)(feature, resolution);
    }
    if (name === TacticalGraphicName.DefendedAreaEllipse || name === TacticalGraphicName.DefendedAreaRectangle) {
        return asStyleFunction(maritimeFilledAreaPaint(DEFENDED_AREA_COLOR, DEFENDED_AREA_FILL), name)(feature, resolution);
    }
    if (name === TacticalGraphicName.CuedAcquisitionDoctrine) {
        return asStyleFunction(cuedAcquisitionDoctrinePaint(), name)(feature, resolution);
    }
    if (PSYOPS_ZONES.includes(name)) {
        return asStyleFunction(psyOpsZonePaint(), name)(feature, resolution);
    }
    // One break at the top, holding the dose the operator typed.
    if (name === TacticalGraphicName.RadiationDoseRateContourLine) {
        return asStyleFunction(contourLineBoundaryPaint(), name)(feature, resolution);
    }
    // The outline broken at four cardinal points; the abbreviation fills each break.
    const cardinal = CARDINAL_LABEL_AREAS.find(([area]) => area === name);
    if (cardinal) {
        return asStyleFunction(cardinalBoundaryPaint(cardinal[1]), name)(feature, resolution);
    }
    // The pair APP-06 tells apart by hatch texture alone. @see hatchTileSegments
    if (name === TacticalGraphicName.RestrictedTerrain) {
        return asStyleFunction(restrictedTerrainPaint(), name)(feature, resolution);
    }
    if (name === TacticalGraphicName.SeverelyRestrictedTerrain) {
        return asStyleFunction(restrictedTerrainPaint({dense: true}), name)(feature, resolution);
    }
    if (
        name === TacticalGraphicName.ObstacleBelt ||
        name === TacticalGraphicName.ObstacleGroup ||
        name === TacticalGraphicName.ObstacleZone
    ) {
        return asStyleFunction(obstacleAreaPaint({outward: true}), name)(feature, resolution);
    }
    if (
        name === TacticalGraphicName.LimitedAccessArea ||
        name === TacticalGraphicName.NoFireAreaCircular ||
        name === TacticalGraphicName.NoFireAreaIrregular ||
        name === TacticalGraphicName.NoFireAreaRectangular ||
        name === TacticalGraphicName.WeaponsFreeZone
    ) {
        return asStyleFunction(limitedAccessAreaPaint(), name)(feature, resolution);
    }
    if (name === TacticalGraphicName.GroupOrSeriesOfTargets) {
        return asStyleFunction(groupOrSeriesOfTargetsPaint(), name)(feature, resolution);
    }
    if (name === TacticalGraphicName.Encirclement) {
        return asStyleFunction(encirclementPaint(), name)(feature, resolution);
    }
    // Broken at the bottom for field B under the standard that boxes it. @see baseOutlinePaint
    if (name === TacticalGraphicName.BaseCamp || name === TacticalGraphicName.GuerrillaBase) {
        return asStyleFunction(getPaintFunction(name)!.graphic, name)(feature, resolution);
    }
    // Everything else: the plain outline, dashed when planned. **Ported** — 60 of
    // the 75 area graphics reach this branch. @see paintFunctions.ts, `areaOutlinePaint`.
    return asStyleFunction(areaOutlinePaint(name), name)(feature, resolution);
}

/** **Ported.** @see echelonPaints.ts, `unexplodedOrdnanceAreaPaint`. */
function unexplodedExplosiveOrdenanceStyle(feature: FeatureLike, resolution: number) {
    return asStyleFunction(unexplodedOrdnanceAreaPaint())(feature, resolution);
}



/**
 * Renders all text labels for an airspace coordination area as a single
 * multiline Text style anchored at the polygon's interior point.
 *
 * Using one Text object (with \n separators) lets OL manage line spacing
 * automatically, so the block scales correctly at every zoom level.
 * Fixed per-line offsetY values were removed because they only worked at
 * one scale; the blank separator between the name block and the alt/time
 * block is achieved with an empty string line.
 */
export function createAirCoordinatingAreaLabelStyle(
    feature: FeatureLike,
    identifier: string,
    labels: GraphicLabels,
    resolution: number,
    hasHatchPattern: boolean
): Style[] {
    const anchorPoint = feature.getGeometry() as Point;
    const scale = featureLabelScale(feature, resolution);

    // ── Name / identifier block ───────────────────────────────────────────────
    const nameLines: string[] = [];
    if (identifier?.trim()) nameLines.push(identifier.trim());
    if (labels.designation?.trim()) nameLines.push(labels.designation.trim());

    // ── Alt / time block — pad label to 11 chars for rough column alignment ───
    const altLines: string[] = [];
    if (labels.minAltitude) altLines.push(`${'MIN ALT:'.padEnd(11)}${formatAltitude(labels.minAltitude, labels.altitudeDatum)}`);
    if (labels.maxAltitude) altLines.push(`${'MAX ALT:'.padEnd(11)}${formatAltitude(labels.maxAltitude, labels.altitudeDatum)}`);
    if (labels.startDate)   altLines.push(`${'TIME FROM:'.padEnd(11)}${labels.startDate}`);
    if (labels.endDate)     altLines.push(`${'TIME TO:'.padEnd(11)}${labels.endDate}`);

    // Blank separator line between the two blocks (per MIL-STD-2525E layout)
    const allLines = (nameLines.length > 0 && altLines.length > 0)
        ? [...nameLines, '', ...altLines]
        : [...nameLines, ...altLines];

    if (allLines.length === 0) return [];

    // Measure the widest line so we can shift the left-aligned block to center it.
    // offsetX moves the anchor to the left edge of the block; the block then
    // extends rightward by maxLineWidth*scale, keeping it centered overall.
    const maxLineWidth = Math.max(...allLines.map(l => (l ? getTextWidth(l, fontStyle, 1) : 0)));
    const offsetX = -(maxLineWidth * scale) / 2;

    return [new Style({
        geometry: anchorPoint,
        text: new Text({
            text: allLines.join('\n'),
            font: fontStyle,
            fill: new Fill({color: labelFillFor(feature)}),
            stroke: getHaloStroke(),
            padding: hasHatchPattern ? [4, 8, 4, 8] : undefined,
            textAlign: 'left',
            textBaseline: 'middle',
            offsetX,
            scale,
        }),
    })];
}

// Full style function that can be assigned to a layer or feature
/** **Ported.** @see airPaints.ts, `airCoordinatingAreaLabelPaint`. */
export function airCoordinatingAreaStyleFunc(name: TacticalGraphicName): StyleFunction {
    return asStyleFunction(airCoordinatingAreaLabelPaint(name), name);
}

