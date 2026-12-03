import {TacticalGraphicsBase} from "./TacticalGraphicsBase";
import {ARC_TIC_FRACTION, CONTAIN_TIC_COUNT, arcTicCount, START_POINT_DEGREES} from '../core/symbology';
import {Feature, MultiLineString, MultiPoint, Point, GeometryCollection, Position} from "geojson";
import {Coordinate, PointGraphicOptions, TacticalGraphicName} from "../core/type";
import geometryService from "../core/GeometryService";
import {toRadians} from "../core/math";
import {frameFromAnchors} from "../core/anchors";
import * as turf from '../core/turf';

/**
 * The quarter turn between the aim of a contain and the line joining its arc's two
 * ends. The arc spans 90 to 270 degrees about the center, so the opening is square to
 * the direction the symbol faces.
 */
const OPENING_QUARTER_TURN = 90;


/**
 * Half the gap the arc-and-arrowhead circles leave for their one-letter label,
 * in degrees, when the caller supplies no `labelGapDegrees`. 15° each side of
 * the label axis — a 30° hole, which is what these graphics have always drawn.
 *
 * It is a *fraction of the circle*, so it grows with the graphic while the label
 * inside it does not. That is fine for a static GeoJSON consumer, which has no
 * glyph to measure, and wrong for a live renderer, which does: the OpenLayers
 * layer passes 0 here and cuts the gap from the rendered text instead.
 */
export const DEFAULT_LABEL_GAP_DEGREES = 15;
/** Nothing sensible is left of the circle past this. */
const MAX_LABEL_GAP_DEGREES = 60;

/**
 * Where **point 2** sits on an arc mission task, in degrees from the rotation axis: the
 * blunt end of the upper arc, which is the end with no arrowhead on it. Stated in
 * `core/symbology` because the draw needs it too, and re-exported here for the generators
 * and their tests. @see START_POINT_GRAPHICS, rotationFromDrawnPoint
 *
 * The handle used to sit on `lowerArch[0]` at 205 degrees instead: the *other* free end,
 * the one carrying the arrowhead. Measured on both engines, every circle in the library
 * put its red handle at 206 degrees. @see generateHandles
 */
export {START_POINT_DEGREES};

/**
 * Where the radius is drawn on a circular **area**, in degrees from the rotation axis.
 *
 * These have no point 2 at all. All eighteen read *"This symbol requires one (1) anchor
 * point and a radius"*, with `Orientation. Not applicable.` — the radius is an amplifier
 * (`AM`), and APP-06 240203 adds *"the radius (AM) is for exchange only and is not to be
 * displayed."* So there is no anchor for a handle to honour.
 *
 * What both standards *do* draw is the radius arrow itself, and they draw it in the same
 * place: measured off APP-06's Template and FM 1-02.2's table 5-24, it runs from the centre
 * to the rim at 45 degrees below the horizontal, to the lower right. The handle goes there
 * so the grip is where the documents put the dimension it controls.
 */
export const RADIUS_ARROW_DEGREES = -45;

/** Resolved half-gap for the label, in degrees. @see DEFAULT_LABEL_GAP_DEGREES */
function labelGapDegrees(opts: PointGraphicOptions): number {
    const requested = opts.labelGapDegrees ?? DEFAULT_LABEL_GAP_DEGREES;
    return Math.max(0, Math.min(MAX_LABEL_GAP_DEGREES, requested));
}

export abstract class MissionTask extends TacticalGraphicsBase<PointGraphicOptions> {
    type: string = "Point";
    /** A dropped point has no size; it comes from `radius`. @see IGraphicGenerator.requiresRadius */
    readonly requiresRadius = true;

