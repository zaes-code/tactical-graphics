#!/usr/bin/env node
/**
 * Tilt and turn the MapLibre map and check every label laid along a line, as MapLibre draws it.
 *
 *   npm start
 *   npm run sweep:labels          (exits 1 on any failure)
 *
 * MapLibre turns along-line text from the map's east axis as seen on screen and has no notion of
 * a line foreshortened by a tilt or leaned by perspective, so the turned layout corrects for both
 * (`tiltedTextRotate`, `perspectiveCorrection`) and flips a label by where its line points on
 * screen (`tiltedLabelFlips`). The unit tests in `tiltedLabels.test.ts` check that arithmetic and
 * its expressions against a model camera. This checks the real thing: labels stood up to 30
 * degrees off their lines, and dozens read upside down, on a tilted map while every suite was
 * green, and only a real camera shows it. Run it after any MapLibre upgrade.
 *
 * For each view (13 turns, flat and at 45 and 60 degrees of tilt) it evaluates the turned label
 * layer's own layout for every label in view, and fails on a label that
 *
 *   - reads upside down: its text runs leftward on screen by more than a degree past vertical;
 *   - stands off its line by more than 2 degrees;
 *   - is a letter of a label bent along a curve whose run shows both of its readings at once.
 *
 * Two sets are drawn: the sample sheet, and labels bent along the short last leg of a direction
 * of attack, eight ways round each of the four arrows that bend theirs. It also fails if it
 * checked too few labels or no bent letters, so a broken setup cannot pass.
 */
import {chromium} from 'playwright';

const URL = process.env.APP_URL ?? 'http://localhost:3000/';
const BEARINGS = [0, 15, 35, 60, 90, 120, 160, 180, -30, -75, -90, -110, -150];
const PITCHES = [0, 45, 60];
const BENDING = ['DirectionOfMainAttack', 'DirectionOfSupportingAttack', 'DirectionOfMainAttackFeint', 'AviationDirectionOfAttack'];
/** The fewest labels a set must have been checked on, over all its views, to count. */
const MIN_LABELS = 1000;

const browser = await chromium.launch({args: ['--ignore-gpu-blocklist']});
const page = await browser.newPage({viewport: {width: 1500, height: 950}});
const errors = [];
page.on('pageerror', e => errors.push(e.message.slice(0, 200)));
await page.addInitScript(() => localStorage.setItem('tg_mapEngine', 'maplibre'));
await page.goto(URL, {timeout: 240000});
await page.waitForFunction(() => !!window.__tacticalEngine && !!window.__tacticalGraphicsMapLibre?.native, null, {timeout: 240000});
await page.waitForTimeout(2000);

/** Every view of the current drawing, worst labels first. Runs in the page. */
const sweepViews = ({bearings, pitches}) =>
    (async () => {
        const {map} = window.__tacticalGraphicsMapLibre;
        const settle = () => new Promise(resolve => map.once('idle', resolve));
        const {lng, lat} = map.getCenter();
        const zoom = map.getZoom();
        const wrap = a => ((((a + 180) % 360) + 360) % 360) - 180;
        // The layer's own layout, as MapLibre evaluates it for each feature. Internal API.
        const layer = map.style.getLayer('tg-symbol-turned');
        const views = [];
        for (const bearing of bearings) {
            for (const pitch of pitches) {
                map.jumpTo({center: [lng, lat], zoom, pitch, bearing});
                await settle();
                const width = map.getCanvas().clientWidth;
                const height = map.getCanvas().clientHeight;
                const view = {bearing, pitch: Math.round(map.getPitch()), labels: 0, letters: 0, upsideDown: [], offLine: [], splitRuns: 0};
                const runs = new Map();
                for (const f of map.queryRenderedFeatures({layers: ['tg-symbol-turned']})) {
                    const p = f.properties;
                    const feature = {type: 1, properties: p, geometry: []};
                    const text = String(layer.layout.get('text-field').evaluate(feature, {}) ?? '');
                    if (!text) continue;
                    const [lon, la] = f.geometry.coordinates;
                    const at = map.project([lon, la]);
                    if (at.x < 0 || at.y < 0 || at.x > width || at.y > height) continue;
                    // MapLibre lays the text at the east axis's screen angle plus text-rotate, clockwise, y down.
                    const east = map.project([lon + 1e-4, la]);
                    const reading = wrap(
                        (Math.atan2(east.y - at.y, east.x - at.x) * 180) / Math.PI + layer.layout.get('text-rotate').evaluate(feature, {}),
                    );
                    // The line, from the paint's rotation: clockwise from east on a north-up Mercator map.
                    const r = (p.rotate * Math.PI) / 180;
                    const along = map.project([lon + Math.cos(r) * 1e-4, la - Math.sin(r) * 1e-4 * Math.cos((la * Math.PI) / 180)]);
                    const line = (Math.atan2(along.y - at.y, along.x - at.x) * 180) / Math.PI;
                    let off = (((reading - line) % 180) + 540) % 180;
                    if (off > 90) off = 180 - off;
                    view.labels++;
                    if (p.glyph) {
                        view.letters++;
                        const key = `${p.tgId}|${p.run}`;
                        runs.set(key, (runs.get(key) ?? new Set()).add(p.side));
                    }
                    if (Math.abs(reading) > 91) view.upsideDown.push(`${text} at ${reading.toFixed(0)}`);
                    if (off > 2) view.offLine.push(`${text} ${off.toFixed(1)} off`);
                }
                view.splitRuns = [...runs.values()].filter(sides => sides.size > 1).length;
                views.push(view);
            }
        }
        map.jumpTo({center: [lng, lat], zoom, pitch: 0, bearing: 0});
        return views;
    })();

