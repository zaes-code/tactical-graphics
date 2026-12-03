/**
 * # Keeping labels clear of each other, across a whole map
 *
 * `PaintContext.avoid` and `avoidLines` let one graphic's labels slide clear of what is already
 * on the map. This module is the pass that fills them: every graphic's line work near the view is
 * collected first, then the graphics are painted in order, each told which label boxes the ones
 * before it hold and which lines are not its own, and its own labels are added to the boxes for
 * the next. Every engine runs the same pass, so a crowded view settles the same way on each.
 * @see PaintContext.avoid
 * @see PaintContext.avoidLines
 */

import type {ClearanceLookup, Paint, PaintContext, PaintFeature, ProjectedBounds, ProjectedPosition} from '../core/paint';
import {paintGeometryMembers} from '../core/paint';
import {getAutoPlaceLabels} from '../core/config';

/** Screen pixels left around a label's box, so two labels never touch. */
const LABEL_BOX_PAD_PX = 3;

/** What labels keep clear of during one pass over the map. */
export interface LabelSpace {
    /** The boxes labels placed so far hold, in projected meters. */
    boxes: ProjectedBounds[];
    /** Every graphic's line work near the view, by graphic id. */
    lines: Array<{id: string; path: ProjectedPosition[]}>;
}

/** An empty space, for the start of a pass. */
export function emptyLabelSpace(): LabelSpace {
    return {boxes: [], lines: []};
}

/** Every path in a feature's geometry: a line's coordinates, a polygon's rings. */
function pathsOf(feature: PaintFeature): ProjectedPosition[][] {
    const out: ProjectedPosition[][] = [];
    for (const geometry of paintGeometryMembers(feature.geometry)) {
        switch (geometry.type) {
            case 'LineString':
                out.push(geometry.coordinates as ProjectedPosition[]);
                break;
            case 'MultiLineString':
            case 'Polygon':
                out.push(...(geometry.coordinates as ProjectedPosition[][]));
                break;
            case 'MultiPolygon':
                for (const polygon of geometry.coordinates as ProjectedPosition[][][]) out.push(...polygon);
                break;
        }
    }
    return out;
}

/** Whether a path's box meets `view` grown by half a view on every side. */
function nearView(path: ProjectedPosition[], view: ProjectedBounds | undefined): boolean {
    if (!view) return true;
    const padX = (view.maxX - view.minX) / 2;
    const padY = (view.maxY - view.minY) / 2;
    let minX = Infinity,
        minY = Infinity,
        maxX = -Infinity,
        maxY = -Infinity;
    for (const [x, y] of path) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
    }
    return maxX >= view.minX - padX && minX <= view.maxX + padX && maxY >= view.minY - padY && minY <= view.maxY + padY;
}

/** Adds one graphic's line work to `space`, the parts near `view` only. */
export function addGraphicLines(space: LabelSpace, id: string, feature: PaintFeature, view?: ProjectedBounds): void {
    for (const path of pathsOf(feature)) {
        if (path.length >= 2 && nearView(path, view)) space.lines.push({id, path});
    }
}

/**
 * `context` with what the graphic `ownId` keeps its labels clear of: every box taken, every line but its own.
 *
 * The labels ask through `context.clearance`, a spatial index over `space` that is built once
 * per space and grows with it, so a pass over many graphics costs about as much per graphic as
 * a pass over a few. `avoid` and `avoidLines` still read as the boxes and lines at this moment,
 * worked out only when something reads them.
 */
export function withClearance(context: PaintContext, space: LabelSpace, ownId: string): PaintContext {
    const lookup = indexOf(space, context.view).lookup(ownId);
    const out: PaintContext = {...context, clearance: lookup};
    let avoid: ProjectedBounds[] | undefined;
    let avoidLines: ProjectedPosition[][] | undefined;
    // Not enumerable, so a painter spreading the context copies the index and not the arrays.
    Object.defineProperties(out, {
        avoid: {configurable: true, enumerable: false, get: () => (avoid ??= space.boxes.slice(0, lookup.boxCount))},
        avoidLines: {
            configurable: true,
            enumerable: false,
            get: () =>
                (avoidLines ??= space.lines
                    .slice(0, lookup.lineCount)
                    .filter(line => line.id !== ownId)
                    .map(line => line.path)),
        },
    });
    return out;
}

/** Cells along each side of the box grid, and of the coarser grid areas are filed in. */
const GRID_CELLS = 192;
const AREA_GRID_CELLS = 48;

/** A grid over the view grown by one view on every side, the part of the map labels are placed in. */
class Grid {
    /** Filed ids per cell, row by row; a cell nothing was filed in stays empty. */
    private readonly cells: Array<number[] | undefined>;
    private readonly cellW: number;
    private readonly cellH: number;