    /**
     * The two arcs the arc-and-arrowhead circles are built from: an upper one
     * running from the label gap round to 175°, and a lower one from 205° back
     * to the label gap. The two holes are what the family reads as — the label
     * sits in one, the arrowhead ends in the other.
     *
     * One helper rather than seven copies of the same two calls, because the
     * label-side ends are the thing `labelGapDegrees` moves and they have to
     * move together. **Sub-lines `[0]` and `[1]` of the emitted geometry are
     * these two arcs, in this order** — `arcMissionTaskStyleFunc` cuts the gap
     * by trimming exactly those two, and reordering them breaks it.
     */
    protected labelGapArcs(center: Position, opts: PointGraphicOptions): {upperArch: Position[]; lowerArch: Position[]} {
        const gap = labelGapDegrees(opts);
        return {
            upperArch: geometryService.createCircularArc(center, opts.rotation, opts.size, gap, 175, 100),
            lowerArch: geometryService.createCircularArc(center, opts.rotation, opts.size, 205, 360 - gap, 100),
        };
    }

    /**
     * `[point 2, centre]` — edge first, which is the order the point-anchored holders
     * read: `handles[0]` drives rotate and resize, `handles[1]` drives translate.
     *
     * The edge handle is **point 2**, the start point the plates annotate.
     * @see START_POINT_DEGREES
     */
    generateHandles(base: Feature<Point>, opts: PointGraphicOptions): Feature<MultiPoint> {
        const center = base.geometry.coordinates;
        const startPoint = geometryService.translateCoordinates(
            center, opts.size, toRadians(opts.rotation + START_POINT_DEGREES),
        );
        return this.asMultiPointFeature([startPoint, center]);
    };

    generateLabels(base: Feature<Point>, opts: PointGraphicOptions): Feature<Point> {
        let center = base.geometry.coordinates;
        let labelPoint = geometryService.translateCoordinates(center, opts.size, toRadians(opts.rotation));
        return this.asPointFeature(labelPoint);
    };
}

export class Control extends MissionTask {
    name: string = TacticalGraphicName.Control;

    generateGraphics(base: Feature<Point>, opts: PointGraphicOptions): Feature<MultiLineString> {
        let center = base.geometry.coordinates;
        let {size} = opts;
        const {upperArch, lowerArch} = this.labelGapArcs(center, opts);
        let lowerArrowHeadCoords: Coordinate[] = geometryService.computeArrowheadPoints(lowerArch[1], lowerArch[0], size / 4, 45);
        let upperArrowHeadCoords: Coordinate[] = geometryService.computeArrowheadPoints(upperArch[upperArch.length - 2], upperArch[upperArch.length - 1], size / 4, 45);
        return this.asMultiLineStringFeature([upperArch, lowerArch, lowerArrowHeadCoords, upperArrowHeadCoords]);
    }

}

/**
 * The inward triangles isolate, cordon and search and cordon and knock share, as
 * MIL-STD-2525E Tables L-XXI draws all three (and APP-06 341500): small isosceles teeth,
 * evenly spaced round both arcs, four on each, each about a fifth of the radius tall.
 *
 * They were seven teeth 0.4 of the radius tall, packed so close they read as a sawtooth.
 * Each arc is `[from, to, count, gap]` in degrees from the rotation axis;
 * a tooth's base spans 12 degrees and its centres sit 35 apart.
 */
const RING_TEETH_HEIGHT = 0.2;
const RING_TEETH_UPPER = [34, 151, 4, 23] as const;
const RING_TEETH_LOWER = [229, 346, 4, 23] as const;

/** The two arcs' inward teeth, upper then lower. @see RING_TEETH_HEIGHT */
function ringTeeth(center: Position, size: number, rotation: number): [Position[][], Position[][]] {
    const arc = ([from, to, count, gap]: readonly [number, number, number, number]) =>
        geometryService.generateArcTrianglesWithGap(center, size, rotation, from, to, size * RING_TEETH_HEIGHT, count, gap);
    return [arc(RING_TEETH_UPPER), arc(RING_TEETH_LOWER)];
}

export class CordonAndSearch extends MissionTask {
    name: string = TacticalGraphicName.CordonAndSearch;

