import {Feature, LineString, Position} from 'geojson';
import {TacticalGraphicName} from './type';
import {FIELD_OF_FIRE_GRAPHICS} from './fieldOfFire';
import {getDrawArrowheadLast} from './config';
import * as turf from './turf';
import {exploitationTailPoint} from '../graphics/exploitationAnchors';

/**
 * # Which end of a drawn line is the arrowhead
 *
 * APP-06 Edition E describes every arrow symbol by numbered anchor points, and it numbers
 * the **arrowhead first**. Avenue of Approach (152300) is the type specimen, and the
 * sentence is repeated word for word across the whole offensive-manoeuvre family:
 *
 * > Anchor Points. The symbol requires N anchor points, where N is between 3 and 50.
 * > **Point 1 defines the tip of the arrowhead.** Point N-1 defines the rear of the
 * > symbol. Point N defines the back of the arrowhead.
 *
 * The library drew them the other way round: the generators build their heads at
 * `coordinates[coordinates.length - 1]`, so the arrow landed on the operator's *last* click
 * and the stored base ran rear to tip. Nothing rendered wrong -- an arrow points where it
 * was aimed either way -- but the saved point list was the reverse of the one the standard
 * describes, and the app contradicted itself: the graphics converted to drawn anchors
 * in 2026-08 (Turn, Ambush, Pursuit, Envelopment, Contain, Tactical Turn) *do* follow
 * APP-06's numbering, so a Turn took its arrowhead from the first click while an Avenue of
 * Approach drawn with the identical drag took it from the last.
 *
 * **FM 1-02.2 does not enter into it.** The field manual prints the drawn symbol and the
 * orientation it carries ("the arrow points in the direction the convoy is moving"); it
 * publishes no anchor-point numbering at all, for any graphic. APP-06 is the only
 * authority on point order, which is why this table is stated in APP-06's terms.
 *
 * ## What this module does, and does not, change
 *
 * The **stored** base -- what the operator drew, what persistence saves, what an exchange
 * format would carry -- is APP-06's order for the graphics listed here. That is the tip
 * for almost all of them; for the two blocks it is the vertical bar and for fields of fire
 * the vertex, because those are the ends *their* rules number first. The list is "the
 * standard numbers this graphic from the other end", not "this graphic has an arrow". The **generators** are untouched: `TacticalGraphicsBase.generate` hands them a
 * reversed copy, so every shape, decoration size and handle contract is exactly what it
 * was. One statement, read by both renderers, rather than thirty-odd edits across fifteen
 * generators and the holders that measure them.
 *
 * Two things it deliberately leaves alone. APP-06 spends its **last** point on the
 * arrow's width ("Point N determines the width"); this library carries width as a
 * `width` / `radius` amplifier in metres instead, which is a different divergence and not
 * one a reversal can fix. And graphics whose rule already numbers the tip last --
 * Exfiltrate and Infiltrate (343700 / 343800) put it at point 3, the swept-arc tasks at
 * point 4 -- are conformant as they stand and are **not** listed here.
 *
 * @see drawnAnchors.ts, which is the same rule for the seven graphics that store anchors
 */

/**
 * The graphics whose drawn point 1 is the end APP-06 numbers first: the arrowhead, except
 * for the two blocks, whose bar it is, and fields of fire, whose vertex.
 *
 * The trailing comment is the APP-06 entity code and the clause that puts that end first.
 * `drawOrder.test.ts` reads these codes back out of `GRAPHIC_ENTITY_CODES`, so a graphic
 * cannot be listed here under a code it does not carry.
 */
