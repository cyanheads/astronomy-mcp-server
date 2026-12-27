/**
 * @fileoverview Check both JPL APIs' selectors and conflicts against catalog spellings.
 * @module tests/services/designation.test
 */
import { expect, it } from 'vitest';
import { matchesTarget, parseDesignation } from '@/services/jpl/designation.js';

it.each([
  ['(433) Eros', '433;', '433', '433 Eros (A898 PA)'],
  ['433 Eros (A898 PA)', '433;', '433', '433 Eros (A898 PA)'],
  ['99942 Apophis (2004 MN4)', '99942;', '99942', '99942 Apophis (2004 MN4)'],
  ['29075 (1950 DA)', '29075;', '29075', '29075 (1950 DA)'],
  ['101955 Bennu', '101955;', '101955', '101955 Bennu (1999 RQ36) (2101955)'],
  ['5d/brorsen', 'DES=5D;CAP;NOFRAG', '5D', '5D/Brorsen'],
  ['73P/Schwassmann-Wachmann', 'DES=73P;CAP;NOFRAG', '73P', '73P/Schwassmann-Wachmann 3'],
  [
    '73P/Schwassmann-Wachmann 3-BE',
    'DES=73P-BE;CAP;NOFRAG',
    '73P-BE',
    '73P-BE/Schwassmann-Wachmann 3',
  ],
  ['73P-B/Schwassmann-Wachmann 3', 'DES=73P-B;CAP;NOFRAG', '73P-B', '73P/Schwassmann-Wachmann 3-B'],
  ['P/2010 A2 (LINEAR)', 'DES=P/2010 A2;CAP;NOFRAG', 'P/2010 A2', '354P/LINEAR'],
  ['P/2021 HS (PANSTARRS)', 'DES=P/2021 HS;CAP;NOFRAG', 'P/2021 HS', 'PANSTARRS (P/2021 HS)'],
  ['P/2024 OC2 (PANSTARRS)', 'DES=P/2024 OC2;CAP;NOFRAG', 'P/2024 OC2', 'P/2024 OC2 (PANSTARRS)'],
  ["1I/'Oumuamua", 'DES=1I;', '1I', "1I/'Oumuamua (A/2017 U1)"],
])('separates the Horizons command and CAD selector for %s', (input, command, selector, target) => {
  const result = parseDesignation(input);
  expect(result).toMatchObject({ command, selector });
  expect(matchesTarget(result.name ?? '', target)).toBe(true);
  expect(matchesTarget('Eros', 'Kerberos (904)')).toBe(false);
});

it.each([
  '2004 MN4',
  '2004 mn4',
  '1950 DA',
  '4822 P-L',
  '3131 T-1',
  '499',
  '-31',
  'C/2023 A3',
  'Io',
  'Voyager 1',
  'Eros;',
  '1P/Halley;CAP',
  'DES=1P;',
  'A;B',
])('leaves %s unchanged for Horizons', (input) => {
  expect(parseDesignation(input).command).toBe(input);
});
it('extracts bare selectors from Horizons commands without confusing names or aliases', () => {
  expect(parseDesignation('DES=1P;CAP;NOFRAG').selector).toBe('1P');
  expect(parseDesignation('DES=C/2023 A3;CAP').selector).toBe('C/2023 A3');
  expect(parseDesignation('433;').selector).toBe('433');
  expect(matchesTarget('Eros', '433 Erosion')).toBe(false);
  expect(matchesTarget('wrong', '1P/Halley')).toBe(false);
  expect(matchesTarget('Einstein', '2001 Einstein (1973 EB)')).toBe(true);
});
