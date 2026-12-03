// @vitest-environment node
/**
 * # A graphic is drawn as its configured standard's version, on every path
 *
 * The standards order decides which version of a graphic is drawn. Each field rule in
 * `core/standards.ts` says a standard does not box a value another one does; this checks that the
 * value is actually drawn under the standard that boxes it, and not drawn under the one that does
 * not, through MapLibre's paint, OpenLayers' paint input and the properties dialog alike.
 */
import type {Geometry, Position} from 'geojson';
import {
    buildPaintedGraphic,
    configureTacticalGraphics,
    listFieldRules,
    omittedFields,
    paintGraphic,
    resetTacticalGraphicsConfig,
    TacticalGraphicHostility,
    TacticalGraphicName,
    type StandardField,
} from '@zaes/tactical-graphics';
import Feature from 'ol/Feature';
import LineString from 'ol/geom/LineString';
import {getGraphicFields} from '../openlayers/graphicFieldRegistry';
import {writeGraphicProperties} from '../openlayers/graphicProperties';
import {toPaintFeature} from '../openlayers/paintToOpenLayers';
import {getStyle} from '../openlayers/openlayerStyles';
import Polygon from 'ol/geom/Polygon';
import {sampleBase} from './sampleGallery';

afterEach(() => resetTacticalGraphicsConfig());

const NATO = ['APP-6(E)', 'MIL-STD-2525E', 'FM 1-02.2'] as const;

/** A value per field that no literal on any plate contains, so finding it in a paint means the field was drawn. */
const VALUES: Record<StandardField, string | number> = {
    designation: 'QUEBEC7',
    countryCode: 'QQX',
    secondCountryCode: 'QQY',
    additionalInfo: 'NOTEQ7',
    startDate: '071234ZQUE26',
    endDate: '081234ZQUE26',
    // A glyph, not text: drawn as marks, so it never shows up in the painted text.
    echelon: 'Battalion/Squadron',
    // A stated width, printed with its unit: 37.7M.
    width: 37.7,
};

function positions(geometry: Geometry | undefined): Position[] {
    const out: Position[] = [];
    const walk = (node: unknown): void => {
        if (!Array.isArray(node)) return;
        if (typeof node[0] === 'number') out.push(node as Position);
        else node.forEach(walk);
    };
    walk((geometry as {coordinates?: unknown} | undefined)?.coordinates);
    return out;
}

/** Every text the graphic paints, through MapLibre's whole paint path. */
function paintedText(name: TacticalGraphicName, fields: readonly StandardField[]): string {
    const sample = sampleBase(name)!;
    const values = Object.fromEntries(fields.map(f => [f, VALUES[f]]));
    const graphic = buildPaintedGraphic(name, sample.geometry as never, {...sample.properties, ...values} as never)!;
    const xs = positions(graphic.graphic.geometry as Geometry).map(p => p[0]);
    const paints = paintGraphic(graphic, {resolution: (Math.max(...xs) - Math.min(...xs)) / 600, measureText: (t: string) => t.length * 9});
    return paints
        .filter(p => p.text?.text)
        .map(p => p.text!.text)
        .join('\n');
}

describe('each field rule, on MapLibre', () => {
    const ALL = ['APP-6(E)', 'MIL-STD-2525E', 'FM 1-02.2'] as const;
    for (const rule of listFieldRules()) {
        it(`${rule.name}: ${rule.omit.join(', ')} not drawn under ${rule.standard}, and drawn under a standard that boxes them (${rule.source})`, () => {
            // Under a standard that boxes an omitted value, it really is drawn: a rule that
            // removes values nothing draws would test nothing. Each value is tried under the
            // first standard with no rule against it.
            const drawnSomewhere = rule.omit.some(f => {
                const boxing = ALL.find(s => !omittedFields(rule.name, [s]).includes(f));
                if (!boxing) return false;
                configureTacticalGraphics({standards: [boxing]});
                return paintedText(rule.name, [f]).includes(String(VALUES[f]));
            });
            expect(drawnSomewhere).toBe(true);

            configureTacticalGraphics({standards: [rule.standard]});
            const unboxed = paintedText(rule.name, rule.omit);
            for (const f of rule.omit) expect(unboxed, f).not.toContain(String(VALUES[f]));
        });
    }
});

