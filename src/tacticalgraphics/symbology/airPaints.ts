/**
 * # The air-coordinating areas' label blocks
 *
 * Fourteen graphics whose amplifiers are a **block of labeled lines** rather than a
 * designation: the twelve air-coordinating zones, and the three airspace coordination
 * areas. They were the last families whose layout lived only in `openlayerStyles.ts`,
 * and the registry said so — they fell through to the default area label, which draws
 * a centered designation and nothing else.
 *
 * With only a `label` set the difference is invisible, which is why it survived every
 * sweep until one carried altitudes and date-time groups. Then MapLibre drew two
 * centered labels on top of each other and no altitudes at all, against OpenLayers'
 * six-line block.
 *
 * The two families look alike and are not the same: the zones take the doctrinal
 * prefix over the operator's designation and a time-from/time-to block, the coordination
 * areas take prefix-and-designation joined on one line over the *second* designation,
 * a grid, one combined effective-time line — and a cap that keeps the block inside
 * the polygon.
 */

import type {Paint, PaintContext, PaintFeature} from '../core/paint';
import {fontStyle, formatAltitude} from '../core/symbology';
import {TacticalGraphicName, getLabel} from '../core/type';
import {resolveStandard} from '../core/standards';
import {textWidth} from './decorations';
import {getFullLabel, halo, scaleOf, labelColorOf, legibleDesignation} from './paintFunctions';
import {fitLabelScale} from './labelFit';
import {BASE_FONT_SIZE_PX, MIN_LEGIBLE_TEXT_PX} from '../core/config';

/** A paint function, in the shape the registry stores. */
type AirPaint = (feature: PaintFeature, context: PaintContext) => Paint[];

/**
 * Width of the label column, in characters, before the value starts.
 *
 * The lines are padded to a fixed width so the values start at roughly the same
 * place — "roughly" because the font is proportional, so `MIN ALT:` and `TIME FROM:`
 * do not pad to the same pixel. Reproduced verbatim from the OpenLayers original;
 * changing it would move every one of these labels.
 */
const LABEL_COLUMN = 11;

/** Share of the polygon's shorter side the block may fill before it is capped. */
const FIT_SHARE = 0.8;

const column = (label: string, value: string) => `${label.padEnd(LABEL_COLUMN)}${value}`;

/**
 * One multi-line label, left-justified, centered on the anchor as a block.
 *
 * **The block is centered by measuring it, not by centering the text.** The lines are
 * left-justified against each other — that is what puts the values in a column — so
 * the anchor sits at the block's left edge and is then pushed left by half the widest
 * line. Centering the text instead would ragged-edge the columns.
 *
 * A blank line separates the name block from the altitude block, per the MIL-STD-2525E
 * layout. It is an empty string rather than an offset because the renderer owns line
 * spacing, and a fixed offset only ever looks right at one zoom.
 */
function labelBlock(
    names: string[],
    values: string[],
    feature: PaintFeature,
    context: PaintContext,
    fitToPolygon: boolean,
    /**
     * The doctrinal prefix the first name line starts with (`ROZ`, `ACA`). Once the block is
     * too small to read, it is drawn alone in the block's place. @see legibleDesignation
     */
    prefix = '',
): Paint[] {
    const lines = names.length && values.length ? [...names, '', ...values] : [...names, ...values];
    if (lines.length === 0 || feature.geometry.type !== 'Point') return [];

    const widest = Math.max(...lines.map(line => (line ? textWidth(context, line, fontStyle, 1) : 0)));
    // Two caps, and the block has to clear both. `fitScale` measures against the bounding
    // box's shorter side and knows nothing about how many lines there are; `fitLabelScale`
    // measures the whole block against the drawn ring, which is what an operator sees.
    // The box cap stays because it is the only one available before a ring is stamped.
    const scale = fitToPolygon
        ? Math.min(
            scaleOf(feature, context),
            fitScale(feature, context, widest),
            fitLabelScale(feature, context, feature.geometry.coordinates, lines, fontStyle, scaleOf(feature, context)),
        )
        : scaleOf(feature, context);

    /*
     * **Under the legibility floor the name goes and the prefix stays.** The block is one
     * string at one scale, so below the floor all of it would go; the prefix is drawn alone
     * instead, centred, at its own legible size, until the zone is smaller than about twice
     * it. Measured against the shorter side, the dimension `fitScale` holds the block to.
     */
    if (prefix && names.length && BASE_FONT_SIZE_PX * scale < MIN_LEGIBLE_TEXT_PX) {
        const kept = legibleDesignation(names[0], prefix, scale, fontStyle, context, shorterSidePx(feature, context));
        if (!kept.text) return [];
        return [{
            geometry: feature.geometry,
            text: {
                text: kept.text,
                font: fontStyle,
                fill: labelColorOf(feature),
                halo: halo(),
                align: 'center',
                baseline: 'middle',
                scale: kept.scale,
            },
        }];
    }

    return [{
        geometry: feature.geometry,
        text: {
            text: lines.join('\n'),
            font: fontStyle,
            fill: labelColorOf(feature),
            halo: halo(),
            align: 'left',
            justify: 'left',
            baseline: 'middle',
            offsetXPx: -(widest * scale) / 2,
            scale,
        },
    }];
}

