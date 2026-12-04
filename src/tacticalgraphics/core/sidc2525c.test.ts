// @vitest-environment node
/**
 * # MIL-STD-2525C codes
 *
 * Pinned to MIL-STD-2525C Appendix B: Table B-I (identity and status letters, exercise identities
 * included), Table B-II (echelon, position 12) and B.5.2.1 (country, positions 13-14).
 */
import {TacticalGraphicEchelon, TacticalGraphicHostility, TacticalGraphicName, TacticalGraphicStatus} from './type';
import {getEntityCode, getNameByEntityCode, listEntityCodes} from './entityCodes';
import {MIL_STD_2525C_CODES, buildMilStd2525CSidc, isMilStd2525CSidc, parseMilStd2525CSidc} from './sidc2525c';
import * as barrel from '../index';

const {listTacticalGraphicNames} = barrel;

describe('buildMilStd2525CSidc', () => {
    it('writes a hostile phase line', () => {
        expect(buildMilStd2525CSidc({name: TacticalGraphicName.PhaseLine, hostility: TacticalGraphicHostility.hostileFaker})).toBe('GHGPGLP-------X');
    });

    it('writes status, echelon and country in positions 4, 12 and 13-14', () => {
        const code = buildMilStd2525CSidc({
            name: TacticalGraphicName.Boundary,
            hostility: TacticalGraphicHostility.friend,
            status: TacticalGraphicStatus.planned,
            echelon: TacticalGraphicEchelon.brigade,
            countryCode: 'us',
        });
        expect(code).toBe('GFGAGLB----HUSX');
    });

    it('writes the exercise identities for an exercise graphic', () => {
        expect(
            buildMilStd2525CSidc({name: TacticalGraphicName.PhaseLine, hostility: TacticalGraphicHostility.hostileFaker, exercise: true})![1],
        ).toBe('K');
        expect(
            buildMilStd2525CSidc({name: TacticalGraphicName.PhaseLine, hostility: TacticalGraphicHostility.friend}, {context: 'exercise'})![1],
        ).toBe('D');
    });

    it('defaults an unaffiliated graphic to the identity the caller names, else friend', () => {
        expect(buildMilStd2525CSidc({name: TacticalGraphicName.PhaseLine})![1]).toBe('F');
        expect(buildMilStd2525CSidc({name: TacticalGraphicName.PhaseLine}, {defaultIdentity: TacticalGraphicHostility.neutral})![1]).toBe('N');
    });

    it('leaves an unknown echelon and a malformed country out', () => {
        const code = buildMilStd2525CSidc({name: TacticalGraphicName.PhaseLine, echelon: TacticalGraphicEchelon.unknown, countryCode: 'USA'})!;
        expect(code.slice(11, 14)).toBe('---');
    });

    it('has no code for a symbol newer than 2525C', () => {
        expect(buildMilStd2525CSidc({name: TacticalGraphicName.FinalProtectiveFireLeft})).toBeUndefined();
    });
});

describe('parseMilStd2525CSidc', () => {
    it('reads what buildMilStd2525CSidc writes, for every graphic 2525C codes', () => {
        const coded = (listTacticalGraphicNames() as TacticalGraphicName[]).filter(name => buildMilStd2525CSidc({name}) !== undefined);
        expect(coded.length).toBe(Object.keys(MIL_STD_2525C_CODES).length);
        for (const name of coded) {
            for (const hostility of Object.values(TacticalGraphicHostility)) {
                for (const exercise of [false, true]) {
                    const props = {
                        name,
                        hostility,
                        exercise,
                        status: TacticalGraphicStatus.planned,
                        echelon: TacticalGraphicEchelon.division,
                        countryCode: 'GB',
                    };
                    const parsed = parseMilStd2525CSidc(buildMilStd2525CSidc(props)!);
                    expect(parsed.name).toBe(name);
                    expect(parsed.properties).toEqual({
                        hostility,
                        identityStated: true,
                        ...(exercise ? {exercise: true} : {}),
                        status: TacticalGraphicStatus.planned,
                        echelon: TacticalGraphicEchelon.division,
                        countryCode: 'GB',
                    });
                }
            }
        }
    });

    it('reads the 10-character form with wildcards, as NVG writes it', () => {
        const parsed = parseMilStd2525CSidc('G*G*GLP---');
        expect(parsed.name).toBe(TacticalGraphicName.PhaseLine);
        expect(parsed.key).toBe('G-G-GLP---');
        expect(parsed.properties).toEqual({status: TacticalGraphicStatus.present});
    });

    it('reads a key 2525C files twice as the same graphic', () => {
        expect(parseMilStd2525CSidc('GFGPDAE----***X').name).toBe(getNameByEntityCode('151300'));
    });

    it('reads suspected status as planned and known as present', () => {
        expect(parseMilStd2525CSidc('GFGSGLP----***X').status).toBe(TacticalGraphicStatus.planned);
        expect(parseMilStd2525CSidc('GFGKGLP----***X').status).toBe(TacticalGraphicStatus.present);
    });

    it('reads the fields of a code this library does not draw', () => {
        const parsed = parseMilStd2525CSidc('GHGPZZZ----***X');
        expect(parsed.name).toBeUndefined();
        expect(parsed.candidates).toEqual([]);
        expect(parsed.identity).toBe(TacticalGraphicHostility.hostileFaker);
    });

    it('refuses anything but 10 or 15 characters', () => {
        expect(() => parseMilStd2525CSidc('13062500001403000000')).toThrow(/10 or 15/);
        expect(isMilStd2525CSidc('13062500001403000000')).toBe(false);
        expect(isMilStd2525CSidc('GHGPGLP-------X')).toBe(true);
        expect(isMilStd2525CSidc(' G*G*GLP--- ')).toBe(true);
    });
});

describe('MIL_STD_2525C_CODES', () => {
    it('names entity codes this library has, one key each', () => {
        const known = new Set(listEntityCodes());
        for (const entity of Object.keys(MIL_STD_2525C_CODES)) expect(known.has(entity)).toBe(true);
        const keys = Object.values(MIL_STD_2525C_CODES);
        expect(new Set(keys).size).toBe(keys.length);
        for (const key of keys) expect(key).toMatch(/^G-[A-Z]-[A-Z0-9-]{6}$/);
    });

    it('leaves out the two keys whose plates have not been read', () => {
        expect(MIL_STD_2525C_CODES[getEntityCode(TacticalGraphicName.AntiTankWall)!]).toBeUndefined();
        expect(MIL_STD_2525C_CODES['270701']).toBeUndefined();
    });

    it('is on the public barrel', () => {
        expect(barrel.MIL_STD_2525C_CODES).toBe(MIL_STD_2525C_CODES);
        expect(barrel.parseMilStd2525CSidc).toBe(parseMilStd2525CSidc);
        expect(barrel.buildMilStd2525CSidc).toBe(buildMilStd2525CSidc);
        expect(barrel.isMilStd2525CSidc).toBe(isMilStd2525CSidc);
    });
});
