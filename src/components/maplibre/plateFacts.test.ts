// @vitest-environment node
/**
 * # What each plate fixes, pinned per graphic (definition of done, G5)
 *
 * One entry per graphic, each naming the plate it was read from, asserting what that plate fixes:
 * the outline's construction and line style, the literal text and where the designation sits
 * against it, the order of an amplifier block. The sweeps elsewhere check that every graphic paints
 * and edits; this checks that each one paints what its own plate draws, so a change that alters
 * one graphic's look fails here by name.
 *
 * The first entries are the 28 graphics that no other test named. Add an entry whenever a graphic
 * gains a plate reading worth pinning.
 *
 * `pendingDefect` marks a fact the plate states and the library does not yet draw, recorded as a
 * proposed defect in the visual sign-off. The test asserts the plate and is expected to fail; when
 * the fix lands it starts passing, Vitest reports that, and the marker comes off.
 */
import type {Geometry, Position} from 'geojson';
import {buildPaintedGraphic, paintGraphic, TacticalGraphicName, type Paint} from '@zaes/tactical-graphics';
import {sampleBase} from './sampleGallery';

/** The sample amplifiers: the plate's letters with the values the reference renders use. */
const AMPLIFIERS = {
    designation: 'ALPHA',
    secondDesignation: 'BRAVO',
    additionalInfo: 'INFO',
    startDate: '021200ZJUN26',
    endDate: '021800ZJUN26',
    minAltitude: 500,
    maxAltitude: 2000,
    altitudeDatum: 'AGL',
};
const HOSTILE = 'Hostile/Faker';
const BLACK = '#000000';
const RED = 'rgba(255, 0, 0, 1)';

function positions(geometry: Geometry | undefined): Position[] {
    if (!geometry) return [];
    const out: Position[] = [];
    const walk = (node: unknown): void => {
        if (!Array.isArray(node)) return;
        if (typeof node[0] === 'number') out.push(node as Position);
        else node.forEach(walk);
    };
    walk((geometry as {coordinates?: unknown}).coordinates);
    return out;
}

/** The graphic's paint at a resolution that draws it 500 px across, as a map would. */
function paintOf(name: TacticalGraphicName, hostility?: string): {paints: Paint[]; geometryType: string} {
    const sample = sampleBase(name);
    if (!sample) throw new Error(`${name}: no sample base`);
    const graphic = buildPaintedGraphic(
        name,
        sample.geometry as never,
        {...sample.properties, ...AMPLIFIERS, ...(hostility ? {hostility} : {})} as never,
    );
    if (!graphic) throw new Error(`${name}: did not build`);
    const xs = positions(graphic.graphic.geometry as Geometry).map(p => p[0]);
    const resolution = (Math.max(...xs) - Math.min(...xs)) / 500;
    return {paints: paintGraphic(graphic, {resolution, measureText: (t: string) => t.length * 9}), geometryType: graphic.graphic.geometry.type};
}

const texts = (paints: Paint[]) => paints.filter(p => p.text?.text).map(p => p.text!.text);
const strokes = (paints: Paint[]) => paints.filter(p => p.stroke).map(p => p.stroke!);

interface PlateFacts {
    /** Source and printed page the facts were read from. */
    plate: string;
    /** `area`: a closed outline drawn solid. `corridor`: rails with ACP circles (R-019). */
    shape: 'area' | 'corridor';
    /** The designation's line as the plate prints it, the literal first ("BC ALPHA" for "BC T"). */
    named?: string;
    /** A whole text paint that must appear exactly, for stacked or fixed text. */
    exact?: string[];
    /** The lines of an amplifier block, in the plate's order (blank lines ignored). */
    block?: string[];
    /** A literal printed this many times around the outline. */
    repeated?: {text: string; times: number};
    /** The plate puts field N on the outline: ENY must appear when hostile. */
    enyWhenHostile?: boolean;
    /** Ruling that settles a difference from the plate. */
    ruling?: string;
    /** First-pass sign-off defect: the facts above are the plate's and the library does not draw them yet. */
    pendingDefect?: string;
}