export const TIP_FIRST_GRAPHICS: readonly string[] = [
    // -- The N-point offensive arrows. One rule, quoted above, shared by all of them --
    TacticalGraphicName.AvenueOfApproach,                 // 152300
    TacticalGraphicName.MainAxisOfAdvance,                // 151403 Main Attack
    TacticalGraphicName.MainAxisOfAdvanceFeint,           // 151406 Feint
    TacticalGraphicName.SupportingAxisOfAdvance,          // 151404 Supporting Attack
    TacticalGraphicName.AviationAxisOfAdvance,            // 151401 Airborne/Aviation
    TacticalGraphicName.AttackHelicopterAxisOfAdvance,    // 151402 Attack Helicopter
    // Registered without an enum member -- the axis family's fifth variant, reachable
    // through the registry but not through the UI.
    TacticalGraphicName.FollowAndAssume,
    TacticalGraphicName.FollowAndSupport,
    TacticalGraphicName.Counterattack,                    // 340600 Counter-Attack
    TacticalGraphicName.CounterattackByFire,              // 340700 Counter-Attack by Fire
    TacticalGraphicName.AdvanceToContact,                 // 342900
    TacticalGraphicName.FrontalAttack,                    // 152700
    TacticalGraphicName.TurningMovement,                  // 152900
    TacticalGraphicName.MobileDefense,                    // 152800 "Point 1 defines the tip of the arrowhead"

    // -- The direction-of-attack arrows, since snapshot version 3 --
    // Each Template letters PT 1 at the arrowhead and PT 2 at the rear. They were drawn rear
    // first until then, so a file older than version 3 is reversed on read. @see upgradeSavedLine
    TacticalGraphicName.AviationDirectionOfAttack,        // 140601 Aviation
    TacticalGraphicName.DirectionOfMainAttack,            // 140602 Main Attack
    TacticalGraphicName.DirectionOfSupportingAttack,      // 140603 Supporting Attack
    TacticalGraphicName.DirectionOfMainAttackFeint,       // 140605 Feint

    // -- The cane: a straight run into an arrowhead, with a 180-degree arc at the back --
    // "Point 1 defines the tip of the arrowhead. Point 2 defines the end of the straight
    // line portion. Point 3 defines the diameter and orientation of the arc."
    TacticalGraphicName.Delay,                            // 340800
    TacticalGraphicName.Withdraw,                         // 342400
    TacticalGraphicName.WithdrawUnderPressure,            // 342500
    TacticalGraphicName.Disengage,                        // 344400
    TacticalGraphicName.Retirement,                       // 342000 Retire
    TacticalGraphicName.ForwardPassageOfLines,            // 344100
    TacticalGraphicName.RearwardPassageOfLines,           // 344200
    /*
     * **343100 exploit left**, for the reason the four brackets and the two
     * blocks left. It was here because its rule numbers the arrowhead's tip
     * point 1 while the old two-point generator built that head at the *last* vertex, so the
     * line had to be turned around on the way in. Its base carries all three of the points its
     * plate letters now, in the plate's own order, and a reversal would hand the reader points
     * 3 and 2 where it expects points 1 and 2 — and point 3 is not even on the axis.
     *
     * A legacy two-point save needs no flip: point 1 was its tip already, so the two points it
     * holds are exactly PT 1 and PT 2. What it is missing is PT 3, and `exploitationAnchors`
     * is the one place that can tell the two shapes apart. @see exploitationAnchors
     */

    // -- Mission tasks drawn as a route into a front --
    TacticalGraphicName.Fix,                              // 270503 obstacle effect
    TacticalGraphicName.TacticalFix,                      // 341100 mission task
    /*
     * **Bypass, canalize, clear and breach left**, when they stopped carrying
     * the front's width as an amplifier and started storing the three anchor points their
     * rules name. The reversal existed for the two-point base: the rule numbers the front
     * feature first and the rear last, while the generators build the front at the *last*
     * vertex, so the line had to be turned around on the way in. With points 1, 2 and 3
     * stored in the plate's own order there is nothing left to reconcile — and reversing a
     * three-point base actively breaks it, since it hands the reader point 3 and point 2 as
     * the front edge. A legacy two-point save still needs the flip, and gets it in
     * `frontEdgeFrame`, which is the one place that can tell the two shapes apart.
     * @see frontEdgeFrame
     */
    // **The two blocks left.** They were here because 270501 and 340100 number
    // the bar first -- "Points 1 and 2 define the endpoints of the symbol's vertical line" --
    // while the old two-point generator drew that bar on the *last* vertex, so the stored
    // order had to be reversed on the way in. The bar is points 1 and 2 now and the generator
    // reads them in the standard's own order, so a reversal would hand it `[point 3, point 2,
    // point 1]` and build the T inside out. Disrupt was never here, for the matching reason:
    // 270502 numbers the longest arrow's tip third, which is where ours already was.
    // @see Block, blockAnchors
    // **341800 left**, with the four brackets and for their reason: a
    // three-point base hands the reader points 3 and 2 as its front edge if it is reversed
    // on the way in. A two-point save still needs the flip and gets it in `legacyAxis`,
    // which is the one place that can tell the two base shapes apart. @see frontEdgeFrame
    // **341900 left**, for the same reason the two blocks did. It was here
    // because the standard numbers the first arrowhead's tip as point 1 while the old
    // two-point generator drew that arrow on the *last* vertex. The base carries all four
    // points in the standard's own order now, so a reversal hands the generator
    // `[P4, P3, P2, P1]` and draws the hairpin backwards -- reported as "RIP is drawing
    // points in the wrong order based on template". A legacy two-point save still needs the
    // flip and gets it in `ReliefInPlace.points`, the one place that can tell the two base
    // shapes apart. @see ReliefInPlace
    //
    // 343300 demonstration was never here: its point 1 is an arrowhead tip too, but its
    // four points were derived rather than placed and no reversal applied.

    // -- The V --
    // 140500 is the one that does not read "tip first": "Point 1 defines the **vertex**
    // of the symbol. Points 2 and 3 define the tips of the arrowheads." Its apex was
    // drawn second and sits *between* the two legs, so a reversal would only swap the
    // legs and leave the vertex in the middle. It gets a swap instead. @see SWAP_FIRST_TWO
    TacticalGraphicName.FieldsOfFire,                     // 140500
    // 2525E's variants on the same V number their points the same way.
    TacticalGraphicName.FinalProtectiveFireLeft,         // 140501
    TacticalGraphicName.FinalProtectiveFireRight,         // 140502
    TacticalGraphicName.PrincipalDirectionOfFire,         // 140503
    TacticalGraphicName.SecondaryDirectionOfFire,         // 140504
    // 152200 reads the same way -- "Point 1 defines the vertex of the graphic. Points 2
    // and 3 define the tips of the arrowheads" -- and is built the same way, apex in the
    // middle. So it joins fields of fire in `SWAP_FIRST_TWO` rather than being reversed.
    TacticalGraphicName.SearchArea,                       // 152200

    // -- The convoys --
    // "Point 1 defines the tip of the arrowhead and point 2 defines the rear of the
    // symbol." A plain two-point reversal; there is no middle vertex to swap.
    TacticalGraphicName.MovingConvoy,                     // 330100
    TacticalGraphicName.HaltedConvoy,                     // 330200
];

