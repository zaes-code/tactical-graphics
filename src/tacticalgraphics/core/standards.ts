/**
 * Which standard's version of a graphic is drawn, and what that version leaves out.
 *
 * MIL-STD-2525E, APP-6(E) and FM 1-02.2 draw most graphics alike, but not all. A host chooses an
 * order of preference (`standards` in the config); each graphic is drawn as the first standard in
 * that order that defines it, and as that standard's whole version, never a mix of details from
 * several. A mix is what produced a fire area labelled `T (AS)`, which no plate draws.
 *
 * This module holds the amplifier fields a standard does not box where another one does. Values
 * outside the resolved standard's boxes stay in the saved graphic; they are dropped from what the
 * paint is handed and from what the dialog offers, nothing more.
 */
import {completeStandards, DEFAULT_STANDARDS, getStandards, type SymbologyStandard} from './config';
import {getSpecifications, TacticalGraphicSpecification} from './specifications';
import type {TacticalGraphicProperties} from './render';
import {TacticalGraphicName} from './type';

const SPECIFICATION_OF: Record<SymbologyStandard, TacticalGraphicSpecification> = {
    'MIL-STD-2525E': TacticalGraphicSpecification.MIL_STD_2525,
    'FM 1-02.2': TacticalGraphicSpecification.FM1_02_2,
    'APP-6(E)': TacticalGraphicSpecification.APP6,
};

/**
 * The standard a graphic is drawn from: the first in `order` that defines it. Every graphic is in
 * at least one standard, so this always answers; the default order's first is the fallback for a
 * graphic tagged with none.
 */
export function resolveStandard(name: TacticalGraphicName, order: readonly SymbologyStandard[] = getStandards()): SymbologyStandard {
    const specs = getSpecifications(name);
    // A partial order is completed as the config completes it, so the answer is always a standard
    // that defines the graphic. `getStandards()` is already complete, so the usual call allocates nothing.
    const full = order.length === DEFAULT_STANDARDS.length ? order : completeStandards(order);
    return full.find(s => specs.includes(SPECIFICATION_OF[s])) ?? DEFAULT_STANDARDS[0];
}

/** An amplifier value a standard may leave out. Each is a key of `TacticalGraphicProperties`. */
export type StandardField = 'designation' | 'countryCode' | 'secondCountryCode' | 'additionalInfo' | 'startDate' | 'endDate' | 'echelon' | 'width';

interface FieldRule {
    /** The values this standard does not box on this graphic. */
    omit: readonly StandardField[];
    /** Where the standard says so: publication and printed page. */
    source: string;
}

const COUNTRY_CODE_2525E = (source: string): FieldRule => ({omit: ['countryCode'], source});

/**
 * Fields a standard leaves out of a graphic that another standard boxes, per graphic, per standard.
 * Only differences that change what is drawn are listed; a box that carries the same value under a
 * different letter (T1 and T2) is not a difference. Read from the plates; the comparison behind each
 * entry is in the internal edition-differences record.
 *
 * Field N (`ENY`) is not here. Each Template boxes N on some graphics and not others, but both
 * MIL-STD-2525E (Appendix L, L.5) and APP-6(E) (8.1.4) require `ENY` on every hostile control
 * measure where color is not available, so it is drawn under every standard alike.
 */
