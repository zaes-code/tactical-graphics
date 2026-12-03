/**
 * # A bend is a ratio, so both halves of it have to be in the same frame
 *
 * 340200's `bend` is the curve's depth over the symbol's own size. The cursor arrives in
 * projected metres and `size` is spent on the ground — the tip branch of the same method
 * converts it there, and says so — so dividing one by the other mixed two frames. Mercator
 * metres run 1.31x long at 40 degrees north and 1.74x at 55, which means the same drag bowed
 * a turn harder the further north it was made, and differently from MapLibre, whose `setBend`
 * has divided by the scale factor all along.
 *
 * Measured on the handle sweep at 40 north: the same drag on the apex left the two engines'
 * bend point **2.12 km** apart, the clamp having absorbed most of the rest.
 *
 * The turns' arc is now locked to 90 degrees, so a drag can no longer change how deep it is:
 * it only picks the side. What is left to pin is that a drag on either side lands on the
 * locked arc, whichever frame the offset is read in.
 *
 * @see turnBendFromOffset, TURN_ARC_BEND, editGeometry.setBend, mercator.ts
 */
import {fromLonLat} from 'ol/proj';
import {TacticalGraphicName, TURN_ARC_BEND} from '@zaes/tactical-graphics';
import {getController} from './controllerRegistry';

const RES = 1200;
/** Far enough north that the scale factor is not a rounding error. */
const LAT = 55;
const SIZE_M = 60_000;
/** How far off the chord the apex is dragged, in projected metres. */
const OFFSET_M = 30_000;

type Holder = {
    updateGeom(state: {size: number; center: number[]; rotation: number}): void;
    bend?: number;
    centerCoordinate(): number[];
};

function bendAfterDrag(name: TacticalGraphicName, offset: number): number {
    const controller = getController(name, RES) as unknown as {
        graphic: Holder;
        handleBandResize?: (index: number, coordinate: number[]) => void;
    };
    const centre = fromLonLat([0, LAT]);
    // Chord due east, so the clockwise perpendicular is straight down the screen.
    controller.graphic.updateGeom({size: SIZE_M, center: centre, rotation: 0});

    // The apex handle is index 2 — `[tip, rear, bend]`, which is the plate's order.
    controller.handleBandResize!(2, [centre[0], centre[1] - offset]);
    return controller.graphic.bend!;
}

describe('a bend drag picks the side of the 90 degree arc', () => {
    it.each([TacticalGraphicName.Turn, TacticalGraphicName.TacticalTurn])('%s', name => {
        expect(bendAfterDrag(name, OFFSET_M)).toBeCloseTo(TURN_ARC_BEND, 9);
        expect(bendAfterDrag(name, OFFSET_M / 4)).toBeCloseTo(TURN_ARC_BEND, 9);
        expect(bendAfterDrag(name, -OFFSET_M)).toBeCloseTo(-TURN_ARC_BEND, 9);
    });
});