    generateGraphics(base: Feature<Point>, opts: PointGraphicOptions): Feature<GeometryCollection> {
        let center = base.geometry.coordinates;
        let {rotation, size} = opts;
        const {upperArch, lowerArch} = this.labelGapArcs(center, opts);
        let arrowHeadCoords: Position[] = geometryService.computeArrowheadPoints(lowerArch[1], lowerArch[0], size / 4, 45);

        let [upperTriangles, lowerTriangles] = ringTeeth(center, size, rotation);
        return this.asGeometryCollectionFeature([
            this.asMultiLineStringFeature([upperArch, lowerArch, arrowHeadCoords]).geometry,
            this.asMultiLineStringFeature(upperTriangles).geometry,
            this.asMultiLineStringFeature(lowerTriangles).geometry,
        ]);
    }
}

/**
 * Deny (APP-06 343400): the family's arc with **outward** spikes, a solid arrowhead, and
 * its letter in a break low on the right of the rim.
 *
 * > The radius will be long enough for the graphic to encompass the area being denied.
 * > The opening will be a 30 degree arc of the circle. [...] The opening will be on the
 * > friendly side of the graphic.
 *
 * Neither FM 1-02.2 nor MIL-STD-2525E defines Deny, so the APP-06 plate decides. It drew an
 * open head with the `D` at three o'clock. @see DENY_LABEL_DEGREES
 */
/**
 * Where Deny's `D` sits, in degrees from the rotation axis: in a break low on the rim at
 * about half past four, not at three o'clock where the rest of the family puts its letter.
 * APP-06 343400 (the only plate that defines it) draws it there in both Template and Example.
 */
export const DENY_LABEL_DEGREES = -35;

/** Deny's outward spikes, `[from, to, count, gap]` in degrees: seven on the long arc, two on the short. */
const DENY_UPPER_SPIKES = [-20, 168, 7, 8] as const;
const DENY_LOWER_SPIKES = [245, 305, 2, 20] as const;

export class Deny extends MissionTask {
    name: string = TacticalGraphicName.Deny;

    /**
     * The long arc from beside the `D` over the top to the start point, the short one from
     * the arrowhead round to the other side of the `D`. Sub-lines `[0]` and `[1]` are these
     * two, with their label-side ends meeting at the letter, as the family's paint expects.
     */
    private arcs(center: Position, opts: PointGraphicOptions): {upperArch: Position[]; lowerArch: Position[]} {
        const gap = labelGapDegrees(opts);
        return {
            upperArch: geometryService.createCircularArc(center, opts.rotation, opts.size, DENY_LABEL_DEGREES + gap, 175, 100),
            lowerArch: geometryService.createCircularArc(center, opts.rotation, opts.size, 205, 360 + DENY_LABEL_DEGREES - gap, 100),
        };
    }

    generateGraphics(base: Feature<Point>, opts: PointGraphicOptions): Feature<GeometryCollection> {
        const center = base.geometry.coordinates;
        const {rotation, size} = opts;
        const {upperArch, lowerArch} = this.arcs(center, opts);
        // A solid head, as 343400 draws it.
        const [left, tip, right] = geometryService.computeArrowheadPoints(lowerArch[1], lowerArch[0], size / 4, 30);

        const spikes = ([from, to, count, gap]: readonly [number, number, number, number]) =>
            geometryService.generateArcTrianglesWithGap(center, size, rotation, from, to, -size / 3, count, gap);
        return this.asGeometryCollectionFeature([
            this.asMultiLineStringFeature([upperArch, lowerArch]).geometry,
            this.asMultiLineStringFeature(spikes(DENY_UPPER_SPIKES)).geometry,
            this.asMultiLineStringFeature(spikes(DENY_LOWER_SPIKES)).geometry,
            this.asPolygonFeature([[tip, left, right, tip]]).geometry,
        ]);
    }

    generateLabels(base: Feature<Point>, opts: PointGraphicOptions): Feature<Point> {
        const center = base.geometry.coordinates;
        return this.asPointFeature(geometryService.translateCoordinates(center, opts.size, toRadians(opts.rotation + DENY_LABEL_DEGREES)));
    }
}

export class Isolate extends MissionTask {
    name: string = TacticalGraphicName.Isolate;