    constructor(
        readonly region: ProjectedBounds,
        readonly n: number,
    ) {
        this.cellW = (region.maxX - region.minX) / n;
        this.cellH = (region.maxY - region.minY) / n;
        this.cells = new Array(n * n);
    }

    /** Whether `box` lies wholly in the region, so the grid alone answers for it. */
    holds(box: ProjectedBounds): boolean {
        const r = this.region;
        return box.minX >= r.minX && box.maxX <= r.maxX && box.minY >= r.minY && box.maxY <= r.maxY;
    }

    private col(x: number): number {
        return Math.min(this.n - 1, Math.max(0, Math.floor((x - this.region.minX) / this.cellW)));
    }

    private row(y: number): number {
        return Math.min(this.n - 1, Math.max(0, Math.floor((y - this.region.minY) / this.cellH)));
    }

    /** Files `id` in every cell `box` meets; a box outside the region is not filed. */
    insert(box: ProjectedBounds, id: number): void {
        const r = this.region;
        if (box.maxX < r.minX || box.minX > r.maxX || box.maxY < r.minY || box.minY > r.maxY) return;
        const [c0, c1, r0, r1] = [this.col(box.minX), this.col(box.maxX), this.row(box.minY), this.row(box.maxY)];
        for (let row = r0; row <= r1; row++) {
            for (let col = c0; col <= c1; col++) {
                const at = row * this.n + col;
                const cell = (this.cells[at] ??= []);
                if (cell[cell.length - 1] !== id) cell.push(id);
            }
        }
    }

    /** Calls `visit` with every id filed in a cell `box` meets, stopping when it returns true. */
    some(box: ProjectedBounds, visit: (id: number) => boolean): boolean {
        const [c0, c1, r0, r1] = [this.col(box.minX), this.col(box.maxX), this.row(box.minY), this.row(box.maxY)];
        for (let row = r0; row <= r1; row++) {
            for (let col = c0; col <= c1; col++) {
                const cell = this.cells[row * this.n + col];
                if (cell) for (const id of cell) if (visit(id)) return true;
            }
        }
        return false;
    }

    /** A margin for rounding, far below anything a label can tell apart. */
    get epsilon(): number {
        return (this.cellW + this.cellH) * 1e-6;
    }

    /** The cell width and height. */
    get cell(): [number, number] {
        return [this.cellW, this.cellH];
    }
}

/** The `[t0, t1]` part of segment `a`-`b` inside `box`, or undefined when none of it is. */
function clipParameters(a: ProjectedPosition, b: ProjectedPosition, box: ProjectedBounds): [number, number] | undefined {
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    let [t0, t1] = [0, 1];
    for (const [p, q] of [
        [-dx, a[0] - box.minX],
        [dx, box.maxX - a[0]],
        [-dy, a[1] - box.minY],
        [dy, box.maxY - a[1]],
    ]) {
        if (p === 0) {
            if (q < 0) return undefined;
            continue;
        }
        const t = q / p;
        if (p < 0) t0 = Math.max(t0, t);
        else t1 = Math.min(t1, t);
        if (t0 > t1) return undefined;
    }
    return [t0, t1];
}

function boundsOfPath(path: ProjectedPosition[]): ProjectedBounds {
    let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [x, y] of path) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
    }
    return {minX, minY, maxX, maxY};
}

/**
 * A space's boxes and lines filed by place. Entries are only ever appended, the way a pass adds
 * them, and each lookup is cut off at the counts it was made with, so it answers exactly as the
 * copied arrays used to. A query reaching outside the grid's region is answered by going through
 * every entry, as before.
 */
class SpaceIndex {
    private boxCount = 0;
    private lineCount = 0;
    private readonly boxGrid?: Grid;
    private readonly segmentGrid?: Grid;
    private readonly lineGrid?: Grid;
    /** Each filed segment's line and the index of its second point. */
    private readonly segmentLine: number[] = [];
    private readonly segmentEnd: number[] = [];
    /** Lines per graphic id, to tell whether anything but a graphic's own lines is there. */
    private readonly linesPerId = new Map<string, number>();
    /** The query a segment or line was last visited in, so one filed in several cells is tested once. */
    private readonly segmentSeen: number[] = [];
    private readonly lineSeen: number[] = [];
    private query = 0;