const ZONE_BLOCK = (literal: string) => [
    literal,
    'ALPHA',
    'MIN ALT:   500FT AGL',
    'MAX ALT:   2000FT AGL',
    'TIME FROM: 021200ZJUN26',
    'TIME TO:   021800ZJUN26',
];

const FACTS: Partial<Record<TacticalGraphicName, PlateFacts>> = {
    BaseCamp: {
        plate: '2525E p468',
        shape: 'area',
        named: 'BC ALPHA',
        enyWhenHostile: true,
    },
    GuerrillaBase: {
        plate: '2525E p469',
        shape: 'area',
        named: 'GB ALPHA',
        enyWhenHostile: true,
    },
    EngagementArea: {plate: '2525E p488', shape: 'area', named: 'EA ALPHA'},
    AssaultPosition: {plate: '2525E p497', shape: 'area', named: 'ASLT ALPHA'},
    AttackPosition: {plate: '2525E p497', shape: 'area', named: 'ATK ALPHA'},
    BrigadeSupportArea: {plate: '2525E p614', shape: 'area', named: 'BSA ALPHA', ruling: 'R-004'},
    DivisionSupportArea: {plate: '2525E p614', shape: 'area', named: 'DSA ALPHA', ruling: 'R-004'},
    DropZone: {plate: '2525E p481', shape: 'area', named: 'DZ ALPHA'},
    LandingZone: {plate: '2525E p482', shape: 'area', named: 'LZ ALPHA'},
    PickupZone: {plate: '2525E p482', shape: 'area', named: 'PZ ALPHA'},
    TargetAreaIrregular: {plate: '2525E p557', shape: 'area', named: 'ALPHA'},
    PositionAreaArtilleryIrregular: {
        plate: '2525E p553',
        shape: 'area',
        repeated: {text: 'PAA', times: 4},
        exact: ['ALPHA\n021200ZJUN26 -\n021800ZJUN26'],
    },
    CensorZoneIrregular: {plate: '2525E p566', shape: 'area', exact: ['CENSOR ZONE\nALPHA']},
    DeadSpaceAreaIrregular: {plate: '2525E p568', shape: 'area', exact: ['DA\nALPHA']},
    BlueKillBoxRectangular: {plate: '2525E p561', shape: 'area', exact: ['BKB\nALPHA'], ruling: 'R-009'},
    PurpleKillBoxIrregular: {plate: '2525E p561', shape: 'area', exact: ['PKB\nALPHA']},
    FireSupportAreaIrregular: {plate: '2525E p559', shape: 'area', exact: ['FSA ALPHA\n021200ZJUN26 -\n021800ZJUN26']},
    AirToAirRefuelingRestrictedOperationsZone: {plate: '2525E p502', shape: 'area', block: ZONE_BLOCK('AARROZ')},
    UnmannedAircraftRestrictedOperationsZone: {plate: '2525E p502', shape: 'area', block: ZONE_BLOCK('UAROZ')},
    LowAltitudeMissileEngagementZone: {plate: '2525E p503', shape: 'area', block: ZONE_BLOCK('LOMEZ')},
    HighAltitudeMissileEngagementZone: {plate: '2525E p504', shape: 'area', block: ZONE_BLOCK('HIMEZ')},
    ShortRangeAirDefenseEngagementZone: {plate: '2525E p504', shape: 'area', block: ZONE_BLOCK('SHORADEZ')},
    WeaponsFreeZone: {
        plate: '2525E p504',
        shape: 'area',
        block: ['WFZ', 'ALPHA', 'TIME FROM: 021200ZJUN26', 'TIME TO:   021800ZJUN26', 'MIN ALT:   500FT AGL', 'MAX ALT:   2000FT AGL'],
        ruling: 'R-012',
    },
    AirheadLine: {plate: '2525E p484', shape: 'area', exact: ['AIRHEAD LINE']},
    SmokeObscurant: {plate: '2525E p558', shape: 'area', exact: ['ALPHA\nSMOKE\n021200ZJUN26-\n021800ZJUN26']},
    MinimumRiskRoute: {plate: '2525E p499', shape: 'corridor', ruling: 'R-019'},
    SpecialCorridor: {plate: '2525E (Corridor1)', shape: 'corridor', ruling: 'R-019'},
    StandardUseArmyAircraftFlightRoute: {plate: '2525E (Corridor1)', shape: 'corridor', ruling: 'R-019'},
};

