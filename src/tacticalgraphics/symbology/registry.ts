/**
 * # name → paint function
 *
 * The map-agnostic twin of `openlayers/controllerRegistry.ts`. A renderer asks
 * this what draws a graphic; `isPaintable` is how it finds out whether the answer
 * exists yet.
 *
 * **Deliberately not an exhaustive `Record<TacticalGraphicName, …>`.** The port is done and
 * `isPaintable` is now true for every registered name — the lone exception, `AxisOfAttack`,
 * was removed in 3.2.0 for appearing in neither publication and having no UI path. The
 * record stays partial anyway: a graphic can legitimately have no paint of its own, and an
 * exhaustive one would force a placeholder that reads as "done".
 *
 * **Registering a paint takes two edits**, and this is the trap: the entry here, and the
 * routing on the OpenLayers side. A holder that still chooses its style itself will not
 * consult this table however complete the table is, so a paint can be registered, tested,
 * and never drawn.
 */

import type {PaintFeature, PaintContext, Paint} from '../core/paint';
import {cbrnContaminatedAreaPaint, cbrnMarkPaint} from './cbrnPaints';
import {
    cardinalBoundaryPaint,
    cardinalLabelPaint,
    contourLineBoundaryPaint,
    contourLineLabelPaint,
    nestedZonePaint,
} from './boundaryBreakPaints';
import {CROSSED_MISSION_TASKS} from '../core/symbology';
import {TacticalGraphicName, getLabel} from '../core/type';
import {antiTankDitchPaint, antiTankWallPaint, fortifiedLinePaint, wireObstaclePaint} from './obstaclePaints';
import {
    fortifiedPositionPaint,
    mineClusterPaint,
    minefieldStaticPaint,
    minelinePaint,
    raftSitePaint,
    tripWirePaint,
} from './protectionLinePaints';
import {decisionLinePaint, mobilityCorridorPaint} from './endGlyphLinePaints';
import {sweptArcTaskPaint} from './sweptArcTaskPaints';
import {PSYOPS_ZONES, psyOpsMarkPaint, psyOpsZonePaint} from './psyOpsPaints';
import {mineFillPaint, minedAreaPaint, minedAreaFencedPaint, minefieldAreaPaint} from './minePaints';
import {BEARING_LINES, bearingLinePaint, navigationalLinePaint, rhumbLinePaint} from './maritimeLinePaints';
import {sectorModifierLabelPaint} from './sectorModifierPaints';
import {obstacleBypassPaint} from './obstacleBypassPaints';
import {demonstrationPaint, escortPaint} from './escortAndDemonstrationPaints';
import {directionArrowPaint} from './linePaints';
import {routeControlMeasurePaint} from './routePaints';
import {finalProtectiveFirePaint, linearSmokeTargetPaint, linearTargetPaint} from './linearTargetPaints';
import {airCorridorLabelPaint, airCorridorPaint} from './corridorPaints';
import {followTaskPaint} from './followTaskPaints';
import {retrogradeTaskPaint} from './retrogradePaints';
import {airCoordinatingAreaLabelPaint, airspaceCoordinationAreaLabelPaint} from './airPaints';
import {aegisSingleTargetPaint} from './aegisTargetPaints';
import {
    DEFENDED_AREA_COLOR,
    DEFENDED_AREA_FILL,
    LAUNCH_AREA_COLOR,
    LAUNCH_AREA_FILL,
    activeManeuverAreaPaint,
    cuedAcquisitionDoctrinePaint,
    maritimeFilledAreaPaint,
    radarSearchDoctrinePaint,
    withAxisAmplifiers,
} from './maritimeAreaPaints';
import {convoyPaint} from './convoyPaints';
import {searchAreaPaint} from './searchAreaPaints';
import {airfieldPaint, airfieldPointLabelPaint, airfieldPointPaint} from './airfieldPaints';
import {boundaryPaint, rangeFanLabelPaint} from './boundaryPaints';
import {securityOperationPaint} from './securityPaints';
import {baseOutlinePaint, battlePositionPaint, strongPointPaint, unexplodedOrdnanceAreaPaint} from './echelonPaints';
import {exfiltratePaint, reliefInPlacePaint, turnPaint} from './routedTaskPaints';
import {coordinatedFireLinePaint, engineerWorkLinePaint, munitionFlightPathPaint} from './midLabelLinePaints';
import {arrowheadedLinePaint, forwardLineOfOwnTroopsPaint, lineOfContactPaint} from './scallopPaints';
import {fieldsOfFirePaint, passageLanePaint} from './mobilityPaints';
import {FIELD_OF_FIRE_GRAPHICS} from '../core/fieldOfFire';
import {overheadWirePaint, safeLaneOrGapPaint} from './overheadWirePaints';
import {
    barSymbolPaint,
    baseDefenseZoneLabelPaint,
    crossedMissionTaskLabelPaint,
    crossedMissionTaskPaint,
    defeatPaint,
    advanceToContactPaint,
    movementToContactPaint,
    pursuitPaint,
} from './missionTaskPaints';
import {blockPaint, breachPaint, clearPaint} from './blockPaints';
import {
    attackHelicopterAxisLabelPaint,
    aviationAxisLabelPaint,
    axisOfAdvanceLabelPaint,
    avenueOfApproachLabelPaint,
    counterattackLabelPaint,
    envelopmentLabelPaint,
    frontalAttackLabelPaint,
    infiltrationLabelPaint,
    mobileDefenseLabelPaint,
    bridgeLabelPaint,
    envelopmentGraphicPaint,
    infiltrationGraphicPaint,
    mobileDefenseGraphicPaint,
    movementGraphicPaint,
    advanceToContactLabelPaint,
    movementLabelPaint,
    turningMovementLabelPaint,
} from './movementPaints';
import {
    actionAreaLabelPaint,
    areaDefaultLabelPaint,
    humanTerrainLabelPaint,
    outsideCornerDatePaint,
    areaLabelStackPaint,
    belowShapeLiteralPaint,
    groupOrSeriesOfTargetsLabelPaint,
    positionAreaArtilleryLabelPaint,
    smokeObscurantLabelPaint,
    zoneLabelPaint,
    baseLabelPaint,
} from './areaLabelPaints';
import {
    encirclementPaint,
    fortifiedAreaPaint,
    groupOrSeriesOfTargetsPaint,
    limitedAccessAreaPaint,
    zoneOfFirePaint,
    obstacleAreaPaint,
    restrictedTerrainPaint,
    freeFireAreaCircularPaint,
    plainOutlinePaint,
} from './areaPaints';
import {
    arcMissionTaskPaint,
    containPaint,
    areaFillPaint,
    areaOutlinePaint,
    defaultLinePaint,
    missionTaskLabelPaint,
    obstacleLinePaint,
    phaseLinePaint,
} from './paintFunctions';

/** What a graphic's `graphic` and `label` features paint with. */
export interface GraphicPainters {
    /** The line work. Every graphic has one. */
    graphic: (feature: PaintFeature, context: PaintContext) => Paint[];
    /** The text, when it lives on a separate label feature rather than in the line work. */
    label?: (feature: PaintFeature, context: PaintContext) => Paint[];
}

/**
 * The arc-and-arrowhead mission tasks. All of them cut the gap for their letter
 * from the rendered glyph, and all are ratio-locked, so the label scale tracks the
 * circle's radius.
 *
 * `AreaDefense` belongs to the family and is **not** listed here: it is registered
 * separately below for its solid teeth. Its letter is ratio-locked like the rest
 * (`RATIO_LOCKED_MISSION_TASKS`), and its gap is cut for that letter.
 * @see missionTaskLetterScale
 */
const ARC_MISSION_TASKS: readonly TacticalGraphicName[] = [
    TacticalGraphicName.Control,
    TacticalGraphicName.CordonAndKnock,
    TacticalGraphicName.CordonAndSearch,
    TacticalGraphicName.Deny,
    TacticalGraphicName.Locate,
    TacticalGraphicName.Isolate,
    TacticalGraphicName.Occupy,
    TacticalGraphicName.Retain,
    TacticalGraphicName.Secure,
];

/**
 * The Lines-category graphics with no bespoke style — designation above each end,
 * date-time group below, dashed when planned.
 *
 * Derived from `LineGraphicBase`'s style switch: every `line()` entry that reaches
 * its `default:` branch.
 *
 * `MovingConvoy` and `HaltedConvoy` are **not** here. They belong to the set by
 * shape — the same generator, the same default style — but both are switched off
 * on purpose, so their enum
 * members are commented out. Reviving them means uncommenting seven sites, of
 * which this list is now one.
 */
