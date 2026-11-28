/**
 * Captures the raw frames of the README clip from the running demo: one still per reveal
 * state, and every frame of each camera move. compose.py turns them into the timeline.
 *
 * The clip ends on the demo's sample sweep, every graphic at once, reached by one continuous
 * flight out of the scenario and left by a dive back into the empty map the clip opens on, so
 * the loop has no cut. Both sit on the same map; a flight frame is captured twice, once with
 * what it leaves and once with what it arrives at, and compose.py blends the two.
 *
 * The look is applied the way a host would: the palette through the library's config, and
 * the darkened basemap and glow as CSS filters on the two map canvases (the graphics layer
 * has its own canvas, so each gets its own filter). Nothing here changes the library.
 *
 * Run through `npm run shoot-hero`, with `npm start` up.
 */
import {chromium} from 'playwright';
import {mkdirSync, readFileSync, rmSync, writeFileSync} from 'fs';
import {resolve, join} from 'path';

const OUT = '.playwright-out/hero';
const FPS = 25;
const CLIP = {x: 320, y: 78, width: 1280, height: 780};
const LOOK = JSON.parse(readFileSync('scripts/hero/look.json', 'utf8'));
mkdirSync(OUT, {recursive: true});
for (const f of (await import('fs')).readdirSync(OUT)) rmSync(join(OUT, f), {recursive: true, force: true});
mkdirSync(OUT, {recursive: true});

// The reveal order, as groups of graphics. Every graphic must land in exactly one.
const fc = JSON.parse(readFileSync('scripts/hero/scenario.geojson', 'utf8'));
const ids = (name, hostility) =>
    fc.features
        .filter(f => name.test(f.properties.symbolId) && (!hostility || f.properties.tacticalGraphic.hostility === hostility))
        .map(f => f.properties.symbolId);
const G = {
    german: ids(/AxisOfAdvance/, 'Hostile/Faker'),
    ring: ids(/Encirclement/),
    perimeter: ids(/ForwardLineOfOwnTroops|BattlePosition/),
    fires: ids(/WeaponSensor|TargetArea|Abatis|Minefield/),
    airdrop: ids(/AirCorridor|DropZone/),
    lines: ids(/LineOfDeparture|PhaseLine/),
    relief: [...ids(/AxisOfAdvance/, 'Friend'), ...ids(/ObjectiveArea/)],
};
const all = Object.values(G).flat();
if (all.length !== fc.features.length)
    throw new Error(`grouped ${all.length} of ${fc.features.length}: ${fc.features.map(f => f.properties.symbolId).filter(i => !all.includes(i))}`);

const browser = await chromium.launch();
const page = await browser.newPage({viewport: {width: 1600, height: 1000}, acceptDownloads: true});
await page.addInitScript(() => {
    localStorage.setItem('tg_mapEngine', 'openlayers');
    localStorage.setItem('tg_darkMode', 'false');
});
await page.goto(process.env.APP_URL ?? 'http://localhost:3000/', {waitUntil: 'networkidle'});
await page.getByRole('button', {name: /draw samples/i}).waitFor({timeout: 60000});
await page.waitForTimeout(2500);

// The sweep and the scenario go on the map together, as one import: Draw samples clears the
// map and an import replaces it, so the sweep is drawn, exported, and merged with the scenario.
await page.getByRole('button', {name: /draw samples/i}).click();
let previous = -1;
for (let i = 0; i < 40; i++) {
    await page.waitForTimeout(500);
    const n = await page.evaluate(() => window.__tacticalGraphics.manager.renderingVectorSource.getFeatures().length);
    if (n > 0 && n === previous) break;
    previous = n;
}
const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', {name: /^export$/i}).click()]);
const sweepFile = join(OUT, 'sweep.geojson');
await download.saveAs(sweepFile);
const sweepFc = JSON.parse(readFileSync(sweepFile, 'utf8'));
const both = join(OUT, 'both.geojson');
writeFileSync(both, JSON.stringify({...sweepFc, features: [...sweepFc.features, ...fc.features]}));
await page.locator('input[type="file"][accept*="geojson"]').setInputFiles(resolve(both));
await page.waitForTimeout(8000);