function checkFacts(name: TacticalGraphicName, facts: PlateFacts) {
    const plain = paintOf(name);
    const hostile = paintOf(name, HOSTILE);
    const lines = texts(plain.paints);

    if (facts.shape === 'area') {
        expect(plain.geometryType).toBe('Polygon');
        const outline = strokes(plain.paints).filter((_, i) => plain.paints.filter(p => p.stroke)[i].geometry.type === 'Polygon');
        expect(outline.length).toBeGreaterThan(0);
        for (const s of outline) expect(s.dashPx).toBeUndefined();
    } else {
        // Corridor1: two rails, and the ACP circles R-019 keeps.
        expect(plain.paints.some(p => p.stroke && p.geometry.type === 'MultiLineString')).toBe(true);
        expect(plain.paints.filter(p => p.stroke && p.geometry.type === 'Polygon').length).toBeGreaterThanOrEqual(2);
    }

    // The name leads its block; the dates may sit under it in the same text.
    if (facts.named) expect(lines.map(t => t.split('\n')[0])).toContain(facts.named);
    for (const text of facts.exact ?? []) expect(lines).toContain(text);
    if (facts.repeated) expect(lines.filter(t => t === facts.repeated!.text)).toHaveLength(facts.repeated.times);
    if (facts.block) {
        const block = lines.find(t => t.startsWith(facts.block![0] + '\n'));
        expect(block, `a text block starting "${facts.block[0]}"`).toBeDefined();
        expect(block!.split('\n').filter(l => l.trim() !== '')).toEqual(facts.block);
    }

    // R-008: hostile line work goes red, amplifier text stays black.
    for (const s of strokes(hostile.paints)) expect(s.color).toBe(RED);
    for (const p of hostile.paints.filter(q => q.text?.text)) expect(p.text!.fill).toBe(BLACK);
    if (facts.enyWhenHostile) expect(texts(hostile.paints).filter(t => t.includes('ENY')).length).toBeGreaterThanOrEqual(2);
}

describe('plate facts, per graphic', () => {
    for (const [name, facts] of Object.entries(FACTS) as [TacticalGraphicName, PlateFacts][]) {
        const title = `${name}: what ${facts.plate} fixes${facts.ruling ? ` (with ${facts.ruling})` : ''}`;
        if (facts.pendingDefect) it.fails(`${title} [pending defect: ${facts.pendingDefect}]`, () => checkFacts(name, facts));
        else it(title, () => checkFacts(name, facts));
    }

    it('covers every graphic no other test names', () => {
        // The 28 graphics with no named test when this file was written. Keeping them listed means
        // removing one from FACTS fails here rather than quietly dropping its coverage.
        const required = [
            'BaseCamp',
            'EngagementArea',
            'GuerrillaBase',
            'AssaultPosition',
            'AttackPosition',
            'BrigadeSupportArea',
            'DivisionSupportArea',
            'DropZone',
            'LandingZone',
            'PickupZone',
            'MinimumRiskRoute',
            'SpecialCorridor',
            'StandardUseArmyAircraftFlightRoute',
            'PositionAreaArtilleryIrregular',
            'CensorZoneIrregular',
            'DeadSpaceAreaIrregular',
            'BlueKillBoxRectangular',
            'PurpleKillBoxIrregular',
            'FireSupportAreaIrregular',
            'TargetAreaIrregular',
            'AirToAirRefuelingRestrictedOperationsZone',
            'UnmannedAircraftRestrictedOperationsZone',
            'LowAltitudeMissileEngagementZone',
            'HighAltitudeMissileEngagementZone',
            'ShortRangeAirDefenseEngagementZone',
            'WeaponsFreeZone',
            'AirheadLine',
            'SmokeObscurant',
        ];
        expect(required.filter(n => !(n in FACTS))).toEqual([]);
        expect(required.filter(n => !(n in TacticalGraphicName))).toEqual([]);
    });
});