/**
 * Per-graphic options for the lines that share `defaultLinePaint`.
 *
 * Only the ones that take a country code beside the designation. The fire-support family
 * letters it `T2 ( AS )` and renders `FSCL MND(USA)`; the battlefield handover and delay
 * lines are the same shape, their examples carrying a designation and a
 * date range at each end. Everything else in the list below takes the plain default.
 */
const DEFAULT_LINE_GRAPHICS: readonly TacticalGraphicName[] = [
    TacticalGraphicName.BattlefieldHandoverLine,
    TacticalGraphicName.BridgeheadLine,
    TacticalGraphicName.CommonSensorBoundary,
    TacticalGraphicName.DelayLine,
    TacticalGraphicName.FinalCoordinationLine,
    TacticalGraphicName.FireSupportCoordinationLine,
    TacticalGraphicName.ForwardEdgeOfBattleArea,
    TacticalGraphicName.IdentificationFriendOrFoeOff,
    TacticalGraphicName.IdentificationFriendOrFoeOn,
    TacticalGraphicName.IntelligenceCoordinationLine,
    TacticalGraphicName.LimitOfAdvance,
    TacticalGraphicName.LineOfDeparture,
    TacticalGraphicName.LineOfDepartureOrLineOfContact,
    TacticalGraphicName.ReleaseLine,
    TacticalGraphicName.LightLine,
    TacticalGraphicName.LineGeneric,
    TacticalGraphicName.HandoverLine,
    TacticalGraphicName.NamedAreaOfInterestLine,
    TacticalGraphicName.HoldingLine,
    TacticalGraphicName.NoFireLine,
    TacticalGraphicName.BattlefieldCoordinationLine,
    TacticalGraphicName.RestrictiveFireLine,
];

/**
 * The area graphics with no bespoke style — a plain outline in the affiliation's
 * color, dashed when planned.
 *
 * Derived from `getStyleFromLabels`: every `polygon` / `polygonRect` entry that
 * falls past its 15 named special cases. The largest single family in the library.
 */
const DEFAULT_AREA_GRAPHICS: readonly TacticalGraphicName[] = [
    TacticalGraphicName.AirSpaceCoordinationAreaIrregular,
    TacticalGraphicName.AirSpaceCoordinationAreaRectangular,
    TacticalGraphicName.AirToAirRefuelingRestrictedOperationsZone,
    TacticalGraphicName.AirfieldZone,
    TacticalGraphicName.AirheadLine,
    TacticalGraphicName.AreaOfOperations,
    TacticalGraphicName.ArtilleryTargetIntelligenceZoneIrregular,
    TacticalGraphicName.ArtilleryTargetIntelligenceZoneRectangular,
    TacticalGraphicName.AssaultPosition,
    // 240804. It takes the ordinary rectangle outline; what is bespoke is the upright
    // centre cross, which rides the *label* slot the way the airfield's runways do.
    // @see aegisSingleTargetPaint
    TacticalGraphicName.TargetAreaSingleTargetAegis,
    /*
     * APP-06 §8.10's five ordinary maritime areas: three ellipses and two rectangles. All
     * five are a plain outline in the affiliation's colour with a label block over it, so
     * they belong in this list rather than in `maritimeAreaPaints` -- which carries only
     * the three whose plate names a colour of their own. @see maritimeAreaPaints
     */
    // 200101, 200201 and 200202 are **not** here any more: each carries the fill its own
    // plate names, so each is registered below. The two ship areas of interest keep the
    // plain outline, because their plate names no colour. @see maritimeFilledAreaPaint
    TacticalGraphicName.ShipAreaOfInterestEllipse,
    TacticalGraphicName.ShipAreaOfInterestRectangle,
    TacticalGraphicName.BombArea,
    TacticalGraphicName.TerminallyGuidedMunitionFootprint,
    TacticalGraphicName.Bridgehead,
    TacticalGraphicName.EnemyPrisonerOfWarHoldingArea,
    TacticalGraphicName.HumanTerrain,
    TacticalGraphicName.PenetrationBox,
    TacticalGraphicName.Area,
    TacticalGraphicName.JointTacticalActionArea,
    TacticalGraphicName.SubmarineActionArea,
    TacticalGraphicName.SubmarineGeneratedActionArea,
    TacticalGraphicName.AreaGeneric,
    TacticalGraphicName.AssemblyArea,
    TacticalGraphicName.AttackPosition,
    TacticalGraphicName.BaseCamp,
    TacticalGraphicName.BlueKillBoxIrregular,
    TacticalGraphicName.BlueKillBoxRectangular,
    TacticalGraphicName.BrigadeSupportArea,
    TacticalGraphicName.CallForFireZoneIrregular,
    TacticalGraphicName.CallForFireZoneRectangular,
    TacticalGraphicName.TargetBuildUpAreaIrregular,
    TacticalGraphicName.TargetBuildUpAreaRectangular,
    TacticalGraphicName.TargetValueAreaIrregular,
    TacticalGraphicName.TargetValueAreaRectangular,
    TacticalGraphicName.ZoneOfResponsibilityIrregular,
    TacticalGraphicName.ZoneOfResponsibilityRectangular,
    TacticalGraphicName.CensorZoneIrregular,
    TacticalGraphicName.CensorZoneRectangular,
    TacticalGraphicName.CorpsSupportArea,
    TacticalGraphicName.CriticalFriendlyZoneIrregular,
    TacticalGraphicName.CriticalFriendlyZoneRectangular,
    TacticalGraphicName.DeadSpaceAreaIrregular,
    TacticalGraphicName.DeadSpaceAreaRectangular,
    TacticalGraphicName.DetaineeHoldingArea,
    TacticalGraphicName.DivisionSupportArea,
    TacticalGraphicName.FighterEngagementZone,
    TacticalGraphicName.ExtractionZone,
    TacticalGraphicName.RegimentalSupportArea,
    TacticalGraphicName.DropZone,
    TacticalGraphicName.EngagementArea,
    TacticalGraphicName.FireSupportAreaIrregular,
    TacticalGraphicName.FireSupportAreaRectangular,
    TacticalGraphicName.ForwardArmingAndRefuelingPoint,
    TacticalGraphicName.FreeFireAreaIrregular,
    TacticalGraphicName.FreeFireAreaRectangular,
    TacticalGraphicName.GuerrillaBase,
    TacticalGraphicName.HighAltitudeMissileEngagementZone,
    TacticalGraphicName.HighDensityAirspaceControlZone,
    TacticalGraphicName.JointEngagementZone,
    TacticalGraphicName.KillZone,
    TacticalGraphicName.LandingZone,
    TacticalGraphicName.LowAltitudeMissileEngagementZone,
    TacticalGraphicName.MissileEngagementZone,
    TacticalGraphicName.NamedAreaOfInterest,
    TacticalGraphicName.ObjectiveArea,
    TacticalGraphicName.PickupZone,
    TacticalGraphicName.PositionAreaArtilleryIrregular,
    TacticalGraphicName.PositionAreaArtilleryRectangular,
    TacticalGraphicName.PurpleKillBoxIrregular,
    TacticalGraphicName.PurpleKillBoxRectangular,
    TacticalGraphicName.RefugeeHoldingArea,
    TacticalGraphicName.RestrictedOperationsZone,
    TacticalGraphicName.RestrictiveFireAreaIrregular,
    TacticalGraphicName.RestrictiveFireAreaRectangular,
    TacticalGraphicName.ShortRangeAirDefenseEngagementZone,
    TacticalGraphicName.SmokeObscurant,
    TacticalGraphicName.TargetAreaIrregular,
    TacticalGraphicName.TargetAreaOfInterest,
    TacticalGraphicName.TargetAreaRectangular,
    TacticalGraphicName.UnmannedAircraftRestrictedOperationsZone,
    TacticalGraphicName.WeaponEngagementZone,
];


/**
 * The zone families that share one label layout: prefix over name centered, the two
 * date-time groups outside the shape's upper-left.
 *
 * Split by variant because the date anchor differs. A rectangle's corner is a real
 * vertex and a circle has none, so both use the bounding box; an irregular polygon's
 * bounding-box corner can sit far outside the shape, so those use the real vertex.
 */
