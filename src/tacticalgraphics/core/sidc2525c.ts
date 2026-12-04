/**
 * # MIL-STD-2525C codes
 *
 * MIL-STD-2525C (and 2525B before it) codes a tactical graphic in 15 characters, not digits:
 * coding scheme `G`, identity, category, status, a six-character function ID, then `-`, the
 * echelon, a two-letter country and `X`. Systems built to 2525C still exchange these codes, so
 * this module reads and writes them for the graphics this library draws, through
 * {@link MIL_STD_2525C_CODES}.
 *
 * The table maps each 6-digit entity code to its 2525C key. It was built from Esri's published
 * 2525D-to-legacy mapping (joint-military-symbology-xml, Apache License 2.0, see `NOTICE`) and
 * checked against the MIL-STD-2525C plates where names differ. A graphic whose symbol is newer
 * than 2525C, or that 2525D and E renumbered without a mapping, has no entry rather than a guess.
 * @see parseMilStd2525CSidc
 * @see buildMilStd2525CSidc
 */
import {getEntityCode, listNamesByEntityCode, resolveEntityCode} from './entityCodes';
import type {TacticalGraphicProperties} from './render';
import type {SidcOptions} from './sidc';
import type {TacticalGraphicName} from './type';
import {TacticalGraphicEchelon, TacticalGraphicHostility, TacticalGraphicStatus} from './type';

/**
 * Each entity code's MIL-STD-2525C key: the 10-character code with `-` for identity (position 2)
 * and status (position 4). Keyed by the 6-digit entity code of `GRAPHIC_ENTITY_CODES`.
 *
 * ```ts
 * MIL_STD_2525C_CODES['140300']; // 'G-G-GLP---', phase line
 * ```
 */
