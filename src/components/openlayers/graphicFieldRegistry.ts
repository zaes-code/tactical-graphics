/**
 * Declarative per-graphic field registry.
 *
 * Each entry in GRAPHIC_FIELDS declares which data fields are relevant for
 * a given graphic. The Feature Properties modal reads this to decide which
 * inputs to render, replacing the old scattered feature-flag approach
 * (graphicType / hasEchelon / hasCountryCode).
 *
 * Adding a new graphic: add one entry below pointing at an existing profile
 * constant or a custom GraphicFieldSet literal. The Record type ensures
 * every TacticalGraphicName is covered at compile time.
 */

import {TacticalGraphicName, hasRadiusReadout, omittedFields, supportsHostility} from '@zaes/tactical-graphics';
import type {StandardField} from '@zaes/tactical-graphics';

// ── Public type ───────────────────────────────────────────────────────────────

export type GraphicFieldSet = {
    /**
     * Primary name / identifier shown on the graphic — field T, `labels.designation`.
     *
     * The flag keeps its own name: it says which INPUT the dialog offers, which is not
     * quite the same question as what the amplifier is called.
     */
    identifier1: boolean;
    /** Second identifier — the graphic's lower/second designation. */
    identifier2: boolean;
    /**
     * Country code inputs — **one per designation this graphic offers.**
     *
     * Separate from `identifier2` because the two do not travel together. Final protective
     * fire is the graphic that proves the split: it takes a second designation and no
     * country code at all, and while the two shared a flag it was offered two boxes nothing
     * would ever draw.
     *
     * ## How many boxes to render
     *
     * A code pairs with a designation — the paints compose `designation + countryCode` and
     * `secondDesignation + secondCountryCode` — so the count follows the designations:
     *
     * ```
     * countryCode        countryCodes
     * secondCountryCode  countryCodes && identifier2
     * ```
     *
     * The first code belongs to the *first* designation, not the second. A host that renders
     * both boxes off this one flag puts an "other country code" on the fire-support areas,
     * which carry `T2 ( AS )` and no second name and would never draw it — the same defect
     * the split was made to fix, one level down.
     *
     * @see countryCodePairing.test.ts, which pins the pairing for every graphic
     */
    countryCodes: boolean;
    /**
     * `false` takes the second country code box away where `countryCodes` and `identifier2` would
     * offer it. Set by the standards order, never by hand: MIL-STD-2525E's engineer work line gives
     * both units one country code, so the lower line repeats the first. Absent means offered.
     */
    secondCountryCode?: boolean;
    /**
     * Field H — additional information, where the plate sets it *beside* the designation
     * rather than instead of it. @see TacticalGraphicProperties.additionalInfo
     */
    additionalInfo: boolean;
    /** Start date/time (labels.startDate). */
    dtg1: boolean;
    /** End date/time (labels.endDate). */
    dtg2: boolean;
    hostility: boolean;
    /** Confidence — always shown conditionally when hostility = hostile/faker; no separate flag needed. */
    status: boolean;
    /** Echelon selector (BattlePosition, StrongPoint, Boundary). */
    echelon: boolean;
    /** Mine-type selector (the two mine areas). @see TacticalGraphicMineType */
    mineType: boolean;
    /**
     * Sector 1 mobility selector -- APP-06 Table 8-24's `MOBILITY` category.
     *
     * Three graphics, because the table's Remarks column names three: limited access
     * area, restricted terrain, severely restricted terrain. @see TacticalGraphicMobility
     */
    mobility: boolean;
    /**
     * Sector 2 terrain selector -- APP-06 Table 8-25. The restricted-terrain pair only;
     * the limited access area's Template has no box for one. @see TacticalGraphicTerrain
     */
    terrain: boolean;
    /** Route direction selector (Route / MSR / ASR). */
    direction: boolean;
    /** Min altitude inputs (airspace graphics). */
    altitude1: boolean;
    /** Max altitude inputs (airspace graphics). */
    altitude2: boolean;
    /** Width field (Airspace Area). */
    width: boolean;
    /**
     * Whether that width is **typed rather than measured**.
     *
     * A corridor's width is read off the map — the rails are that far apart — so the dialog
     * shows it as a read-out and offers no input, because a second way to set it would have
     * to be kept in step with the drag that already sets it. The multiple-strike safe
     * distance zone is the other way round: its width is the standoff its outer ring is
     * derived FROM, so nothing measures it and it has to be typed.
     *
     * The dialog cannot tell the two apart on its own. It gates on whether a width is
     * present, and both kinds are present, so a typed width was rendering as a label the
     * operator could read and not change.
     */
    widthTyped?: boolean;
    /** Rectangle length in meters — only the rectangular target carries one. */
    length: boolean;
    /**
     * Target attitude — amplifier `AN`, the bearing the rectangle's long axis lies along.
     *
     * Only the rectangular target, whose plate builds the whole box from amplifiers rather
     * than from anchor points, so the orientation has nowhere else to come from. Backed by
     * `rotation` in degrees rather than a field of its own: the plate quotes AN in mils,
     * but it is the same physical quantity, and a parallel field for it would be the
     * mistake `isDarkMode` was. @see RectangularTarget
     */
    attitude: boolean;
    /** Circle radius in meters — the graphics an operator resizes by a radius. */
    radius: boolean;
    /** Grids field (Airspace Coordination Area). */
    grids: boolean;
    /** Used for FinalProtectiveFire */
    weapon: boolean;
    /**
     * Multi-band weapon/sensor range fan editor (bands list + altitude per
     * band; sector graphic also gets left/right azimuth fields). Only the
     * two range fan graphics consume this — every other graphic stays
     * unaffected.
     */
    rangeFan: boolean;
    /**
     * How many bands the fan editor offers, when the plate fixes the number.
     *
     * Omitted, the editor is what `rangeFan` has always been: a list an operator adds rings to
     * and removes them from, which is right for the two weapon/sensor fans — their plates
     * draw an arbitrary stack of arcs.
     *
     * **200700 is not that graphic.** Its Size/Shape names four numbers and exactly two of
     * them are ranges — *"a search axis azimuth, a start range, a stop range, and a stop
     * relative bearing"* — so an "add range band" button offers a third ring the standard
     * has no reading for. Setting this to 2 renders one row per named range, labelled, with
     * no add, no remove, and none of the per-band altitude and label the fans carry.
     *
     * The storage is unchanged either way: `labels.rangeFan.bands`, first band to last.
     */
    fixedBands?: number;

    /**
     * The sector's opening is **one symmetric angle**, not a left and a right bearing per
     * ring — 200700 alone.
     *
     * Its Size/Shape names *"a stop relative bearing"*, singular, and the plate says it is
     * "an equal angle either side of the search axis". The range-fan editor's default is the
     * weapon fans' shape: two absolute azimuths on every band, which for a two-ring 200700 is
     * four fields stating one number four times over — and nothing stops an operator typing four
     * that disagree.
     *
     * Set, the editor offers one **Stop Relative Bearing** instead and the axis field is
     * named for what the plate calls it. The storage is unchanged: the half-angle is written
     * onto every band as a symmetric `leftAzimuthDeg` / `rightAzimuthDeg` pair, which is what
     * the generator reads — and it re-centres the pair on the axis, so only the angle between
     * them survives. @see RadarSearchDoctrine.frame, setRadarHalfAngle
     */
    stopRelativeBearing?: boolean;

    /**
     * A switch that hides the boundary, leaving the label and T — zone of fire (242600)
     * alone, whose Note 2 asks for it. @see TacticalGraphicProperties.hideBoundary
     */
    boundarySwitch?: boolean;
};

// ── Helper ────────────────────────────────────────────────────────────────────

function f(
    identifier1: boolean,
    identifier2: boolean,
    dtg1: boolean,
    dtg2: boolean,
    status: boolean,
    extra: Partial<
        Pick<
            GraphicFieldSet,
            | 'additionalInfo'
            | 'countryCodes'
            | 'echelon'
            | 'mineType'
            | 'mobility'
            | 'terrain'
            | 'direction'
            | 'altitude1'
            | 'altitude2'
            | 'width'
            | 'widthTyped'
            | 'length'
            | 'attitude'
            | 'radius'
            | 'grids'
            | 'weapon'
            | 'rangeFan'
            | 'boundarySwitch'
        >
    > = {},
): GraphicFieldSet {
    return {
        identifier1,
        identifier2,
        additionalInfo: false,
        countryCodes: false,
        dtg1,
        dtg2,
        // Not a per-graphic choice — see supportsHostility(). getGraphicFields
        // overwrites this; the value here is only a placeholder for the type.
        hostility: false,
        status,
        echelon: false,
        mineType: false,
        mobility: false,
        terrain: false,
        direction: false,
        altitude1: false,
        altitude2: false,
        width: false,
        length: false,
        attitude: false,
        radius: false,
        grids: false,
        weapon: false,
        rangeFan: false,
        ...extra,
    };
}

// ── Named profiles ────────────────────────────────────────────────────────────

/** Shape with no user-facing label (forms of maneuver, range fans, etc.). */
const SHAPE_ONLY = f(false, false, false, false, false);
const SHAPE_AND_DTG = f(false, false, true, true, false);
/** One date-time group and nothing else: the retrograde tasks whose plate boxes a lone W. */
const SHAPE_AND_W = f(false, false, true, false, false);

