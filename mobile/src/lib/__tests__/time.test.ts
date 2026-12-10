import { describe, expect, it, jest } from '@jest/globals';

import { chatTime, dayLabel, fullTime, parseServerTime } from '../time';

const mockCalendars = jest.fn<() => { uses24hourClock: boolean | null }[]>(() => [{ uses24hourClock: false }]);
jest.mock('expo-localization', () => ({ getCalendars: () => mockCalendars() }));

// Local-time constructors, so these hold in any timezone the tests run in.
const now = new Date(2026, 11, 10, 12, 0); // Thursday, 10 December 2026, noon

describe('dayLabel', () => {
  it('labels today and yesterday', () => {
    expect(dayLabel(new Date(2026, 11, 10, 0, 5), now)).toBe('Today');
    expect(dayLabel(new Date(2026, 11, 10, 23, 55), now)).toBe('Today');
    expect(dayLabel(new Date(2026, 11, 9, 23, 59), now)).toBe('Yesterday');
  });

  it('uses the weekday within the last 6 days', () => {
    expect(dayLabel(new Date(2026, 11, 7, 9, 0), now)).toBe('Monday');
    expect(dayLabel(new Date(2026, 11, 4, 9, 0), now)).toBe('Friday');
  });

  it('uses day-month for older dates this year', () => {
    expect(dayLabel(new Date(2026, 11, 3, 9, 0), now)).toBe('3 Dec');
    expect(dayLabel(new Date(2026, 0, 9, 9, 0), now)).toBe('9 Jan');
  });

  it('adds the year for last year', () => {
    expect(dayLabel(new Date(2025, 11, 9, 9, 0), now)).toBe('9 Dec 2025');
  });

  it('returns an empty label for an invalid date', () => {
    expect(dayLabel(new Date(NaN), now)).toBe('');
  });
});

describe('chatTime', () => {
  const d = new Date(2026, 11, 9, 16, 30, 12);

  it('follows a 12-hour device setting, without seconds', () => {
    mockCalendars.mockReturnValue([{ uses24hourClock: false }]);
    expect(chatTime(d)).toBe('4:30 PM');
    expect(chatTime(new Date(2026, 11, 9, 0, 5))).toBe('12:05 AM');
  });

  it('follows a 24-hour device setting', () => {
    mockCalendars.mockReturnValue([{ uses24hourClock: true }]);
    expect(chatTime(d)).toBe('16:30');
    expect(chatTime(new Date(2026, 11, 9, 7, 5))).toBe('07:05');
  });

  it('falls back to Intl when the setting is unknown', () => {
    mockCalendars.mockReturnValue([{ uses24hourClock: null }]);
    expect(chatTime(d)).toMatch(/^(4:30\sPM|16:30)$/);
  });
});

describe('fullTime', () => {
  it('spells out the date and time', () => {
    mockCalendars.mockReturnValue([{ uses24hourClock: false }]);
    expect(fullTime(new Date(2026, 11, 8, 16, 30))).toBe('Tuesday, 8 December 2026 at 4:30 PM');
  });
});

describe('parseServerTime', () => {
  it('treats a string without an offset as UTC', () => {
    expect(parseServerTime('2026-12-09T10:30:12').toISOString()).toBe('2026-12-09T10:30:12.000Z');
    expect(parseServerTime('2026-12-09 10:30:12.123456').toISOString()).toBe('2026-12-09T10:30:12.123Z');
  });

  it('respects an explicit offset', () => {
    expect(parseServerTime('2026-12-09T16:00:00+05:30').toISOString()).toBe('2026-12-09T10:30:00.000Z');
    expect(parseServerTime('2026-12-09T10:30:00Z').toISOString()).toBe('2026-12-09T10:30:00.000Z');
  });

  it('returns an Invalid Date instead of throwing', () => {
    for (const bad of ['not a date', '', '2026-13-45T99:99']) {
      const d = parseServerTime(bad);
      expect(Number.isNaN(d.getTime())).toBe(true);
      expect(dayLabel(d, now)).toBe('');
      expect(chatTime(d)).toBe('');
      expect(fullTime(d)).toBe('');
    }
  });
});
