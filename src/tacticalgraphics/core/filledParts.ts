import {TacticalGraphicName} from './type';

/**
 * Which parts of a graphic's generated `MultiLineString` are closed rings drawn filled, by index.
 *
 * The twin of `DASHED_PARTS`: a solid arrowhead is the symbol, and the generator cannot say
 * "fill this" in a `MultiLineString`. So the generator closes the ring, this table names it,
 * and `strokeParts` paints it as a filled polygon on both renderers. `renderTacticalGraphic`
 * stamps the answer on the graphic feature as `filledParts`, so a consumer drawing the
 * GeoJSON without either renderer can fill the same rings. @see DASHED_PARTS
 */
export const FILLED_PARTS: Readonly<Partial<Record<TacticalGraphicName, readonly number[]>>> = {
    // [outline, by-fire bar, shaft, head]: APP-06 340700 ends the small arrow in a solid head.
    [TacticalGraphicName.CounterattackByFire]: [3],
    // [left body, head, right body, bolt, bolt head, bolt, bolt head]: APP-06 342900's
    // lightning bolts end in solid heads.
    [TacticalGraphicName.AdvanceToContact]: [4, 6],
};

/** The filled part indices of `name`'s graphic, or an empty list for a graphic with none. */
export function filledPartsOf(name: TacticalGraphicName | string): readonly number[] {
    return FILLED_PARTS[name as TacticalGraphicName] ?? [];
}