/** The four bending arrows, eight ways round each, short last leg and all, framed at the zoom that bends their names. */
const drawBentLabels = names =>
    (async () => {
        const engine = window.__tacticalEngine;
        const {map} = window.__tacticalGraphicsMapLibre;
        engine.clearAll();
        engine.drawSamples(undefined, names);
        await new Promise(resolve => map.once('idle', resolve));
        const {lng, lat} = map.getCenter();
        const features = [];
        let i = 0;
        for (const sample of engine.snapshot().features) {
            for (let k = 0; k < 8; k++, i++) {
                const turn = (k * 45 * Math.PI) / 180;
                const x0 = lng + ((i % 8) - 3.5) * 0.75;
                const y0 = lat + (Math.floor(i / 8) - 1.5) * 0.6;
                const f = JSON.parse(JSON.stringify(sample));
                delete f.properties.symbolId;
                f.geometry = {
                    type: 'LineString',
                    coordinates: [
                        [-0.16, -0.015],
                        [0.14, -0.015],
                        [0.17, 0.015],
                    ].map(([x, y]) => [x0 + x * Math.cos(turn) - y * Math.sin(turn), y0 + x * Math.sin(turn) + y * Math.cos(turn)]),
                };
                f.properties.tacticalGraphic.designation = `LONGNAME${k}`;
                features.push(f);
            }
        }
        engine.clearAll();
        engine.restore({type: 'FeatureCollection', features});
        map.jumpTo({center: [lng, lat], zoom: 8, pitch: 0, bearing: 0});
        await new Promise(resolve => map.once('idle', resolve));
        return features.length;
    })();

const failures = [];
const report = (set, views, needLetters) => {
    const labels = views.reduce((n, v) => n + v.labels, 0);
    const letters = views.reduce((n, v) => n + v.letters, 0);
    console.log(`\n${set}: ${labels} labels checked over ${views.length} views, ${letters} of them letters of bent labels`);
    for (const v of views) {
        const bad = v.upsideDown.length + v.offLine.length + v.splitRuns;
        if (!bad) continue;
        const line = `  bearing ${v.bearing} pitch ${v.pitch}: ${v.upsideDown.length} upside down, ${v.offLine.length} off their line, ${v.splitRuns} bent labels split`;
        const examples = [...v.upsideDown, ...v.offLine].slice(0, 4).join(' | ');
        console.log(`${line}${examples ? `  (${examples})` : ''}`);
        failures.push(`${set}, bearing ${v.bearing} pitch ${v.pitch}`);
    }
    if (labels < MIN_LABELS) failures.push(`${set}: only ${labels} labels checked`);
    if (needLetters && !letters) failures.push(`${set}: no bent labels drawn`);
};

await page.evaluate(() => {
    window.__tacticalEngine.clearAll();
    window.__tacticalEngine.drawSamples();
});
await page.waitForTimeout(4000);
report('Sample sheet', await page.evaluate(sweepViews, {bearings: BEARINGS, pitches: PITCHES}), false);

console.log(`\n${await page.evaluate(drawBentLabels, BENDING)} direction-of-attack arrows drawn with a short last leg`);
await page.waitForTimeout(2000);
report('Bent labels', await page.evaluate(sweepViews, {bearings: BEARINGS, pitches: PITCHES}), true);

if (errors.length) failures.push(`${errors.length} page errors: ${errors.slice(0, 3).join(' | ')}`);
await browser.close();
if (failures.length) {
    console.log(`\nFAIL: ${failures.length} problems`);
    for (const f of failures) console.log(`  ${f}`);
    process.exit(1);
}
console.log('\nOK: every label in view lies along its line and reads the right way up.');