    constructor(
        readonly boxes: ProjectedBounds[],
        readonly lines: LabelSpace['lines'],
        readonly view: ProjectedBounds | undefined,
    ) {
        const [w, h] = view ? [view.maxX - view.minX, view.maxY - view.minY] : [0, 0];
        if (view && w > 0 && h > 0 && Number.isFinite(w) && Number.isFinite(h)) {
            const region = {minX: view.minX - w, minY: view.minY - h, maxX: view.maxX + w, maxY: view.maxY + h};
            this.boxGrid = new Grid(region, GRID_CELLS);
            this.segmentGrid = new Grid(region, GRID_CELLS);
            this.lineGrid = new Grid(region, AREA_GRID_CELLS);
        }
    }

    /** Whether this index still describes `space` as seen in `view`. */
    fits(space: LabelSpace, view: ProjectedBounds | undefined): boolean {
        const v = this.view;
        const sameView =
            v === view || (!!v && !!view && v.minX === view.minX && v.minY === view.minY && v.maxX === view.maxX && v.maxY === view.maxY);
        return (
            sameView &&
            space.boxes === this.boxes &&
            space.lines === this.lines &&
            space.boxes.length >= this.boxCount &&
            space.lines.length >= this.lineCount
        );
    }

    /** Files whatever was added to the space since the last call. */
    sync(): void {
        for (; this.boxCount < this.boxes.length; this.boxCount++) this.boxGrid?.insert(this.boxes[this.boxCount], this.boxCount);
        for (; this.lineCount < this.lines.length; this.lineCount++) {
            const {id, path} = this.lines[this.lineCount];
            this.linesPerId.set(id, (this.linesPerId.get(id) ?? 0) + 1);
            this.lineGrid?.insert(boundsOfPath(path), this.lineCount);
            for (let i = 1; i < path.length; i++) this.fileSegment(path[i - 1], path[i], this.lineCount, i);
        }
    }

    /** Files a segment in every cell it passes through, in short pieces so a long one fills only its own cells. */
    private fileSegment(a: ProjectedPosition, b: ProjectedPosition, line: number, end: number): void {
        const grid = this.segmentGrid;
        if (!grid) return;
        const id = this.segmentLine.length;
        this.segmentLine.push(line);
        this.segmentEnd.push(end);
        const e = grid.epsilon;
        const r = grid.region;
        const span = clipParameters(a, b, {minX: r.minX - e, minY: r.minY - e, maxX: r.maxX + e, maxY: r.maxY + e});
        if (!span) return;
        const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
        const [cw, ch] = grid.cell;
        const reach = span[1] - span[0];
        const pieces = Math.min(4 * GRID_CELLS, Math.max(1, Math.ceil(Math.max((Math.abs(dx) * reach) / cw, (Math.abs(dy) * reach) / ch))));
        for (let k = 0; k < pieces; k++) {
            const [s, t] = [span[0] + (reach * k) / pieces, span[0] + (reach * (k + 1)) / pieces];
            const [x0, y0, x1, y1] = [a[0] + dx * s, a[1] + dy * s, a[0] + dx * t, a[1] + dy * t];
            grid.insert({minX: Math.min(x0, x1) - e, minY: Math.min(y0, y1) - e, maxX: Math.max(x0, x1) + e, maxY: Math.max(y0, y1) + e}, id);
        }
    }

    /** A lookup for graphic `ownId`, seeing what the space holds now. */
    lookup(ownId: string): ClearanceLookup & {boxCount: number; lineCount: number} {
        this.sync();
        const [boxCount, lineCount] = [this.boxCount, this.lineCount];
        const others = lineCount - (this.linesPerId.get(ownId) ?? 0);
        const {boxes, lines} = this;
        const theirs = (line: number) => line < lineCount && lines[line].id !== ownId;
        return {
            boxCount,
            lineCount,
            isEmpty: boxCount === 0 && others === 0,
            someBox: (box, test) => {
                if (!this.boxGrid?.holds(box)) {
                    for (let i = 0; i < boxCount; i++) if (test(boxes[i])) return true;
                    return false;
                }
                return this.boxGrid.some(this.padded(box), i => i < boxCount && test(boxes[i]));
            },
            someSegment: (box, test) => {
                if (others === 0) return false;
                if (!this.segmentGrid?.holds(box)) {
                    for (let l = 0; l < lineCount; l++) {
                        if (!theirs(l)) continue;
                        const path = lines[l].path;
                        for (let i = 1; i < path.length; i++) if (test(path[i - 1], path[i])) return true;
                    }
                    return false;
                }
                const query = ++this.query;
                return this.segmentGrid.some(this.padded(box), s => {
                    if (this.segmentSeen[s] === query) return false;
                    this.segmentSeen[s] = query;
                    const line = this.segmentLine[s];
                    if (!theirs(line)) return false;
                    const path = lines[line].path;
                    const end = this.segmentEnd[s];
                    return test(path[end - 1], path[end]);
                });
            },
            someLine: (at, test) => {
                if (others === 0) return false;
                const point = {minX: at[0], minY: at[1], maxX: at[0], maxY: at[1]};
                if (!this.lineGrid?.holds(point)) {
                    for (let l = 0; l < lineCount; l++) if (theirs(l) && test(lines[l].path)) return true;
                    return false;
                }
                const query = ++this.query;
                return this.lineGrid.some(this.padded(point), l => {
                    if (this.lineSeen[l] === query) return false;
                    this.lineSeen[l] = query;
                    return theirs(l) && test(lines[l].path);
                });
            },
        };
    }