    generateGraphics(base: Feature<Point>, opts: PointGraphicOptions): Feature<GeometryCollection> {
        let center = base.geometry.coordinates;
        let {rotation, size} = opts;
        const {upperArch, lowerArch} = this.labelGapArcs(center, opts);
        let arrowHeadCoords: Coordinate[] = geometryService.computeArrowheadPoints(lowerArch[1], lowerArch[0], size / 4, 45);

        let [upperTriangles, lowerTriangles] = ringTeeth(center, size, rotation);
        return this.asGeometryCollectionFeature([
            this.asMultiLineStringFeature([upperArch, lowerArch, arrowHeadCoords]).geometry,
            this.asMultiLineStringFeature(upperTriangles).geometry,
            this.asMultiLineStringFeature(lowerTriangles).geometry,
        ]);
    }
}

/**
 * Where Retain's tics run, in degrees from the rotation axis: round both arcs from just
 * clear of the `R` to just short of each free end. APP-06 151205 and MIL-STD-2525E Table
 * L-VIII draw them continuously, up to the start point, up to the arrowhead and either side
 * of the letter. They stopped at 30-160 and 240-340, leaving bare rim.
 *
 * Each range is the arc the tics are spread over, and every tic sits mid-way along its
 * share of it, so the first and last land half a step in: at about 20 and 170, 215 and 340.
 */
const RETAIN_UPPER_TICS: readonly [number, number] = [13, 177];
const RETAIN_LOWER_TICS: readonly [number, number] = [208, 347];

export class Retain extends MissionTask {
    name: string = TacticalGraphicName.Retain;

    generateGraphics(base: Feature<Point>, opts: PointGraphicOptions): Feature<GeometryCollection> {
        let center = base.geometry.coordinates;
        let {rotation, size} = opts;
        const {upperArch, lowerArch} = this.labelGapArcs(center, opts);
        let arrowHeadCoords: Coordinate[] = geometryService.computeArrowheadPoints(lowerArch[1], lowerArch[0], size / 4, 45);
        const [upperFrom, upperTo] = RETAIN_UPPER_TICS;
        const [lowerFrom, lowerTo] = RETAIN_LOWER_TICS;
        let upperRadialLineStrings = geometryService.generateRadialLineStrings(center, rotation, size, upperFrom, upperTo, size * ARC_TIC_FRACTION, arcTicCount(upperTo - upperFrom));
        let lowerRadialLineStrings = geometryService.generateRadialLineStrings(center, rotation, size, lowerFrom, lowerTo, size * ARC_TIC_FRACTION, arcTicCount(lowerTo - lowerFrom));
        return this.asGeometryCollectionFeature([
            this.asMultiLineStringFeature([upperArch, lowerArch, arrowHeadCoords]).geometry,
            this.asMultiLineStringFeature(upperRadialLineStrings).geometry,
            this.asMultiLineStringFeature(lowerRadialLineStrings).geometry,
        ]);
    }
}

export class Secure extends MissionTask {
    name: string = TacticalGraphicName.Secure;

    generateGraphics(base: Feature<Point>, opts: PointGraphicOptions): Feature<MultiLineString> {
        let center = base.geometry.coordinates;
        let {size} = opts;
        const {upperArch, lowerArch} = this.labelGapArcs(center, opts);
        let arrowHeadCoords: Coordinate[] = geometryService.computeArrowheadPoints(lowerArch[1], lowerArch[0], size / 4, 45);
        return this.asMultiLineStringFeature([upperArch, lowerArch, arrowHeadCoords]);
    }
}

/** Contain's arrowhead length, as a share of the semicircle's radius: about what 2525E p488's Template draws. */
const CONTAIN_HEAD_SHARE = 0.2;

export class Contain extends MissionTask {
    name: string = TacticalGraphicName.Contain;
    /**
     * **Drawn, not dropped.** APP-06 151204: "This symbol requires two anchor points.
     * Points 1 and 2 define the endpoints of the semicircle's opening... Points 1 and 2
     * determine the diameter of the semicircle."
     *
     * The odd one out among the arc mission tasks. The other six — retain, secure,
     * isolate, occupy, control, area defense — are "point 1 defines the centre point of
     * the graphic and point 2 defines the graphic's start point and radius", which is
     * the centre-and-edge pair this library already draws. Contain names the arc's two
     * *ends* instead, so it is the only one of the seven that had to move.
     * @see core/anchors.ts
     */
    type: string = 'LineString';

