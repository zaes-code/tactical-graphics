/**
 * # What the properties dialog shows must be what the graphic stores
 *
 * `shownLabels` rebuilds the dialog's view of a selected graphic field by field, each one
 * gated on whether that graphic offers the input. A field left out of it does not fail
 * loudly — the value is stored, applied and drawn correctly, and only the *dialog* forgets
 * it, so reopening shows a control that disagrees with the map. That is what happened to
 * `mineType`, which reopened a mined area with its own type unselected.
 *
 * The name-only switch is **not** in here any more. It never described the symbol, so it
 * came off the graphic entirely and the host keeps it — see
 * `amplifierVisibility.test.ts` for that half. This suite guards the amplifiers that *are*
 * the graphic's.
 */

import {shownLabels} from './tactical-graphics-dialog';
import {
    TacticalGraphicName,
    TacticalGraphicHostility,
    TacticalGraphicMineType,
    configureTacticalGraphics,
    listFieldRules,
    resetTacticalGraphicsConfig,
} from '@zaes/tactical-graphics';
import type {SelectedGraphic} from './featurePropertiesSource';

const selectionOf = (graphicName: TacticalGraphicName, labels: Record<string, unknown>) =>
    ({graphicName, labels, measured: {}}) as unknown as SelectedGraphic;

describe('shownLabels', () => {
    it('carries the selectors that went missing before', () => {
        const shown = shownLabels(
            selectionOf(TacticalGraphicName.MinedAreaFenced, {
                mineType: TacticalGraphicMineType.antitank,
                hostility: TacticalGraphicHostility.friend,
            }),
        );
        expect(TacticalGraphicMineType.antitank).toBeDefined();
        expect(shown.mineType).toBe(TacticalGraphicMineType.antitank);
    });

    it('carries the designation a graphic offers', () => {
        expect(shownLabels(selectionOf(TacticalGraphicName.PhaseLine, {designation: 'BLUE'})).designation).toBe('BLUE');
    });

    it('carries the affiliation, which every graphic has', () => {
        const shown = shownLabels(selectionOf(TacticalGraphicName.PhaseLine, {designation: 'BLUE', hostility: TacticalGraphicHostility.hostileFaker}));
        expect(shown.hostility).toBe(TacticalGraphicHostility.hostileFaker);
    });
});

describe('shownLabels under a standards order', () => {
    afterEach(() => resetTacticalGraphicsConfig());

    it('keeps every value the configured standard does not box, for every field rule', () => {
        // An edit replaces the stored bag, so a value left out of the dialog's view is deleted.
        // A value another standard boxes must survive an edit made under this one.
        const stored = {designation: 'ALPHA', countryCode: 'USA', additionalInfo: 'NOTE', startDate: '021200ZJUN26', endDate: '021800ZJUN26'};
        for (const rule of listFieldRules()) {
            configureTacticalGraphics({standards: [rule.standard]});
            const shown = shownLabels(selectionOf(rule.name, stored)) as unknown as Record<string, unknown>;
            for (const field of rule.omit) expect(shown[field], `${rule.name} ${field}`).toBe(stored[field as keyof typeof stored]);
        }
    });

    it('keeps the name of a counterattack by fire, which MIL-STD-2525E prints bare', () => {
        // The dialog does not offer T under MIL-STD-2525E; it must not write an empty one either.
        expect(shownLabels(selectionOf(TacticalGraphicName.CounterattackByFire, {designation: 'BRAVO'})).designation).toBe('BRAVO');
    });

    it('still drops a value no standard boxes', () => {
        // The phase line takes no country code under any standard; that stays out-of-spec data.
        expect((shownLabels(selectionOf(TacticalGraphicName.PhaseLine, {designation: 'BLUE', countryCode: 'USA'})) as {countryCode?: string}).countryCode).toBeUndefined();
    });
});