/**
 * The graphics that joined {@link TIP_FIRST_GRAPHICS} with snapshot version 3. A base saved
 * before then holds them rear first, and the restore reverses it. @see upgradeSavedLine
 */
export const TIP_FIRST_SINCE_SNAPSHOT_3: readonly string[] = [
    TacticalGraphicName.AviationDirectionOfAttack,
    TacticalGraphicName.DirectionOfMainAttack,
    TacticalGraphicName.DirectionOfSupportingAttack,
    TacticalGraphicName.DirectionOfMainAttackFeint,
];

/**
 * The graphics whose points are reordered by something other than a reversal.
 *
 * Fields of fire and the search area, and only because each one's apex is the **middle**
 * vertex of a three-point base: `[end, apex, end]` is what the generator reads, `[apex, end, end]` is
 * APP-06's numbering, and swapping the first two carries one into the other -- for the
 * two-point sketch an operator has drawn halfway through, as well as for the finished V.
 *
 * Swapping two elements is its own inverse, exactly as reversal is, so the same function
 * serves both directions here too.
 */
const SWAP_FIRST_TWO = new Set<string>([...FIELD_OF_FIRE_GRAPHICS, TacticalGraphicName.SearchArea]);

const TIP_FIRST = new Set<string>(TIP_FIRST_GRAPHICS);

/**
 * Whether this graphic files its points in APP-06's order rather than rear-to-tip -- so
 * point 1 is its arrowhead, or the bar on a block, or the vertex of a fields of fire.
 *
 * The question a draw tool, a properties panel, a sample sheet or a test needs answered.
 */
export function drawsTipFirst(name: TacticalGraphicName | string | undefined): boolean {
    return name !== undefined && TIP_FIRST.has(name);
}

/**
 * The coordinates a **generator** reads: rear first, tip last, which is the convention
 * every `generateGraphics` in this package was written against.
 *
 * Reversal is its own inverse, so this and {@link storedOrder} are the same operation
 * named twice. They are named twice on purpose: at a call site "which direction is this"
 * is the whole question, and `reverse()` does not answer it.
 */
export function generatorOrder(name: TacticalGraphicName | string | undefined, coords: Position[]): Position[] {
    if (!drawsTipFirst(name) || coords.length < 2) return coords;
    if (SWAP_FIRST_TWO.has(name as string)) {
        const swapped = [...coords];
        [swapped[0], swapped[1]] = [swapped[1], swapped[0]];
        return swapped;
    }
    return [...coords].reverse();
}

/**
 * The coordinates a **base** carries: APP-06's order, tip first.
 *
 * For turning a rear-to-tip path into a base an operator could have drawn -- the sample
 * galleries build their bases that way, and so does anything replaying legacy geometry.
 */
export function storedOrder(name: TacticalGraphicName | string | undefined, coords: Position[]): Position[] {
    return generatorOrder(name, coords);
}

/**
 * Arrows that store the arrowhead first but are not in {@link TIP_FIRST_GRAPHICS}, since their
 * generators read the points in the standard's order already. Drawn from the tail, their clicks
 * run the other way round.
 */
