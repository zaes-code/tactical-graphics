// @vitest-environment node
/**
 * # Hatching is the symbol's own color
 *
 * MIL-STD-2525E p445 and APP-6(E) 8.1.4 give a control measure one color by standard
 * identity, and 2525E's Weapons Free Zone entry calls its diagonal lines "part of the
 * fill". So a hatched area's hatch is drawn solid, in the color of its outline: red when
 * hostile, obstacle green for the obstacle restricted area. The one exception in this
 * file is a terrain the Sector 2 modifier names, which repaints the hatch alone (Table
 * 8-25). CBRN's yellow hatching is pinned in its own suite.
 */

import type {Paint, PaintContext, PaintFeature, ProjectedPosition} from '../core/paint';
import {TacticalGraphicHostility, TacticalGraphicMobility, TacticalGraphicName, TacticalGraphicStatus, TacticalGraphicTerrain} from '../core/type';
import {getPaintFunction} from './registry';
import {getLabelHaloColor} from '../core/symbology';

const context: PaintContext = {
    resolution: 40,
    measureText: (text, font) => text.length * parseFloat(font.match(/(\d*\.?\d+)px/)?.[1] ?? '16') * 0.6,
};

const HALF = 200_000;
const RING: ProjectedPosition[] = [
    [-HALF, -HALF], [HALF, -HALF], [HALF, HALF], [-HALF, HALF], [-HALF, -HALF],
];

function feature(name: TacticalGraphicName, properties: Record<string, unknown>, point = false): PaintFeature {
    return {
        geometry: point ? {type: 'Point', coordinates: [0, 0]} : {type: 'Polygon', coordinates: [RING]},
        properties: {name, ...properties},
        ring: RING,
        bounds: {minX: -HALF, minY: -HALF, maxX: HALF, maxY: HALF},
    } as unknown as PaintFeature;
}

const hatched = (name: TacticalGraphicName, properties: Record<string, unknown>): Paint => {
    const paints = getPaintFunction(name)?.graphic?.(feature(name, properties), context) ?? [];
    const paint = paints.find(p => p.fill?.pattern);
    if (!paint) throw new Error(`${name} drew no hatch`);
    return paint;
};

/** The alpha of a CSS color: 1 for a hex color, the fourth channel of an `rgba()`. */
function alphaOf(color: string): number {
    const m = color.match(/rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)/);
    return m ? Number(m[1]) : 1;
}

/** Every graphic whose hatch is always drawn, and the circular fire areas, which hatch when planned. */
const ALWAYS = [
    TacticalGraphicName.NoFireAreaCircular,
    TacticalGraphicName.NoFireAreaIrregular,
    TacticalGraphicName.NoFireAreaRectangular,
    TacticalGraphicName.WeaponsFreeZone,
    TacticalGraphicName.LimitedAccessArea,
    TacticalGraphicName.RestrictedTerrain,
    TacticalGraphicName.SeverelyRestrictedTerrain,
    TacticalGraphicName.ObstacleRestrictedArea,
];
const WHEN_PLANNED = [
    TacticalGraphicName.FreeFireAreaCircular,
    TacticalGraphicName.RestrictiveFireAreaCircular,
    TacticalGraphicName.PositionAreaArtilleryCircular,
    TacticalGraphicName.AirSpaceCoordinationAreaCircular,
];

describe('hatching takes the symbol color', () => {
    const cases = [
        ...ALWAYS.map(name => [name, {}] as const),
        ...WHEN_PLANNED.map(name => [name, {status: TacticalGraphicStatus.planned}] as const),
    ];

    for (const [name, base] of cases) {
        for (const hostility of [undefined, TacticalGraphicHostility.friend, TacticalGraphicHostility.hostileFaker]) {
            it(`${name}, ${hostility ?? 'no hostility'}: the hatch is solid and matches the outline`, () => {
                const paint = hatched(name, {...base, hostility});
                expect(paint.fill!.pattern!.color).toBe(paint.stroke!.color);
                // Solid: no alpha thinning it to gray.
                expect(alphaOf(paint.fill!.pattern!.color)).toBe(1);
            });
        }
    }

    /** Obstacle green beats identity (8.1.4.3), and the terrain areas take no hostility at all. */
    const KEEPS_COLOR: TacticalGraphicName[] = [
        TacticalGraphicName.ObstacleRestrictedArea,
        TacticalGraphicName.RestrictedTerrain,
        TacticalGraphicName.SeverelyRestrictedTerrain,
    ];

    it('turns red with the outline when hostile, where the graphic takes a hostility', () => {
        for (const [name, base] of cases) {
            const plain = hatched(name, base).fill!.pattern!.color;
            const hostile = hatched(name, {...base, hostility: TacticalGraphicHostility.hostileFaker}).fill!.pattern!.color;
            if (KEEPS_COLOR.includes(name)) expect(hostile, name).toBe(plain);
            else expect(hostile, name).not.toBe(plain);
        }
    });

    it('lets a named terrain repaint the hatch, solid', () => {
        const paint = hatched(TacticalGraphicName.SeverelyRestrictedTerrain, {
            terrain: TacticalGraphicTerrain.vegetation,
            hostility: TacticalGraphicHostility.hostileFaker,
        });
        expect(paint.fill!.pattern!.color).toBe('#2E7D32');
        expect(paint.fill!.pattern!.kind).toBe('cross');
    });
});

describe('the Sector 1 glyph over a hatch', () => {
    it('draws a halo under every glyph stroke, before any stroke', () => {
        const name = TacticalGraphicName.LimitedAccessArea;
        const paints = getPaintFunction(name)?.label?.(feature(name, {mobility: TacticalGraphicMobility.tracked}, true), context) ?? [];
        const lines = paints.filter(p => p.stroke && p.geometry.type === 'LineString');
        expect(lines.length).toBeGreaterThan(0);
        const halos = lines.filter(p => p.stroke!.color === getLabelHaloColor());
        expect(halos.length * 2).toBe(lines.length);
        // Every halo comes before every glyph stroke.
        const lastHalo = lines.lastIndexOf(halos[halos.length - 1]);
        expect(lastHalo).toBe(halos.length - 1);
        expect(halos[0].stroke!.widthPx).toBeGreaterThan(lines[lines.length - 1].stroke!.widthPx);
    });
});