    private padded(box: ProjectedBounds): ProjectedBounds {
        const e = this.segmentGrid!.epsilon;
        return {minX: box.minX - e, minY: box.minY - e, maxX: box.maxX + e, maxY: box.maxY + e};
    }
}

/** Each space's index, made the first time a graphic in it asks. */
const INDEXES = new WeakMap<LabelSpace, SpaceIndex>();

function indexOf(space: LabelSpace, view: ProjectedBounds | undefined): SpaceIndex {
    let index = INDEXES.get(space);
    if (!index || !index.fits(space, view)) {
        index = new SpaceIndex(space.boxes, space.lines, view);
        INDEXES.set(space, index);
    }
    return index;
}

/**
 * The box a text paint covers, in projected meters, or null for a paint with no point text.
 * Measured with the context's own ruler and turned with the text, so the box is what the
 * renderer will draw.
 */
export function textBounds(paint: Paint, context: PaintContext): ProjectedBounds | null {
    const text = paint.text;
    if (!text || paint.geometry.type !== 'Point') return null;
    const lines = text.text.split('\n').filter(Boolean);
    if (lines.length === 0) return null;
    const scale = text.scale ?? 1;
    const size = parseFloat(/(\d*\.?\d+)px/.exec(text.font)?.[1] ?? '16') * scale;
    const width = Math.max(...lines.map(line => context.measureText(line, text.font) * scale));
    const height = size * lines.length;
    // The text's own center from its alignment and baseline, before it is turned.
    const cx = text.align === 'left' ? width / 2 : text.align === 'right' ? -width / 2 : 0;
    const cy =
        text.baseline === 'top' || text.baseline === 'hanging'
            ? height / 2
            : text.baseline === 'bottom' || text.baseline === 'alphabetic'
              ? -height / 2
              : 0;
    const r = text.rotation ?? 0;
    const [c, s] = [Math.cos(r), Math.sin(r)];
    const res = context.resolution;
    // Screen y runs down and the rotation turns with it; map y runs up.
    const dx = (cx * c - cy * s + (text.offsetXPx ?? 0)) * res;
    const dy = -(cx * s + cy * c + (text.offsetYPx ?? 0)) * res;
    const halfX = ((Math.abs(c) * width + Math.abs(s) * height) / 2 + LABEL_BOX_PAD_PX) * res;
    const halfY = ((Math.abs(s) * width + Math.abs(c) * height) / 2 + LABEL_BOX_PAD_PX) * res;
    const [x, y] = paint.geometry.coordinates as ProjectedPosition;
    return {minX: x + dx - halfX, minY: y + dy - halfY, maxX: x + dx + halfX, maxY: y + dy + halfY};
}

/** Adds the boxes a painted graphic's labels hold to `space`. */
export function takeLabels(space: LabelSpace, paints: Paint[], context: PaintContext): void {
    for (const paint of paints) {
        const box = textBounds(paint, context);
        if (box) space.boxes.push(box);
    }
}

/** One graphic to paint in a pass: its id, the feature its line work comes from, and how to paint it. */
export interface ClearanceItem<T> {
    id: string;
    feature: PaintFeature;
    item: T;
}

/**
 * Paints `items` in order with their labels kept clear of each other and of other graphics'
 * lines, returning each item's paints in the same order. `paint` is the engine's own paint call,
 * handed the context to paint with. Without a `view` on the context nothing is moved, so this
 * costs an engine that does not know its view nothing but the pass.
 */
export function paintWithClearance<T>(
    items: ClearanceItem<T>[],
    context: PaintContext,
    paint: (item: T, context: PaintContext) => Paint[],
): Paint[][] {
    if (!context.view || !getAutoPlaceLabels()) return items.map(({item}) => paint(item, context));
    const space = emptyLabelSpace();
    for (const {id, feature} of items) addGraphicLines(space, id, feature, context.view);
    return items.map(({id, item}) => {
        const own = withClearance(context, space, id);
        const paints = paint(item, own);
        takeLabels(space, paints, own);
        return paints;
    });
}