const FIELD_RULES: Partial<Record<TacticalGraphicName, Partial<Record<SymbologyStandard, FieldRule>>>> = {
    // APP-6(E) letters these lines T2 (AS); MIL-STD-2525E and FM 1-02.2 box the designation alone.
    [TacticalGraphicName.FireSupportCoordinationLine]: {'MIL-STD-2525E': COUNTRY_CODE_2525E('MIL-STD-2525E p553; APP-6(E) p563')},
    [TacticalGraphicName.CoordinatedFireLine]: {'MIL-STD-2525E': COUNTRY_CODE_2525E('MIL-STD-2525E p554; APP-6(E) p563')},
    [TacticalGraphicName.NoFireLine]: {'MIL-STD-2525E': COUNTRY_CODE_2525E('MIL-STD-2525E p554; APP-6(E) p564')},
    [TacticalGraphicName.RestrictiveFireLine]: {'MIL-STD-2525E': COUNTRY_CODE_2525E('MIL-STD-2525E p554; APP-6(E) p564')},
    [TacticalGraphicName.BattlefieldCoordinationLine]: {'MIL-STD-2525E': COUNTRY_CODE_2525E('MIL-STD-2525E p554; APP-6(E) p564')},
    // The nine fire areas: MIL-STD-2525E boxes T under the literal; APP-6(E) boxes T2 (AS).
    [TacticalGraphicName.FreeFireAreaIrregular]: {'MIL-STD-2525E': COUNTRY_CODE_2525E('MIL-STD-2525E p549; APP-6(E) p552')},
    [TacticalGraphicName.FreeFireAreaRectangular]: {'MIL-STD-2525E': COUNTRY_CODE_2525E('MIL-STD-2525E p550; APP-6(E) p553')},
    [TacticalGraphicName.FreeFireAreaCircular]: {'MIL-STD-2525E': COUNTRY_CODE_2525E('MIL-STD-2525E p550; APP-6(E) p554')},
    [TacticalGraphicName.NoFireAreaIrregular]: {'MIL-STD-2525E': COUNTRY_CODE_2525E('MIL-STD-2525E p550; APP-6(E) p554')},
    [TacticalGraphicName.NoFireAreaRectangular]: {'MIL-STD-2525E': COUNTRY_CODE_2525E('MIL-STD-2525E p551; APP-6(E) p555')},
    [TacticalGraphicName.NoFireAreaCircular]: {'MIL-STD-2525E': COUNTRY_CODE_2525E('MIL-STD-2525E p551; APP-6(E) p555')},
    [TacticalGraphicName.RestrictiveFireAreaIrregular]: {'MIL-STD-2525E': COUNTRY_CODE_2525E('MIL-STD-2525E p551; APP-6(E) p556')},
    [TacticalGraphicName.RestrictiveFireAreaRectangular]: {'MIL-STD-2525E': COUNTRY_CODE_2525E('MIL-STD-2525E p552; APP-6(E) p557')},
    [TacticalGraphicName.RestrictiveFireAreaCircular]: {'MIL-STD-2525E': COUNTRY_CODE_2525E('MIL-STD-2525E p552; APP-6(E) p558')},
    // MIL-STD-2525E sets the Sector 1 modifier alone; APP-6(E) adds field H below it, and FM 1-02.2
    // W - W1 instead. Each standard leaves out what the other two add.
    [TacticalGraphicName.LimitedAccessArea]: {
        'MIL-STD-2525E': {omit: ['additionalInfo', 'startDate', 'endDate'], source: 'MIL-STD-2525E p482; APP-6(E) p461; FM 1-02.2 p176'},
        'APP-6(E)': {omit: ['startDate', 'endDate'], source: 'APP-6(E) p461; FM 1-02.2 p176'},
        'FM 1-02.2': {omit: ['additionalInfo'], source: 'FM 1-02.2 p176; APP-6(E) p461'},
    },
    // MIL-STD-2525E prints a bare CATK; APP-6(E) boxes T beside it.
    [TacticalGraphicName.CounterattackByFire]: {'MIL-STD-2525E': {omit: ['designation'], source: 'MIL-STD-2525E p619; APP-6(E) p681'}},
    // MIL-STD-2525E and FM 1-02.2 box nothing beside P(F) / P(R); APP-6(E) boxes W.
    [TacticalGraphicName.ForwardPassageOfLines]: {'MIL-STD-2525E': {omit: ['startDate', 'endDate'], source: 'MIL-STD-2525E p627; APP-6(E) p703'}},
    [TacticalGraphicName.RearwardPassageOfLines]: {'MIL-STD-2525E': {omit: ['startDate', 'endDate'], source: 'MIL-STD-2525E p627; APP-6(E) p704'}},
    // MIL-STD-2525E letters the lower unit T1/AS, sharing the upper unit's country code; APP-6(E)
    // letters it T1/AS1. Under 2525E the paint repeats the first code on the lower line.
    [TacticalGraphicName.EngineerWorkLine]: {'MIL-STD-2525E': {omit: ['secondCountryCode'], source: 'MIL-STD-2525E p464; APP-6(E) p438'}},
    // MIL-STD-2525E boxes T, H, W - W1 and B (and N); APP-6(E) boxes T alone, and FM 1-02.2 prints
    // the literal and a name. The FM has a rule of its own here because it does not agree with 2525E.
    [TacticalGraphicName.BaseCamp]: {
        'APP-6(E)': {omit: ['additionalInfo', 'startDate', 'endDate', 'echelon'], source: 'APP-6(E) p444; MIL-STD-2525E p468'},
        'FM 1-02.2': {omit: ['additionalInfo', 'startDate', 'endDate', 'echelon'], source: 'FM 1-02.2 p170; MIL-STD-2525E p468'},
    },
    [TacticalGraphicName.GuerrillaBase]: {
        'APP-6(E)': {omit: ['additionalInfo', 'startDate', 'endDate', 'echelon'], source: 'APP-6(E) p445; MIL-STD-2525E p469'},
        'FM 1-02.2': {omit: ['additionalInfo', 'startDate', 'endDate', 'echelon'], source: 'FM 1-02.2 p170; MIL-STD-2525E p469'},
    },
    // MIL-STD-2525E boxes W - W1 alone, beyond PT 2; APP-6(E) boxes T, AM, W and W1 beside the lane.
    // AM is the lane's stated width, text only: the symbol is a single line.
    [TacticalGraphicName.SafeLaneOrGap]: {'MIL-STD-2525E': {omit: ['designation', 'width'], source: 'MIL-STD-2525E p583; APP-6(E) p615'}},
    // MIL-STD-2525E boxes Modifier 1 alone; APP-6(E) adds H above and W below.
    [TacticalGraphicName.MinefieldDynamicDepiction]: {
        'MIL-STD-2525E': {omit: ['additionalInfo', 'startDate', 'endDate'], source: 'MIL-STD-2525E p584; APP-6(E) p617'},
    },
};