    /**
     * Where the semicircle's opening sits, in the terms the shape math below wants.
     *
     * The arc runs from 90 degrees to 270 degrees about the center, so its two ends are
     * a quarter turn either side of the aim — which is why the generic reader is asked
     * for a frame rotated by that quarter turn rather than being given a new one of its
     * own. A base that is still a bare point resolves from the options, so a save
     * written before the conversion keeps loading.
     */
    private frame(base: Feature<any>, opts: PointGraphicOptions): {center: Position; rotation: number; size: number} {
        const coords = base.geometry?.coordinates;
        const anchored = Array.isArray(coords?.[0]);
        // Points 1 and 2 are the opening; point 3, where there is one, is the arrow's tail.
        const drawn = anchored ? frameFromAnchors((coords as Position[]).slice(0, 2)) : undefined;
        if (drawn) {
            return {center: drawn.center, rotation: (drawn.angle * 180) / Math.PI + OPENING_QUARTER_TURN, size: drawn.size};
        }
        return {
            center: (anchored ? coords[0] : coords) as Position,
            rotation: opts.rotation ?? 0,
            size: opts.size ?? 1,
        };
    }

    generateGraphics(base: Feature<any>, opts: PointGraphicOptions): Feature<MultiLineString> {
        const {center, rotation, size} = this.frame(base, opts);
        // Contain is a half-circle, and its label sits due west at 180° rather
        // than at the rotation axis — so the gap opens either side of 180, not
        // either side of 0. Same knob, different center.
        const gap = labelGapDegrees(opts);
        const upperArch = geometryService.createCircularArc(center, rotation, size, 90, 180 - gap, 100);
        const lowerArch = geometryService.createCircularArc(center, rotation, size, 180 + gap, 270, 100);
        const radialLineStrings = this.tics(center, rotation, size);
        return this.asMultiLineStringFeature([upperArch, lowerArch, ...radialLineStrings, ...this.arrow(base, center, size)]);
    }

    /**
     * The arrow from point 3 into the semicircle's centre, `[shaft, head]`, or nothing when the
     * base has no point 3.
     *
     * 2525E p488 draws it from PT 3 to the centre with an open head and `ENY` in a break of its
     * shaft; the paint cuts the break. Two points draw the semicircle alone, which is how the
     * symbol is used when the enemy's direction is not shown. @see containPaint
     */
    private arrow(base: Feature<any>, center: Position, size: number): Position[][] {
        const coords = base.geometry?.coordinates;
        const tail = Array.isArray(coords?.[0]) && coords.length >= 3 ? (coords[2] as Position) : undefined;
        if (!tail) return [];
        const shaft = turf.distance(turf.point(tail), turf.point(center), {units: 'meters'});
        if (!(shaft > 0)) return [];
        const head = geometryService.computeArrowheadPoints(tail, center, Math.min(size * CONTAIN_HEAD_SHARE, shaft * 0.4), 30);
        return [[tail, center], head];
    }

    /**
     * The eleven radial tics: **ten full length and one short, and all of them inside the
     * half circle.**
     *
     * `generateRadialLineStrings` was drawing these across 75 to 285 degrees — fifteen
     * degrees past each end of an arc that runs 90 to 270 — so two tics hung off the open
     * side with no rim behind them. It also derived the count from the letter-height
     * spacing rule, which produced a few too many.
     *
     * **The count is review, not a measurement**, and deliberately so: a tic
     * census taken off the Template at 500 dpi could not be made to agree with itself —
     * fitting the arc's centre moved by enough to split single tics into three runs and to
     * report sixteen. An admitted count from someone reading the plate is worth more than a
     * number a script produced twice and differently. @see RSD_DEFAULT_START_SHARE, the same
     * call made the same way
     *
     * Evenly spaced **inclusive of both ends**, so a tic sits on each end of the opening
     * exactly where the Template letters `PT. 1` and `PT. 2`. The middle one falls at 180
     * degrees, which is where the `C` is anchored on the rim, so it is drawn as the inner
     * half of a full tic: short, and standing off the label rather than running into it.
     */
    private tics(center: Position, rotation: number, size: number): Position[][] {
        const spokes = CONTAIN_TIC_COUNT;
        const step = (270 - 90) / (spokes - 1);
        const inner = size * (1 - ARC_TIC_FRACTION);
        const at = (radius: number, degrees: number): Position =>
            geometryService.translateCoordinates(center, radius, toRadians(rotation + degrees)) as Position;

        return Array.from({length: spokes}, (_, i) => {
            const degrees = 90 + i * step;
            // The short one keeps the inner end and gives up the half nearest the rim,
            // which is the end the label is on.
            const outer = i === (spokes - 1) / 2 ? size - (size - inner) / 2 : size;
            return [at(outer, degrees), at(inner, degrees)];
        });
    }