/**
 * Safe lane or gap (APP-06 290600): `T` / `AM` / `W` / `W1`, stacked beside the lane.
 *
 * The width is the amplifier `AM` and is a *stated* number, not something a drag
 * produces -- the plate's Example reads `4.5M` beside a lane whose drawn width is
 * nothing at all, because the symbol is a single line. This is the whole of what
 * separates it from the passage lane, which shares its outline and letters only the two
 * dates. @see SafeLaneOrGap
 */
const SAFE_LANE = f(true, false, true, true, false, {width: true});
/** The plain lines that carry a designation and a status, and no dates. */
const GENERIC_LINE = f(true, false, false, false, true);

/**
 * Named area of interest, line form (APP-06 142000): `NAI T/AS`.
 *
 * The designation and a country code, set apart by a slash rather than bracketed --
 * the decision line's form, not the fire-support family's. The *area* form (120200)
 * letters no country code at all, which is why this is its own profile rather than a
 * shared one.
 */
const NAI_LINE = f(true, false, false, false, true, {countryCodes: true});

/**
 * Line, generic (APP-06 110400): the designation and the date-time group, both ends.
 *
 * Its Template sets **T** above each end of the line and **W - W1** below each, which is
 * exactly what `defaultLinePaint` already draws — the fields were simply not offered, so a
 * user could see the shape and never fill in the only two amplifiers it has. The status is
 * not among them.
 */
const LINE_GENERIC = f(true, false, true, true, false, {additionalInfo: true});

/**
 * Obstacle line: identifier only.
 *
 * No status. `obstacleLineStyleFunc` never reads it — the graphic has no planned form to
 * dash — so offering the control put a setting in the dialog that changed nothing on the
 * map, which is the same trap "Label Plate" was.
 */
const OBSTACLE_LINE = f(true, false, false, false, false);
/**
 * Minefield, dynamic depiction (APP-06 270707): field H, one date-time group, and the
 * Table 8-24 mine type.
 *
 * The Template carries no `T`, so there is no designation to type — the box in the middle
 * is Sector 1, which is the mine type drawn rather than typed. `W` is a single
 * self-destruct DTG and there is no `W1` beside it.
 * @see mineFillPaint
 */
const MINE_AREA_DYNAMIC = f(false, false, true, false, false, {mineType: true, additionalInfo: true});

/**
 * Mined area and mined area, fenced (APP-06 270800, 270801): field H and the mine type,
 * and nothing else.
 *
 * The same Template as the dynamic depiction minus the date — these are marked minefields
 * rather than scatterable ones, so there is no self-destruct time to post. A `startDate` arriving on a restored or imported graphic still draws;
 * what is gone is the control that invites one.
 *
 * **One set for both**, because the two plates letter the same boxes: 270800 and 270801
 * differ in the wire on the outline and in nothing a field can carry.
 */
/**
 * The maritime bearing lines (APP-06 220100-220108): field H, and nothing else.
 *
 * Their Template letters exactly two things — the type letter at the midpoint, which is the
 * symbol rather than an amplifier, and one `H` box beside point 2. The Examples fill that
 * box with a contact identifier: `MSL` on the EW line, `L3-ACT` on the acoustic pair,
 * `PAT-1` on the jammer and the RDF. No designation, no dates, no country code.
 */
const BEARING_LINE = f(false, false, false, false, false, {additionalInfo: true});

/**
 * The navigational rhumb line (APP-06 220109): `T` and `AN`, and it is the only line in the
 * library to letter a bearing.
 *
 * *"Amplifier AN is to be displayed at the midpoint of the line and parallel to the line and
 * to the North/West of the line. Amplifier T is to be displayed within a box and should be
 * oriented upright and on the opposite side of the line from amplifier AN."* `AN` maps to
 * `attitude`, the same field the rectangular target reads it into.
 *
 * **`attitude` is declared, but nothing here or in either holder stamps a `rotation` for it
 * to read, and that is deliberate.** The rectangular target has an attitude because an edge
 * handle swings one; a two-point line has no rotation *state* — its bearing is its geometry,
 * and the paint derives and draws it on every render rather than waiting to be told. @see
 * rhumbBearing, and the plate's own Orientation clause: "orientation is determined by the
 * order in which the anchor points are entered".
 *
 * So the flag says the true thing — the graphic carries `AN`, which is what the conformance
 * audit asks — while the dialog's attitude row stays hidden, being guarded on a defined
 * `measured.rotation`. There is no dead UI, and the day a holder does stamp one the row
 * appears by itself. The alternative was a stamp in *two* places, because the two engines
 * fill `measured` from different ends of the same bag; that asymmetry is how six parity
 * defects got in.
 */
const RHUMB_LINE = f(true, false, false, false, false, {attitude: true});

const MINE_AREA = f(false, false, false, false, false, {mineType: true, additionalInfo: true});

/**
 * Restricted terrain and severely restricted terrain (APP-06 152400, 152500).
 *
 * Sector 1, Sector 2 and field H -- and **nothing else**, which is the whole Template.
 * There is no `T` box, no status form, and no identity: the pair describe ground, so they
 * are exempt in `supportsHostility` and `getGraphicFields` clears the flag anyway. The
 * plate's note is explicit about H: *"Field H must be displayed and contain the cause of
 * the restriction."*
 */
const SECTOR_MODIFIER_TERRAIN = f(false, false, false, false, false, {
    mobility: true,
    terrain: true,
    additionalInfo: true,
});

/**
 * Limited access area (APP-06 151100, FM 1-02.2 table 5-5).
 *
 * Sector 1 and field H. The two standards draw the same symbol with *different* amplifiers
 * under the Sector 1 box -- APP-06 sets field H there and FM sets `W - W1` -- and the
 * graphic follows APP-06: one box, one field, rather than a stack carrying both readings
 * of the same box.
 *
 * No designation either: the `LAA` above the modifier is the symbol's own literal, printed
 * by both plates, not something an operator types.
 */
// H is APP-6(E)'s and W - W1 the FM's; the standards order offers one or neither.
const LIMITED_ACCESS_AREA = f(false, false, true, true, false, {
    mobility: true,
    additionalInfo: true,
});
/**
 * Decision line: the designation, and nothing else.
 *
 * APP-06 110500 writes the end-of-line information as `T/AS` and the Example renders it
 * `1X/007`, so the paint still joins two fields with a slash when both are set. The dialog
 * offers only the first: the second half is not something this program's operators fill in,
 * and a control nobody uses is a control that gets filled in by accident. Setting
 * `secondDesignation` on a restored or imported graphic still draws it.
 */
/** Decision line: `T/AS` — the designation and its country code, slash-separated. */
const DECISION_LINE = f(true, false, false, false, false, {countryCodes: true});
/**
 * Mobility corridor (APP-06 142100): field **H** plus the echelon its own note makes mandatory.
 *
 * The Template is `H` over `B` with no `T`, and the example is "SMALL DITCHES" — a
 * description of the going rather than a name, which is field H's job. It offered
 * `identifier1` instead; the paint read `designation` while its own comment called the
 * amplifier H.
 *
 * Strong point has the same two amplifiers the other way round — a real `T` with `B` under
 * it — so the two look alike here and are not. @see mobilityCorridorPaint
 */
const MOBILITY_CORRIDOR = f(false, false, false, false, false, {additionalInfo: true, echelon: true});

/**
 * The fire-support lines whose plate pairs the designation with a country code.
 *
 * APP-06 letters these `T2 ( AS )`. The designation stays in `identifier1` — a second
 * designation with no first means nothing to an operator, the same call as the fire-support
 * *areas* — and the country code joins it.
 *
 * The no fire line and the restrictive fire line joined, which settles the
 * open question this note used to carry: they share the plate and they take the same
 * change. `FIRE_SUPPORT_LINE` is now the profile for the lines that have no `AS` box.
 */
const FIRE_SUPPORT_LINE_WITH_COUNTRY = f(true, false, true, true, true, {countryCodes: true});
/** Phase line: primary identifier at each end, no date. */
const PHASE_LINE = f(true, false, false, false, false);
/** Boundary: dual identifier with country codes + echelon. */
const BOUNDARY = f(true, true, false, false, true, {echelon: true, countryCodes: true});
/** Route control measure: identifier + direction selector. */
const ROUTE = f(true, false, false, false, true, {direction: true});

/** Generic area: identifier + dates. */
const NAME_FIELD_ONLY = f(true, false, false, false, false);

/**
 * The action areas — JTAA, SAA and SGAA (APP-06 150501-150503).
 *
 * One Template serves all three: the literal and **T** on the first line, **W - W1** on
 * the second, and an `N` at the area's west and east edges when it is hostile. So the
 * fields are the designation and the two dates; the N is not an input, it is the
 * affiliation.
 */
const ACTION_AREA = f(true, false, true, true, false);

/**
 * Area, generic (120700): the same block with **H beside T** on the first line.
 */
const AREA_GENERIC = f(true, false, true, true, false, {additionalInfo: true});

/** The airfield zone (120400) carries field H and nothing else. */
const AIRFIELD_ZONE = f(false, false, false, false, false, {additionalInfo: true});