export const MIL_STD_2525C_CODES: Readonly<Record<string, string>> = Object.freeze({
    '110100': 'G-G-GLB---',
    '110200': 'G-G-GLL---',
    '120100': 'G-G-SAO---',
    '120200': 'G-G-SAN---',
    '120300': 'G-G-SAT---',
    '120400': 'G-G-GAZ---',
    '140100': 'G-G-GLF---',
    '140200': 'G-G-GLC---',
    '140300': 'G-G-GLP---',
    '140400': 'G-G-DLF---',
    '140500': 'G-G-DLP---',
    '140601': 'G-G-OLKA--',
    '140602': 'G-G-OLKGM-',
    '140603': 'G-G-OLKGS-',
    '140605': 'G-G-PF----',
    '140700': 'G-G-OLF---',
    '140800': 'G-G-OLI---',
    '140900': 'G-G-OLL---',
    '141000': 'G-G-OLT---',
    '141100': 'G-G-OLC---',
    '141200': 'G-G-OLP---',
    '141300': 'G-G-SAA---',
    '141400': 'G-G-SLB---',
    '141500': 'G-G-SLH---',
    '141600': 'G-G-SLR---',
    '141700': 'G-G-SLA---',
    '150100': 'G-G-GAG---',
    '150200': 'G-G-GAA---',
    '150600': 'G-G-GAD---',
    '150700': 'G-G-GAX---',
    '150800': 'G-G-GAL---',
    '150900': 'G-G-GAP---',
    '151000': 'G-G-GAF---',
    '151100': 'G-G-GAY---',
    '151200': 'G-G-DAB---',
    '151202': 'G-G-DABP--',
    '151203': 'G-M-SP----',
    '151204': 'G-T-J-----',
    '151205': 'G-T-Q-----',
    '151300': 'G-G-GAE---',
    '151401': 'G-G-OLAV--',
    '151402': 'G-G-OLAR--',
    '151403': 'G-G-OLAGM-',
    '151404': 'G-G-OLAGS-',
    '151406': 'G-G-PA----',
    '151500': 'G-G-OAA---',
    '151600': 'G-G-OAK---',
    '151700': 'G-G-OAO---',
    '151800': 'G-G-SAE---',
    '151900': 'G-G-OAP---',
    '152000': 'G-G-OAF---',
    '152100': 'G-G-OAS---',
    '152200': 'G-G-GAS---',
    '170100': 'G-G-ALC---',
    '170200': 'G-G-ALL---',
    '170300': 'G-G-ALM---',
    '170500': 'G-G-ALS---',
    '170900': 'G-G-AAH---',
    '171000': 'G-G-AAR---',
    '171600': 'G-G-AAM---',
    '171700': 'G-G-AAML--',
    '171800': 'G-G-AAMH--',
    '171900': 'G-G-AAF---',
    '172000': 'G-G-AAW---',
    '218400': 'G-O-HN----',
    '220100': 'G-O-B-----',
    '220101': 'G-O-BE----',
    '220103': 'G-O-BA----',
    '220105': 'G-O-BT----',
    '220106': 'G-O-BO----',
    '240101': 'G-F-ACAI--',
    '240102': 'G-F-ACAR--',
    '240103': 'G-F-ACAC--',
    '240201': 'G-F-ACFI--',
    '240202': 'G-F-ACFR--',
    '240203': 'G-F-ACFC--',
    '240301': 'G-F-ACNI--',
    '240302': 'G-F-ACNR--',
    '240303': 'G-F-ACNC--',
    '240401': 'G-F-ACRI--',
    '240402': 'G-F-ACRR--',
    '240403': 'G-F-ACRC--',
    '240501': 'G-F-ACPR--',
    '240502': 'G-F-ACPC--',
    '240701': 'G-F-LT----',
    '240702': 'G-F-LTS---',
    '240703': 'G-F-LTF---',
    '240801': 'G-F-AT----',
    '240802': 'G-F-ATR---',
    '240803': 'G-F-ATC---',
    '240805': 'G-F-ATG---',
    '240806': 'G-F-ATS---',
    '240808': 'G-F-ATB---',
    '241001': 'G-F-ACSI--',
    '241002': 'G-F-ACSR--',
    '241003': 'G-F-ACSC--',
    '241101': 'G-F-AZII--',
    '241102': 'G-F-AZIR--',
    '241103': 'G-F-AZIC--',
    '241201': 'G-F-AZXI--',
    '241202': 'G-F-AZXR--',
    '241203': 'G-F-AZXC--',
    '241301': 'G-F-AZCI--',
    '241302': 'G-F-AZCR--',
    '241303': 'G-F-AZCC--',
    '241401': 'G-F-AZFI--',
    '241402': 'G-F-AZFR--',
    '241403': 'G-F-AZFC--',
    '241501': 'G-F-ACDI--',
    '241502': 'G-F-ACDR--',
    '241503': 'G-F-ACDC--',
    '241701': 'G-F-ACBI--',
    '241702': 'G-F-ACBR--',
    '241703': 'G-F-ACBC--',
    '241801': 'G-F-ACVI--',
    '241802': 'G-F-ACVR--',
    '241803': 'G-F-ACVC--',
    '241901': 'G-F-ACZI--',
    '241902': 'G-F-ACZR--',
    '241903': 'G-F-ACZC--',
    '242000': 'G-F-ACT---',
    '242100': 'G-F-AXC---',
    '242200': 'G-F-AXS---',
    '242301': 'G-F-AKBI--',
    '242302': 'G-F-AKBR--',
    '242303': 'G-F-AKBC--',
    '242304': 'G-F-AKPI--',
    '242305': 'G-F-AKPR--',
    '242306': 'G-F-AKPC--',
    '260100': 'G-F-LCF---',
    '260200': 'G-F-LCC---',
    '260300': 'G-F-LCN---',
    '260500': 'G-F-LCR---',
    '260600': 'G-F-LCM---',
    '270100': 'G-M-OGB---',
    '270200': 'G-M-OGZ---',
    '270300': 'G-M-OGF---',
    '270400': 'G-M-OGR---',
    '270501': 'G-M-OEB---',
    '270502': 'G-M-OED---',
    '270503': 'G-M-OEF---',
    '270504': 'G-M-OET---',
    '270601': 'G-M-BDE---',
    '270602': 'G-M-BDD---',
    '270603': 'G-M-BDI---',
    '270707': 'G-M-OFD---',
    '270800': 'G-M-OFA---',
    '271000': 'G-M-OU----',
    '271100': 'G-M-OFG---',
    '271201': 'G-M-ORP---',
    '271202': 'G-M-ORS---',
    '271203': 'G-M-ORA---',
    '271204': 'G-M-ORC---',
    '271300': 'G-M-BCA---',
    '271500': 'G-M-BCE---',
    '271600': 'G-M-BCD---',
    '271700': 'G-M-NB----',
    '271800': 'G-M-NC----',
    '271900': 'G-M-NR----',
    '272100': 'G-M-NM----',
    '272200': 'G-M-NL----',
    '280100': 'G-M-OS----',
    '282003': 'G-M-OHO---',
    '290100': 'G-M-OGL---',
    '290201': 'G-M-OADU--',
    '290202': 'G-M-OADC--',
    '290203': 'G-M-OAR---',
    '290301': 'G-M-OWU---',
    '290302': 'G-M-OWS---',
    '290303': 'G-M-OWD---',
    '290304': 'G-M-OWA---',
    '290305': 'G-M-OWL---',
    '290306': 'G-M-OWH---',
    '290307': 'G-M-OWCS--',
    '290308': 'G-M-OWCD--',
    '290309': 'G-M-OWCT--',
    '290400': 'G-M-OMC---',
    '290500': 'G-M-OT----',
    '290600': 'G-M-BCL---',
    '290700': 'G-M-BCF---',
    '290800': 'G-M-BCR---',
    '290900': 'G-M-SL----',
    '291000': 'G-M-SW----',
    '310100': 'G-S-AD----',
    '310200': 'G-S-AE----',
    '310300': 'G-S-AR----',
    '310400': 'G-S-AH----',
    '310500': 'G-S-ASR---',
    '310600': 'G-S-ASB---',
    '310700': 'G-S-ASD---',
    '330100': 'G-S-LCM---',
    '330200': 'G-S-LCH---',
    '330300': 'G-S-LRM---',
    '330400': 'G-S-LRA---',
    '340100': 'G-T-B-----',
    '340200': 'G-T-H-----',
    '340300': 'G-T-Y-----',
    '340400': 'G-T-C-----',
    '340500': 'G-T-X-----',
    '340600': 'G-T-K-----',
    '340700': 'G-T-KF----',
    '340800': 'G-T-L-----',
    '340900': 'G-T-D-----',
    '341000': 'G-T-T-----',
    '341100': 'G-T-F-----',
    '341200': 'G-T-A-----',
    '341300': 'G-T-AS----',
    '341400': 'G-T-I-----',
    '341500': 'G-T-E-----',
    '341600': 'G-T-N-----',
    '341700': 'G-T-O-----',
    '341800': 'G-T-P-----',
    '341900': 'G-T-R-----',
    '342000': 'G-T-M-----',
    '342100': 'G-T-S-----',
    '342201': 'G-T-UC----',
    '342202': 'G-T-UG----',
    '342203': 'G-T-US----',
    '342300': 'G-T-Z-----',
    '342400': 'G-T-W-----',
    '342500': 'G-T-WP----',
});

