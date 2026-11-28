/**
 * Writes scenario.geojson, the overlay the README clip animates: an illustrative Bastogne,
 * December 1944, drawn with modern doctrinal graphics. Positions are approximate and the
 * designations are only there to read well; it is not a historical reconstruction.
 *
 * Reads the width-point helper from the built library, so `npm run build` first.
 */
import {writeFileSync} from 'fs';
import {axisWithWidthPoint} from '../../dist/esm/index.js';
const C = [5.716, 50.0];
const KX = 1 / (111.32 * Math.cos((C[1] * Math.PI) / 180));
const KY = 1 / 111.2;
const p = (x, y) => [C[0] + x * KX, C[1] + y * KY]; // km east, km north of Bastogne
const F = 'Friend',
    H = 'Hostile/Faker';
let n = 0;
const feats = [];
function add(name, geometry, tg = {}) {
    feats.push({
        type: 'Feature',
        geometry,
        properties: {tacticalGraphic: {name, ...tg}, role: 'base', graphicName: name, symbolId: `hero-${name}-${n++}`},
    });
}
const line = pts => ({type: 'LineString', coordinates: pts.map(q => p(...q))});
const poly = pts => ({type: 'Polygon', coordinates: [[...pts, pts[0]].map(q => p(...q))]});
const pt = q => ({type: 'Point', coordinates: p(...q)});
const ring = (cx, cy, rx, ry, k = 12, wob = 0) =>
    Array.from({length: k}, (_, i) => {
        const a = (i / k) * 2 * Math.PI;
        const r = 1 + wob * Math.sin(3 * a + 1);
        return [cx + rx * r * Math.cos(a), cy + ry * r * Math.sin(a)];
    });
// Axis stored tip-first, then the width point the library places.
function axis(name, rearToTip, halfKm, tg) {
    const coords = [...rearToTip].reverse().map(q => p(...q));
    add(name, {type: 'LineString', coordinates: axisWithWidthPoint(name, coords, halfKm * 1000)}, tg);
}

// German ring and the friendly perimeter inside it
add('Encirclement', poly(ring(0, 0, 10.5, 9, 14, 0.06)), {hostility: H, designation: 'XLVII PZ KORPS'});
add('ForwardLineOfOwnTroops', line([...ring(0, 0.3, 5.2, 4.6, 16, 0.08), ring(0, 0.3, 5.2, 4.6, 16, 0.08)[0]]), {hostility: F});

// 101st Airborne battle positions
add(
    'BattlePosition',
    poly([
        [-1.6, 5.8],
        [1.4, 6.2],
        [1.8, 4.4],
        [-1.2, 4.0],
    ]),
    {hostility: F, designation: '506'},
);
add(
    'BattlePosition',
    poly([
        [-6.6, 2.4],
        [-4.4, 3.2],
        [-3.8, 1.2],
        [-6.0, 0.6],
    ]),
    {hostility: F, designation: '502'},
);
add(
    'BattlePosition',
    poly([
        [3.4, 0.6],
        [5.6, 1.0],
        [5.8, -1.0],
        [3.6, -1.4],
    ]),
    {hostility: F, designation: '501'},
);
add(
    'BattlePosition',
    poly([
        [1.2, -3.6],
        [3.6, -3.0],
        [4.0, -4.8],
        [1.6, -5.4],
    ]),
    {hostility: F, designation: '327'},
);

// German axes bypassing the town toward the Meuse
axis(
    'MainAxisOfAdvance',
    [
        [27, 13],
        [14, 11],
        [-4, 11.5],
        [-18, 6.5],
    ],
    2.0,
    {hostility: H, designation: '2 PZ'},
);
axis(
    'MainAxisOfAdvance',
    [
        [27, -1],
        [12, -11.5],
        [-6, -14],
        [-18, -10.5],
    ],
    2.0,
    {hostility: H, designation: 'PZ LEHR'},
);
axis(
    'SupportingAxisOfAdvance',
    [
        [24, 5],
        [14, 2.4],
        [8.2, 1.0],
    ],
    1.4,
    {hostility: H, designation: '26 VG'},
);

// 4th Armored Division relief from the south
add(
    'LineOfDeparture',
    line([
        [-13, -23],
        [10, -23],
    ]),
    {hostility: F},
);
add(
    'PhaseLine',
    line([
        [-13, -18.5],
        [10, -18.5],
    ]),
    {hostility: F, designation: 'ASH'},
);
axis(
    'MainAxisOfAdvance',
    [
        [6.0, -24.5],
        [4.6, -16],
        [-0.2, -6.6],
    ],
    1.6,
    {hostility: F, designation: 'CCR 4 AD'},
);
axis(
    'SupportingAxisOfAdvance',
    [
        [-7, -24.5],
        [-8.2, -16],
        [-5.6, -7.6],
    ],
    1.2,
    {hostility: F, designation: 'CCB'},
);
add('ObjectiveArea', poly(ring(-1.0, -4.8, 1.3, 0.9, 10, 0.08)), {hostility: F, designation: 'ASSENOIS'});

// Fires
add('WeaponSensorRangeFanCircular', pt([0, 0.3]), {hostility: F, radius: 11000, rangeFan: {bands: [{range: 11000, label: '105 HOW'}]}});
add('TargetAreaCircular', pt([2.6, 9.0]), {hostility: F, radius: 900, designation: 'AB1001'});
add('TargetAreaCircular', pt([8.4, -2.4]), {hostility: F, radius: 900, designation: 'AB1002'});

// Obstacles on the eastern approaches
add(
    'Abatis',
    line([
        [6.6, 4.2],
        [7.4, 2.6],
    ]),
    {hostility: F},
);
add(
    'MinefieldStaticDepiction',
    line([
        [7.0, -0.2],
        [7.2, -3.2],
    ]),
    {hostility: F},
);

// 23 December airdrop
add(
    'AirCorridor',
    line([
        [-17, -8],
        [-4.2, -0.6],
    ]),
    {hostility: F, width: 3000, designation: 'C-47'},
);
add('DropZone', poly(ring(-3.2, 0.2, 1.1, 0.8, 10, 0.05)), {hostility: F, designation: 'NORTH'});

writeFileSync(
    new URL('./scenario.geojson', import.meta.url),
    JSON.stringify({type: 'FeatureCollection', tacticalGraphicsVersion: 3, features: feats}, null, 1),
);
console.log(feats.length, 'graphics');