describe('OpenLayers and the dialog follow the same rule', () => {
    const name = TacticalGraphicName.FireSupportCoordinationLine;
    function olPaintInput() {
        const feature = new Feature({geometry: new LineString([[0, 0], [100_000, 0]])});
        feature.set('graphicName', name);
        writeGraphicProperties([feature], name, {designation: 'ALPHA', countryCode: 'QQX'} as never);
        return toPaintFeature(feature, name)!;
    }

    it('drops the country code from the OpenLayers paint input under MIL-STD-2525E', () => {
        expect(olPaintInput().properties.countryCode).toBeUndefined();
        expect(olPaintInput().properties.designation).toBe('ALPHA');
    });

    it('keeps it under APP-6(E) first', () => {
        configureTacticalGraphics({standards: [...NATO]});
        expect(olPaintInput().properties.countryCode).toBe('QQX');
    });

    it('offers in the dialog only the fields the resolved standard boxes', () => {
        expect(getGraphicFields(name).countryCodes).toBe(false);
        configureTacticalGraphics({standards: [...NATO]});
        expect(getGraphicFields(name).countryCodes).toBe(true);
    });

    it('turns off a dialog field for every rule that has one', () => {
        const flag = {designation: 'identifier1', countryCode: 'countryCodes', secondCountryCode: 'secondCountryCode', additionalInfo: 'additionalInfo', startDate: 'dtg1', endDate: 'dtg2', echelon: 'echelon', width: 'width'} as const;
        for (const rule of listFieldRules()) {
            configureTacticalGraphics({standards: [rule.standard]});
            const fields = getGraphicFields(rule.name) as unknown as Record<string, boolean>;
            for (const f of omittedFields(rule.name)) if (f in flag) expect(fields[flag[f as keyof typeof flag]], `${rule.name} ${f}`).toBe(false);
        }
    });
});

describe('fixed text that differs between standards', () => {
    const literal = (name: TacticalGraphicName) => paintedText(name, []);
    const cases: [TacticalGraphicName, string, string][] = [
        // [graphic, MIL-STD-2525E's text, APP-6(E)'s text]
        [TacticalGraphicName.AreaOfOperations, 'AO', 'AOO'],
        [TacticalGraphicName.ArtilleryTargetIntelligenceZoneIrregular, 'ATIZ', 'ATI'],
        [TacticalGraphicName.ArtilleryTargetIntelligenceZoneRectangular, 'ATIZ', 'ATI ZONE'],
        [TacticalGraphicName.ArtilleryTargetIntelligenceZoneCircular, 'ATIZ', 'ATI ZONE'],
    ];
    for (const [name, us, nato] of cases) {
        it(`${name} prints ${us} under MIL-STD-2525E and ${nato} under APP-6(E)`, () => {
            const words = (text: string) => text.split('\n').map(l => l.trim());
            expect(words(literal(name))).toContain(us);
            expect(words(literal(name))).not.toContain(nato);
            configureTacticalGraphics({standards: [...NATO]});
            expect(words(literal(name))).toContain(nato);
            expect(words(literal(name))).not.toContain(us);
        });
    }

    it('prints FLOT at each end of the forward line of own troops under MIL-STD-2525E only', () => {
        const flots = () => literal(TacticalGraphicName.ForwardLineOfOwnTroops).split('\n').filter(l => l === 'FLOT').length;
        expect(flots()).toBe(2);
        configureTacticalGraphics({standards: [...NATO]});
        expect(flots()).toBe(0);
    });

    it('prints ENY above FLOT on a hostile forward line, and ENY alone under APP-6(E)', () => {
        const hostile = () => {
            const name = TacticalGraphicName.ForwardLineOfOwnTroops;
            const sample = sampleBase(name)!;
            const graphic = buildPaintedGraphic(name, sample.geometry as never, {...sample.properties, hostility: TacticalGraphicHostility.hostileFaker} as never)!;
            const xs = positions(graphic.graphic.geometry as Geometry).map(p => p[0]);
            return paintGraphic(graphic, {resolution: (Math.max(...xs) - Math.min(...xs)) / 600, measureText: (t: string) => t.length * 9})
                .filter(p => p.text?.text)
                .map(p => p.text!.text);
        };
        expect(hostile()).toEqual(['ENY\nFLOT', 'ENY\nFLOT']);
        configureTacticalGraphics({standards: [...NATO]});
        expect(hostile()).toEqual(['ENY', 'ENY']);
    });
});