const ZONE_GRAPHICS_BOXED: readonly TacticalGraphicName[] = [
    TacticalGraphicName.FireSupportAreaRectangular,
    TacticalGraphicName.FireSupportAreaCircular,
    TacticalGraphicName.ArtilleryTargetIntelligenceZoneRectangular,
    TacticalGraphicName.ArtilleryTargetIntelligenceZoneCircular,
    TacticalGraphicName.CriticalFriendlyZoneRectangular,
    TacticalGraphicName.CriticalFriendlyZoneCircular,
    TacticalGraphicName.TargetBuildUpAreaRectangular,
    TacticalGraphicName.TargetBuildUpAreaCircular,
    TacticalGraphicName.TargetValueAreaRectangular,
    TacticalGraphicName.TargetValueAreaCircular,
    TacticalGraphicName.ZoneOfResponsibilityRectangular,
    TacticalGraphicName.ZoneOfResponsibilityCircular,
    TacticalGraphicName.CensorZoneRectangular,
    TacticalGraphicName.CensorZoneCircular,
    TacticalGraphicName.CallForFireZoneRectangular,
    TacticalGraphicName.CallForFireZoneCircular,
    TacticalGraphicName.DeadSpaceAreaRectangular,
    TacticalGraphicName.DeadSpaceAreaCircular,
    TacticalGraphicName.BlueKillBoxRectangular,
    TacticalGraphicName.BlueKillBoxCircular,
    TacticalGraphicName.PurpleKillBoxRectangular,
    TacticalGraphicName.PurpleKillBoxCircular,
];

/** The four CBRN contaminated areas, and the hazard letter each carries. */
/** The two artillery areas that write their abbreviation into their own boundary. */
export const CARDINAL_LABEL_AREAS: ReadonlyArray<readonly [TacticalGraphicName, string]> = [
    [TacticalGraphicName.ArtilleryManeuverArea, 'AMA'],
    [TacticalGraphicName.ArtilleryReservedArea, 'ARA'],
];

export const CBRN_AREAS: ReadonlyArray<readonly [TacticalGraphicName, string]> = [
    [TacticalGraphicName.BiologicalContaminatedArea, 'B'],
    [TacticalGraphicName.ChemicalContaminatedArea, 'C'],
    [TacticalGraphicName.NuclearContaminatedArea, 'N'],
    [TacticalGraphicName.RadiologicalContaminatedArea, 'R'],
];

/**
 * The toxic-industrial-material variants: the same symbol with a **T** in the bottom of
 * the triangle (APP-06 271701, 271801, 272001).
 *
 * Three, not four. The standard gives nuclear contamination no such subtype, and the gap
 * in the numbering — there is no 271901 — is the standard's, not an omission here.
 */
export const CBRN_TOXIC_AREAS: ReadonlyArray<readonly [TacticalGraphicName, string]> = [
    [TacticalGraphicName.BiologicalContaminatedAreaToxicIndustrialMaterial, 'B'],
    [TacticalGraphicName.ChemicalContaminatedAreaToxicIndustrialMaterial, 'C'],
    [TacticalGraphicName.RadiologicalContaminatedAreaToxicIndustrialMaterial, 'R'],
];

const ZONE_GRAPHICS_IRREGULAR: readonly TacticalGraphicName[] = [
    TacticalGraphicName.ZoneOfResponsibilityIrregular,
    TacticalGraphicName.TargetValueAreaIrregular,
    TacticalGraphicName.TargetBuildUpAreaIrregular,
    TacticalGraphicName.ArtilleryTargetIntelligenceZoneIrregular,
    TacticalGraphicName.CriticalFriendlyZoneIrregular,
    TacticalGraphicName.CensorZoneIrregular,
    TacticalGraphicName.CallForFireZoneIrregular,
    TacticalGraphicName.DeadSpaceAreaIrregular,
    TacticalGraphicName.BlueKillBoxIrregular,
    TacticalGraphicName.PurpleKillBoxIrregular,
];

/** The families whose label is a plain centered stack of designation over dates. */
const STACK_LABEL_GRAPHICS: readonly TacticalGraphicName[] = [
    TacticalGraphicName.NoFireAreaRectangular,
    TacticalGraphicName.NoFireAreaCircular,
    TacticalGraphicName.NoFireAreaIrregular,
    TacticalGraphicName.FireSupportAreaIrregular,
    TacticalGraphicName.FreeFireAreaCircular,
    TacticalGraphicName.FreeFireAreaIrregular,
    TacticalGraphicName.FreeFireAreaRectangular,
    TacticalGraphicName.RestrictiveFireAreaCircular,
    TacticalGraphicName.RestrictiveFireAreaIrregular,
    TacticalGraphicName.RestrictiveFireAreaRectangular,
    TacticalGraphicName.ObstacleRestrictedArea,
];

/** The areas registered with a structural graphic painter, which still need labels. */
const SPECIAL_AREA_GRAPHICS: readonly TacticalGraphicName[] = [
    TacticalGraphicName.ObstacleBelt,
    TacticalGraphicName.ObstacleGroup,
    TacticalGraphicName.ObstacleZone,
    TacticalGraphicName.ObstacleFreeArea,
    TacticalGraphicName.ObstacleRestrictedArea,
    TacticalGraphicName.FortifiedArea,
    TacticalGraphicName.GroupOrSeriesOfTargets,
    TacticalGraphicName.Encirclement,
    TacticalGraphicName.NoFireAreaCircular,
    TacticalGraphicName.NoFireAreaIrregular,
    TacticalGraphicName.NoFireAreaRectangular,
    TacticalGraphicName.WeaponsFreeZone,
];

/**
 * The label painter for an area graphic, mirroring `getAreaLabelStylesFromLabels`.
 *
 * `undefined` means "no bespoke layout", and the caller falls back to
 * {@link areaDefaultLabelPaint} exactly as the OpenLayers switch's `default:` branch
 * does. Keeping the fallback at the call site rather than in here makes the two
 * structures line up, which matters while the routing lives in two places.
 *
 * Every area family now has one.
 */
const AIR_COORDINATING_ZONES: readonly TacticalGraphicName[] = [
    TacticalGraphicName.HighDensityAirspaceControlZone,
    TacticalGraphicName.RestrictedOperationsZone,
    TacticalGraphicName.AirToAirRefuelingRestrictedOperationsZone,
    TacticalGraphicName.UnmannedAircraftRestrictedOperationsZone,
    TacticalGraphicName.WeaponEngagementZone,
    TacticalGraphicName.FighterEngagementZone,
    TacticalGraphicName.JointEngagementZone,
    TacticalGraphicName.MissileEngagementZone,
    TacticalGraphicName.LowAltitudeMissileEngagementZone,
    TacticalGraphicName.HighAltitudeMissileEngagementZone,
    TacticalGraphicName.ShortRangeAirDefenseEngagementZone,
    TacticalGraphicName.WeaponsFreeZone,
];

/**
 * The action areas, which share one Template: the literal and the designation on the first
 * line, the date-time group under it, and `ENY` at the west and east edges when hostile.
 * @see actionAreaLabelPaint
 */
const ACTION_AREAS: readonly TacticalGraphicName[] = [
    TacticalGraphicName.JointTacticalActionArea,
    TacticalGraphicName.SubmarineActionArea,
    TacticalGraphicName.SubmarineGeneratedActionArea,
];

const AIRSPACE_COORDINATION_AREAS: readonly TacticalGraphicName[] = [
    TacticalGraphicName.AirSpaceCoordinationAreaRectangular,
    TacticalGraphicName.AirSpaceCoordinationAreaIrregular,
    TacticalGraphicName.AirSpaceCoordinationAreaCircular,
];

/**
 * The graphics whose Template letters `AM`, `AM1` and `AN` and whose Example prints all
 * three under the symbol.
 *
 * The two ellipses, plus **240802**, which was left out of the first pass and should not have
 * been: its Example is the one that spells the block out in full — `AM = 60 Metres`,
 * `AM1 = 112 Metres`, `AN = 1200 mils` — and it letters all three boxes on its Template.
 * What each of the three *means* differs between the two
 * plates; that reading lives with the paint. @see axisAmplifierPaint
 */
const AXIS_AMPLIFIER_GRAPHICS: readonly TacticalGraphicName[] = [
    TacticalGraphicName.LaunchAreaEllipse,
    TacticalGraphicName.DefendedAreaEllipse,
    TacticalGraphicName.TargetAreaRectangular,
];