/**
 * The zone's shorter side on screen, in pixels: from its stamped bounds, else its ring, else
 * `Infinity` when neither has been stamped and nothing caps the label either.
 */
function shorterSidePx(feature: PaintFeature, context: PaintContext): number {
    const ring = feature.ring;
    const box = feature.bounds ?? (ring?.length
        ? {
            minX: Math.min(...ring.map(([x]) => x)),
            maxX: Math.max(...ring.map(([x]) => x)),
            minY: Math.min(...ring.map(([, y]) => y)),
            maxY: Math.max(...ring.map(([, y]) => y)),
        }
        : undefined);
    if (!box) return Infinity;
    return Math.min(box.maxX - box.minX, box.maxY - box.minY) / context.resolution;
}

/**
 * The largest scale at which the block still fits inside the polygon, measured
 * against the **shorter** side of its bounding box so it fits whichever way the shape
 * is oriented. `Infinity` when the bounds have not been stamped yet — a first render,
 * before the holder has measured the geometry — so the ordinary scale stands.
 *
 * **This changes what OpenLayers draws, in one place, on purpose.** The old code read
 * `polygonExtentWidth` / `polygonExtentHeight`, and the *circular* airspace
 * coordination area's holder stamps `polygonMinX`…`polygonMaxY` without them — so it
 * was the one ACA of the three that never got the cap, and its designation could grow
 * past the circle. That was an accident of which properties one holder happens to
 * stamp, not a decision, and reading the bounds gives all three the same rule. It is
 * the only pixel that moves in the OpenLayers gallery: a 23x9 px block where that
 * sample's "ACA" is now capped like its siblings.
 */
function fitScale(feature: PaintFeature, context: PaintContext, widest: number): number {
    const bounds = feature.bounds;
    if (!bounds || widest <= 0) return Infinity;
    const shorter = Math.min(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY);
    return ((shorter / context.resolution) * FIT_SHARE) / widest;
}

/**
 * Whether the zone's times come before its altitudes. 2525E p504 and APP-06 p499 print the weapons free
 * zone's block TIME FROM, TIME TO, MIN ALT, MAX ALT; FM 1-02.2 gives it the shared zone order, altitudes
 * first, the order the other zones use (R-012).
 */
function timesLead(name: TacticalGraphicName): boolean {
    return name === TacticalGraphicName.WeaponsFreeZone && resolveStandard(name) !== 'FM 1-02.2';
}

/**
 * The twelve air-coordinating zones: the doctrinal prefix over the operator's
 * designation, a blank line, then whichever of the four altitude and time lines are
 * set.
 */
