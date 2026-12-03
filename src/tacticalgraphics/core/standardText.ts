/**
 * Fixed text that differs between standards, for the graphics where it does.
 *
 * `getLabel` returns one literal per graphic; for these it returns the configured standard's. Each
 * entry lists every standard that defines the graphic, so walking the configured order and taking
 * the first standard listed picks the one the graphic is drawn from. An empty string means that
 * standard prints no literal. Kept apart from `type.ts` and `standards.ts` so `getLabel` can read
 * it without an import cycle; keyed by enum value for the same reason.
 */
import {getStandards, type SymbologyStandard} from './config';

const STANDARD_TEXT: Readonly<Record<string, Readonly<Partial<Record<SymbologyStandard, string>>>>> = {
    // MIL-STD-2525E p467 and FM 1-02.2 print AO; APP-6(E) p443 prints AOO.
    AreaOfOperations: {'MIL-STD-2525E': 'AO', 'FM 1-02.2': 'AO', 'APP-6(E)': 'AOO'},
    // MIL-STD-2525E pp564-565 print ATIZ; APP-6(E) p575 prints ATI on the irregular zone and pp576 ATI ZONE
    // on the other two; FM 1-02.2 prints ATI ZONE.
    ArtilleryTargetIntelligenceZoneIrregular: {'MIL-STD-2525E': 'ATIZ', 'FM 1-02.2': 'ATI ZONE', 'APP-6(E)': 'ATI'},
    ArtilleryTargetIntelligenceZoneRectangular: {'MIL-STD-2525E': 'ATIZ', 'FM 1-02.2': 'ATI ZONE', 'APP-6(E)': 'ATI ZONE'},
    ArtilleryTargetIntelligenceZoneCircular: {'MIL-STD-2525E': 'ATIZ', 'FM 1-02.2': 'ATI ZONE', 'APP-6(E)': 'ATI ZONE'},
    // MIL-STD-2525E p477 prints FLOT outside each end; APP-6(E) p457 and FM 1-02.2 p193 print none.
    ForwardLineOfOwnTroops: {'MIL-STD-2525E': 'FLOT', 'FM 1-02.2': '', 'APP-6(E)': ''},
};

/** The configured standard's literal for `name`, or `undefined` where the standards agree. */
export function standardText(name: string): string | undefined {
    const byStandard = STANDARD_TEXT[name];
    if (!byStandard) return undefined;
    for (const standard of getStandards()) {
        const text = byStandard[standard];
        if (text !== undefined) return text;
    }
    return undefined;
}

/** Every graphic whose literal depends on the standard. @internal */
export const STANDARD_TEXT_GRAPHICS: readonly string[] = Object.keys(STANDARD_TEXT);