describe('drawings that differ between standards', () => {
    function paints(name: TacticalGraphicName, extra: Record<string, unknown> = {}) {
        const sample = sampleBase(name)!;
        const graphic = buildPaintedGraphic(name, sample.geometry as never, {...sample.properties, ...extra} as never)!;
        const xs = positions(graphic.graphic.geometry as Geometry).map(p => p[0]);
        return paintGraphic(graphic, {resolution: (Math.max(...xs) - Math.min(...xs)) / 600, measureText: (t: string) => t.length * 9});
    }
    const strokeColors = (name: TacticalGraphicName) => new Set(paints(name).map(p => p.stroke?.color).filter(Boolean));

    it('draws the overhead wire with purple pylons under MIL-STD-2525E only', () => {
        expect(strokeColors(TacticalGraphicName.OverheadWire)).toContain('#800080');
        configureTacticalGraphics({standards: [...NATO]});
        expect(strokeColors(TacticalGraphicName.OverheadWire)).not.toContain('#800080');
    });

    it("draws MIL-STD-2525E's trip wire as a straight line and a t in the identity's color, APP-6(E)'s as the stake glyph", () => {
        const hostile = {hostility: TacticalGraphicHostility.hostileFaker};
        const us = paints(TacticalGraphicName.TripWire, hostile);
        const t = us.find(p => p.text?.text === 't');
        expect(t, 'a t').toBeDefined();
        const line = us.filter(p => p.stroke);
        expect(line).toHaveLength(1);
        expect(line[0].geometry.type).toBe('LineString');
        expect((line[0].geometry as {coordinates: Position[]}).coordinates).toHaveLength(2);
        // The identity's color, the same as a hostile line that is not an obstacle.
        const red = paints(TacticalGraphicName.PhaseLine, hostile).find(p => p.stroke)!.stroke!.color;
        expect(line[0].stroke!.color).toBe(red);
        expect(t!.text!.fill).toBe(red);

        configureTacticalGraphics({standards: [...NATO]});
        const nato = paints(TacticalGraphicName.TripWire, hostile);
        expect(nato.some(p => p.text?.text === 't')).toBe(false);
        expect(nato.some(p => p.geometry.type === 'MultiLineString'), 'the stake glyph').toBe(true);
        expect(nato.find(p => p.stroke)!.stroke!.color).not.toBe(red);
    });

    it("fills envelopment's head under APP-6(E) only", () => {
        const filled = () => paints(TacticalGraphicName.Envelopment).filter(p => p.fill && p.geometry.type === 'Polygon').length;
        expect(filled()).toBe(0);
        configureTacticalGraphics({standards: ['FM 1-02.2']});
        expect(filled()).toBe(0);
        configureTacticalGraphics({standards: [...NATO]});
        expect(filled()).toBe(1);
    });

    it("leaves the aviation direction of attack's bow-tie hollow under every standard, as both Templates draw it", () => {
        for (const standards of [['MIL-STD-2525E'], [...NATO]] as const) {
            configureTacticalGraphics({standards: [...standards]});
            expect(paints(TacticalGraphicName.AviationDirectionOfAttack).filter(p => p.fill), standards[0]).toEqual([]);
        }
    });

    it("prints the airspace coordination area's grid and time words as each standard does", () => {
        const lines = (name: TacticalGraphicName) =>
            paints(name, {grid: 'NK2312', startDate: '241400Z', endDate: '281530Z'})
                .filter(p => p.text?.text)
                .flatMap(p => p.text!.text.split(/\n/))
                .map(l => l.replace(/\s+/g, ' ').trim());
        const irregular = TacticalGraphicName.AirSpaceCoordinationAreaIrregular;
        const rectangle = TacticalGraphicName.AirSpaceCoordinationAreaRectangular;
        expect(lines(irregular)).toEqual(expect.arrayContaining(['GRID NK2312', 'EFF 241400Z - 281530Z']));
        expect(lines(rectangle)).toEqual(expect.arrayContaining(['GRID NK2312', 'EFF 241400Z - 281530Z']));
        configureTacticalGraphics({standards: [...NATO]});
        expect(lines(irregular)).toEqual(expect.arrayContaining(['NK2312', '241400Z - 281530Z']));
        expect(lines(rectangle)).toEqual(expect.arrayContaining(['Grids NK2312', 'EFF: 241400Z - 281530Z']));
    });
});