/** The rule that applies to a graphic under a standard. FM 1-02.2 takes MIL-STD-2525E's unless it has its own. */
function ruleFor(name: TacticalGraphicName, standard: SymbologyStandard): FieldRule | undefined {
    const rules = FIELD_RULES[name];
    if (!rules) return undefined;
    // The FM is meant to agree with 2525 and, where the plates were compared, boxes these fields as
    // MIL-STD-2525E does (the fire support coordination, coordinated fire and restrictive fire lines,
    // FM pp198-199; the passages of lines, FM p208). An FM rule of its own overrides that.
    return rules[standard] ?? (standard === 'FM 1-02.2' ? rules['MIL-STD-2525E'] : undefined);
}

/** The fields the resolved standard leaves out of this graphic, or none. */
export function omittedFields(name: TacticalGraphicName, order: readonly SymbologyStandard[] = getStandards()): readonly StandardField[] {
    return ruleFor(name, resolveStandard(name, order))?.omit ?? [];
}

/**
 * `properties` without the values the resolved standard does not box. The same object when there is
 * nothing to drop, so the common case allocates nothing.
 */
export function standardProperties<T extends Partial<TacticalGraphicProperties>>(name: TacticalGraphicName, properties: T): T {
    const omit = omittedFields(name);
    if (!omit.length || !omit.some(f => properties[f] !== undefined)) return properties;
    const copy = {...properties};
    for (const f of omit) delete copy[f];
    return copy;
}

/**
 * Every rule, for tests and reports: graphic, standard, omitted fields and source.
 * @internal
 */
export function listFieldRules(): {name: TacticalGraphicName; standard: SymbologyStandard; omit: readonly StandardField[]; source: string}[] {
    return Object.entries(FIELD_RULES).flatMap(([name, byStandard]) =>
        Object.entries(byStandard ?? {}).map(([standard, rule]) => ({name: name as TacticalGraphicName, standard: standard as SymbologyStandard, ...rule!})),
    );
}