/** Human terrain (370100): the literal `HT` with H under it. No designation. */
const HUMAN_TERRAIN = f(false, false, false, false, false, {additionalInfo: true});

/** The PsyOps zones: H over T beside the speaker, and W - W1 outside the upper left. */
const PSYOPS_ZONE = f(true, false, true, true, false, {additionalInfo: true});

/**
 * Obstacle free / restricted area: T over W - W1, inside the toothed ring.
 * Both are time-bounded by definition — an obstacle restriction is imposed for a
 * period — so the two DTGs are part of the symbol rather than an optional extra.
 */
const OBSTACLE_AREA = f(true, false, true, true, false);
const AREA_SIMPLE = f(true, false, false, false, true);
/** An area whose plate prints only its own literal: the status, and no designation. */
const AREA_STATUS_ONLY = f(false, false, false, false, true);
/**
 * Free fire / no fire / restrictive fire area (APP-06 2402xx, 2403xx, 2404xx).
 *
 * The plate template is `T2 ( AS )` — the establishing formation and its country, with no
 * plain `T` at all: `FFA / 2AD (DEU)`, `NFA / 52ID (GBR)`, `RFA / 1ID (FRA)`. A second
 * designation with no first makes no sense to an operator, so the text goes in
 * `identifier1` and the country beside it, the same way field `AP` already routes to the
 * designation on the target graphics.
 *
 * Position area for artillery looks identical on this side of the registry but is *not*
 * this shape — its plate really is a plain `T` (`3BCT`) with no country field. It has its
 * own constant so the two cannot drift back together.
 */
const FIRE_SUPPORT_AREA = f(true, false, true, true, true, {countryCodes: true});

/** Position area for artillery (APP-06 2405xx): `T` over `W - W1`, no country code. */
const POSITION_AREA_ARTILLERY = f(true, false, true, true, true);

/**
 * Airspace coordination area (APP-06 240101/240102/240103) — **two designations**.
 *
 * Both publications give this symbol a second name field; they simply letter it differently,
 * APP-06 as `T2` and FM 1-02.2 as `T1`. Either way the operator gets two boxes, so it is
 * `identifier1` + `identifier2` here.
 *
 * An earlier comment on the engagement-zone constant claimed the FM template listed no
 * second identifier for ACAs. That was wrong, and it was attached to a constant the ACAs
 * do not even use. Takes its extras as an argument because the rectangular variant is the
 * only one with a width.
 */
const AIRSPACE_COORDINATION_AREA = (extra: {width: boolean; altitude1: boolean; altitude2: boolean; grids: boolean}) =>
    f(true, true, true, true, true, extra);

/** Air corridor: identifier + dates (operationally time-bounded). */
const AIR_CORRIDOR = f(true, false, true, true, false, {width: true, altitude1: true, altitude2: true});
/**
 * Engagement and control zones — FEZ, JEZ, MEZ, HIMEZ, LOMEZ, SHORADEZ, WEZ, WFZ, ROZ,
 * UA-ROZ, HIDACZ, AAR-ROZ: identifier + dates + altitude.
 *
 * **Despite the name, the airspace coordination areas do not use this** — they carry a
 * second designation and are declared individually below. Every plate in this group was
 * checked against APP-06 Chapter 8 and shows `T`, `X`, `X1`, `W`, `W1` and nothing else,
 * which is what the name once claimed on the ACAs' behalf and got wrong.
 */
const ENGAGEMENT_ZONE = f(true, false, true, true, true, {width: false, altitude1: true, altitude2: true});

/**
 * Movement arrow (axis of advance, direction of attack) and retrograde task.
 * FM Table 5-9 construct examples show T (name) and W/W1 (dates).
 * FM Table 5-12 note (retrograde): "W and W1 are optional amplifiers."
 */
const MOVEMENT_ARROW = f(true, false, true, true, false);

/**
 * The axis-of-advance arrows, which are `MOVEMENT_ARROW` plus the **width read-out**.
 *
 * Separate from it because the three direction-of-attack graphics share that preset and carry
 * no width of their own: `width` without a value renders as the *typed input* rather than the
 * read-out, so handing it to them would have added an input that changes nothing.
 *
 * `widthTyped` is deliberately off. The figure is derived from the base's last coordinate on
 * the way to the dialog rather than filed beside it, so there is nothing to type into and
 * nothing to keep in step with the geometry. @see widthFromBase, carriesWidthPointInBase
 */
const AXIS_ARROW = f(true, false, true, true, false, {width: true});

/** Movement symbol with identifier only (no dates): crossing sites, convoys, etc. */
const MOV = f(true, false, false, false, false);

/**
 * The two counter-attacks: an identifier, and the **width read-out** the axis family shows.
 *
 * `width` without `widthTyped`, which is the panel's read-out form: the figure is derived from
 * the base's last coordinate on the way to the dialog rather than filed beside it, so there is
 * nothing to type into and nothing to keep in step. @see widthFromBase
 */
const COUNTERATTACK = f(true, false, false, false, false, {width: true});

/**
 * Avenue of approach (APP-06 152300): the designation, and **no date-time group**.
 *
 * Its Template carries `AA` with field `T` beside it, a field `H` set apart from the arrow,
 * and field `N` twice down the tail. There is no `W` or `W1` anywhere on it — the graphic
 * had been sharing `MOVEMENT_ARROW`, which offers both, because it is built from the same
 * arrow as the axes of advance.
 *
 * Field H is *not* offered yet: the plate's note says it "should be movable to avoid
 * obscuring key geographic information", and a movable amplifier is a placement decision
 * rather than a flag. Field N is per-vertex, which this schema does not express.
 */
/** Avenue of approach: the literal `AA`, field T beside it, and field H set outside. */
const AVENUE_OF_APPROACH = f(true, false, false, false, false, {additionalInfo: true, width: true});

/**
 * Tactical mission task (Chapter 6).
 * FM 1-02.2 line 356: "they do not use modifiers or amplifiers."
 */
const MISSION_TASK = SHAPE_ONLY;

/**
 * Target acquisition area (Table 5-26).
 * FM template: T (identifier), AM (width/range), W, W1 (dates).
 */
const TARGET_ACQUISITION_AREA = f(true, false, true, true, false);

/** Area with echelon modifier (BattlePosition, StrongPoint). */
const ECH = f(true, false, false, false, true, {echelon: true});

/**
 * The 18 rectangular zones carry a **width in meters** on top of their family's
 * amplifiers. FM 1-02.2 table 5-24 draws it as an `AM` arrow down the edge labelled
 * "Width (M)", and APP-06 states it in words. It is an input rather than a printed
 * label: FM's own construct examples show only the designation and the DTGs.
 *
 * Spread onto each entry rather than added to `FIRE_SUPPORT_AREA` /
 * `TARGET_ACQUISITION_AREA`, because those constants are shared with the circular and
 * irregular variants — a circle takes a radius and an irregular area takes neither.
 * @see AreaGraphicBase
 */

// ── Registry ──────────────────────────────────────────────────────────────────