/** Keys that 2525C files a second time, under another branch, for the same symbol. Read, never written. */
const ALTERNATE_KEYS: Readonly<Record<string, string>> = {
    'G-G-DAE---': '151300',
    'G-G-OLAA--': '151401',
};

const ENTITY_BY_KEY: Readonly<Record<string, string>> = {
    ...Object.fromEntries(Object.entries(MIL_STD_2525C_CODES).map(([entity, key]) => [key, entity])),
    ...ALTERNATE_KEYS,
};

/** Table B-I, position 2, in the reality context. */
const IDENTITY_LETTER: Readonly<Record<TacticalGraphicHostility, string>> = {
    [TacticalGraphicHostility.pending]: 'P',
    [TacticalGraphicHostility.unknown]: 'U',
    [TacticalGraphicHostility.assumedFriend]: 'A',
    [TacticalGraphicHostility.friend]: 'F',
    [TacticalGraphicHostility.neutral]: 'N',
    [TacticalGraphicHostility.suspectJoker]: 'S',
    [TacticalGraphicHostility.hostileFaker]: 'H',
};

/** Table B-I's exercise identities. Joker and faker are the exercise suspect and hostile. */
const EXERCISE_IDENTITY_LETTER: Readonly<Record<TacticalGraphicHostility, string>> = {
    [TacticalGraphicHostility.pending]: 'G',
    [TacticalGraphicHostility.unknown]: 'W',
    [TacticalGraphicHostility.assumedFriend]: 'M',
    [TacticalGraphicHostility.friend]: 'D',
    [TacticalGraphicHostility.neutral]: 'L',
    [TacticalGraphicHostility.suspectJoker]: 'J',
    [TacticalGraphicHostility.hostileFaker]: 'K',
};