/** The maritime areas whose plate prints `<literal> - T` inside the shape. */
const MARITIME_TITLED_AREAS: readonly TacticalGraphicName[] = [
    TacticalGraphicName.LaunchAreaEllipse,
    TacticalGraphicName.DefendedAreaEllipse,
    TacticalGraphicName.DefendedAreaRectangle,
];

/** The maritime areas whose plate prints a bare literal below the shape and letters no `T`. */
const MARITIME_UNTITLED_AREAS: readonly TacticalGraphicName[] = [
    TacticalGraphicName.ShipAreaOfInterestEllipse,
    TacticalGraphicName.ShipAreaOfInterestRectangle,
];

function areaLabelPainterFor(name: TacticalGraphicName) {
    if (ZONE_GRAPHICS_BOXED.includes(name)) return zoneLabelPaint(name, false);
    if (ZONE_GRAPHICS_IRREGULAR.includes(name)) return zoneLabelPaint(name, true);
    if (STACK_LABEL_GRAPHICS.includes(name)) return areaLabelStackPaint(name);
    if (name === TacticalGraphicName.ObstacleFreeArea) return areaLabelStackPaint(name, {before: ['FREE']});
    // 120500 / 120600: T, H and W - W1 stacked, ENY on the flanks. @see baseLabelPaint
    if (name === TacticalGraphicName.BaseCamp || name === TacticalGraphicName.GuerrillaBase) return baseLabelPaint(name);
    // Its plate names the enclosure under the shape and offers no designation box, so there
    // is nothing to type and the default centred label had nothing to draw.
    if (name === TacticalGraphicName.AirheadLine) return belowShapeLiteralPaint('AIRHEAD LINE');
    // 310800 boxes an `N` at the west and east crossings, which the other support areas do
    // not. Everything else about its block is the default: CSA over the designation, dates
    // beneath.
    if (name === TacticalGraphicName.CorpsSupportArea) return areaDefaultLabelPaint(name, true, true);
    // 310200's Template stacks its literal on two lines with the designation **under** it,
    // where every other prefixed area sets the two side by side. @see areaLabelStackPaint
    if (name === TacticalGraphicName.EnemyPrisonerOfWarHoldingArea) {
        return areaLabelStackPaint(name, {literalLines: ['EPW', 'HOLDING AREA']});
    }
    // 370100 sets its literal over field **H**, not over a designation — the one area whose
    // second line is the free text. @see actionAreaLabelPaint for the family that does both
    if (name === TacticalGraphicName.HumanTerrain) return humanTerrainLabelPaint();
    // 150501-150503 and 120700: literal - T over W - W1, with ENY on the flanks when hostile.
    if (ACTION_AREAS.includes(name)) return actionAreaLabelPaint(name);
    /*
     * The maritime areas, and the split inside them.
     *
     * 200101, 200201 and 200202 print `LA - T` / `DA - T` **inside** the shape -- the
     * literal, a hyphen and the operator's designation, which is `actionAreaLabelPaint`'s
     * join exactly. 200401 and 200402 print a bare `AOI` **under** it and letter no `T` at
     * all, so there is nothing to type and the centred stack would have nothing to draw --
     * the airhead line's case. Reading the two pairs as one family is the mistake here:
     * their Templates differ in both the text and where it sits.
     */
    /*
     * **The two ellipses carry the axis block; the rectangle does not.** 200202's
     * Template letters `T` and `AM` only -- its length and orientation come off the two
     * anchor points -- so there is no `AM1` and no `AN` to print, and a block with one
     * line in it is not what the Example shows. @see axisAmplifierPaint
     */
    if (AXIS_AMPLIFIER_GRAPHICS.includes(name)) return withAxisAmplifiers(actionAreaLabelPaint(name));
    if (MARITIME_TITLED_AREAS.includes(name)) return actionAreaLabelPaint(name);
    if (MARITIME_UNTITLED_AREAS.includes(name)) return belowShapeLiteralPaint(getLabel(name));
    // 200300 letters a bare `N` over `W - W1` and has no designation box beneath it, so the
    // letter is a literal line rather than a prefix. @see getLabel
    if (name === TacticalGraphicName.NoAttackZone) {
        return areaLabelStackPaint(name, {literalLines: [getLabel(name)], withDesignation: false});
    }
    if (name === TacticalGraphicName.AreaGeneric) return actionAreaLabelPaint(name, {withAdditionalInfo: true});
    if (name === TacticalGraphicName.GroupOrSeriesOfTargets) return groupOrSeriesOfTargetsLabelPaint(name);
    if (name === TacticalGraphicName.SmokeObscurant) return smokeObscurantLabelPaint();
    if (AIR_COORDINATING_ZONES.includes(name)) return airCoordinatingAreaLabelPaint(name);
    if (AIRSPACE_COORDINATION_AREAS.includes(name)) return airspaceCoordinationAreaLabelPaint(name);
    // The airfield's label block is the ordinary one; what is bespoke is the runway
    // symbol drawn over it, which the paint wraps around the label. @see airfieldPaint
    // Airfield zone is the runway glyph fitted inside a drawn area; APP-06 120400 carries
    // an H amplifier rather than a text label, and the glyph is the symbol either way.
    //
    // The **airfield** itself is not here: 131900 is a one-point static symbol and gets its
    // own pair below, which is the whole difference between the two graphics.
    if (name === TacticalGraphicName.AirfieldZone) {
        return airfieldPaint(areaDefaultLabelPaint(name));
    }
    // 240804's centre cross replaces the ordinary label block rather than joining it: the
    // plate hangs the designation off the cross, not above the area. @see aegisSingleTargetPaint
    if (name === TacticalGraphicName.TargetAreaSingleTargetAegis) {
        return aegisSingleTargetPaint();
    }
    if (
        name === TacticalGraphicName.PositionAreaArtilleryCircular ||
        name === TacticalGraphicName.PositionAreaArtilleryIrregular ||
        name === TacticalGraphicName.PositionAreaArtilleryRectangular
    ) {
        return positionAreaArtilleryLabelPaint(name);
    }
    return undefined;
}


/**
 * The countermobility line obstacles: nine wire types and three anti-tank ditches.
 *
 * Derived from `LineGraphicBase`'s switch rather than hand-listed, like the other
 * families here — the routing lives there until the holders consult this registry.
 */
const WIRE_OBSTACLE_GRAPHICS: readonly TacticalGraphicName[] = [
    TacticalGraphicName.WireUnspecified,
    TacticalGraphicName.WireSingleFence,
    TacticalGraphicName.WireDoubleFence,
    TacticalGraphicName.WireDoubleApronFence,
    TacticalGraphicName.WireLowWireFence,
    TacticalGraphicName.WireHighWireFence,
    TacticalGraphicName.WireSingleConcertina,
    TacticalGraphicName.WireDoubleStrandConcertina,
    TacticalGraphicName.WireTripleStrandConcertina,
];

const ANTI_TANK_DITCH_GRAPHICS: readonly TacticalGraphicName[] = [
    TacticalGraphicName.AntiTankDitchUnderConstruction,
    TacticalGraphicName.AntiTankDitchCompleted,
    TacticalGraphicName.AntiTankDitchReinforcedWithMines,
];

/** The four direction-of-attack arrows. */
const DIRECTION_ARROW_GRAPHICS: readonly TacticalGraphicName[] = [
    TacticalGraphicName.DirectionOfMainAttack,
    TacticalGraphicName.DirectionOfSupportingAttack,
    TacticalGraphicName.AviationDirectionOfAttack,
    TacticalGraphicName.DirectionOfMainAttackFeint,
];

/** Route, main supply route and alternate supply route: one style, three names. */
const ROUTE_GRAPHICS: readonly TacticalGraphicName[] = [
    TacticalGraphicName.Route,
    TacticalGraphicName.MainSupplyRoute,
    TacticalGraphicName.AlternateSupplyRoute,
];

/**
 * The eight air-coordinating corridors: one shape, eight doctrinal names.
 *
 * Exported because it is a symbology fact rather than a paint detail — which graphics
 * carry the corridor's rails, ACP markers and amplifier block — and anything drawing
 * these has to agree on the membership. The catalog generator asks here rather than
 * keeping a list of its own, which was already one name short.
 */
export const CORRIDOR_GRAPHICS: readonly TacticalGraphicName[] = [
    TacticalGraphicName.AirCorridor,
    TacticalGraphicName.LowLevelTransitRoute,
    TacticalGraphicName.MinimumRiskRoute,
    TacticalGraphicName.SafeLane,
    TacticalGraphicName.SpecialCorridor,
    TacticalGraphicName.StandardUseArmyAircraftFlightRoute,
    TacticalGraphicName.TransitCorridor,
    TacticalGraphicName.UnmannedAircraftCorridor,
];