describe('the engineer work line under MIL-STD-2525E', () => {
    const name = TacticalGraphicName.EngineerWorkLine;
    const text = (extra: Record<string, unknown> = {secondDesignation: 'BRAVO', secondCountryCode: 'CAN'}) => {
        const sample = sampleBase(name)!;
        const graphic = buildPaintedGraphic(name, sample.geometry as never, {
            ...sample.properties,
            secondDesignation: undefined,
            secondCountryCode: undefined,
            designation: 'ALPHA',
            countryCode: 'USA',
            ...extra,
        } as never)!;
        const xs = positions(graphic.graphic.geometry as Geometry).map(p => p[0]);
        return paintGraphic(graphic, {resolution: (Math.max(...xs) - Math.min(...xs)) / 600, measureText: (t: string) => t.length * 9})
            .filter(p => p.text?.text)
            .map(p => p.text!.text)
            .join('\n');
    };

    it("gives both units the first country code (T1/AS), where APP-6(E) gives the lower one its own (T1/AS1)", () => {
        expect(text()).toContain('BRAVO (USA)');
        expect(text()).not.toContain('CAN');
        configureTacticalGraphics({standards: [...NATO]});
        expect(text()).toContain('BRAVO (CAN)');
    });

    it('prints no code below a work line with one unit', () => {
        expect(text({}).match(/\(USA\)/g)).toHaveLength(1);
    });

    it('offers one country code box in the dialog, and two under APP-6(E)', () => {
        expect(getGraphicFields(name).secondCountryCode).toBe(false);
        expect(getGraphicFields(name).countryCodes).toBe(true);
        configureTacticalGraphics({standards: [...NATO]});
        expect(getGraphicFields(name).secondCountryCode).not.toBe(false);
    });
});

describe('base camp and guerrilla base', () => {
    const bases = [TacticalGraphicName.BaseCamp, TacticalGraphicName.GuerrillaBase];
    function paints(name: TacticalGraphicName, extra: Record<string, unknown>) {
        const sample = sampleBase(name)!;
        const graphic = buildPaintedGraphic(name, sample.geometry as never, {...sample.properties, ...extra} as never)!;
        const xs = positions(graphic.graphic.geometry as Geometry).map(p => p[0]);
        return paintGraphic(graphic, {resolution: (Math.max(...xs) - Math.min(...xs)) / 600, measureText: (t: string) => t.length * 9});
    }

    for (const name of bases) {
        it(`${name}: ENY on both flanks when hostile, under every standard`, () => {
            for (const standards of [['MIL-STD-2525E'], ['APP-6(E)'], ['FM 1-02.2']] as const) {
                configureTacticalGraphics({enemyLabels: true, standards: [...standards]});
                const enys = paints(name, {hostility: TacticalGraphicHostility.hostileFaker}).filter(p => p.text?.text === 'ENY');
                expect(enys, standards[0]).toHaveLength(2);
            }
        });

        it(`${name}: field B breaks the outline under MIL-STD-2525E only`, () => {
            const outline = () => paints(name, {echelon: 'Battalion/Squadron'}).find(p => p.stroke && !p.text)!.geometry.type;
            expect(outline()).toBe('MultiLineString');
            configureTacticalGraphics({standards: [...NATO]});
            expect(outline()).not.toBe('MultiLineString');
            configureTacticalGraphics({standards: []});
            // No echelon, no break, under 2525E too.
            expect(paints(name, {}).find(p => p.stroke && !p.text)!.geometry.type).not.toBe('MultiLineString');
        });

        it(`${name}: the dialog offers H, W - W1 and B under MIL-STD-2525E only`, () => {
            const offered = () => {
                const f = getGraphicFields(name);
                return [f.additionalInfo, f.dtg1, f.dtg2, f.echelon];
            };
            expect(offered()).toEqual([true, true, true, true]);
            for (const standards of [['APP-6(E)'], ['FM 1-02.2']] as const) {
                configureTacticalGraphics({standards: [...standards]});
                expect(offered(), standards[0]).toEqual([false, false, false, false]);
            }
        });
    }

    it('breaks the outline for B on OpenLayers too', () => {
        const name = TacticalGraphicName.BaseCamp;
        const outline = () => {
            const feature = new Feature({geometry: new Polygon([[[0, 0], [100_000, 0], [100_000, 60_000], [0, 60_000], [0, 0]]])});
            feature.set('graphicName', name);
            writeGraphicProperties([feature], name, {designation: 'ALPHA'} as never);
            // Where the properties dialog puts it. @see applyGraphicLabels
            feature.set('echelon', 'Battalion/Squadron');
            const styles = [getStyle(name, feature, 200)].flat().filter(Boolean) as {getGeometry(): unknown}[];
            return styles.map(st => (st.getGeometry() as {getType?(): string} | undefined)?.getType?.());
        };
        expect(outline()).toContain('MultiLineString');
        configureTacticalGraphics({standards: [...NATO]});
        expect(outline()).not.toContain('MultiLineString');
    });
});

