import React, {useEffect, useRef, useState} from 'react';
import 'maplibre-gl/dist/maplibre-gl.css';
import '../../styles/map.css';
import '../../styles/maplibre.css';

// Named imports, not a default: maplibre-gl v6 dropped the default export that
// v4/v5 shipped. `import maplibregl from 'maplibre-gl'` typechecks under
// `allowSyntheticDefaultImports` and then fails at bundle time with
// "export 'default' was not found" — a mismatch tsc cannot see.
import {AttributionControl, Map as MapLibreMap, ScaleControl, setWorkerUrl} from 'maplibre-gl';
import type {TacticalGraphicsConfigOptions} from '@zaes/tactical-graphics';

import {BASEMAP_LAYER_ID, basemapPaint, createBasemapStyle} from './basemapStyle';
import {enterTiltView, exitTiltView, repaintTiltView} from './tiltView';
import {resolutionOf, zoomForResolution, toLonLat} from './projection';
import {CanvasOverlayRenderer} from './canvas/CanvasOverlayRenderer';
import {NativeLayerRenderer} from './native/NativeLayerRenderer';
import {SPIKE_SAMPLES} from '../spikeSamples';
import {drawSpikeSamples} from './spikeDriver';
import {buildSampleGraphics} from './sampleGallery';
import type {MapLibreTacticalGraphic} from './maplibreAdapter';
import {readViewport, writeViewport} from '../mapViewport';
import type {MapEngineHandle, ViewCamera} from '../mapEngine';
import {createMapLibreOverlay} from '../overlay/mapLibreOverlay';
import {FULL_CAPABILITIES} from '../mapEngine';
import TacticalGraphicsDialog from '../tactical-graphics-dialog';
import type {FeaturePropertiesSource} from '../featurePropertiesSource';
import {createMapLibrePropertiesSource} from './featurePropertiesSource';
import {createTacticalGraphics} from './createTacticalGraphics';
import {rememberAmplifierVisibility} from '../amplifierVisibility';
import type {EditMode, TacticalGraphicsEngine} from '@zaes/tactical-graphics';

/**
 * The MapLibre half of the demo's engine picker.
 *
 * Deliberately the same shape as `openlayers/OpenLayers.tsx` — same props, same
 * dev-only window hook, same lifecycle — so `MapRendering` can swap one for the
 * other and the comparison is between renderers rather than between two
 * differently-built demo pages.
 *
 * **Not published.** Like its OpenLayers twin this is demo code; what ships from
 * `@zaes/tactical-graphics/maplibre` is the renderer underneath it.
 */

interface Props {
    darkMode: boolean;
    /** Tilted over terrain rather than flat and north-up. @see tiltView.ts */
    tilted: boolean;
    /** The user's config overrides. Used as an invalidation trigger, not read directly. */
    graphicsSettings: TacticalGraphicsConfigOptions;
    /** Hands the controls panel something to drive. @see mapEngine.ts */
    onReady(handle: MapEngineHandle | null): void;
    /**
     * Reports a mode the *engine* chose, so the panel's buttons stay honest.
     *
     * The panel sets the mode on the way down and holds it as state; this is the way
     * back, for the changes the user did not ask for — a draw ending returns to view.
     * OpenLayers has always had it; MapLibre was never given it, so the panel's state
     * never moved and no edit button ever appeared selected.
     */
    onInteractionModeChange(mode: EditMode): void;
}

/**
 * What this renderer can do today.
 *
 * Draw and edit are on: MapLibre ships no `Draw` / `Modify` equivalent, so both
 * are built here out of pointer events, editing the graphic's *description* rather
 * than its drawn output. @see interaction/MapLibreInteractions.ts
 */
const MAPLIBRE_CAPABILITIES = {...FULL_CAPABILITIES};


/**
 * Where both engines open, so a capture of one lines up with a capture of the
 * other. The OpenLayers view uses `center: [0, 0]`, `zoom: 4` in EPSG:3857 —
 * which is MapLibre zoom 3, since MapLibre's world is 512 px at zoom 0 and
 * OpenLayers' is 256. @see resolutionOf
 */
/**
 * How far the sample sweep keeps its content from the map's edges, in pixels — and how
 * far from the *left* edge, where the controls panel floats over the map. The same two
 * numbers the OpenLayers view uses, so both engines frame the sweep alike.
 */
const SAMPLE_VIEW_PADDING_PX = 14;
const SAMPLE_CONTROL_PANEL_PX = 326;

const START_CENTER: [number, number] = [0, 0];
const START_ZOOM = 3;

