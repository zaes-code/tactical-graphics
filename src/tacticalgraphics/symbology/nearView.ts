/**
 * # What is near the view
 *
 * A renderer paints only the graphics near the view, and draws repeated marks (teeth, scallops,
 * wire) only there. Near is one view past each edge: labels and marks reach beyond the shape they
 * hang off, and a pan shows what is already painted until it settles.
 *
 * **A map that wraps shows a graphic stored a world away.** A view at 179 degrees east shows what
 * is stored at 179 west, so each test here is made in every copy of the world the view can show.
 * Boxes are Web Mercator meters, the paint layer's frame.
 */
import type {ProjectedBounds} from '../core/paint';

/** The width of the Web Mercator world, in meters. */
const WORLD_WIDTH = 2 * Math.PI * 6378137;

/** `view` grown by its own width and height on every side. */
export function paddedByView(view: ProjectedBounds): ProjectedBounds {
    const padX = view.maxX - view.minX;
    const padY = view.maxY - view.minY;
    return {minX: view.minX - padX, minY: view.minY - padY, maxX: view.maxX + padX, maxY: view.maxY + padY};
}

/** The copies of the padded view, a world apart, that `bounds` meets east to west. */
function copiesMeeting(bounds: ProjectedBounds, view: ProjectedBounds): ProjectedBounds[] {
    const padded = paddedByView(view);
    const out: ProjectedBounds[] = [];
    for (const shift of [0, WORLD_WIDTH, -WORLD_WIDTH]) {
        const minX = padded.minX + shift;
        const maxX = padded.maxX + shift;
        if (bounds.maxX >= minX && bounds.minX <= maxX) out.push({...padded, minX, maxX});
    }
    return out;
}

/** Whether a graphic with these `bounds` is near enough to the view to paint. One with no bounds is. */
export function isNearView(bounds: ProjectedBounds | undefined, view: ProjectedBounds): boolean {
    if (!bounds) return true;
    return copiesMeeting(bounds, view).some(box => bounds.maxY >= box.minY && bounds.minY <= box.maxY);
}

/**
 * `PaintContext.decorationBounds` for one graphic: the padded view, in the copy of the world the
 * graphic is stored in. Undefined, which is no limit, when the view shows the graphic in two
 * copies, since no one box covers both.
 */
export function decorationBoundsFor(bounds: ProjectedBounds | undefined, view: ProjectedBounds): ProjectedBounds | undefined {
    const copies = bounds ? copiesMeeting(bounds, view) : [];
    return copies.length > 1 ? undefined : copies[0] ?? paddedByView(view);
}