describe('safe lane or gap (290600)', () => {
    const name = TacticalGraphicName.SafeLaneOrGap;
    const props = {designation: 'LANE ALPHA', width: 4.5, startDate: '091630ZJUL28', endDate: '100800ZJUL28'};
    /** Every paint, through the whole MapLibre path, with the text and geometry that tell the versions apart. */
    function drawn(graphicName: TacticalGraphicName) {
        const sample = sampleBase(name)!;
        const graphic = buildPaintedGraphic(graphicName, sample.geometry as never, {...sample.properties, ...props} as never)!;
        const xs = positions(graphic.graphic.geometry as Geometry).map(p => p[0]);
        return paintGraphic(graphic, {resolution: (Math.max(...xs) - Math.min(...xs)) / 600, measureText: (t: string) => t.length * 9}).map(p => ({
            text: p.text?.text,
            at: p.text ? (p.geometry.coordinates as Position) : undefined,
            geometry: p.text ? undefined : p.geometry,
        }));
    }

    it('is drawn as the passage lane under MIL-STD-2525E, with W - W1 alone past PT 2 (MIL-STD-2525E p583)', () => {
        const mine = drawn(name);
        const lane = drawn(TacticalGraphicName.PassageLane);
        expect(mine.filter(p => !p.text)).toEqual(lane.filter(p => !p.text));
        expect(mine.map(p => p.text).filter(Boolean)).toEqual(['091630ZJUL28 -\n100800ZJUL28']);

        // The center line runs PT 1 to PT 2; the text is past PT 2, where the passage lane's is past PT 1.
        const center = (mine.find(p => p.geometry?.type === 'MultiLineString')!.geometry as {coordinates: Position[][]}).coordinates[1];
        const [pt1, pt2] = [center[0], center[center.length - 1]];
        const along = (at: Position) => ((at[0] - pt1[0]) * (pt2[0] - pt1[0]) + (at[1] - pt1[1]) * (pt2[1] - pt1[1])) / ((pt2[0] - pt1[0]) ** 2 + (pt2[1] - pt1[1]) ** 2);
        expect(along(mine.find(p => p.text)!.at!)).toBeGreaterThan(1);
        expect(along(lane.find(p => p.text)!.at!)).toBeLessThan(0);
    });

    it('stacks T, AM, W and W1 beside the lane under APP-6(E) (APP-6(E) p615)', () => {
        configureTacticalGraphics({standards: ['APP-6(E)']});
        expect(drawn(name).map(p => p.text).filter(Boolean)).toEqual(['LANE ALPHA\n4.5M\n091630ZJUL28 -\n100800ZJUL28']);
    });

    it('offers T and AM in the dialog only under APP-6(E)', () => {
        expect(getGraphicFields(name)).toMatchObject({identifier1: false, width: false, dtg1: true, dtg2: true});
        configureTacticalGraphics({standards: ['APP-6(E)']});
        expect(getGraphicFields(name)).toMatchObject({identifier1: true, width: true});
    });
});