export function airCoordinatingAreaLabelPaint(name: TacticalGraphicName): AirPaint {
    return (feature, context) => {
        const props = feature.properties;
        const names: string[] = [];
        const identifier = getLabel(name).trim();
        if (identifier) names.push(identifier);
        if (props.designation?.trim()) names.push(props.designation.trim());

        const values: string[] = [];
        // The altitudes and times are reference detail and go as a unit, the way the
        // corridor's information block does. The names above are the graphic's own.
        if (!feature.hideAmplifiers) {
            const altitudes: string[] = [];
            const times: string[] = [];
            if (props.minAltitude) altitudes.push(column('MIN ALT:', formatAltitude(props.minAltitude, props.altitudeDatum)));
            if (props.maxAltitude) altitudes.push(column('MAX ALT:', formatAltitude(props.maxAltitude, props.altitudeDatum)));
            if (props.startDate) times.push(column('TIME FROM:', props.startDate));
            if (props.endDate) times.push(column('TIME TO:', props.endDate));
            values.push(...(timesLead(name) ? [...times, ...altitudes] : [...altitudes, ...times]));
        }

        /*
         * **Fitted.** These twelve are drawn as circles, rectangles and
         * irregular areas like any other zone, and their block is the longest in the
         * library — a two-line name over four `MIN ALT: / MAX ALT: / TIME FROM: / TIME TO:`
         * columns. Unfitted it ran 4.6x the width of the zone it belongs to at gallery
         * scale: 57 px of text across a 12 px shape.
         *
         * `fitLabelScale` returns the desired scale untouched when there is no ring to
         * measure against, so this costs a point-anchored member nothing.
         */
        return labelBlock(names, values, feature, context, true, identifier);
    };
}

/**
 * The three airspace coordination areas.
 *
 * Prefix and designation are joined on **one** line here, and the second line is
 * `secondDesignation` rather than `label` — these carry two designations where the zones carry
 * one. The value block is grid and one combined effective-time line rather than two
 * separate times.
 *
 * And the scale is capped to the polygon. Without the cap the block keeps growing as
 * you zoom out until it dwarfs the shape it annotates: measured against OpenLayers,
 * MapLibre drew **2.5x the ink** at the far zoom and 0.65x at the near one, which is
 * the signature of a cap applied in one engine and not the other.
 */
export function airspaceCoordinationAreaLabelPaint(name: TacticalGraphicName): AirPaint {
    return (feature, context) => {
        const props = feature.properties;
        const names: string[] = [];
        const identifier = getFullLabel(name, props.designation ?? '').trim();
        if (identifier) names.push(identifier);
        if (props.secondDesignation?.trim()) names.push(props.secondDesignation.trim());

        const values: string[] = [];
        // Same rule as the block above: altitudes, grid and effective time are reference
        // detail; the names stay. @see PaintFeature.hideAmplifiers
        const detail = !feature.hideAmplifiers;
        if (detail && props.minAltitude) values.push(column('MIN ALT:', formatAltitude(props.minAltitude, props.altitudeDatum)));
        if (detail && props.maxAltitude) values.push(column('MAX ALT:', formatAltitude(props.maxAltitude, props.altitudeDatum)));
        const words = acaWords(name);
        const word = (label: string, value: string) => (label ? column(label, value) : value);
        // `GRID Y - Yn` with no colon, as 2525E 240101-240103 print it beside `EFF W - W1`. @see acaWords
        if (detail && props.grid) values.push(word(words.grid, props.grid));
        // The effective time is the two date-time groups joined, and it **replaces** any
        // `eff` the caller set rather than falling back to it: the OpenLayers dispatcher
        // assigns `labels.eff = dateLabel` before calling the style, so an `eff` typed by
        // an operator never reaches the label. Falling back to it instead added a line to the
        // block on any graphic carrying one, which widened it, which tightened the
        // fit-to-polygon cap — visible in the gallery as an ACA whose designation shrank.
        const effective = dateRange(props.startDate, props.endDate);
        if (detail && effective) values.push(word(words.effective, effective));

        // With a prefix, `identifier` is never empty, so the first name line is the one carrying it.
        return labelBlock(names, values, feature, context, true, getLabel(name).trim());
    };
}

/**
 * The words an airspace coordination area prints before its grid and its effective time, as the
 * resolved standard prints them. MIL-STD-2525E prints `GRID` and `EFF` on all three (pp548-549).
 * APP-6(E) prints neither on the irregular area's Template (p550), and `Grids` and `EFF:` on the
 * rectangle and circle (pp551-552). An empty word prints the value alone.
 */
function acaWords(name: TacticalGraphicName): {grid: string; effective: string} {
    if (resolveStandard(name) !== 'APP-6(E)') return {grid: 'GRID', effective: 'EFF'};
    return name === TacticalGraphicName.AirSpaceCoordinationAreaIrregular ? {grid: '', effective: ''} : {grid: 'Grids', effective: 'EFF:'};
}

/** The two date-time groups as one line — "start - end", or whichever is set. */
function dateRange(start?: string, end?: string): string {
    const from = start?.trim();
    const to = end?.trim();
    if (from && to) return `${from} - ${to}`;
    return from || to || '';
}