const REVERSED_FROM_THE_TAIL = new Set<string>([
    TacticalGraphicName.AttackByFire,                     // 152000 back line, then the tip
    TacticalGraphicName.Ambush,                           // 141700 curved back, then the tip
    TacticalGraphicName.Demonstration,                    // 343300 far leg, the turn, then the tip
    // "Points 1 and 2 define the tips of the arrowheads and point 3 defines the rear"
    TacticalGraphicName.Bypass,                           // 340300
    TacticalGraphicName.ObstacleBypassEasy,               // 270601
    TacticalGraphicName.ObstacleBypassDifficult,          // 270602
    TacticalGraphicName.ObstacleBypassImpossible,         // 270603
]);

/**
 * Arrows whose points 1 and 2 are the head and the rear of one arrow, and whose later points say
 * something else: a size, a side, or a second arrow. From the tail, those two trade places and
 * the rest follow as they always did. Turned round whole, exploit would ask for the length of its
 * angled lines before there was an arrow to measure it against.
 */
const HEAD_AND_REAR_SWAPPED = new Set<string>([
    TacticalGraphicName.Exploitation,                     // 343100 point 3 is a length
    TacticalGraphicName.Turn,                             // 270504 point 3 is the arc's side
    TacticalGraphicName.TacticalTurn,                     // 344700
    TacticalGraphicName.ReliefInPlace,                    // 341900 point 3 is the second arrow's tip
    // Two arrows, [tip, rear] and [rear, tip]: the second is drawn from its rear already.
    TacticalGraphicName.Cover,                            // 342201
    TacticalGraphicName.Guard,                            // 342202
    TacticalGraphicName.Screen,                           // 342203
]);

/**
 * Whether a draw of this graphic started now clicks the tail before the arrowhead: the host
 * turned `drawArrowheadLast` on and the standard's point 1 is an arrowhead with a tail.
 *
 * That leaves out fields of fire and the search area, which start from the point of their V and
 * so from the tail already, and the crossings with an arrowhead at each end, such as the ferry.
 *
 * For a panel that says which end to click first.
 */
export function drawsArrowheadLast(name: TacticalGraphicName | string | undefined): boolean {
    if (!getDrawArrowheadLast() || name === undefined) return false;
    return REVERSED_FROM_THE_TAIL.has(name) || HEAD_AND_REAR_SWAPPED.has(name) || (drawsTipFirst(name) && !SWAP_FIRST_TWO.has(name));
}

/**
 * The points a draw stores for its clicks: the standard's order, whichever end the draw started
 * from. Every draw tool puts its clicks through this before anything else reads them, the
 * preview included, so nothing past the draw knows which way it was drawn. Clicks are lon/lat.
 *
 * `arrowheadLast` is the answer {@link drawsArrowheadLast} gave when the draw started, so a
 * setting changed part-way cannot turn an arrow round under the cursor.
 */
export function storedFromClicks(name: TacticalGraphicName | string, clicks: Position[], arrowheadLast: boolean): Position[] {
    if (!arrowheadLast || clicks.length < 2) return clicks;
    if (!HEAD_AND_REAR_SWAPPED.has(name)) return [...clicks].reverse();

    const [rear, tip, ...rest] = clicks;
    /*
     * Exploit's third click is a length, and it grows from the click before it: from the rear by
     * default, so from the arrowhead here. All four angled lines share that length, so it reads
     * the same at either end, and the stored point 3 still stands off the rear as the standard
     * has it. Measured from the rear, the lines would start out as long as the arrow.
     */
    if (name === TacticalGraphicName.Exploitation && rest.length) {
        const arm = turf.distance(turf.point(tip), turf.point(rest[0]), {units: 'meters'});
        return [tip, rear, exploitationTailPoint(tip, rear, arm)];
    }
    return [tip, rear, ...rest];
}

/**
 * The feature a generator should be handed: the caller's own, unless this graphic stores
 * its points tip-first and has a line to reverse.
 *
 * Returns the *same object* when nothing needs doing, so the common path allocates
 * nothing and a generator that compares identities still sees what it was given.
 */
export function featureInGeneratorOrder(name: TacticalGraphicName | string | undefined, feature: Feature): Feature {
    if (!drawsTipFirst(name)) return feature;
    const geometry = feature.geometry as LineString | undefined;
    if (!geometry || geometry.type !== 'LineString' || geometry.coordinates.length < 2) return feature;

    return {
        ...feature,
        geometry: {...geometry, coordinates: generatorOrder(name, geometry.coordinates)},
    };
}