const views = await page.evaluate(
    async ([look, ring, everything, clip]) => {
        const lib = await import('/src/tacticalgraphics/index.ts');
        lib.setTacticalGraphicsConfig(new lib.TacticalGraphicsConfig(look.config));
        const css = document.createElement('style');
        css.textContent = `.ol-viewport canvas { filter: ${look.basemapFilter}; } .ol-viewport .tg-graphics canvas { filter: ${look.graphicsFilter}; } .ol-control, .ol-attribution { display: none !important; }`;
        document.head.appendChild(css);
        const {map, manager} = window.__tacticalGraphics;
        const src = manager.renderingVectorSource;
        const view = map.getView();
        const padding = [98, 30, 166, 350];
        // Hide/show by symbolId, never touching geometry.
        window.__hero = {
            show(on) {
                for (const f of src.getFeatures()) {
                    if (f.get('role') === 'handle') continue;
                    if (!('__orig' in f)) f.__orig = f.getStyle();
                    f.setStyle(on.includes(f.get('symbolId')) ? f.__orig : () => []);
                }
            },
            set(v) {
                view.setCenter(v.center);
                view.setResolution(v.resolution);
            },
            settle: () =>
                new Promise(r => {
                    map.once('rendercomplete', () => r(0));
                    map.render();
                    setTimeout(() => r(0), 15000);
                }),
        };
        const fitOf = extent => {
            view.fit(extent, {padding});
            return {center: view.getCenter(), resolution: view.getResolution()};
        };
        const ext = sid => {
            const e = [Infinity, Infinity, -Infinity, -Infinity];
            for (const f of src.getFeatures())
                if (sid.includes(f.get('symbolId')) && f.get('role') === 'graphic') {
                    const g = f.getGeometry().getExtent();
                    e[0] = Math.min(e[0], g[0]);
                    e[1] = Math.min(e[1], g[1]);
                    e[2] = Math.max(e[2], g[2]);
                    e[3] = Math.max(e[3], g[3]);
                }
            return e;
        };
        const wide = fitOf(ext(everything));
        view.fit(ext(ring), {padding: [130, 60, 200, 380]});
        const town = {center: view.getCenter(), resolution: view.getResolution()};

        // The sweep fills the clip rather than fitting it, as the gallery screenshot does: the
        // block is tall, so its width fills the frame and its top and bottom run past it.
        const ours = new Set(everything);
        const sweep = [
            ...new Set(
                src
                    .getFeatures()
                    .map(f => f.get('symbolId'))
                    .filter(id => id && !ours.has(id)),
            ),
        ];
        const e = ext(sweep);
        const [mapW, mapH] = map.getSize();
        const resolution = Math.min((e[2] - e[0]) / clip.width, (e[3] - e[1]) / clip.height);
        const dx = clip.x + clip.width / 2 - mapW / 2;
        const dy = clip.y + clip.height / 2 - mapH / 2;
        const overview = {center: [(e[0] + e[2]) / 2 - dx * resolution, (e[1] + e[3]) / 2 + dy * resolution], resolution};
        return {wide, town, overview, sweep, count: lib.listTacticalGraphicNames().length};
    },
    [LOOK, G.fires, all, CLIP],
);