/**
 * Which of the two spike paths draws the graphics.
 *
 * - `canvas` — path A, a 2D overlay synced to the camera. Style functions port
 *   1:1; MapLibre draws only the basemap.
 * - `native` — path B, geometry realized into GeoJSON sources and drawn by
 *   MapLibre's own layers. Real MapLibre rendering, at the cost of re-realizing
 *   geometry on every zoom change.
 *
 * A runtime switch rather than a build flag so one capture run can compare the
 * two against each other and against OpenLayers. `?mlb=native` selects path B.
 */
export type SpikeRenderMode = 'canvas' | 'native';

/**
 * Point MapLibre at the worker bundle the app serves.
 *
 * **Required, and its absence is silent.** maplibre-gl v6 finds its own worker by
 * reading `import.meta.url`, which is not an `http(s):` URL once a bundler has
 * rewritten it (CRA's did, before the move to Vite) — so MapLibre falls back to the empty string and `new Worker('')` spawns a
 * worker pointing at the document. It starts, never errors, and answers nothing.
 * The map looks fine (raster tiles decode on the main thread) while every GeoJSON
 * source sits at `isSourceLoaded() === false` forever and every vector layer
 * renders empty.
 *
 * Module scope, not an effect: it is global state, idempotent, and has to be set
 * before the first `Map` is constructed.
 *
 * @see scripts/copy-maplibre-worker.js — which puts the file in `public/`
 */
// `import.meta.env.BASE_URL` is Vite's equivalent of CRA's `PUBLIC_URL`, and already
// carries a trailing slash. Demo-only file: the published MapLibre entry point is
// built from .ts sources and never sees this one, so a Vite-ism is safe here.
setWorkerUrl(`${import.meta.env.BASE_URL}maplibre-gl-worker.mjs`);

/**
 * Native layers, unless `?mlb=canvas` asks for the overlay.
 *
 * The default used to be the other way round, from the spike that compared the
 * two. It never got flipped after native layers were chosen, so every user was
 * getting the overlay — which redraws every graphic on **every frame**. With the
 * sample gallery up that made the whole page unusable: a twelve-step zoom cost
 * 6.1 s against 1.1 s on native, and it recovered the moment the graphics were
 * cleared, which is exactly what a per-frame redraw looks like.
 *
 * The overlay is kept reachable because it is still the honest comparison for
 * anything the native path cannot express.
 */
const INITIAL_MODE: SpikeRenderMode =
    new URLSearchParams(window.location.search).get('mlb') === 'canvas' ? 'canvas' : 'native';

/**
 * Writes a FeatureCollection to a `.geojson` file.
 *
 * A downloaded file rather than localStorage, matching the OpenLayers view: the
 * question this answers is "what actually persisted?", and that is only answerable
 * if you can open the thing and read it.
 */
function exportGraphics(snapshot: {type: string; features: unknown[]}): void {
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], {type: 'application/geo+json'});
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'tactical-graphics.geojson';
    anchor.click();
    URL.revokeObjectURL(url);
}