const invert = (table: Readonly<Record<TacticalGraphicHostility, string>>) =>
    Object.fromEntries(Object.entries(table).map(([hostility, letter]) => [letter, hostility as TacticalGraphicHostility]));
const HOSTILITY_BY_LETTER: Readonly<Record<string, TacticalGraphicHostility>> = invert(IDENTITY_LETTER);
const EXERCISE_HOSTILITY_BY_LETTER: Readonly<Record<string, TacticalGraphicHostility>> = invert(EXERCISE_IDENTITY_LETTER);

/** Table B-II, position 12. Position 11 is `-` for a graphic. */
const ECHELON_LETTER: Readonly<Partial<Record<TacticalGraphicEchelon, string>>> = {
    [TacticalGraphicEchelon.teamCrew]: 'A',
    [TacticalGraphicEchelon.squad]: 'B',
    [TacticalGraphicEchelon.section]: 'C',
    [TacticalGraphicEchelon.platoonDetachment]: 'D',
    [TacticalGraphicEchelon.companyBatteryTroop]: 'E',
    [TacticalGraphicEchelon.battalionSquadron]: 'F',
    [TacticalGraphicEchelon.regimentGroup]: 'G',
    [TacticalGraphicEchelon.brigade]: 'H',
    [TacticalGraphicEchelon.division]: 'I',
    [TacticalGraphicEchelon.corpsMef]: 'J',
    [TacticalGraphicEchelon.army]: 'K',
    [TacticalGraphicEchelon.armyGroupFront]: 'L',
    [TacticalGraphicEchelon.regionTheater]: 'M',
    [TacticalGraphicEchelon.command]: 'N',
};
const ECHELON_BY_LETTER: Readonly<Record<string, TacticalGraphicEchelon>> = Object.fromEntries(
    Object.entries(ECHELON_LETTER).map(([echelon, letter]) => [letter, echelon as TacticalGraphicEchelon]),
);

/** Positions 13-14: an ISO 3166-1 two-letter country (B.5.2.1). */
const COUNTRY = /^[A-Z]{2}$/;

/** 10 or 15 characters; `*` and `-` stand for an unstated position. */
const CODE_PATTERN = /^[A-Za-z0-9*-]{10}([A-Za-z0-9*-]{5})?$/;

/** The properties a 2525C code is built from. */
export type MilStd2525CSidcProperties = Pick<TacticalGraphicProperties, 'name' | 'hostility' | 'exercise' | 'status' | 'echelon' | 'countryCode'>;

/**
 * How {@link buildMilStd2525CSidc} writes a code. 2525C has letters for reality and exercise only,
 * so a `simulation` context is written as reality.
 */
export type MilStd2525CSidcOptions = Pick<SidcOptions, 'defaultIdentity' | 'context'>;

/**
 * A graphic's 15-character MIL-STD-2525C code, or `undefined` when 2525C has no code for it.
 *
 * ```ts
 * buildMilStd2525CSidc({name: TacticalGraphicName.PhaseLine, hostility: TacticalGraphicHostility.hostileFaker});
 * // 'GHGPGLP-------X'
 * ```
 *
 * Status is `A` for planned and `P` for present. The echelon goes in position 12 and a two-letter
 * country in 13-14 when the graphic has them; anything else is `-`. Position 15 is `X`.
 */
export function buildMilStd2525CSidc(props: MilStd2525CSidcProperties, options: MilStd2525CSidcOptions = {}): string | undefined {
    const entity = getEntityCode(props.name);
    const key = entity == null ? undefined : MIL_STD_2525C_CODES[entity];
    if (!key) return undefined;
    const exercise = (options.context ?? (props.exercise ? 'exercise' : 'reality')) === 'exercise';
    const hostility = props.hostility ?? options.defaultIdentity ?? TacticalGraphicHostility.friend;
    const identity = (exercise ? EXERCISE_IDENTITY_LETTER : IDENTITY_LETTER)[hostility];
    const status = props.status === TacticalGraphicStatus.planned ? 'A' : 'P';
    const echelon = (props.echelon && ECHELON_LETTER[props.echelon]) || '-';
    const country = props.countryCode?.toUpperCase() ?? '';
    return key[0] + identity + key[2] + status + key.slice(4) + '-' + echelon + (COUNTRY.test(country) ? country : '--') + 'X';
}