    /**
     * `[point 1, point 2]` — **both ends of the semicircle's opening, and nothing else.**
     *
     * 151204's Template annotates `PT. 1` against the upper end of the opening and `PT. 2`
     * against the lower one. Those two are the whole of what the plate marks: there is no
     * annotation on the centre, because the centre is not a point the operator places — it is
     * the midpoint of the two that are.
     *
     * This published `[point 2, centre]`, so one of the two marked points had a grip, the
     * other had none, and the graphic offered a handle on a place the plate does not name.
     * Before that it sat at 205 degrees, which on a half
     * circle running 90 to 270 is neither end of the opening nor anywhere at all.
     *
     * A base that is still a bare point — a save written before the anchor-point
     * conversion — has no stored anchors, so both ends are rebuilt in the rotated frame,
     * which puts them in the same places by construction.
     */
    generateHandles(base: Feature<any>, opts: PointGraphicOptions): Feature<MultiPoint> {
        const {center, rotation, size} = this.frame(base, opts);
        const coords = base.geometry?.coordinates;
        const drawn = Array.isArray(coords?.[0]) ? (coords as Position[]) : undefined;
        // Point 3, where there is one, is the arrow's tail and a grip like the other two.
        if (drawn && drawn.length >= 2) return this.asMultiPointFeature(drawn.slice(0, 3));
        return this.asMultiPointFeature([
            geometryService.translateCoordinates(center, size, toRadians(rotation + 90)),
            geometryService.translateCoordinates(center, size, toRadians(rotation + 270)),
        ]);
    }

    generateLabels(base: Feature<any>, opts: PointGraphicOptions): Feature<Point> {
        const {center, rotation, size} = this.frame(base, opts);
        const labelPoint = geometryService.translateCoordinates(center, -size, toRadians(rotation));
        return this.asPointFeature(labelPoint);
    }
}

export class Occupy extends MissionTask {
    name: string = TacticalGraphicName.Occupy;

    generateGraphics(base: Feature<Point>, opts: PointGraphicOptions): Feature<MultiLineString> {
        let center = base.geometry.coordinates;
        let {size} = opts;
        const {upperArch, lowerArch} = this.labelGapArcs(center, opts);
        let arrowHeadCoords: Coordinate[] = geometryService.computeArrowheadPoints(lowerArch[1], lowerArch[0], size / 4, 45);
        let reverseArrowHeadCoords: Coordinate[] = geometryService.computeArrowheadPoints(lowerArch[1], lowerArch[0], -size / 4, 45);
        return this.asMultiLineStringFeature([upperArch, lowerArch, arrowHeadCoords, reverseArrowHeadCoords]);
    }
}

export class AreaDefense extends MissionTask {
    name: string = TacticalGraphicName.AreaDefense;

