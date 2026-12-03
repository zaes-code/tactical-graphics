// @vitest-environment node
/**
 * # A range fan's labels have to stay on the fan
 *
 * Two escapes, both reported from the app and both invisible to every test that only
 * checks what a label *says*.
 *
 * The band block was capped against its neighbour, which meant a fan with one band was
 * capped against nothing — so it kept its full configured size while the circle it names
 * shrank underneath it, and the text walked out of the ring on the way out. Two bands hid
 * it, because the second band is what holds the first one in.
 *
 * The bearings on a sector were never capped at all. They outgrew their own arc while the
 * fixed 16px nudge stayed put, which looks like the number drifting off the edge it marks.
 *
 * Both are about scale against room, so both are measured here rather than eyeballed.
 */
import type {PaintContext, PaintFeature, ProjectedPosition} from '../core/paint';
import {resetTacticalGraphicsConfig} from '../core/config';
import {TacticalGraphicName} from '../core/type';
import {renderTacticalGraphic} from '../core/render';
import {rangeFanLabelPaint} from './boundaryPaints';

const CHAR_WIDTH_SHARE = 0.6;

const context = (resolution: number): PaintContext => ({
    resolution,
    measureText: (text, font) => {
        const px = parseFloat(font.match(/(\d*\.?\d+)px/)?.[1] ?? '16');
        return text.length * px * CHAR_WIDTH_SHARE;
    },
});

/**
 * `[centre, ...one anchor per band at mid-radius]`, which is what `generateLabels` emits.
 * Ranges are metres, and so are the projected units here — close enough to EPSG:3857 for
 * a scale comparison.
 */
function circularFan(rangesM: number[]): PaintFeature {
    const coords: ProjectedPosition[] = [[0, 0]];
    let prev = 0;
    for (const range of rangesM) {
        coords.push([(prev + range) / 2, 0]);
        prev = range;
    }
    return {
        geometry: {type: 'MultiPoint', coordinates: coords},
        properties: {name: TacticalGraphicName.WeaponSensorRangeFanCircular},
        rangeFanShape: 'circular',
        rangeFanBands: rangesM.map(range => ({range})),
    };
}

/** The sector packs three points per band: mid-radius, then the two arc edges. */
function sectorFan(rangeM: number): PaintFeature {
    const r = rangeM;
    return {
        geometry: {
            type: 'MultiPoint',
            coordinates: [
                [0, 0],
                [r / 2, 0],
                [r * Math.cos(-0.4), r * Math.sin(-0.4)],
                [r * Math.cos(0.4), r * Math.sin(0.4)],
            ],
        },
        properties: {name: TacticalGraphicName.WeaponSensorRangeFanSector},
        rangeFanShape: 'sector',
        rangeFanBands: [{range: rangeM, resolvedLeftAz: 45, resolvedRightAz: 135}],
    };
}

/** Every text mark the paint emitted, as `{text, scale}`, less a sector's center azimuth at the apex. */
function marks(feature: PaintFeature, name: TacticalGraphicName, resolution: number) {
    return rangeFanLabelPaint(name)(feature, context(resolution))
        .filter(p => p.text && !(p.geometry.coordinates[0] === 0 && p.geometry.coordinates[1] === 0))
        .map(p => ({text: p.text!.text, scale: p.text!.scale ?? 1}));
}

const widestRowPx = (block: string) => Math.max(...block.split('\n').map(row => row.length * 16 * CHAR_WIDTH_SHARE));

beforeEach(() => resetTacticalGraphicsConfig());

describe('a one-band circular fan', () => {
    it('shrinks its block as the ring shrinks on screen', () => {
        // The bug exactly: same fan, further out, and the label used to hold its size.
        const near = marks(circularFan([200_000]), TacticalGraphicName.WeaponSensorRangeFanCircular, 200)[0];
        const far = marks(circularFan([200_000]), TacticalGraphicName.WeaponSensorRangeFanCircular, 4000)[0];

        expect(near.text).toBe('MIN RG 200,000');
        expect(far.scale).toBeLessThan(near.scale);
    });

    it('hangs the block under its ring, no wider than the ring', () => {
        // 242100: each band's block sits at the bottom of its ring, just outside it.
        for (const resolution of [200, 800, 2000, 6000]) {
            const paint = rangeFanLabelPaint(TacticalGraphicName.WeaponSensorRangeFanCircular)(circularFan([200_000]), context(resolution))
                .find(p => p.text)!;
            expect(paint.geometry.coordinates).toEqual([0, -200_000]);
            // Screen y grows downward, so a positive offset puts it below the ring.
            expect(paint.text!.offsetYPx!).toBeGreaterThan(0);
            const radiusPx = 200_000 / resolution;
            expect(widestRowPx(paint.text!.text) * (paint.text!.scale ?? 1)).toBeLessThanOrEqual(2 * radiusPx);
        }
    });

    it('is not punished for being alone when there is room', () => {
        // Capping against the centre was the first attempt and halved the room, because the
        // anchor sits at mid-radius. Zoomed in, a lone band should draw at full size.
        const [mark] = marks(circularFan([200_000]), TacticalGraphicName.WeaponSensorRangeFanCircular, 20);
        expect(mark.scale).toBeCloseTo(1, 5);
    });
});