/** Whether a string has the shape of a 2525C code {@link parseMilStd2525CSidc} reads: 10 or 15 characters. */
export function isMilStd2525CSidc(code: string): boolean {
    return CODE_PATTERN.test(code.trim());
}

/** The properties a 2525C code gives a graphic, ready for `startDrawing` or a feature. */
export type MilStd2525CGraphicProperties = Pick<
    TacticalGraphicProperties,
    'hostility' | 'identityStated' | 'exercise' | 'status' | 'echelon' | 'countryCode'
>;

/** A 2525C code read by {@link parseMilStd2525CSidc}. Positions count from 1. */
export interface ParsedMilStd2525CSidc {
    /** The 10-character key, with `-` in positions 2 and 4, as {@link MIL_STD_2525C_CODES} holds it. */
    key: string;
    /** The entity code the key stands for, or `undefined` when this library has no graphic for it. */
    entity: string | undefined;
    /** Position 2, as a hostility. */
    identity: TacticalGraphicHostility | undefined;
    /** Whether position 2 is one of the exercise identities. */
    exercise: boolean;
    /** Position 4: `A` (anticipated) and `S` (suspected) read as planned, anything else as present. */
    status: TacticalGraphicStatus;
    /** Position 12. */
    echelon: TacticalGraphicEchelon | undefined;
    /** Positions 13-14, when they hold two letters. */
    countryCode: string | undefined;
    /** The graphic, when the code is one this library draws. */
    name: TacticalGraphicName | undefined;
    /** Every graphic this library draws for the code. */
    candidates: TacticalGraphicName[];
    /** What the code gives the graphic. */
    properties: MilStd2525CGraphicProperties;
}

/**
 * Reads a MIL-STD-2525C (or 2525B) tactical graphic code of 10 or 15 characters. The reverse of
 * {@link buildMilStd2525CSidc}.
 *
 * ```ts
 * const parsed = parseMilStd2525CSidc('GHGPGLP-------X');
 * // parsed.name: PhaseLine
 * // parsed.properties: {hostility: hostileFaker, identityStated: true, status: present}
 * ```
 *
 * `name` is `undefined` for a code this library does not draw; the other fields are read all the same.
 * @throws When `code` is not 10 or 15 characters of letters, digits, `-` and `*`.
 */
export function parseMilStd2525CSidc(code: string): ParsedMilStd2525CSidc {
    const upper = code.trim().toUpperCase();
    if (!CODE_PATTERN.test(upper)) throw new Error(`2525C code: expected 10 or 15 characters, got "${code}"`);
    const key = `${upper[0]}-${upper[2]}-${upper.slice(4, 10).replace(/\*/g, '-')}`;
    const entity = ENTITY_BY_KEY[key];
    const exerciseIdentity = EXERCISE_HOSTILITY_BY_LETTER[upper[1]];
    const identity = HOSTILITY_BY_LETTER[upper[1]] ?? exerciseIdentity;
    const exercise = exerciseIdentity !== undefined;
    const status = upper[3] === 'A' || upper[3] === 'S' ? TacticalGraphicStatus.planned : TacticalGraphicStatus.present;
    const echelon = upper.length === 15 ? ECHELON_BY_LETTER[upper[11]] : undefined;
    const country = upper.slice(12, 14);
    const countryCode = upper.length === 15 && COUNTRY.test(country) ? country : undefined;
    const properties: MilStd2525CGraphicProperties = {
        ...(identity ? {hostility: identity, identityStated: true} : {}),
        ...(exercise ? {exercise: true} : {}),
        status,
        ...(echelon ? {echelon} : {}),
        ...(countryCode ? {countryCode} : {}),
    };
    return {
        key,
        entity,
        identity,
        exercise,
        status,
        echelon,
        countryCode,
        name: entity == null ? undefined : resolveEntityCode(entity)?.name,
        candidates: entity == null ? [] : [...listNamesByEntityCode(entity)],
        properties,
    };
}