    generateGraphics(base: Feature<Point>, opts: PointGraphicOptions): Feature<GeometryCollection> {
        let center = base.geometry.coordinates;
        let {rotation, size} = opts;
        const {upperArch, lowerArch} = this.labelGapArcs(center, opts);
        let arrowHeadCoords: Position[] = geometryService.computeArrowheadPoints(lowerArch[1], lowerArch[0], size / 4, 45);
        let upperArrowHeadCoords: Position[] = geometryService.computeArrowheadPoints(upperArch[upperArch.length - 2], upperArch[upperArch.length - 1], size / 4, 45);

        let upperTriangles = geometryService.generateArcTrianglesWithGap(center, size, rotation, 30, 160, -size / 2.5, 4, 15, true);
        let lowerTriangles = geometryService.generateArcTrianglesWithGap(center, size, rotation, 240, 340, -size / 2.5, 3, 15, true);
        return this.asGeometryCollectionFeature([
                this.asMultiLineStringFeature([upperArch, lowerArch, arrowHeadCoords, upperArrowHeadCoords]).geometry,
                ...upperTriangles.map(coord => this.asPolygonFeature([coord]).geometry),
                ...lowerTriangles.map(coord => this.asPolygonFeature([coord]).geometry),
            ]
        );
    }
}

export class CircularArea extends MissionTask {
    name: TacticalGraphicName;

    constructor(name: TacticalGraphicName) {
        super();
        this.name = name;
    }

    generateGraphics(base: Feature<Point>, opts: PointGraphicOptions): Feature<MultiLineString> {
        let center = base.geometry.coordinates;
        let {rotation, size} = opts;
        const upperArch = geometryService.createCircularArc(center, rotation, size, 0, 360, 100);
        return this.asMultiLineStringFeature([upperArch]);
    }

    generateLabels(base: Feature<Point>, _opts: PointGraphicOptions): Feature<Point> {
        let center = base.geometry.coordinates;
        return this.asPointFeature(center);
    };

    /**
     * `[radius grip, centre]`. **Not point 2 — there isn't one.**
     *
     * The circular areas take one anchor point and a radius amplifier, so the only rim
     * position either standard commits to is where it draws the radius arrow, and both
     * draw it to the lower right. @see RADIUS_ARROW_DEGREES
     */
    generateHandles(base: Feature<Point>, opts: PointGraphicOptions): Feature<MultiPoint> {
        const center = base.geometry.coordinates;
        const grip = geometryService.translateCoordinates(
            center, opts.size, toRadians(opts.rotation + RADIUS_ARROW_DEGREES),
        );
        return this.asMultiPointFeature([grip, center]);
    };
}

/**
 * Cordon and knock (APP-06 342600) -- the same construction as cordon and search, which
 * is what the plate draws: a circle with outward triangles and an arrowhead. Only the
 * letter differs, `C/K` against `C/S`.
 */
export class CordonAndKnock extends CordonAndSearch {
    name: string = TacticalGraphicName.CordonAndKnock;
}

/**
 * Locate (APP-06 343900) — the arc-and-arrowhead circle carrying `LOC`, and **the one
 * member of the family with an arrowhead on each arc**.
 *
 * It had been `extends Secure`, which draws one. Held against the plate that is a defect
 * you have to look for: secure's Template leaves the upper arc blunt at point 2 and puts a
 * single barb on the lower arc, while locate's Template *and* its Example put a barb on
 * both — the pair reading as a search circling in from two directions. Same circle, same
 * gap, same letter placement; one mark different, and nothing in the library objected
 * because a missing arrowhead still renders a plausible circle.
 *
 * The upper barb points the way the upper arc travels (counter-clockwise, so down and
 * slightly left where it ends at 175°); the lower one points back along the lower arc,
 * which is what secure already draws.
 */
export class Locate extends MissionTask {
    name: string = TacticalGraphicName.Locate;

    generateGraphics(base: Feature<Point>, opts: PointGraphicOptions): Feature<MultiLineString> {
        const center = base.geometry.coordinates;
        const {size} = opts;
        const {upperArch, lowerArch} = this.labelGapArcs(center, opts);
        const upperHead = geometryService.computeArrowheadPoints(
            upperArch[upperArch.length - 2], upperArch[upperArch.length - 1], size / 4, 45,
        );
        const lowerHead = geometryService.computeArrowheadPoints(lowerArch[1], lowerArch[0], size / 4, 45);
        return this.asMultiLineStringFeature([upperArch, lowerArch, upperHead, lowerHead]);
    }
}