/**
 * The retrograde tasks. Each takes its own designation from `getLabel`, and abatis
 * deliberately has none — a graphic with no letter gets no gap cut for one.
 */
/**
 * The bar-stack symbols: the three explosives readiness states and the executed
 * roadblock. `BAR_SYMBOL_DASHES` says which bar of each is broken.
 */
const BAR_SYMBOL_GRAPHICS: readonly TacticalGraphicName[] = [
    TacticalGraphicName.ExplosivesPlannedStateOfReadiness,
    TacticalGraphicName.ExplosivesStateOfReadiness1Safe,
    TacticalGraphicName.ExplosivesStateOfReadiness2ArmedButPassable,
    TacticalGraphicName.RoadblockCompleteExecuted,
];

/**
 * The circular areas whose holder installs no style of its own — a bare ring in
 * the affiliation's color.
 */
const CIRCULAR_AREA_GRAPHICS: readonly TacticalGraphicName[] = [
    TacticalGraphicName.ArtilleryTargetIntelligenceZoneCircular,
    TacticalGraphicName.BlueKillBoxCircular,
    TacticalGraphicName.CallForFireZoneCircular,
    TacticalGraphicName.TargetBuildUpAreaCircular,
    TacticalGraphicName.TargetValueAreaCircular,
    TacticalGraphicName.ZoneOfResponsibilityCircular,
    TacticalGraphicName.CensorZoneCircular,
    TacticalGraphicName.CriticalFriendlyZoneCircular,
    TacticalGraphicName.DeadSpaceAreaCircular,
    TacticalGraphicName.FireSupportAreaCircular,
    TacticalGraphicName.PurpleKillBoxCircular,
    TacticalGraphicName.TargetAreaCircular,
    // APP-06 200300 -- a bare ring with `N` over `W - W1` inside it.
    TacticalGraphicName.NoAttackZone,
];

/** The circular areas that dash their ring and hatch their interior when planned. */
const CIRCULAR_HATCHED_WHEN_PLANNED: readonly TacticalGraphicName[] = [
    TacticalGraphicName.FreeFireAreaCircular,
    TacticalGraphicName.RestrictiveFireAreaCircular,
    TacticalGraphicName.PositionAreaArtilleryCircular,
    TacticalGraphicName.AirSpaceCoordinationAreaCircular,
];

/** The three security operations, which share one shape and one label treatment. */
const SECURITY_OPERATIONS: readonly TacticalGraphicName[] = [
    TacticalGraphicName.Cover,
    TacticalGraphicName.Guard,
    TacticalGraphicName.Screen,
];

const RETROGRADE_GRAPHICS: readonly TacticalGraphicName[] = [
    TacticalGraphicName.Delay,
    TacticalGraphicName.Withdraw,
    TacticalGraphicName.WithdrawUnderPressure,
    TacticalGraphicName.Disengage,
    TacticalGraphicName.Retirement,
    TacticalGraphicName.ForwardPassageOfLines,
    TacticalGraphicName.RearwardPassageOfLines,
];

/**
 * The movement and maneuver family. Each draws plain line work and an amplifier
 * chosen per graphic — the table mirrors what `LineGraphicBase`'s movement switch
 * used to do inline.
 */
const MOVEMENT_GRAPHICS: readonly TacticalGraphicName[] = [
    TacticalGraphicName.AvenueOfApproach,
    TacticalGraphicName.AttackHelicopterAxisOfAdvance,
    TacticalGraphicName.MainAxisOfAdvance,
    TacticalGraphicName.MainAxisOfAdvanceFeint,
    TacticalGraphicName.AviationAxisOfAdvance,
    TacticalGraphicName.SupportingAxisOfAdvance,
    TacticalGraphicName.Counterattack,
    TacticalGraphicName.CounterattackByFire,
    TacticalGraphicName.InfiltrationLane,
    TacticalGraphicName.Bridge,
    TacticalGraphicName.Gap,
    TacticalGraphicName.AssaultCrossing,
    TacticalGraphicName.FordEasy,
    TacticalGraphicName.FordDifficult,
    TacticalGraphicName.FrontalAttack,
    TacticalGraphicName.TurningMovement,
    TacticalGraphicName.Envelopment,
    TacticalGraphicName.MobileDefense,
    TacticalGraphicName.Infiltration,
];

/** The four that share the axis-of-advance label layout. */
const AXIS_OF_ADVANCE_GRAPHICS: readonly TacticalGraphicName[] = [
    TacticalGraphicName.MainAxisOfAdvance,
    TacticalGraphicName.MainAxisOfAdvanceFeint,
    TacticalGraphicName.SupportingAxisOfAdvance,
    TacticalGraphicName.InfiltrationLane,
];

/** Members whose amplifier is a fixed letter or a bespoke line. */
const MOVEMENT_LABEL_PAINTS: Partial<Record<TacticalGraphicName, () => ReturnType<typeof movementLabelPaint>>> = {
    [TacticalGraphicName.Infiltration]: infiltrationLabelPaint,
    [TacticalGraphicName.Envelopment]: envelopmentLabelPaint,
    [TacticalGraphicName.MobileDefense]: mobileDefenseLabelPaint,
    [TacticalGraphicName.TurningMovement]: turningMovementLabelPaint,
    [TacticalGraphicName.FrontalAttack]: frontalAttackLabelPaint,
    [TacticalGraphicName.AvenueOfApproach]: avenueOfApproachLabelPaint,
    [TacticalGraphicName.Counterattack]: counterattackLabelPaint,
    [TacticalGraphicName.CounterattackByFire]: counterattackLabelPaint,
    [TacticalGraphicName.AviationAxisOfAdvance]: aviationAxisLabelPaint,
    [TacticalGraphicName.AttackHelicopterAxisOfAdvance]: attackHelicopterAxisLabelPaint,
};

function movementLabelFor(name: TacticalGraphicName) {
    if (AXIS_OF_ADVANCE_GRAPHICS.includes(name)) return axisOfAdvanceLabelPaint(name);
    return (MOVEMENT_LABEL_PAINTS[name] ?? movementLabelPaint)();
}

