// @vitest-environment node
import {completeStandards, configureTacticalGraphics, DEFAULT_STANDARDS, getStandards, resetTacticalGraphicsConfig} from './config';
import {getSpecifications, TacticalGraphicSpecification} from './specifications';
import {listFieldRules, omittedFields, resolveStandard, standardProperties} from './standards';
import {TacticalGraphicName} from './type';

afterEach(() => resetTacticalGraphicsConfig());

const NATO = ['APP-6(E)', 'MIL-STD-2525E', 'FM 1-02.2'] as const;
const SPEC = {'MIL-STD-2525E': TacticalGraphicSpecification.MIL_STD_2525, 'FM 1-02.2': TacticalGraphicSpecification.FM1_02_2, 'APP-6(E)': TacticalGraphicSpecification.APP6};

describe('the standards order', () => {
    it('defaults to MIL-STD-2525E, then FM 1-02.2, then APP-6(E)', () => {
        expect(getStandards()).toEqual(['MIL-STD-2525E', 'FM 1-02.2', 'APP-6(E)']);
    });

    it('appends any standard left out, in the default order, each once', () => {
        expect(completeStandards(['APP-6(E)'])).toEqual(['APP-6(E)', 'MIL-STD-2525E', 'FM 1-02.2']);
        expect(completeStandards(['FM 1-02.2', 'FM 1-02.2'])).toEqual(['FM 1-02.2', 'MIL-STD-2525E', 'APP-6(E)']);
        expect(completeStandards([])).toEqual([...DEFAULT_STANDARDS]);
    });

    it('refuses something that is not a list', () => {
        expect(() => configureTacticalGraphics({standards: 'APP-6(E)' as never})).toThrow(TypeError);
    });

    it('refuses an unknown standard rather than ignoring it', () => {
        expect(() => completeStandards(['MIL-STD-2525D'])).toThrow(/Unknown symbology standard "MIL-STD-2525D"/);
        expect(() => configureTacticalGraphics({standards: ['APP-6' as never]})).toThrow(RangeError);
    });

    it('is applied by configureTacticalGraphics and cleared by a reset', () => {
        configureTacticalGraphics({standards: ['APP-6(E)']});
        expect(getStandards()[0]).toBe('APP-6(E)');
        resetTacticalGraphicsConfig();
        expect(getStandards()[0]).toBe('MIL-STD-2525E');
    });
});

describe('resolveStandard', () => {
    it('draws a graphic from the first standard in the order that defines it', () => {
        expect(resolveStandard(TacticalGraphicName.FireSupportCoordinationLine)).toBe('MIL-STD-2525E');
        expect(resolveStandard(TacticalGraphicName.FireSupportCoordinationLine, NATO)).toBe('APP-6(E)');
    });

    it('draws a graphic only one standard defines from that standard, whatever the order', () => {
        // The FM's gap is FM 1-02.2 only; the PsyOps zones are APP-6(E) only.
        expect(resolveStandard(TacticalGraphicName.Gap, NATO)).toBe('FM 1-02.2');
        expect(resolveStandard(TacticalGraphicName.PsyOpsZoneIrregular)).toBe('APP-6(E)');
    });

    it('answers for every graphic with a standard that defines it, for any order, partial ones included', () => {
        const orders = [DEFAULT_STANDARDS, NATO, ['APP-6(E)'], ['FM 1-02.2'], ['MIL-STD-2525E']] as const;
        for (const name of Object.values(TacticalGraphicName)) {
            for (const order of orders) expect(getSpecifications(name), `${name} ${order.join(',')}`).toContain(SPEC[resolveStandard(name, order)]);
        }
    });

    it('completes a partial order before resolving', () => {
        // Gap is FM 1-02.2 only: with APP-6(E) listed alone, the FM is tried after it.
        expect(resolveStandard(TacticalGraphicName.Gap, ['APP-6(E)'])).toBe('FM 1-02.2');
    });
});

describe('the field rules', () => {
    const rules = listFieldRules();

    it('cite the plates they were read from', () => {
        expect(rules.length).toBeGreaterThan(0);
        for (const r of rules) expect(r.source, r.name).toMatch(/p\d+/);
    });

    it('apply only to a standard that defines the graphic', () => {
        // A rule for a standard the graphic is not in could never take effect. Checked against the
        // specifications themselves, not through resolveStandard, whose fallback would hide it.
        for (const r of rules) expect(getSpecifications(r.name), `${r.name} under ${r.standard}`).toContain(SPEC[r.standard]);
    });

    it('carry over to FM 1-02.2 where the FM has no rule of its own', () => {
        // FM 1-02.2 p198 boxes the fire support coordination line's designation without a country code.
        expect(omittedFields(TacticalGraphicName.FireSupportCoordinationLine, ['FM 1-02.2'])).toEqual(['countryCode']);
    });

    it('take the country code off the fire support coordination line under MIL-STD-2525E only', () => {
        // MIL-STD-2525E p553 boxes T alone; APP-6(E) p563 boxes T2 (AS).
        expect(omittedFields(TacticalGraphicName.FireSupportCoordinationLine)).toEqual(['countryCode']);
        expect(omittedFields(TacticalGraphicName.FireSupportCoordinationLine, NATO)).toEqual([]);
    });
});

describe('standardProperties', () => {
    const fscl = {name: TacticalGraphicName.FireSupportCoordinationLine, designation: 'ALPHA', countryCode: 'USA', startDate: 'X'};

    it('leaves out what the resolved standard does not box, and nothing else', () => {
        expect(standardProperties(fscl.name, fscl)).toEqual({name: fscl.name, designation: 'ALPHA', startDate: 'X'});
    });

    it('keeps everything under a standard that boxes it', () => {
        configureTacticalGraphics({standards: [...NATO]});
        expect(standardProperties(fscl.name, fscl)).toBe(fscl);
    });

    it('returns the same object when there is nothing to leave out', () => {
        const phase = {name: TacticalGraphicName.PhaseLine, designation: 'ALPHA'};
        expect(standardProperties(phase.name, phase)).toBe(phase);
        const noCode = {name: fscl.name, designation: 'ALPHA'};
        expect(standardProperties(noCode.name, noCode)).toBe(noCode);
    });

    it('never changes the object it was given', () => {
        const given = {...fscl};
        standardProperties(given.name, given);
        expect(given).toEqual(fscl);
    });
});
