import { describe, expect, it } from 'vitest';
import {
  compareKolkataDate,
  daysInMonth,
  hhmmToKolkataMinutes,
  isKolkataDateOnOrAfter,
  isKolkataDateOnOrBefore,
  isLeapYear,
  isSameKolkataDate,
  parseIsoDateStrict,
  parseKolkataInstant,
  todayKolkata,
} from '../date';

describe('parseIsoDateStrict', () => {
  it('parses valid ISO dates', () => {
    expect(parseIsoDateStrict('2026-12-01')).toEqual({
      year: 2026,
      month: 12,
      day: 1,
      iso: '2026-12-01',
    });
    expect(parseIsoDateStrict('2026-02-28')).toEqual({
      year: 2026,
      month: 2,
      day: 28,
      iso: '2026-02-28',
    });
  });

  it('rejects non-strings', () => {
    expect(() => parseIsoDateStrict(null as unknown)).toThrow();
    expect(() => parseIsoDateStrict(20261201 as unknown)).toThrow();
    expect(() => parseIsoDateStrict(undefined as unknown)).toThrow();
  });

  it('rejects malformed formats', () => {
    for (const bad of [
      '',
      '2026-1-1',
      '01-12-2026',
      '2026/12/01',
      'Dec 1 2026',
      '2026-12-01T10:00:00',
      'not-a-date',
    ]) {
      expect(() => parseIsoDateStrict(bad)).toThrow(`Invalid date`);
    }
  });

  it('rejects impossible calendar dates that JS Date would roll forward', () => {
    for (const bad of ['2026-02-29', '2026-02-30', '2026-04-31', '2026-13-01', '2026-00-10', '2026-12-00']) {
      expect(() => parseIsoDateStrict(bad)).toThrow();
    }
  });

  it('accepts leap-day in a leap year and rejects it in a non-leap year', () => {
    expect(parseIsoDateStrict('2024-02-29').iso).toBe('2024-02-29');
    expect(() => parseIsoDateStrict('2025-02-29')).toThrow();
    expect(() => parseIsoDateStrict('2026-02-29')).toThrow();
  });
});

describe('compareKolkataDate / helpers', () => {
  const d1 = parseIsoDateStrict('2026-12-01');
  const d2 = parseIsoDateStrict('2026-12-04');
  const d1b = parseIsoDateStrict('2026-12-01');

  it('orders dates correctly', () => {
    expect(compareKolkataDate(d1, d2)).toBe(-1);
    expect(compareKolkataDate(d2, d1)).toBe(1);
    expect(compareKolkataDate(d1, d1b)).toBe(0);
  });

  it('isSameKolkataDate / onOrBefore / onOrAfter', () => {
    expect(isSameKolkataDate(d1, d1b)).toBe(true);
    expect(isKolkataDateOnOrBefore(d1, d2)).toBe(true);
    expect(isKolkataDateOnOrBefore(d2, d1)).toBe(false);
    expect(isKolkataDateOnOrAfter(d2, d1)).toBe(true);
    expect(isKolkataDateOnOrAfter(d1, d2)).toBe(false);
  });
});

describe('isLeapYear / daysInMonth', () => {
  it('computes leap years and month lengths', () => {
    expect(isLeapYear(2024)).toBe(true);
    expect(isLeapYear(2026)).toBe(false);
    expect(isLeapYear(2000)).toBe(true);
    expect(isLeapYear(1900)).toBe(false);
    expect(daysInMonth(2026, 2)).toBe(28);
    expect(daysInMonth(2024, 2)).toBe(29);
    expect(daysInMonth(2026, 4)).toBe(30);
    expect(daysInMonth(2026, 12)).toBe(31);
  });
});

describe('hhmmToKolkataMinutes', () => {
  it('converts HH:mm to minutes', () => {
    expect(hhmmToKolkataMinutes('00:00')).toBe(0);
    expect(hhmmToKolkataMinutes('09:30')).toBe(570);
    expect(hhmmToKolkataMinutes('23:59')).toBe(1439);
  });
  it('rejects invalid times', () => {
    for (const bad of ['24:00', '09:60', '', '25:00', '12:7', 'abc']) {
      expect(() => hhmmToKolkataMinutes(bad)).toThrow();
    }
  });
});

describe('parseKolkataInstant', () => {
  it('parses date + time', () => {
    const inst = parseKolkataInstant('2026-12-04T09:30:00');
    expect(inst.date.iso).toBe('2026-12-04');
    expect(inst.minutes).toBe(570);
  });
  it('rejects invalid dates', () => {
    expect(() => parseKolkataInstant('2026-02-30T10:00:00')).toThrow();
  });
});

describe('todayKolkata', () => {
  it('returns a valid YYYY-MM-DD', () => {
    const d = todayKolkata();
    expect(/^\d{4}-\d{2}-\d{2}$/.test(d.iso)).toBe(true);
    expect(new Date(`${d.iso}T00:00:00`).getTime()).not.toBeNaN();
  });
});