describe('a multi-band circular fan', () => {
    it('still measures each block against its neighbour', () => {
        const bands = marks(circularFan([100_000, 200_000, 300_000]), TacticalGraphicName.WeaponSensorRangeFanCircular, 4000);
        // The innermost ring is the minimum range; the ones outside it are maximums, which
        // is how 242100 letters them. This used to read "MIN RG" three times.
        expect(bands.map(b => b.text)).toEqual(['MIN RG 100,000', 'MAX RG(1) 200,000', 'MAX RG(2) 300,000']);
        // Each hangs under its own ring, and the two inner ones must fit the 100 km to the next
        // ring: 25 px at 4000 m/px, so one row and its clearance are held well under full size.
        const paints = rangeFanLabelPaint(TacticalGraphicName.WeaponSensorRangeFanCircular)(
            circularFan([100_000, 200_000, 300_000]),
            context(4000),
        ).filter(p => p.text);
        expect(paints.map(p => p.geometry.coordinates)).toEqual([[0, -100_000], [0, -200_000], [0, -300_000]]);
        for (const p of paints.slice(0, 2)) expect((16 * 1.2 + 8) * (p.text!.scale ?? 1)).toBeLessThanOrEqual(25);
    });
});

describe('the sector generator', () => {
    it('anchors each bearing on its arc, not a share of the way past it', () => {
        // The clearance between a bearing and its arc is a screen quantity, and the paint
        // already nudges it outward by a fixed pixel gap. Anchoring at `radius * 1.05`
        // instead put 5% of the band — 9 km on a 180 km fan — into the geometry, which is a
        // few pixels zoomed out and tens of pixels zoomed in, so the number crept off its
        // own edge the further you went in. This is the standing rule: a zoom-invariant
        // gap is computed in the paint, never baked into the GeoJSON.
        const out = renderTacticalGraphic({
            type: 'Feature',
            geometry: {type: 'Point', coordinates: [10, 50]},
            properties: {
                tacticalGraphic: {
                    name: TacticalGraphicName.WeaponSensorRangeFanSector,
                    rotation: 0,
                    rangeFan: {bands: [{range: 180_000}], centerAzimuthDeg: 90},
                },
            },
        } as never) as unknown as {labels: {geometry: {coordinates: number[][]}}};

        const [centre, , left, right] = out.labels.geometry.coordinates;
        // Equirectangular is plenty at this scale, and isotropic unlike raw degrees.
        const metres = (a: number[], b: number[]) => {
            const rad = (d: number) => (d * Math.PI) / 180;
            const x = rad(b[0] - a[0]) * Math.cos(rad((a[1] + b[1]) / 2));
            return Math.hypot(x, rad(b[1] - a[1])) * 6378137;
        };

        for (const edge of [left, right]) {
            expect(metres(centre, edge) / 180_000).toBeCloseTo(1, 2);
        }
    });
});

describe('a sector fan', () => {
    it('caps its bearings instead of letting them outgrow the arc', () => {
        const near = marks(sectorFan(180_000), TacticalGraphicName.WeaponSensorRangeFanSector, 4000);
        const far = marks(sectorFan(180_000), TacticalGraphicName.WeaponSensorRangeFanSector, 40000);

        // Generic, so filtering keeps the scale: annotating the parameter as `{text: string}[]`
        // narrowed the *return* to that too, and the assertions below read `.scale` off it.
        const bearing = <T extends {text: string}>(m: T[]) => m.filter(x => /^\d{3}$/.test(x.text));
        expect(bearing(near).map(b => b.text)).toEqual(['045', '135']);
        for (const b of bearing(far)) {
            expect(b.scale).toBeLessThan(bearing(near)[0].scale);
        }
    });

    it('scales the outward nudge with the bearing it is clearing', () => {
        // At a resolution where the cap actually bites, so a fixed 16px nudge under a
        // shrunken label fails this rather than passing by coincidence at scale 1.
        const paints = rangeFanLabelPaint(TacticalGraphicName.WeaponSensorRangeFanSector)(sectorFan(180_000), context(40_000));
        const bearings = paints.filter(p => /^\d{3}$/.test(p.text?.text ?? '') && p.geometry.coordinates[0] !== 0);
        expect(bearings.length).toBe(2);
        for (const b of bearings) {
            const scale = b.text!.scale ?? 1;
            expect(scale).toBeLessThan(1); // the cap is engaged, so the assertion below means something
            const offset = Math.hypot(b.text!.offsetXPx ?? 0, b.text!.offsetYPx ?? 0);
            expect(offset).toBeCloseTo(16 * scale, 5);
        }
    });
});

// 242200's Template letters AN at the apex for the sector's center azimuth.
describe('a sector fan names its center azimuth', () => {
    it('sets AN behind the apex', () => {
        const paints = rangeFanLabelPaint(TacticalGraphicName.WeaponSensorRangeFanSector)(sectorFan(180_000), context(400));
        const an = paints.find(p => p.geometry.coordinates[0] === 0 && p.geometry.coordinates[1] === 0)!;
        // The fixture's center line runs east, so 090, nudged west of the apex.
        expect(an.text!.text).toBe('090');
        expect(an.text!.offsetXPx!).toBeLessThan(0);
    });
});