const GRAPHIC_FIELDS: Record<TacticalGraphicName, GraphicFieldSet> = {
    // region VERIFIED ------------------------------------

    // ── Phase line ─────────────────────────────────────────────────────────
    [TacticalGraphicName.PhaseLine]: PHASE_LINE,

    // ── Fire support / offensive lines ─────────────────────────────────────
    [TacticalGraphicName.ForwardEdgeOfBattleArea]: GENERIC_LINE,
    [TacticalGraphicName.ReleaseLine]: GENERIC_LINE,
    [TacticalGraphicName.BridgeheadLine]: GENERIC_LINE,
    // Its template shows neither, but the worked example carries both: BHL 23ID over a
    // date range at each end.
    [TacticalGraphicName.BattlefieldHandoverLine]: FIRE_SUPPORT_LINE_WITH_COUNTRY,
    // FM 1-02.2 table 5-8 draws its example with a date range at each end, like the
    // battlefield handover line above it.
    [TacticalGraphicName.DelayLine]: FIRE_SUPPORT_LINE_WITH_COUNTRY,
    [TacticalGraphicName.FinalCoordinationLine]: GENERIC_LINE,
    [TacticalGraphicName.LimitOfAdvance]: GENERIC_LINE,
    [TacticalGraphicName.LineOfDeparture]: GENERIC_LINE,
    [TacticalGraphicName.LineOfDepartureOrLineOfContact]: GENERIC_LINE,
    [TacticalGraphicName.ProbableLineOfDeployment]: f(true, false, false, false, false),
    [TacticalGraphicName.IdentificationFriendOrFoeOff]: SHAPE_ONLY,
    [TacticalGraphicName.IdentificationFriendOrFoeOn]: SHAPE_ONLY,
    [TacticalGraphicName.FireSupportCoordinationLine]: FIRE_SUPPORT_LINE_WITH_COUNTRY,
    [TacticalGraphicName.CommonSensorBoundary]: f(true, false, true, true, true),
    [TacticalGraphicName.BearingLine]: BEARING_LINE,
    [TacticalGraphicName.BearingLineElectronic]: BEARING_LINE,
    [TacticalGraphicName.BearingLineElectromagneticWarfare]: BEARING_LINE,
    [TacticalGraphicName.BearingLineAcoustic]: BEARING_LINE,
    [TacticalGraphicName.BearingLineAcousticAmbiguous]: BEARING_LINE,
    [TacticalGraphicName.BearingLineTorpedo]: BEARING_LINE,
    [TacticalGraphicName.BearingLineElectroOpticalIntercept]: BEARING_LINE,
    [TacticalGraphicName.BearingLineJammer]: BEARING_LINE,
    [TacticalGraphicName.BearingLineRadioDirectionFinder]: BEARING_LINE,
    [TacticalGraphicName.NavigationalRhumbLine]: RHUMB_LINE,
    /*
     * 218400 letters **nothing**: its Template carries the two `PT` leaders and no boxed
     * field of any kind, and its Example is the bare figure. So `SHAPE_ONLY`, like the
     * security operations and the wire obstacles.
     */
    [TacticalGraphicName.NavigationalLine]: SHAPE_ONLY,
    [TacticalGraphicName.LightLine]: GENERIC_LINE,
    [TacticalGraphicName.LineGeneric]: LINE_GENERIC,
    [TacticalGraphicName.HandoverLine]: GENERIC_LINE,
    [TacticalGraphicName.NamedAreaOfInterestLine]: NAI_LINE,
    [TacticalGraphicName.HoldingLine]: GENERIC_LINE,
    [TacticalGraphicName.NoFireLine]: FIRE_SUPPORT_LINE_WITH_COUNTRY,
    [TacticalGraphicName.BattlefieldCoordinationLine]: FIRE_SUPPORT_LINE_WITH_COUNTRY,
    [TacticalGraphicName.RestrictiveFireLine]: FIRE_SUPPORT_LINE_WITH_COUNTRY,
    [TacticalGraphicName.IntelligenceCoordinationLine]: f(true, false, true, true, true),
    [TacticalGraphicName.CoordinatedFireLine]: FIRE_SUPPORT_LINE_WITH_COUNTRY,
    [TacticalGraphicName.EngineerWorkLine]: f(true, true, false, false, true, {countryCodes: true}),
    [TacticalGraphicName.MunitionFlightPath]: SHAPE_AND_DTG,

    // ── Boundary ────────────────────────────────────────────────────────────
    [TacticalGraphicName.Boundary]: BOUNDARY,

    // ── Route control measures ──────────────────────────────────────────────
    [TacticalGraphicName.Route]: ROUTE,
    [TacticalGraphicName.MainSupplyRoute]: ROUTE,
    [TacticalGraphicName.AlternateSupplyRoute]: ROUTE,

    // ── Air corridors ───────────────────────────────────────────────────────
    [TacticalGraphicName.AirCorridor]: AIR_CORRIDOR,
    [TacticalGraphicName.LowLevelTransitRoute]: AIR_CORRIDOR,
    [TacticalGraphicName.MinimumRiskRoute]: AIR_CORRIDOR,
    [TacticalGraphicName.SafeLane]: AIR_CORRIDOR,
    [TacticalGraphicName.SpecialCorridor]: AIR_CORRIDOR,
    [TacticalGraphicName.StandardUseArmyAircraftFlightRoute]: AIR_CORRIDOR,
    [TacticalGraphicName.TransitCorridor]: AIR_CORRIDOR,
    [TacticalGraphicName.UnmannedAircraftCorridor]: AIR_CORRIDOR,

    // endregion

    // ── Simple line graphics ────────────────────────────────────────────────
    [TacticalGraphicName.ForwardLineOfOwnTroops]: f(false, false, false, false, true),
    [TacticalGraphicName.ObstacleLine]: OBSTACLE_LINE,
    [TacticalGraphicName.OverheadWire]: SHAPE_ONLY,
    // Only the mineline takes a modifier; the other four carry no amplifier at all.
    // The decision line's two fields are drawn as `T/AS`, joined by a slash.
    // The letter is the symbol; field A is a host-injected unit symbol, not a text input.
    [TacticalGraphicName.Capture]: SHAPE_ONLY,
    [TacticalGraphicName.Seize]: SHAPE_ONLY,
    [TacticalGraphicName.FollowAndAssume]: NAME_FIELD_ONLY,
    [TacticalGraphicName.FollowAndSupport]: NAME_FIELD_ONLY,
    // Escort's own amplifier is field A, a host-injected unit symbol, not text.
    [TacticalGraphicName.Escort]: SHAPE_ONLY,
    // `DEM` is the symbol's own literal, printed by the plate, and 343300 names no other
    // amplifier. A designation typed here had nowhere doctrinal to go. The paint still appends one on a restored or imported graphic.
    [TacticalGraphicName.Demonstration]: SHAPE_ONLY,
    [TacticalGraphicName.Evacuate]: SHAPE_ONLY,
    [TacticalGraphicName.Recover]: SHAPE_ONLY,
    [TacticalGraphicName.DecisionLine]: DECISION_LINE,
    // Field B (echelon) is mandatory on a mobility corridor; field H is the free text.
    [TacticalGraphicName.MobilityCorridor]: MOBILITY_CORRIDOR,
    // The numbers 1 and 2 are the symbol, not an amplifier the operator sets.
    [TacticalGraphicName.MinimumSafeDistanceZone]: SHAPE_ONLY,
    // Zone 2 is zone 1 held off by this distance, so the standoff is the one thing
    // about the symbol that cannot be expressed by dragging a handle. @see
    // MinimumSafeDistanceMultipleStrike, and note the dialog labels it "Width (m)".
    [TacticalGraphicName.MinimumSafeDistanceMultipleStrike]: f(false, false, false, false, false, {width: true, widthTyped: true}),
    // The dose the operator typed goes in the break: "30 CGH".
    // T, the dose: MIL-STD-2525E Table L-XVIII boxes 272200's T and nothing else. APP-06 boxes
    // H, which an older file may carry; the paint still reads it.
    [TacticalGraphicName.RadiationDoseRateContourLine]: f(true, false, false, false, false),
    // Free text plus the mine type the area is filled with.
    [TacticalGraphicName.MinefieldDynamicDepiction]: MINE_AREA_DYNAMIC,
    // H, the Sector 1 modifier and W, as the dynamic depiction. @see minefieldStaticPaint
    [TacticalGraphicName.MinefieldStaticDepiction]: MINE_AREA_DYNAMIC,
    // 2525E 270800 boxes W below the area (the self-destruct DTG of scatterable mines);
    // 270801 boxes no W and no H. 2525E decides over the earlier one-set-for-both call.
    [TacticalGraphicName.MinedArea]: {...MINE_AREA, dtg1: true},
    [TacticalGraphicName.MinedAreaFenced]: MINE_AREA,
    [TacticalGraphicName.PsyOpsZoneIrregular]: PSYOPS_ZONE,
    // Every rectangular variant offers the across-dimension as a typed field.
    [TacticalGraphicName.PsyOpsZoneRectangular]: {...PSYOPS_ZONE, width: true},
    [TacticalGraphicName.PsyOpsZoneCircular]: PSYOPS_ZONE,
    [TacticalGraphicName.ObstacleBypassEasy]: SHAPE_ONLY,
    [TacticalGraphicName.ObstacleBypassDifficult]: SHAPE_ONLY,
    [TacticalGraphicName.ObstacleBypassImpossible]: SHAPE_ONLY,
    // Modifier 1 and nothing else. 290101's Template sets a `Modifier 1` box between the
    // two `N`s and no `T`, and the modifier is what the beads are drawn from rather than
    // a caption to type. Hostility comes from `supportsHostility`, not from here.
    // @see minelinePaint
    [TacticalGraphicName.Mineline]: f(false, false, false, false, false, {mineType: true}),
    // Status, and nothing else. 290400 is a *"CM Status Type: Circled"* row: its own
    // dashes are spent — the note says they show in present status too — so planned is
    // said with a ring instead, and the operator needs the control that sets it.
    // @see plannedStatusRing
    [TacticalGraphicName.MineCluster]: f(false, false, false, false, true),
    [TacticalGraphicName.TripWire]: SHAPE_ONLY,
    [TacticalGraphicName.RaftSite]: SHAPE_ONLY,
    [TacticalGraphicName.FortifiedPosition]: SHAPE_ONLY,
    // Table 5-9 (direction of attack): T + W/W1 per FM construct examples.
    [TacticalGraphicName.DirectionOfMainAttack]: MOVEMENT_ARROW,
    [TacticalGraphicName.DirectionOfSupportingAttack]: f(true, false, true, true, true),
    [TacticalGraphicName.DirectionOfMainAttackFeint]: MOVEMENT_ARROW,
    [TacticalGraphicName.AviationDirectionOfAttack]: MOVEMENT_ARROW,
    // Mobility symbols (Table 5-16). The water-crossing set — bridge, ford easy,
    // ford difficult, ferry crossing, passage lane — carries no name: the FM plates
    // show the site symbol and a DTG, never an identifier, so the shape plus its
    // date is the whole amplifier set.
    [TacticalGraphicName.FerryCrossing]: SHAPE_ONLY,
    // Passage lane (Table 5-16): FM example shows a DTG ("at 0600 Zulu 12 FEB 2007").
    [TacticalGraphicName.PassageLane]: SHAPE_AND_DTG,
    [TacticalGraphicName.SafeLaneOrGap]: SAFE_LANE,
    [TacticalGraphicName.LinearTarget]: NAME_FIELD_ONLY,
    // Second designation but no country code: finalProtectiveFirePaint reads only
    // designation, secondDesignation and weapon.
    [TacticalGraphicName.FinalProtectiveFire]: f(true, true, false, false, false, {weapon: true}),
    [TacticalGraphicName.LinearSmokeTarget]: NAME_FIELD_ONLY,
    // Excluded on purpose.
    // [TacticalGraphicName.MovingConvoy]: MOV,
    // [TacticalGraphicName.HaltedConvoy]: MOV,

    // ── Shape-only lines (hardcoded label, no user input) ───────────────────
    [TacticalGraphicName.LineOfContact]: SHAPE_ONLY,
    // 140500-140504 letter no amplifier: the box at point 1 is the unit symbol, in grey.
    [TacticalGraphicName.FieldsOfFire]: SHAPE_ONLY,
    [TacticalGraphicName.FinalProtectiveFireLeft]: SHAPE_ONLY,
    [TacticalGraphicName.FinalProtectiveFireRight]: SHAPE_ONLY,
    [TacticalGraphicName.PrincipalDirectionOfFire]: SHAPE_ONLY,
    [TacticalGraphicName.SecondaryDirectionOfFire]: SHAPE_ONLY,

    // ── Movement (arrow) graphics ────────────────────────────────────────────
    // Table 5-9: T (name) + W/W1 (dates) per FM construct examples.
    [TacticalGraphicName.AvenueOfApproach]: AVENUE_OF_APPROACH,
    [TacticalGraphicName.MainAxisOfAdvance]: AXIS_ARROW,
    [TacticalGraphicName.MainAxisOfAdvanceFeint]: AXIS_ARROW,
    [TacticalGraphicName.SupportingAxisOfAdvance]: AXIS_ARROW,
    [TacticalGraphicName.AviationAxisOfAdvance]: AXIS_ARROW,
    [TacticalGraphicName.AttackHelicopterAxisOfAdvance]: AXIS_ARROW,
    // Table 5-11 (attack/defense planning): identifier only.
    [TacticalGraphicName.Counterattack]: COUNTERATTACK,
    [TacticalGraphicName.CounterattackByFire]: COUNTERATTACK,
    // Mobility / water crossing. FM 1-02.2 Table 5-16's bridge carries no amplifiers, but
    // MIL-STD-2525E 271100 (bridge or gap) boxes T between the rails and W - W1 below the
    // point 2 / point 4 end, and so does APP-06. 2525E decides.
    [TacticalGraphicName.Bridge]: f(true, false, true, true, false),
    // `T` over `W - W1`; the second date was missing.
    [TacticalGraphicName.Gap]: f(true, false, true, true, false),
    // `W - W1`, not a lone `W`.
    [TacticalGraphicName.AssaultCrossing]: f(false, false, true, true, false),
    [TacticalGraphicName.FordEasy]: SHAPE_ONLY,
    [TacticalGraphicName.FordDifficult]: SHAPE_ONLY,
    [TacticalGraphicName.InfiltrationLane]: MOV,

    // ── Countermobility obstacle effects (FM 1-02.2 table 5-19) ──────────────
    // Chapter 5 by category, but drawn as exact copies of the Chapter 6 mission
    // tasks they twin, letter aside. Shape-only for the same reason those two
    // moved off MOV: none of blockStyleFunc / clearStyleFunc / tacticalFixStyleFunc /
    // turnStyleFunc reads an amplifier, so any field here would be inert.
    [TacticalGraphicName.Block]: SHAPE_ONLY,
    [TacticalGraphicName.Disrupt]: SHAPE_ONLY,
    [TacticalGraphicName.Fix]: SHAPE_ONLY,
    [TacticalGraphicName.Turn]: SHAPE_ONLY,

    // ── Tactical mission tasks (Chapter 6) ───────────────────────────────────
    // FM 1-02.2 §6-2: "tactical mission task symbols … do not use modifiers or
    // amplifiers."  All confirmed Chapter 6 entries → MISSION_TASK (= SHAPE_ONLY).
    [TacticalGraphicName.TacticalBlock]: MISSION_TASK,
    [TacticalGraphicName.Breach]: MISSION_TASK,
    [TacticalGraphicName.Bypass]: MISSION_TASK,
    [TacticalGraphicName.Canalize]: MISSION_TASK,
    [TacticalGraphicName.Clear]: MISSION_TASK,
    [TacticalGraphicName.TacticalDisrupt]: MISSION_TASK,
    // These two sat on MOV, which switched on an identifier that nothing draws:
    // tacticalFixStyleFunc and getMissionTaskStyleFn render the doctrinal letter
    // and the line work, never labels.designation. It was a dialog input that changed
    // nothing on the map — the trap the OBSTACLE_LINE note below describes — and
    // it disagreed with their two siblings directly above.
    [TacticalGraphicName.TacticalFix]: MISSION_TASK,
    [TacticalGraphicName.TacticalTurn]: MISSION_TASK,
    [TacticalGraphicName.Penetration]: MISSION_TASK,
    // Exploitation is a Chapter 5 offensive planning symbol (Table 5-10); keep identifier.
    [TacticalGraphicName.Exploitation]: SHAPE_ONLY,
    [TacticalGraphicName.AttackByFire]: MISSION_TASK,
    [TacticalGraphicName.Defeat]: MISSION_TASK,
    [TacticalGraphicName.Destroy]: MISSION_TASK,
    [TacticalGraphicName.Neutralize]: MISSION_TASK,
    [TacticalGraphicName.SupportByFire]: MISSION_TASK,
    [TacticalGraphicName.Suppress]: MISSION_TASK,
    [TacticalGraphicName.Interdict]: MISSION_TASK,
    // Excluded on purpose.
    // [TacticalGraphicName.FollowAndAssume]: MISSION_TASK,
    // [TacticalGraphicName.FollowAndSupport]: MISSION_TASK,

    // ── Retrograde / enabling operations (Chapter 5) ─────────────────────────
    // FM Table 5-12 note: "W and W1 are optional amplifiers" for retrograde tasks.
    [TacticalGraphicName.Abatis]: SHAPE_ONLY,
    // Affiliation only; getGraphicFields derives hostility from supportsHostility().
    [TacticalGraphicName.ExplosivesPlannedStateOfReadiness]: SHAPE_ONLY,
    [TacticalGraphicName.ExplosivesStateOfReadiness1Safe]: SHAPE_ONLY,
    [TacticalGraphicName.ExplosivesStateOfReadiness2ArmedButPassable]: SHAPE_ONLY,
    [TacticalGraphicName.RoadblockCompleteExecuted]: SHAPE_ONLY,
    [TacticalGraphicName.AntiTankDitchUnderConstruction]: SHAPE_ONLY,
    [TacticalGraphicName.AntiTankDitchCompleted]: SHAPE_ONLY,
    // 2525's plate and table carry no amplifier.
    [TacticalGraphicName.AntiTankWall]: SHAPE_ONLY,
    [TacticalGraphicName.AntiTankDitchReinforcedWithMines]: SHAPE_ONLY,
    // The wire obstacles: no identifier, no dates, and no status - none of them has a
    // planned form to dash, so offering the control would put a setting in the dialog that
    // changes nothing on the map. Hostility is not declared here at all; getGraphicFields
    // derives it from supportsHostility(), and these qualify by not being mission tasks.
    [TacticalGraphicName.WireUnspecified]: SHAPE_ONLY,
    [TacticalGraphicName.WireSingleFence]: SHAPE_ONLY,
    [TacticalGraphicName.WireDoubleFence]: SHAPE_ONLY,
    [TacticalGraphicName.WireDoubleApronFence]: SHAPE_ONLY,
    [TacticalGraphicName.WireLowWireFence]: SHAPE_ONLY,
    [TacticalGraphicName.WireHighWireFence]: SHAPE_ONLY,
    [TacticalGraphicName.WireSingleConcertina]: SHAPE_ONLY,
    [TacticalGraphicName.WireDoubleStrandConcertina]: SHAPE_ONLY,
    [TacticalGraphicName.WireTripleStrandConcertina]: SHAPE_ONLY,
    // 2525E 340800 boxes W above the D (FM 1-02.2 adds W1; 2525E decides).
    [TacticalGraphicName.Delay]: SHAPE_AND_W,
    [TacticalGraphicName.Withdraw]: SHAPE_ONLY,
    [TacticalGraphicName.WithdrawUnderPressure]: SHAPE_ONLY,
    [TacticalGraphicName.Retirement]: SHAPE_ONLY,
    // Disengage appears in Table 6-1 (Ch. 6) → no amplifiers.
    [TacticalGraphicName.Disengage]: MISSION_TASK,
    // Passage of lines / relief (Table 5-13 enabling operations): identifier only.
    // APP-06 344100 / 344200 box W above the line near the arrowhead.
    [TacticalGraphicName.ForwardPassageOfLines]: SHAPE_AND_W,
    [TacticalGraphicName.RearwardPassageOfLines]: SHAPE_AND_W,
    // Exfiltrate (Table 6-1, Ch. 6) → no amplifiers.
    // Hostility and nothing else, like its twin: 343700's Template carries `EX` and no
    // amplifier box at all.
    [TacticalGraphicName.Exfiltrate]: SHAPE_ONLY,

    // ── Mission task bubbles ─────────────────────────────────────────────────
    // Cover, Guard, Screen are Chapter 5 security operations (Table 5-13): keep identifier.
    [TacticalGraphicName.Cover]: SHAPE_ONLY,
    [TacticalGraphicName.Guard]: SHAPE_ONLY,
    [TacticalGraphicName.Screen]: SHAPE_ONLY,
    // Confirmed Chapter 6 tasks (Table 6-1) → no amplifiers.
    [TacticalGraphicName.Secure]: MISSION_TASK,
    [TacticalGraphicName.Isolate]: MISSION_TASK,
    [TacticalGraphicName.Retain]: MISSION_TASK,
    [TacticalGraphicName.CordonAndKnock]: MISSION_TASK,
    [TacticalGraphicName.Deny]: MISSION_TASK,
    [TacticalGraphicName.Locate]: MISSION_TASK,
    [TacticalGraphicName.CordonAndSearch]: MISSION_TASK,
    [TacticalGraphicName.Control]: MISSION_TASK,
    [TacticalGraphicName.Contain]: MISSION_TASK,
    [TacticalGraphicName.Occupy]: MISSION_TASK,
    // Area defense is a Chapter 5 defensive planning symbol (Table 5-12): keep identifier.
    [TacticalGraphicName.AreaDefense]: f(false, false, false, false, false),

    // ── Forms of maneuver (no user label) ────────────────────────────────────
    [TacticalGraphicName.MovementToContact]: SHAPE_ONLY,
    // APP-06 342900's template carries four amplifier boxes -- T over the body,
    // W . W1 inside it and A in the tail -- so unlike FM's badge this one takes a
    // designation and a date-time range. A is the unit symbol the host's centre-symbol
    // provider draws, so it has no field. @see advanceToContactSymbol, and FM 1-02.2
    // table 5-2 for what the letters mean.
    [TacticalGraphicName.AdvanceToContact]: AXIS_ARROW,
    // 2525E 152700 / 152900 box T and W - W1 beside the fixed A / T, and the width the
    // operator dragged is the same read-out the rest of the family shows. @see widthFromBase
    [TacticalGraphicName.FrontalAttack]: f(true, false, true, true, false, {width: true}),
    [TacticalGraphicName.TurningMovement]: f(true, false, true, true, false, {width: true}),
    [TacticalGraphicName.Pursuit]: SHAPE_ONLY,
    [TacticalGraphicName.Envelopment]: SHAPE_ONLY,
    [TacticalGraphicName.MobileDefense]: SHAPE_ONLY,
    [TacticalGraphicName.Infiltration]: SHAPE_ONLY,
    [TacticalGraphicName.Ambush]: SHAPE_ONLY,
    [TacticalGraphicName.ReliefInPlace]: SHAPE_ONLY,

    // ── Range fans (multi-band doctrinal renderer) ──────────────────────────
    // The rangeFan flag turns on a custom editor in the dialog (bands list
    // with per-band range / altitude / label, plus left/right azimuth for
    // the sector). All other field flags stay off.
    [TacticalGraphicName.WeaponSensorRangeFanCircular]: f(false, false, false, false, false, {rangeFan: true}),
    [TacticalGraphicName.WeaponSensorRangeFanSector]: f(false, false, false, false, false, {rangeFan: true}),

    // ── Polygon area control measures ─────────────────────────────────────────
    [TacticalGraphicName.ObjectiveArea]: AREA_SIMPLE,
    [TacticalGraphicName.AttackPosition]: AREA_SIMPLE,
    [TacticalGraphicName.NamedAreaOfInterest]: AREA_SIMPLE,
    [TacticalGraphicName.TargetAreaOfInterest]: AREA_SIMPLE,
    [TacticalGraphicName.ForwardArmingAndRefuelingPoint]: AREA_SIMPLE,
    [TacticalGraphicName.AssaultPosition]: AREA_SIMPLE,
    [TacticalGraphicName.AreaOfOperations]: AREA_SIMPLE,
    // MIL-STD-2525E's version; the standards order takes H, W - W1 and B away under the others.
    [TacticalGraphicName.BaseCamp]: f(true, false, true, true, true, {additionalInfo: true, echelon: true}),
    [TacticalGraphicName.GuerrillaBase]: f(true, false, true, true, true, {additionalInfo: true, echelon: true}),
    [TacticalGraphicName.DetaineeHoldingArea]: AREA_SIMPLE,
    // 240808 and 242000 print the bare literal: no T box. (MIL-STD-2525E and APP-06.)
    [TacticalGraphicName.BombArea]: AREA_STATUS_ONLY,
    [TacticalGraphicName.TerminallyGuidedMunitionFootprint]: AREA_STATUS_ONLY,
    [TacticalGraphicName.Bridgehead]: AREA_SIMPLE,
    [TacticalGraphicName.EnemyPrisonerOfWarHoldingArea]: AREA_SIMPLE,
    [TacticalGraphicName.HumanTerrain]: HUMAN_TERRAIN,
    // **Neither carries an amplifier.** 151900's and 150100's Templates are a bare closed
    // outline: no T, no H, no dates, nothing. A name field on them offered the operator a
    // label the symbol has nowhere to put.
    [TacticalGraphicName.PenetrationBox]: SHAPE_ONLY,
    [TacticalGraphicName.Area]: SHAPE_ONLY,
    [TacticalGraphicName.JointTacticalActionArea]: ACTION_AREA,
    [TacticalGraphicName.SubmarineActionArea]: ACTION_AREA,
    [TacticalGraphicName.SubmarineGeneratedActionArea]: ACTION_AREA,
    [TacticalGraphicName.AreaGeneric]: AREA_GENERIC,
    // **No status.** `dashedOutlinePaint` breaks this outline whatever the status says —
    // the dashes are the symbol, not a reading of `planned` — so the control changed
    // nothing on the map, which is the same trap "Label Plate" was. @see dashedOutlinePaint
    [TacticalGraphicName.ZoneOfFire]: f(true, false, false, false, false, {boundarySwitch: true}),
    [TacticalGraphicName.RestrictedTerrain]: SECTOR_MODIFIER_TERRAIN,
    [TacticalGraphicName.SeverelyRestrictedTerrain]: SECTOR_MODIFIER_TERRAIN,
    // The four contaminated areas carry no amplifier either: 271700, 271800, 271900 and
    // 272000 are the hatched area, the inverted triangle and the letter that names the
    // hazard. Everything a reader needs is in the glyph.
    [TacticalGraphicName.BiologicalContaminatedArea]: SHAPE_ONLY,
    [TacticalGraphicName.BiologicalContaminatedAreaToxicIndustrialMaterial]: SHAPE_ONLY,
    [TacticalGraphicName.ChemicalContaminatedAreaToxicIndustrialMaterial]: SHAPE_ONLY,
    [TacticalGraphicName.RadiologicalContaminatedAreaToxicIndustrialMaterial]: SHAPE_ONLY,
    [TacticalGraphicName.ChemicalContaminatedArea]: SHAPE_ONLY,
    [TacticalGraphicName.NuclearContaminatedArea]: SHAPE_ONLY,
    [TacticalGraphicName.RadiologicalContaminatedArea]: SHAPE_ONLY,
    [TacticalGraphicName.ArtilleryManeuverArea]: {...TARGET_ACQUISITION_AREA},
    [TacticalGraphicName.ArtilleryReservedArea]: {...TARGET_ACQUISITION_AREA},
    [TacticalGraphicName.AssemblyArea]: AREA_SIMPLE,
    [TacticalGraphicName.EngagementArea]: AREA_SIMPLE,
    [TacticalGraphicName.RefugeeHoldingArea]: AREA_SIMPLE,
    [TacticalGraphicName.BrigadeSupportArea]: AREA_SIMPLE,
    [TacticalGraphicName.DivisionSupportArea]: AREA_SIMPLE,
    // Its plate carries `W - W1` and the example fills in a real range, where the other
    // support areas carry none.
    [TacticalGraphicName.CorpsSupportArea]: f(true, false, true, true, true),
    [TacticalGraphicName.FighterEngagementZone]: ENGAGEMENT_ZONE,
    [TacticalGraphicName.ExtractionZone]: AREA_SIMPLE,
    // 310500 prints a bare RSA with no T box. (MIL-STD-2525E and APP-06.)
    [TacticalGraphicName.RegimentalSupportArea]: AREA_STATUS_ONLY,
    [TacticalGraphicName.DropZone]: AREA_SIMPLE,
    [TacticalGraphicName.LandingZone]: AREA_SIMPLE,
    [TacticalGraphicName.KillZone]: AREA_SIMPLE,
    [TacticalGraphicName.PickupZone]: AREA_SIMPLE,
    [TacticalGraphicName.AirfieldZone]: AIRFIELD_ZONE,
    // Field T: the text beside the strip names the airfield. The airfield *zone* next to it
    // is the one that takes field H. @see airfieldPointLabelPaint
    [TacticalGraphicName.Airfield]: NAME_FIELD_ONLY,
    [TacticalGraphicName.BattlePosition]: ECH,
    [TacticalGraphicName.BattlePositionPreparedButNotOccupied]: ECH,
    [TacticalGraphicName.StrongPoint]: f(true, false, false, false, false, {echelon: true}),
    [TacticalGraphicName.FreeFireAreaIrregular]: FIRE_SUPPORT_AREA,
    [TacticalGraphicName.FreeFireAreaRectangular]: {...FIRE_SUPPORT_AREA, width: true},
    [TacticalGraphicName.FreeFireAreaCircular]: FIRE_SUPPORT_AREA,
    [TacticalGraphicName.NoFireAreaIrregular]: FIRE_SUPPORT_AREA,
    [TacticalGraphicName.NoFireAreaRectangular]: {...FIRE_SUPPORT_AREA, width: true},
    [TacticalGraphicName.NoFireAreaCircular]: FIRE_SUPPORT_AREA,
    [TacticalGraphicName.RestrictiveFireAreaIrregular]: FIRE_SUPPORT_AREA,
    [TacticalGraphicName.RestrictiveFireAreaRectangular]: {...FIRE_SUPPORT_AREA, width: true},
    [TacticalGraphicName.RestrictiveFireAreaCircular]: FIRE_SUPPORT_AREA,
    // Table 5-24 (fire support coordination): para 5-42 requires T and W/W1.
    [TacticalGraphicName.PositionAreaArtilleryIrregular]: POSITION_AREA_ARTILLERY,
    [TacticalGraphicName.PositionAreaArtilleryRectangular]: {...POSITION_AREA_ARTILLERY, width: true},
    [TacticalGraphicName.PositionAreaArtilleryCircular]: POSITION_AREA_ARTILLERY,
    // Table 5-26 template: T, AM (width), W, W1.
    [TacticalGraphicName.ArtilleryTargetIntelligenceZoneIrregular]: TARGET_ACQUISITION_AREA,
    [TacticalGraphicName.ArtilleryTargetIntelligenceZoneRectangular]: {...TARGET_ACQUISITION_AREA, width: true},
    [TacticalGraphicName.ArtilleryTargetIntelligenceZoneCircular]: TARGET_ACQUISITION_AREA,
    [TacticalGraphicName.CallForFireZoneIrregular]: TARGET_ACQUISITION_AREA,
    [TacticalGraphicName.CallForFireZoneRectangular]: {...TARGET_ACQUISITION_AREA, width: true},
    [TacticalGraphicName.CallForFireZoneCircular]: TARGET_ACQUISITION_AREA,
    [TacticalGraphicName.TargetBuildUpAreaIrregular]: TARGET_ACQUISITION_AREA,
    [TacticalGraphicName.TargetBuildUpAreaRectangular]: {...TARGET_ACQUISITION_AREA, width: true},
    [TacticalGraphicName.TargetBuildUpAreaCircular]: TARGET_ACQUISITION_AREA,
    [TacticalGraphicName.TargetValueAreaIrregular]: TARGET_ACQUISITION_AREA,
    [TacticalGraphicName.TargetValueAreaRectangular]: {...TARGET_ACQUISITION_AREA, width: true},
    [TacticalGraphicName.TargetValueAreaCircular]: TARGET_ACQUISITION_AREA,
    [TacticalGraphicName.ZoneOfResponsibilityIrregular]: TARGET_ACQUISITION_AREA,
    [TacticalGraphicName.ZoneOfResponsibilityRectangular]: {...TARGET_ACQUISITION_AREA, width: true},
    [TacticalGraphicName.ZoneOfResponsibilityCircular]: TARGET_ACQUISITION_AREA,
    [TacticalGraphicName.CensorZoneIrregular]: TARGET_ACQUISITION_AREA,
    [TacticalGraphicName.CensorZoneRectangular]: {...TARGET_ACQUISITION_AREA, width: true},
    [TacticalGraphicName.CensorZoneCircular]: TARGET_ACQUISITION_AREA,
    [TacticalGraphicName.CriticalFriendlyZoneIrregular]: TARGET_ACQUISITION_AREA,
    [TacticalGraphicName.CriticalFriendlyZoneRectangular]: {...TARGET_ACQUISITION_AREA, width: true},
    [TacticalGraphicName.CriticalFriendlyZoneCircular]: TARGET_ACQUISITION_AREA,
    [TacticalGraphicName.DeadSpaceAreaIrregular]: TARGET_ACQUISITION_AREA,
    [TacticalGraphicName.DeadSpaceAreaRectangular]: {...TARGET_ACQUISITION_AREA, width: true},
    [TacticalGraphicName.DeadSpaceAreaCircular]: TARGET_ACQUISITION_AREA,
    // Table 5-26 kill boxes: same template as target acquisition areas.
    [TacticalGraphicName.BlueKillBoxIrregular]: TARGET_ACQUISITION_AREA,
    [TacticalGraphicName.BlueKillBoxRectangular]: {...TARGET_ACQUISITION_AREA, width: true},
    [TacticalGraphicName.BlueKillBoxCircular]: TARGET_ACQUISITION_AREA,
    [TacticalGraphicName.PurpleKillBoxIrregular]: TARGET_ACQUISITION_AREA,
    [TacticalGraphicName.PurpleKillBoxRectangular]: {...TARGET_ACQUISITION_AREA, width: true},
    [TacticalGraphicName.PurpleKillBoxCircular]: TARGET_ACQUISITION_AREA,
    // Table 5-25 (fire support / target areas): all variants should match.
    [TacticalGraphicName.FireSupportAreaIrregular]: f(true, false, true, true, false),
    [TacticalGraphicName.FireSupportAreaRectangular]: {...f(true, false, true, true, false), width: true},
    [TacticalGraphicName.FireSupportAreaCircular]: f(true, false, true, true, false),
    [TacticalGraphicName.TargetAreaIrregular]: NAME_FIELD_ONLY,
    /**
     * One anchor point plus length, width and attitude — the plate builds the box outright.
     * `AP` is its designation letter, which routes to `identifier1` the way it already does
     * on the other target graphics. @see RectangularTarget
     */
    [TacticalGraphicName.TargetAreaRectangular]: {...NAME_FIELD_ONLY, width: true, length: true, attitude: true},
    /*
     * 240804 letters only `T` and `WIDTH (M)`. Its length and its attitude are read off the
     * two anchor points -- the plate says so twice, under Size/Shape and Orientation -- so
     * neither is a field here, which is the difference from 240802 above.
     */
    [TacticalGraphicName.TargetAreaSingleTargetAegis]: {...NAME_FIELD_ONLY, width: true},

    /*
     * APP-06 §8.10 Table 8-12 -- the maritime control areas. Every set below is what its
     * own Template letters, and the four differ from one another in ways a family-wide
     * default would have flattened:
     *
     * | plate | boxes | reads as |
     * |---|---|---|
     * | 200101 / 200201 | `T`, `AM`, `AM1`, `AN` | designation, width, length, attitude |
     * | 200202 | `T`, `AM` | designation and a width; length and attitude come off the two anchor points |
     * | 200401 | `AM`, `AM1`, `AN` and **no `T`** | the literal `AOI` is fixed; there is nothing to type |
     * | 200402 | `AM` and no `T` | a width, and nothing else |
     * | 200300 | `AM`, `W`, `W1` | a radius and a date-time group; `N` is the symbol, not a field |
     * | 200500 | nothing at all | |
     * | 200600 | `AM1`, `AM2`, `AN` and no `T` | length, width, attitude |
     * | 200700 | `T` plus four numbers | the numbers are the range-fan editor |
     *
     * **`AM` is a radius on the ellipses and a full width on the rectangles**, which is the
     * mapping to check twice: the ellipse plates say "a minor axis radius (AM), a major
     * axis radius (AM1)" while 200202 says "the width, defined in metres, will determine
     * the width of the rectangle". The generators reconcile it. @see EllipticalArea
     */
    [TacticalGraphicName.LaunchAreaEllipse]: {...NAME_FIELD_ONLY, width: true, length: true, attitude: true},
    [TacticalGraphicName.DefendedAreaEllipse]: {...NAME_FIELD_ONLY, width: true, length: true, attitude: true},
    [TacticalGraphicName.DefendedAreaRectangle]: {...NAME_FIELD_ONLY, width: true},
    [TacticalGraphicName.ShipAreaOfInterestEllipse]: {...SHAPE_ONLY, width: true, length: true, attitude: true},
    [TacticalGraphicName.ShipAreaOfInterestRectangle]: {...SHAPE_ONLY, width: true},
    [TacticalGraphicName.NoAttackZone]: {...SHAPE_AND_DTG, radius: true},
    [TacticalGraphicName.ActiveManeuverArea]: SHAPE_ONLY,
    [TacticalGraphicName.CuedAcquisitionDoctrine]: {...SHAPE_ONLY, width: true, length: true, attitude: true},
    /*
     * 200700's start range, stop range, search axis azimuth and stop relative bearing are
     * a two-ring sector, so they are edited through the range-fan editor rather than
     * through four fields of their own. @see RadarSearchDoctrine for why that is a
     * description of the plate and not a shortcut.
     *
     * **Two bands, fixed.** The editor's add and remove offered a third ring, which the
     * plate has no reading for — the two are named individually, as a start range and a
     * stop range. @see fixedBands
     *
     * **And one opening, not four bearings.** `stopRelativeBearing` collapses the fans'
     * per-band left/right azimuths into the single relative angle 200700 states, so the modal
     * carries exactly the four numbers the plate names and no more: the search axis azimuth,
     * the start range, the stop range and the stop relative bearing. @see stopRelativeBearing
     */
    [TacticalGraphicName.RadarSearchDoctrine]: {
        ...NAME_FIELD_ONLY,
        rangeFan: true,
        fixedBands: 2,
        stopRelativeBearing: true,
    },
    /*
     * APP-06 152200 letters **one** box, `A`, and `A` is the tactical symbol indicator:
     * an associated unit symbol centred over point 1, not text. It is drawn there from the
     * host's centre-symbol provider (`searchAreaSymbol`, both renderers), so there is no
     * field here, for the same reason cover, guard and screen are `SHAPE_ONLY`.
     * @see SearchArea, CENTER_SYMBOL_GRAPHICS
     */
    [TacticalGraphicName.SearchArea]: SHAPE_ONLY,
    /*
     * The convoys letter `V`, `H`, `W` and `W1` and no designation at all. `V` is the
     * equipment type -- `M1A2` and `M915` in the two Examples -- and this library files V
     * under `weapon`. @, the letter mapping
     */
    [TacticalGraphicName.MovingConvoy]: {...SHAPE_AND_DTG, additionalInfo: true, weapon: true},
    [TacticalGraphicName.HaltedConvoy]: {...SHAPE_AND_DTG, additionalInfo: true, weapon: true},
    [TacticalGraphicName.TargetAreaCircular]: NAME_FIELD_ONLY,
    [TacticalGraphicName.HighDensityAirspaceControlZone]: ENGAGEMENT_ZONE,
    [TacticalGraphicName.RestrictedOperationsZone]: ENGAGEMENT_ZONE,
    [TacticalGraphicName.AirToAirRefuelingRestrictedOperationsZone]: ENGAGEMENT_ZONE,
    [TacticalGraphicName.UnmannedAircraftRestrictedOperationsZone]: ENGAGEMENT_ZONE,
    [TacticalGraphicName.WeaponEngagementZone]: ENGAGEMENT_ZONE,
    [TacticalGraphicName.JointEngagementZone]: ENGAGEMENT_ZONE,
    [TacticalGraphicName.MissileEngagementZone]: ENGAGEMENT_ZONE,
    [TacticalGraphicName.LowAltitudeMissileEngagementZone]: ENGAGEMENT_ZONE,
    [TacticalGraphicName.HighAltitudeMissileEngagementZone]: ENGAGEMENT_ZONE,
    [TacticalGraphicName.ShortRangeAirDefenseEngagementZone]: ENGAGEMENT_ZONE,
    [TacticalGraphicName.WeaponsFreeZone]: ENGAGEMENT_ZONE,
    [TacticalGraphicName.AirSpaceCoordinationAreaIrregular]: AIRSPACE_COORDINATION_AREA({
        width: false,
        altitude1: true,
        altitude2: true,
        grids: true,
    }),
    [TacticalGraphicName.AirSpaceCoordinationAreaRectangular]: AIRSPACE_COORDINATION_AREA({
        width: true,
        altitude1: true,
        altitude2: true,
        grids: true,
    }),
    [TacticalGraphicName.AirSpaceCoordinationAreaCircular]: AIRSPACE_COORDINATION_AREA({
        width: false,
        altitude1: true,
        altitude2: true,
        grids: true,
    }),
    // 151800 letters only the two N (ENY) boxes, and 271000 only UXO in its two gaps: no T.
    [TacticalGraphicName.Encirclement]: SHAPE_ONLY,
    [TacticalGraphicName.UnexplodedExplosiveOrdnanceArea]: SHAPE_ONLY,
    [TacticalGraphicName.FortifiedArea]: NAME_FIELD_ONLY,
    // No designation: its plate labels the shape with the words "AIRHEAD LINE" and offers
    // no name box. @see airheadLineLabelPaint
    [TacticalGraphicName.AirheadLine]: f(false, false, false, false, false),
    [TacticalGraphicName.ObstacleBelt]: NAME_FIELD_ONLY,
    [TacticalGraphicName.ObstacleZone]: NAME_FIELD_ONLY,
    [TacticalGraphicName.ObstacleGroup]: NAME_FIELD_ONLY,
    [TacticalGraphicName.ObstacleFreeArea]: OBSTACLE_AREA,
    [TacticalGraphicName.ObstacleRestrictedArea]: OBSTACLE_AREA,
    [TacticalGraphicName.LimitedAccessArea]: LIMITED_ACCESS_AREA,
    [TacticalGraphicName.SmokeObscurant]: f(true, false, true, true, true),
    [TacticalGraphicName.GroupOrSeriesOfTargets]: NAME_FIELD_ONLY,

    // ── Field fortification ────────────────────────────────────────────────
    [TacticalGraphicName.FortifiedLine]: SHAPE_ONLY,

    [TacticalGraphicName.BaseDefenseZone]: SHAPE_ONLY,
};