function buildRegistry(): Partial<Record<TacticalGraphicName, GraphicPainters>> {
    const registry: Partial<Record<TacticalGraphicName, GraphicPainters>> = {
        [TacticalGraphicName.PhaseLine]: {graphic: phaseLinePaint(TacticalGraphicName.PhaseLine)},
        [TacticalGraphicName.ObstacleLine]: {graphic: obstacleLinePaint(TacticalGraphicName.ObstacleLine)},
        [TacticalGraphicName.AntiTankWall]: {graphic: antiTankWallPaint()},

        // ── APP-06's protection lines ────────────────────────────────────────
        [TacticalGraphicName.Capture]: {graphic: sweptArcTaskPaint(getLabel(TacticalGraphicName.Capture))},
        [TacticalGraphicName.Seize]: {graphic: sweptArcTaskPaint(getLabel(TacticalGraphicName.Seize))},
        [TacticalGraphicName.FollowAndAssume]: {graphic: followTaskPaint('assume')},
        [TacticalGraphicName.FollowAndSupport]: {graphic: followTaskPaint('support')},
        [TacticalGraphicName.Escort]: {graphic: escortPaint(getLabel(TacticalGraphicName.Escort))},
        [TacticalGraphicName.Demonstration]: {graphic: demonstrationPaint(getLabel(TacticalGraphicName.Demonstration))},
        [TacticalGraphicName.Evacuate]: {graphic: sweptArcTaskPaint(getLabel(TacticalGraphicName.Evacuate))},
        [TacticalGraphicName.Recover]: {graphic: sweptArcTaskPaint(getLabel(TacticalGraphicName.Recover))},
        [TacticalGraphicName.DecisionLine]: {graphic: decisionLinePaint()},
        [TacticalGraphicName.MobilityCorridor]: {graphic: mobilityCorridorPaint()},
        [TacticalGraphicName.MinimumSafeDistanceZone]: {graphic: nestedZonePaint()},
        [TacticalGraphicName.MinimumSafeDistanceMultipleStrike]: {graphic: nestedZonePaint()},
        [TacticalGraphicName.ObstacleBypassEasy]: {graphic: obstacleBypassPaint(TacticalGraphicName.ObstacleBypassEasy)},
        [TacticalGraphicName.ObstacleBypassDifficult]: {graphic: obstacleBypassPaint(TacticalGraphicName.ObstacleBypassDifficult)},
        [TacticalGraphicName.ObstacleBypassImpossible]: {graphic: obstacleBypassPaint(TacticalGraphicName.ObstacleBypassImpossible)},
        [TacticalGraphicName.Mineline]: {graphic: minelinePaint(TacticalGraphicName.Mineline)},
        [TacticalGraphicName.MinefieldStaticDepiction]: {graphic: minefieldStaticPaint()},
        [TacticalGraphicName.MineCluster]: {graphic: mineClusterPaint()},
        [TacticalGraphicName.TripWire]: {graphic: tripWirePaint()},
        [TacticalGraphicName.RaftSite]: {graphic: raftSitePaint()},
        [TacticalGraphicName.FortifiedPosition]: {graphic: fortifiedPositionPaint()},
        [TacticalGraphicName.ProbableLineOfDeployment]: {
            graphic: defaultLinePaint(TacticalGraphicName.ProbableLineOfDeployment, {
                alwaysDashed: true,
                showDates: false,
            }),
        },
        // Same arc geometry and letter rule as the rest of the family, plus a set of solid
        // polygon teeth that `arcMissionTaskPaint` fills.
        [TacticalGraphicName.AreaDefense]: {
            graphic: arcMissionTaskPaint(TacticalGraphicName.AreaDefense, false),
            label: missionTaskLabelPaint(TacticalGraphicName.AreaDefense),
        },

        // ── The areas that draw something structural ──────────────────────────
        // Teeth outward for the belt / group / zone, inward for the free and
        // restricted areas, and the restricted area alone is hatched.
        [TacticalGraphicName.ObstacleBelt]: {graphic: obstacleAreaPaint({outward: true})},
        [TacticalGraphicName.ObstacleGroup]: {graphic: obstacleAreaPaint({outward: true})},
        [TacticalGraphicName.ObstacleZone]: {graphic: obstacleAreaPaint({outward: true})},
        [TacticalGraphicName.ObstacleFreeArea]: {graphic: obstacleAreaPaint({outward: false})},
        [TacticalGraphicName.ObstacleRestrictedArea]: {graphic: obstacleAreaPaint({outward: false, hatched: true})},
        // APP-06 242600 note 1: the boundary is a broken line in *all* status
        // depictions, so the dash is the symbol rather than a status.
        [TacticalGraphicName.ZoneOfFire]: {graphic: zoneOfFirePaint(), label: areaDefaultLabelPaint(TacticalGraphicName.ZoneOfFire)},
        // Told apart from each other by texture alone. @see hatchTileSegments
        // Sector 1 over Sector 2 over field H, which is the whole of what these two say.
        // @see sectorModifierPaints
        [TacticalGraphicName.RestrictedTerrain]: {
            graphic: restrictedTerrainPaint(),
            label: sectorModifierLabelPaint({sectorTwo: true}),
        },
        [TacticalGraphicName.SeverelyRestrictedTerrain]: {
            graphic: restrictedTerrainPaint({dense: true}),
            label: sectorModifierLabelPaint({sectorTwo: true}),
        },

        [TacticalGraphicName.FortifiedArea]: {graphic: fortifiedAreaPaint()},
        [TacticalGraphicName.GroupOrSeriesOfTargets]: {graphic: groupOrSeriesOfTargetsPaint()},
        [TacticalGraphicName.Encirclement]: {graphic: encirclementPaint()},

        // One hatched fill under an affiliation-colored outline. The literal is the
        // symbol's own, not a designation: both plates print it and neither offers a T.
        [TacticalGraphicName.LimitedAccessArea]: {
            graphic: limitedAccessAreaPaint({hatchIsLineWork: true}),
            label: sectorModifierLabelPaint({literal: 'LAA', withDates: true}),
        },
        [TacticalGraphicName.NoFireAreaCircular]: {graphic: limitedAccessAreaPaint()},
        [TacticalGraphicName.NoFireAreaIrregular]: {graphic: limitedAccessAreaPaint()},
        [TacticalGraphicName.NoFireAreaRectangular]: {graphic: limitedAccessAreaPaint()},
        [TacticalGraphicName.WeaponsFreeZone]: {graphic: limitedAccessAreaPaint()},
    };

    for (const name of ARC_MISSION_TASKS) {
        registry[name] = {
            graphic: arcMissionTaskPaint(name, true),
            label: missionTaskLabelPaint(name),
        };
    }

    for (const name of DEFAULT_LINE_GRAPHICS) {
        registry[name] = {graphic: defaultLinePaint(name)};
    }

    for (const name of DEFAULT_AREA_GRAPHICS) {
        registry[name] = {graphic: areaOutlinePaint(name)};
    }
    // Field B breaks the outline at the bottom, under the standard that boxes it. @see baseOutlinePaint
    for (const name of [TacticalGraphicName.BaseCamp, TacticalGraphicName.GuerrillaBase]) {
        registry[name] = {graphic: baseOutlinePaint(name)};
    }

    for (const name of WIRE_OBSTACLE_GRAPHICS) {
        registry[name] = {graphic: wireObstaclePaint(name)};
    }

    for (const name of ANTI_TANK_DITCH_GRAPHICS) {
        registry[name] = {graphic: antiTankDitchPaint(name)};
    }

    registry[TacticalGraphicName.FortifiedLine] = {graphic: fortifiedLinePaint(TacticalGraphicName.FortifiedLine)};

    for (const name of DIRECTION_ARROW_GRAPHICS) {
        registry[name] = {graphic: directionArrowPaint(name)};
    }

    for (const name of ROUTE_GRAPHICS) {
        registry[name] = {graphic: routeControlMeasurePaint(name)};
    }

    // 0.75 for the disrupts, not the 0.6 default: it centers the "D" on the middle
    // prong, which spans 0.5 to 1.0 of the operator's drawn base.
    registry[TacticalGraphicName.TacticalBlock] = {graphic: blockPaint(getLabel(TacticalGraphicName.TacticalBlock))};
    registry[TacticalGraphicName.Penetration] = {graphic: blockPaint(getLabel(TacticalGraphicName.Penetration))};
    registry[TacticalGraphicName.Block] = {graphic: blockPaint(getLabel(TacticalGraphicName.Block))};
    registry[TacticalGraphicName.Bypass] = {graphic: breachPaint(getLabel(TacticalGraphicName.Bypass))};
    registry[TacticalGraphicName.Canalize] = {graphic: breachPaint(getLabel(TacticalGraphicName.Canalize))};
    registry[TacticalGraphicName.Breach] = {graphic: breachPaint(getLabel(TacticalGraphicName.Breach))};
    registry[TacticalGraphicName.Clear] = {graphic: clearPaint(getLabel(TacticalGraphicName.Clear))};
    registry[TacticalGraphicName.TacticalDisrupt] = {graphic: clearPaint(getLabel(TacticalGraphicName.TacticalDisrupt), 0.75)};
    // The obstacle effect's three heads are solid; the mission task's are open. @see clearPaint
    registry[TacticalGraphicName.Disrupt] = {graphic: clearPaint(getLabel(TacticalGraphicName.Disrupt), 0.75, [1, 3, 5])};

    for (const [name, label] of CARDINAL_LABEL_AREAS) {
        registry[name] = {
            graphic: cardinalBoundaryPaint(label),
            // **No literal in the middle.** These two write their abbreviation into their
            // own boundary, four times over, so the centre block carries the designation
            // and the date and nothing else.
            label: cardinalLabelPaint(label, areaDefaultLabelPaint(name, false)),
        };
    }
    for (const [name, letter] of CBRN_AREAS) {
        registry[name] = {
            graphic: cbrnContaminatedAreaPaint(),
            label: cbrnMarkPaint(letter, areaDefaultLabelPaint(name)),
        };
    }
    for (const [name, letter] of CBRN_TOXIC_AREAS) {
        registry[name] = {
            graphic: cbrnContaminatedAreaPaint(),
            label: cbrnMarkPaint(letter, areaDefaultLabelPaint(name), {toxic: true}),
        };
    }
    for (const name of MOVEMENT_GRAPHICS) {
        registry[name] = {graphic: movementGraphicPaint(), label: movementLabelFor(name)};
    }

    // Three of the family draw their own line work, and the OpenLayers holder used to
    // be the only place that said so — it installed these *after* the registry's
    // painter, so MapLibre kept the generic one and drew mobile defense's teeth
    // hollow and the two approaches without their letter gap.
    registry[TacticalGraphicName.Infiltration] = {
        graphic: infiltrationGraphicPaint(),
        label: movementLabelFor(TacticalGraphicName.Infiltration),
    };
    // Envelopment's line work is the movement family's, and so is its letter — now that
    // its generator hands over the run's two ends rather than one pre-placed point.
    //
    // It was routed to `missionTaskLabelPaint`, which draws the letter at whatever point
    // the generator named. That point is exact in 4326 and a little off the *straight
    // segment* a renderer draws between the run's reprojected ends, by an error that
    // grows with the run — so the "E" slid out of its hole as the graphic got bigger,
    // which is the one thing the hole exists to prevent. `envelopmentLabelPaint` finds
    // the quarter point on the projected segment instead, where the gap is cut.
    registry[TacticalGraphicName.Envelopment] = {
        graphic: envelopmentGraphicPaint(),
        label: envelopmentLabelPaint(),
    };
    // The crossings label themselves like an amplifier rather than like an arrow —
    // the OpenLayers holder said so and the registry did not, so MapLibre sized a
    // bridge's designation by the crossing's span and drew it several times too big.
    for (const name of [
        TacticalGraphicName.Bridge,
        TacticalGraphicName.Gap,
        TacticalGraphicName.AssaultCrossing,
    ]) {
        registry[name] = {graphic: movementGraphicPaint(), label: bridgeLabelPaint()};
    }
    registry[TacticalGraphicName.MobileDefense] = {
        graphic: mobileDefenseGraphicPaint(),
        label: movementLabelFor(TacticalGraphicName.MobileDefense),
    };

    // The four crossed tasks share one shape and differ only in their letter and in
    // which arm is hashed, so both halves are parameterised by name alone.
    for (const name of CROSSED_MISSION_TASKS) {
        registry[name] = {graphic: crossedMissionTaskPaint(name), label: crossedMissionTaskLabelPaint(name)};
    }
    // Defeat is not one of them — its arrows do not cross and are filled rather than
    // stroked — but its `D` is sized by the same rule, so it takes their label paint.
    registry[TacticalGraphicName.Defeat] = {
        graphic: defeatPaint(),
        label: crossedMissionTaskLabelPaint(TacticalGraphicName.Defeat),
    };

    // The readiness states differ only in which bar is dashed — a stroke property, so
    // it cannot live in the geometry and every one of them needs a paint function.
    for (const name of BAR_SYMBOL_GRAPHICS) {
        registry[name] = {graphic: barSymbolPaint(name)};
    }

    // The circular fire-support areas. Four of them dash and hatch when planned;
    // the rest are a bare ring. Their labels come from the zone tables below, which
    // already list the circular variants — they were skipped only because no graphic
    // painter was registered for them to hang off.
    for (const name of CIRCULAR_AREA_GRAPHICS) {
        registry[name] = {graphic: plainOutlinePaint()};
    }
    for (const name of CIRCULAR_HATCHED_WHEN_PLANNED) {
        registry[name] = {graphic: freeFireAreaCircularPaint()};
    }

    /*
     * The three maritime areas whose plate states a colour outright, and the two
     * sustainment lines and the search area.
     *
     * None of these five can fall through to a family list: 200500 and 200700 answer to a
     * fixed colour rather than to the affiliation, 200600 carries a fill, and the convoys
     * and the search area synthesize their whole outline in screen space.
     */
    registry[TacticalGraphicName.LaunchAreaEllipse] =
        {graphic: maritimeFilledAreaPaint(LAUNCH_AREA_COLOR, LAUNCH_AREA_FILL)};
    registry[TacticalGraphicName.DefendedAreaEllipse] =
        {graphic: maritimeFilledAreaPaint(DEFENDED_AREA_COLOR, DEFENDED_AREA_FILL)};
    registry[TacticalGraphicName.DefendedAreaRectangle] =
        {graphic: maritimeFilledAreaPaint(DEFENDED_AREA_COLOR, DEFENDED_AREA_FILL)};
    registry[TacticalGraphicName.ActiveManeuverArea] = {graphic: activeManeuverAreaPaint()};
    registry[TacticalGraphicName.CuedAcquisitionDoctrine] = {graphic: cuedAcquisitionDoctrinePaint()};
    /*
     * **One painter, no label slot.** 200700 is drawn from three anchor points since
     * which puts it on a line holder — and a line holder draws everything off
     * the one geometry. Its `T` rides the graphic's own collection, so registering a label
     * painter as well would draw the designation twice on MapLibre and once here.
     */
    registry[TacticalGraphicName.RadarSearchDoctrine] = {graphic: radarSearchDoctrinePaint()};
    registry[TacticalGraphicName.MovingConvoy] = {graphic: convoyPaint(TacticalGraphicName.MovingConvoy)};
    registry[TacticalGraphicName.HaltedConvoy] = {graphic: convoyPaint(TacticalGraphicName.HaltedConvoy)};
    registry[TacticalGraphicName.SearchArea] = {graphic: searchAreaPaint()};
    registry[TacticalGraphicName.NavigationalLine] = {graphic: navigationalLinePaint()};

    registry[TacticalGraphicName.CoordinatedFireLine] = {graphic: coordinatedFireLinePaint(TacticalGraphicName.CoordinatedFireLine)};
    registry[TacticalGraphicName.EngineerWorkLine] = {graphic: engineerWorkLinePaint(TacticalGraphicName.EngineerWorkLine)};
    registry[TacticalGraphicName.MunitionFlightPath] = {graphic: munitionFlightPathPaint()};
    registry[TacticalGraphicName.ForwardLineOfOwnTroops] = {graphic: forwardLineOfOwnTroopsPaint()};
    registry[TacticalGraphicName.LineOfContact] = {graphic: lineOfContactPaint()};
    for (const name of FIELD_OF_FIRE_GRAPHICS) registry[name] = {graphic: fieldsOfFirePaint(name)};
    registry[TacticalGraphicName.PassageLane] = {graphic: passageLanePaint()};
    /*
     * The safe lane calls the passage lane's own paint for its line work, so the outline
     * stays literally the same function -- two copies of one construction do not stay the
     * same shape -- and adds the amplifier column APP-06 letters and the FM does not.
     */
    registry[TacticalGraphicName.SafeLaneOrGap] = {graphic: safeLaneOrGapPaint()};
    registry[TacticalGraphicName.OverheadWire] = {graphic: overheadWirePaint()};
    // 'F' for the mission task, '' for the table 5-19 twin and the ferry crossing.
    registry[TacticalGraphicName.TacticalFix] = {graphic: arrowheadedLinePaint(getLabel(TacticalGraphicName.TacticalFix), {openHead: true})};
    registry[TacticalGraphicName.Fix] = {graphic: arrowheadedLinePaint(getLabel(TacticalGraphicName.Fix), {openHead: true})};
    registry[TacticalGraphicName.FerryCrossing] = {graphic: arrowheadedLinePaint()};

    registry[TacticalGraphicName.Pursuit] = {
        graphic: pursuitPaint(TacticalGraphicName.Pursuit),
        label: missionTaskLabelPaint(TacticalGraphicName.Pursuit),
    };
    registry[TacticalGraphicName.MovementToContact] = {
        graphic: movementToContactPaint(),
        label: missionTaskLabelPaint(TacticalGraphicName.MovementToContact),
    };
    // APP-06's advance to contact: a different symbol, so a different paint. Its bolt
    // needs no screen-space offset because it leaves the wing already clear of the
    // outline, where FM's badge starts its two on the flank. @see AdvanceToContact
    registry[TacticalGraphicName.AdvanceToContact] = {
        graphic: advanceToContactPaint(),
        // APP-06 342900's T and W . W1 boxes -- the amplifier set FM's badge does not
        // carry at all. @see advanceToContactLabelPaint for why it is one line.
        label: advanceToContactLabelPaint(),
    };
    // Its label is the one hardcoded string in the family, and it tracks the circle
    // rather than the zoom.
    registry[TacticalGraphicName.BaseDefenseZone] = {
        graphic: plainOutlinePaint(),
        label: baseDefenseZoneLabelPaint(),
    };
    // Shape-only symbols: the position bracket and its arrows *are* the graphic, and
    // there is no letter to render. @see FM 1-02.2 table 6-1
    for (const name of [TacticalGraphicName.AttackByFire, TacticalGraphicName.SupportByFire]) {
        registry[name] = {graphic: plainOutlinePaint()};
    }
    // Exploitation runs through the block holder but installs no style of its own, so
    // it takes that holder's fallback — filled, not merely outlined.
    registry[TacticalGraphicName.Exploitation] = {graphic: areaFillPaint()};
    // The point-anchored tasks with no bespoke line work: a plain ring and the
    // family's centered designation.
    registry[TacticalGraphicName.Ambush] = {
        graphic: plainOutlinePaint(),
        label: missionTaskLabelPaint(TacticalGraphicName.Ambush),
    };
    // Abatis is a drawn route carrying one fixed-size chevron, so the whole symbol is
    // in the geometry and a plain stroke draws it. It has no doctrinal designation —
    // it sat in the group above and took `missionTaskLabelPaint`, which rendered
    // nothing for it. @see Abatis
    registry[TacticalGraphicName.Abatis] = {graphic: plainOutlinePaint()};

    // Turn's "T" comes off its own label feature, so the graphic painter takes the
    // letter only to size the gap it cuts for it.
    for (const name of [TacticalGraphicName.Turn, TacticalGraphicName.TacticalTurn]) {
        registry[name] = {graphic: turnPaint(getLabel(name)), label: missionTaskLabelPaint(name)};
    }
    registry[TacticalGraphicName.ReliefInPlace] = {graphic: reliefInPlacePaint('RIP')};
    // Contain is a drawn line of two or three points, so its paint reads the centre, the letter's
    // place and the optional arrow off its own line work and draws the letter itself. @see containPaint
    registry[TacticalGraphicName.Contain] = {graphic: containPaint()};
    // **One paint for both.** 343700 and 343800 are the same construction and the letter is
    // the only difference, so the label has to be set the same way too: the infiltration
    // used `fixedLetterPaint` at the label span's midpoint, which put `IN` somewhere the
    // exfiltration never puts `EX`. @see Exfiltrate, Infiltration
    for (const name of [TacticalGraphicName.Exfiltrate, TacticalGraphicName.Infiltration]) {
        registry[name] = {graphic: exfiltratePaint(getLabel(name))};
    }

    // The contour line's dose sits in a single break at the top of the outline.
    registry[TacticalGraphicName.RadiationDoseRateContourLine] = {
        graphic: contourLineBoundaryPaint(),
        // Nothing under it: the dose belongs in the break, and a centre block would be
        // the same text twice.
        label: contourLineLabelPaint(() => []),
    };
    // Three shapes, one construction: an outline and a loudspeaker inside it.
    for (const name of PSYOPS_ZONES) {
        registry[name] = {
            graphic: psyOpsZonePaint(),
            label: psyOpsMarkPaint(outsideCornerDatePaint(name === TacticalGraphicName.PsyOpsZoneIrregular)),
        };
    }
    // The two mine areas: different outlines, the same row of mines inside.
    registry[TacticalGraphicName.MinefieldDynamicDepiction] = {
        graphic: minefieldAreaPaint(),
        label: mineFillPaint(),
    };
    // APP-06 §8.11. One paint for all nine; the letter and the dash are the symbol.
    for (const name of BEARING_LINES) {
        registry[name] = {graphic: bearingLinePaint(name)};
    }
    registry[TacticalGraphicName.NavigationalRhumbLine] = {graphic: rhumbLinePaint()};

    registry[TacticalGraphicName.MinedArea] = {
        graphic: minedAreaPaint(),
        label: mineFillPaint(),
    };
    registry[TacticalGraphicName.MinedAreaFenced] = {
        graphic: minedAreaFencedPaint(),
        label: mineFillPaint(),
    };
    // The point airfield: arms pinned to a screen size, designation beside them.
    registry[TacticalGraphicName.Airfield] = {
        graphic: airfieldPointPaint(),
        label: airfieldPointLabelPaint(TacticalGraphicName.Airfield),
    };
    registry[TacticalGraphicName.BattlePosition] = {graphic: battlePositionPaint()};
    // APP-06 151202: the same construction, broken in every status. @see battlePositionPaint
    registry[TacticalGraphicName.BattlePositionPreparedButNotOccupied] = {graphic: battlePositionPaint({alwaysDashed: true})};
    registry[TacticalGraphicName.StrongPoint] = {graphic: strongPointPaint()};
    registry[TacticalGraphicName.UnexplodedExplosiveOrdnanceArea] = {graphic: unexplodedOrdnanceAreaPaint()};

    registry[TacticalGraphicName.Boundary] = {graphic: boundaryPaint()};
    // The fans' line work is a plain stroke; everything doctrinal about them is in
    // the band labels.
    for (const name of [
        TacticalGraphicName.WeaponSensorRangeFanCircular,
        TacticalGraphicName.WeaponSensorRangeFanSector,
    ]) {
        registry[name] = {graphic: plainOutlinePaint(), label: rangeFanLabelPaint(name)};
    }

    // Cover, guard and screen. The line work paints; the center symbol does not, because
    // it is injected by the host and no renderer-agnostic description of it exists.
    //
    // Building one through the public API used to need five options that are not on
    // `TacticalGraphicProperties` — centerPadding, arrowLength, arrowDepth,
    // arrowHeadLength, arrowHeadDegree. It does not any more: APP-06 gives these three
    // four anchor points, so a two-point LineString base is the whole input and the
    // generator derives the rest. `renderTacticalGraphic` with a bare `{name}` and such a
    // base returns the full symbol.
    for (const name of SECURITY_OPERATIONS) {
        registry[name] = {graphic: securityOperationPaint(getLabel(name))};
    }

    for (const name of RETROGRADE_GRAPHICS) {
        registry[name] = {graphic: retrogradeTaskPaint(getLabel(name), name)};
    }

    for (const name of CORRIDOR_GRAPHICS) {
        registry[name] = {graphic: airCorridorPaint(), label: airCorridorLabelPaint(name)};
    }

    registry[TacticalGraphicName.LinearTarget] = {graphic: linearTargetPaint(TacticalGraphicName.LinearTarget)};
    registry[TacticalGraphicName.LinearSmokeTarget] = {graphic: linearSmokeTargetPaint(TacticalGraphicName.LinearSmokeTarget)};
    registry[TacticalGraphicName.FinalProtectiveFire] = {graphic: finalProtectiveFirePaint()};

    // Labels last, over whatever graphic painter was registered above. Every area
    // gets one: the bespoke layout if its family has one, the default otherwise.
    //
    // **The three at the end are areas whose *graphic* is bespoke enough to be
    // registered on their own**, which put them outside the four family lists and so
    // outside this loop — and an area's labels live on a separate feature, so with no
    // painter they simply did not draw. Measured, BattlePosition showed 28% of
    // OpenLayers' ink at a far zoom: the box, and neither its designation nor its
    // date-time group.
    for (const name of [
        ...DEFAULT_AREA_GRAPHICS,
        ...SPECIAL_AREA_GRAPHICS,
        ...CIRCULAR_AREA_GRAPHICS,
        ...CIRCULAR_HATCHED_WHEN_PLANNED,
        // Registered on their own for their fills, so outside the four family lists --
        // and an area's labels live on a separate feature, which with no painter simply
        // does not draw. @see the note above
        TacticalGraphicName.LaunchAreaEllipse,
        TacticalGraphicName.DefendedAreaEllipse,
        TacticalGraphicName.DefendedAreaRectangle,
        TacticalGraphicName.BattlePosition,
        TacticalGraphicName.BattlePositionPreparedButNotOccupied,
        TacticalGraphicName.StrongPoint,
        TacticalGraphicName.UnexplodedExplosiveOrdnanceArea,
    ]) {
        const entry = registry[name];
        if (entry) entry.label = areaLabelPainterFor(name) ?? areaDefaultLabelPaint(name);
    }

    return registry;
}

const REGISTRY = buildRegistry();

/** Every graphic that has a paint function today. */
export const PAINTABLE_GRAPHICS: readonly TacticalGraphicName[] = Object.keys(REGISTRY) as TacticalGraphicName[];

/** Whether `name` has been ported to a paint function yet. */
export function isPaintable(name: TacticalGraphicName): boolean {
    return name in REGISTRY;
}

/** The painters for `name`, or `undefined` if it has not been ported. */
export function getPaintFunction(name: TacticalGraphicName): GraphicPainters | undefined {
    return REGISTRY[name];
}