const shot = async name => page.screenshot({path: join(OUT, name), clip: CLIP, timeout: 120000});
const state = async (name, on, view) => {
    await page.evaluate(
        ([on, v]) => {
            window.__hero.set(v);
            window.__hero.show(on);
            return 0;
        },
        [on, view],
    );
    await page.evaluate(() => window.__hero.settle());
    await page.waitForTimeout(400);
    await shot(name);
};
const ease = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
// Zoom in log-resolution space so the move reads as a constant-speed zoom.
const move = async (name, on, a, b, seconds) => {
    const n = Math.round(seconds * FPS);
    await page.evaluate(on => {
        window.__hero.show(on);
        return 0;
    }, on);
    for (let i = 0; i <= n; i++) {
        const t = ease(i / n);
        const v = {
            center: [a.center[0] + (b.center[0] - a.center[0]) * t, a.center[1] + (b.center[1] - a.center[1]) * t],
            resolution: Math.exp(Math.log(a.resolution) + (Math.log(b.resolution) - Math.log(a.resolution)) * t),
        };
        await page.evaluate(v => {
            window.__hero.set(v);
            return 0;
        }, v);
        await page.evaluate(() => window.__hero.settle());
        await shot(`${name}-${String(i).padStart(3, '0')}.png`);
    }
    return n + 1;
};

/**
 * A flight between two views, each frame captured twice: with `from` shown and with `to` shown.
 *
 * Zoom runs at a constant rate in log-resolution, and the pan is tied to the zoom rather than to
 * time, so the ground travels while the view is far out and the near end holds still. That is
 * what keeps a flight across several zoom levels from smearing the map.
 */
const flight = async (name, from, to, a, b, seconds) => {
    const n = Math.round(seconds * FPS);
    for (let i = 0; i <= n; i++) {
        const t = ease(i / n);
        const resolution = Math.exp(Math.log(a.resolution) + (Math.log(b.resolution) - Math.log(a.resolution)) * t);
        const k = (resolution - a.resolution) / (b.resolution - a.resolution);
        const v = {center: [a.center[0] + (b.center[0] - a.center[0]) * k, a.center[1] + (b.center[1] - a.center[1]) * k], resolution};
        for (const [tag, on] of [
            ['a', from],
            ['b', to],
        ]) {
            await page.evaluate(
                ([v, on]) => {
                    window.__hero.set(v);
                    window.__hero.show(on);
                    return 0;
                },
                [v, on],
            );
            await page.evaluate(() => window.__hero.settle());
            await shot(`${name}-${tag}-${String(i).padStart(3, '0')}.png`);
        }
    }
    return n + 1;
};

const wide = views.wide;
const town = views.town;
const plan = [];
let on = [];
const S = async (name, add, view) => {
    on = [...on, ...add];
    await state(`${name}.png`, on, view);
    plan.push({kind: 'state', name});
};

await S('s0-empty', [], wide);
await S('s1-german', G.german, wide);
await S('s2-ring', G.ring, wide);
plan.push({kind: 'move', name: 'm1', frames: await move('m1', on, wide, town, 1.6)});
await S('s3-perimeter', G.perimeter, town);
await S('s4-fires', G.fires, town);
await S('s5-airdrop', G.airdrop, town);
plan.push({kind: 'move', name: 'm2', frames: await move('m2', on, town, wide, 1.6)});
await S('s6-lines', G.lines, wide);
await S('s7-relief', G.relief, wide);
// Out to every graphic, then back down to the empty map the clip opens on.
plan.push({kind: 'flight', name: 'f1', frames: await flight('f1', on, views.sweep, wide, views.overview, 2.6), ramp: [0.55, 1], caption: [0, 1]});
await state('s8-sweep.png', views.sweep, views.overview);
plan.push({kind: 'state', name: 's8-sweep', caption: 1});
plan.push({kind: 'flight', name: 'f2', frames: await flight('f2', views.sweep, [], views.overview, wide, 2.6), ramp: [0, 0.45], caption: [1, 0]});
writeFileSync(join(OUT, 'plan.json'), JSON.stringify({count: views.count, steps: plan}, null, 1));
console.log(plan.map(p => p.name + (p.frames ? `(${p.frames})` : '')).join(' '));
await browser.close();