// ── Hostility is derived, not declared ────────────────────────────────────────

/**
 * Whether a graphic may carry a hostility — FM 1-02.2 amplifier **Field N**.
 *
 * Deliberately not an argument to `f()`, because it is not a per-graphic
 * judgement call. Chapter 5 defines exactly four control-measure composition
 * templates — boundary (figure 5-6), area (5-7), point (5-8) and line (5-9) —
 * and **every one carries Field N**, drawn at two positions on three of the
 * four, satisfying para 5-3: "Hostile graphic control measures use red. If red
 * is not available, they are drawn in black with the abbreviation 'ENY' placed
 * on the graphic in at least two places."
 *
 * Tactical mission tasks are the only exemption, and it is stated twice:
 * "Tactical mission task symbols ... do not use modifiers or amplifiers"
 * (para 1-14) and "they do not have modifiers" (para 6-2). They are Chapter 6,
 * so none of the four Chapter 5 templates reaches them.
 *
 * Deriving this from the category beats repeating a boolean 198 times: a graphic
 * added later inherits the correct answer instead of whatever was copied from
 * the profile above it.
 */
/**
 * **Moved to `core/symbology.ts`** and re-exported here so this module's surface is
 * unchanged. It is a symbology fact — FM 1-02.2 gives the Chapter 6 tactical
 * mission tasks no amplifier fields — not a property of this dialog, and a second
 * renderer needs the same answer. The paint layer now enforces it as well as this
 * registry hiding the input. @see lineColorOf
 */