const MapLibreMapComponent: React.FC<Props> = ({darkMode, tilted, graphicsSettings, onReady, onInteractionModeChange}) => {
    const [loaded, setLoaded] = useState(false);
    const containerRef = useRef<HTMLDivElement | null>(null);
    const mapRef = useRef<MapLibreMap | null>(null);
    const [, setReady] = useState(false);
    /**
     * The properties dialog's map half, once there is a map and a renderer to build
     * it from. State rather than a ref because the dialog is rendered from it, and a
     * ref would not re-render when it appears.
     */
    const [propertiesSource, setPropertiesSource] = useState<FeaturePropertiesSource | null>(null);

    useEffect(() => {
        if (!containerRef.current) return;

        // Open where the other engine — or the last visit — left off. Given to the
        // constructor rather than jumped to after `load`, so the default view is never
        // painted first. A zoom number is not portable between the two engines — 512 px
        // tiles here against 256 there — so what is stored is meters per pixel.
        const storedView = readViewport();
        const map = new MapLibreMap({
            container: containerRef.current,
            style: createBasemapStyle(darkMode),
            center: storedView ? [storedView.lon, storedView.lat] : START_CENTER,
            zoom: storedView ? zoomForResolution(storedView.resolution) : START_ZOOM,
            // Flat and north-up until the 3D toggle frees the camera: every screen-pixel
            // decoration is sized against a single meters-per-pixel, and OpenLayers' 2D
            // renderer has no other mode, so the flat view is the one the two engines
            // are compared in. `pitchWithRotate` is on so that, once `dragRotate` is
            // enabled, one right-drag both turns and tilts. @see tiltView.ts
            pitchWithRotate: true,
            dragRotate: false,
            touchZoomRotate: false,
            touchPitch: false,
            // Added explicitly below instead, so the compact form is unambiguous.
            attributionControl: false,
            // Never a backing store smaller than the element it fills — the same clamp
            // the OpenLayers view makes, for the same hazard. At 90% browser zoom
            // MapLibre sizes this canvas 1919x865 inside a 2133x962 box and lets the
            // browser stretch it, which is the configuration whose OpenLayers twin
            // Chrome's compositor silently declined to draw. This engine puts a WebGL
            // surface through a different compositing path, so the fault is not
            // demonstrated here — the clamp is cheap, and matching the two engines
            // beats leaving one in the shape that failed. @see openlayerStyles.createMap
            pixelRatio: Math.max(1, window.devicePixelRatio || 1),
        });

        // Required by the OSM Tile Usage Policy — the tiles are donated and the
        // credit is the price. Don't remove it while trimming controls.
        map.addControl(new AttributionControl({compact: true}), 'bottom-right');
        map.addControl(new ScaleControl({unit: 'metric'}), 'bottom-left');
        map.keyboard.disableRotation();

        mapRef.current = map;

        const rememberView = () => {
            const center = map.getCenter();
            writeViewport({lon: center.lng, lat: center.lat, resolution: resolutionOf(map)});
        };
        map.on('moveend', rememberView);

        // The same first-frame guard the OpenLayers view carries, for the same reason —
        // a map that sized itself against an unmeasured container, or booted while the
        // document was hidden, otherwise stays blank until an interaction. MapLibre's
        // `resize` re-reads the container; `triggerRepaint` asks for the frame.
        // @see openlayers/OpenLayers.tsx
        const revive = () => {
            if (document.visibilityState !== 'visible') return;
            map.resize();
            map.triggerRepaint();
        };
        const firstFrame = requestAnimationFrame(revive);
        document.addEventListener('visibilitychange', revive);
        window.addEventListener('pageshow', revive);

        // Both spike paths are built, and which one draws is a runtime switch, so a
        // single capture run can compare them against each other and against
        // OpenLayers without rebuilding. `renderer` is whichever is live.
        // Set by the cleanup below, and read by anything asynchronous that might
        // outlive this effect — `map.on('load')` above all.
        let disposed = false;
        let engine: TacticalGraphicsEngine | undefined;
        let canvas: CanvasOverlayRenderer | null = null;
        let native: NativeLayerRenderer | null = null;
        let mode: SpikeRenderMode = INITIAL_MODE;

        const renderer = () => (mode === 'native' ? native : canvas);

        const load = (snapshot = SPIKE_SAMPLES) => {
            const target = renderer();
            if (!target) return {drawn: 0, skipped: ['no renderer']};
            target.clear();
            // The spike's three graphics, from the shared fixture. Both engines are
            // handed the same GeoJSON, so any difference between the two pictures is a
            // renderer difference and there is no third input to blame.
            return drawSpikeSamples(snapshot, g => target.add(g), resolutionOf(map));
        };

        map.on('load', () => {
            canvas = new CanvasOverlayRenderer(map);
            native = new NativeLayerRenderer(map);
            // Only one draws at a time; the idle one simply holds no graphics.
            //
            // **Nothing is drawn here.** This used to `load()` the spike fixture, which
            // both put seven graphics on a map the user had not asked for and wiped
            // whatever the engine switch was handing over — `load` clears first. The
            // fixture is still reachable from the dev hook for comparison runs.
            setReady(true);
            if (!disposed) setLoaded(true);
            // The dialog only works against the native path: it hit-tests through
            // `queryRenderedFeatures`, and the canvas overlay puts nothing in the style
            // for that to find. The overlay is a comparison tool, not a working view.
            //
            // `disposed` guards the case React's StrictMode creates in development: the
            // effect runs, is torn down, and runs again, so this `load` can fire for a
            // map that has already been removed. Publishing that map's source left the
            // dialog subscribed to a dead map while every click went to the live one —
            // the handler ran on nothing and the dialog simply never opened.
            if (native && !disposed) {
                // Suppressed in edit mode, matching OpenLayers: a click there picks the
                // graphic to work on rather than asking for its amplifiers.
                setPropertiesSource(
                    createMapLibrePropertiesSource(map, native, () => engine?.getInteractionMode() === 'edit'),
                );
                // **Through the library's façade**, adopting the renderer rather than
                // replacing it: the demo still reaches past it for the sample sweep and
                // the file IO, which are the app's own concerns.
                // Wrapped so every restore re-applies the "name only" choices this app
                // remembers: the engine keeps them in memory only, and a restore draws
                // every graphic in full. @see rememberAmplifierVisibility
                engine = rememberAmplifierVisibility(createTacticalGraphics(map, {
                    renderer: native,
                    // A finished or abandoned draw puts the panel back into view, which
                    // is what the OpenLayers engine does through the same channel.
                    onModeChange: mode => onInteractionModeChange(mode),
                }));
            }

            // **After `engine` exists, not before.** Every verb on the handle delegates
            // to `engine?.…`, so announcing readiness first published a handle whose
            // methods were all no-ops. `MapRendering` restores the outgoing engine's
            // graphics the moment it hears `onReady`, and that restore went nowhere:
            // switching to this engine silently dropped every graphic and left the
            // fixture the mount used to draw. Optional chaining is why it was quiet.
            onReady(handle);
        });

        const camera: ViewCamera = {
            tilt: degrees => map.easeTo({pitch: Math.min(80, Math.max(0, map.getPitch() + degrees)), duration: 300}),
            turn: degrees => map.easeTo({bearing: map.getBearing() + degrees, duration: 300}),
            resetNorth: () => map.easeTo({bearing: 0, duration: 500}),
            bearing: () => map.getBearing(),
        };

        const overlay = createMapLibreOverlay(map);
        /*
         * **Zoom to graphics just put on the map**: the sample sheet, or an import.
         *
         * Either lands wherever its coordinates say, which has nothing to do with where the
         * user was looking — so without this the sweep drew 273 graphics correctly and off
         * screen. The left padding clears the controls panel, which floats over the map.
         *
         * Bounds come from each graphic's own projected extent — the same `boundsOf` result
         * the selection box is measured from — so the engines frame the same content the
         * same way.
         */
        const frame = (graphics: readonly MapLibreTacticalGraphic[]) => {
            let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
            for (const graphic of graphics) {
                const b = graphic.graphic.bounds;
                if (!b) continue;
                minX = Math.min(minX, b.minX); minY = Math.min(minY, b.minY);
                maxX = Math.max(maxX, b.maxX); maxY = Math.max(maxY, b.maxY);
            }
            if (!isFinite(minX) || maxX < minX) return;
            map.fitBounds([toLonLat([minX, minY]), toLonLat([maxX, maxY])], {
                padding: {
                    top: SAMPLE_VIEW_PADDING_PX,
                    right: SAMPLE_VIEW_PADDING_PX,
                    bottom: SAMPLE_VIEW_PADDING_PX,
                    left: SAMPLE_CONTROL_PANEL_PX,
                },
                duration: 0,
            });
        };

        const handle: MapEngineHandle = {
            camera,
            showOverlay: collection => overlay.show(collection),
            /*
             * **Every verb delegates; nothing is spread.**
             *
             * This used to open with `...(engine as TacticalGraphicsEngine)`, which
             * contributed nothing at all: `engine` is assigned inside the map's `load`
             * callback, and this literal is built before that fires, so the spread was
             * always spreading `undefined`. The cast is what kept it quiet. Only the
             * verbs written out below ever existed on the handle, and a verb added to
             * the façade appeared to be inherited here while in fact being absent —
             * which is exactly what happened to the selection methods.
             *
             * Delegating each one through `engine?.` is what the rest of this object
             * already did, and it works whenever the handle is called rather than
             * whenever it was built.
             */
            capabilities: MAPLIBRE_CAPABILITIES,
            startDrawing: (name, preset) => engine?.startDrawing(name, preset),
            cancelDrawing: () => engine?.cancelDrawing(),
            setInteractionMode: mode => engine?.setInteractionMode(mode),
            getInteractionMode: () => engine?.getInteractionMode() ?? 'view',
            getSelection: () => engine?.getSelection() ?? null,
            select: id => engine?.select(id),
            selectionGestures: () => engine?.selectionGestures() ?? null,
            selectionBox: () => engine?.selectionBox(),
            beginGesture: (kind, event) => engine?.beginGesture(kind, event) ?? false,
            destroy: () => engine?.destroy(),
            reset: () => engine?.clearAll(),
            clearAll: () => engine?.clearAll(),
            drawSamples: (hostility, names) => {
                const target = renderer();
                if (!target) return;
                target.clear();
                const {graphics} = buildSampleGraphics(hostility, resolutionOf(map), names);
                graphics.forEach(g => target.add(g));
                frame(graphics);
            },
            refreshStyles: () => engine?.refreshStyles(),
            snapshot: () => engine?.snapshot() ?? {type: 'FeatureCollection', features: []},
            restore: snapshot => engine?.restore(snapshot),
            setAmplifiersHidden: (id, hidden) => engine?.setAmplifiersHidden?.(id, hidden),
            amplifiersHidden: id => engine?.amplifiersHidden?.(id) ?? false,
            exportGeoJson: () => exportGraphics(renderer()?.snapshot() ?? {type: 'FeatureCollection', features: []}),
            importGeoJson: async file => {
                engine?.restore(JSON.parse(await file.text()));
                // Framed on what was imported, which is rarely where the user was looking.
                const target = renderer();
                if (!(target instanceof NativeLayerRenderer)) return;
                const ids = target.snapshot().features.map(f => f.properties?.symbolId as string);
                frame(ids.map(id => target.find(id)).filter((g): g is MapLibreTacticalGraphic => !!g));
            },
        };

        // Test hook for the driving scripts, mirroring the one OpenLayers.tsx
        // installs. Stripped from production builds; nothing in the app may read it.
        if (process.env.NODE_ENV !== 'production') {
            // The fixture itself, so a probe can tile it up to gallery scale without
            // re-stating it. @see spikeSamples.ts
            (window as unknown as Record<string, unknown>).__spikeFixture = SPIKE_SAMPLES;
            // Which paintable graphics the sweep could not build a base for — the
            // remaining gaps, reported rather than silently skipped.
            (window as unknown as Record<string, unknown>).__tacticalGraphicsSamples = () => buildSampleGraphics().report;
            (window as unknown as Record<string, unknown>).__tacticalGraphicsMapLibre = {
                map,
                resolutionOf: () => resolutionOf(map),
                get overlay() { return canvas; },
                get native() { return native; },
                get mode() { return mode; },
                // No `interactions` accessor. One stood here offering "the interaction
                // layer, so a driving script can set an edit mode and drag without going
                // through the panel", backed by a local that was declared `null` and never
                // assigned — so it returned null to every caller. The live interaction
                // layer belongs to `createTacticalGraphics`, which builds and destroys its
                // own; no driver reads this, they reach for `.native` and `.map`.
                setMode: (next: SpikeRenderMode) => {
                    canvas?.clear();
                    native?.clear();
                    mode = next;
                    return load();
                },
                drawSpikeSamples: (snapshot = SPIKE_SAMPLES) => load(snapshot),
            };
        }

        return () => {
            disposed = true;
            map.off('moveend', rememberView);
            cancelAnimationFrame(firstFrame);
            document.removeEventListener('visibilitychange', revive);
            window.removeEventListener('pageshow', revive);
            setPropertiesSource(null);
            onReady(null);
            canvas?.destroy();
            native?.destroy();
            map.remove();
            mapRef.current = null;
            if (process.env.NODE_ENV !== 'production') {
                delete (window as unknown as Record<string, unknown>).__tacticalGraphicsMapLibre;
            }
        };
    }, []);

    // Nothing to publish to the library — `MapRendering` is the single writer of the
    // config. This only needs to trigger a repaint, since the paint functions read
    // the config live but the overlay caches its last frame.
    //
    // Dark mode re-paints the **raster layer**, never the canvas: MapLibre draws
    // every layer into one canvas, so a CSS filter meant for the tiles would invert
    // the graphics too. @see basemapStyle.ts, DARK_RASTER_PAINT
    useEffect(() => {
        const map = mapRef.current;
        if (!map || !map.getLayer(BASEMAP_LAYER_ID)) return;
        const paint = basemapPaint(darkMode);
        (Object.keys(paint) as (keyof typeof paint)[]).forEach(property => {
            map.setPaintProperty(BASEMAP_LAYER_ID, property, paint[property]);
        });
        map.triggerRepaint();
    }, [graphicsSettings, darkMode]);

    // The 3D view. Only the native path can be tilted: the canvas overlay projects through
    // a flat north-up transform and would draw every graphic in the wrong place.
    useEffect(() => {
        const map = mapRef.current;
        if (!map || !loaded || INITIAL_MODE !== 'native') return;
        // darkMode is read once on entry; the effect below re-tints on a mode change.
        if (tilted) enterTiltView(map, darkMode);
        else if (map.getPitch() !== 0 || map.getTerrain()) exitTiltView(map);
    }, [tilted, loaded]);

    useEffect(() => {
        if (mapRef.current && loaded) repaintTiltView(mapRef.current, darkMode);
    }, [darkMode, loaded]);

    return (
        <>
            <div ref={containerRef} className="map-container"/>
            {propertiesSource && <TacticalGraphicsDialog source={propertiesSource}/>}
        </>
    );
};

export default MapLibreMapComponent;