export {supportsHostility};

// ── Public accessor ───────────────────────────────────────────────────────────

/**
 * The graphics an operator sizes by dragging a radius — every name routed through
 * `MissionTaskController`. They are the ones whose `radius` is a real reach from the
 * center rather than a decoration scalar, so they are the only ones worth showing it for.
 *
 * Listed rather than derived from the controller registry to keep this module free of
 * the holder imports that registry pulls in; the compiler checks every name.
 *
 * Routed through that controller but deliberately absent — sized by a radius internally,
 * but not drawn as a circle, so the number is not a dimension a reader would recognize
 * on the shape in front of them:
 *
 * - **Ambush** — a hooked arrow.
 * - **Turn**, **TacticalTurn**, **Envelopment**, **Pursuit** — bowed or hooked arrows;
 *   the radius belongs to the curve that generates them, not to anything with an edge a
 *   reader could measure to.
 *
 * `MissionTaskGraphicBase.refreshMeasure` reads this same set, so a name left out here
 * loses its measure line as well as its modal row. That coupling is deliberate — the two
 * report the same quantity, and a graphic showing a radius in one place but not the other
 * would read as a bug.
 */

export function getGraphicFields(name: TacticalGraphicName): GraphicFieldSet {
    const base = GRAPHIC_FIELDS[name] ?? f(true, false, false, false, false);
    // Both are decided centrally rather than per entry — same reasoning as `hostility`.
    const fields = {...base, hostility: supportsHostility(name), radius: hasRadiusReadout(name)};
    // The configured standard's version may leave some of these out. The dialog offers only
    // what that standard boxes; a value already saved stays in the file. @see omittedFields
    for (const omitted of omittedFields(name)) {
        const flag = FIELD_FLAG_OF[omitted];
        if (flag) fields[flag] = false;
    }
    return fields;
}

/** The flags of a field set that are plain switches. */
type BooleanFlag = {[K in keyof GraphicFieldSet]-?: NonNullable<GraphicFieldSet[K]> extends boolean ? K : never}[keyof GraphicFieldSet];

/** The dialog flag that offers each value a standard can leave out. */
const FIELD_FLAG_OF: Record<StandardField, BooleanFlag | undefined> = {
    designation: 'identifier1',
    countryCode: 'countryCodes',
    secondCountryCode: 'secondCountryCode',
    additionalInfo: 'additionalInfo',
    startDate: 'dtg1',
    endDate: 'dtg2',
    echelon: 'echelon',
    width: 'width',
};
