import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { parseDate, relativeDay, isUpcoming, pluralise } from './dates';

describe('parseDate', () => {
  it('returns null for empty or invalid input instead of an "Invalid Date"', () => {
    expect(parseDate(undefined)).toBeNull();
    expect(parseDate('')).toBeNull();
    expect(parseDate('not a date')).toBeNull();
  });

  it('parses ISO strings from the API', () => {
    expect(parseDate('2027-01-14T10:15:00Z')?.toISOString()).toBe('2027-01-14T10:15:00.000Z');
  });
});

describe('relativeDay and isUpcoming', () => {
  // Freeze the clock so the tests give the same answer on any day.
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2027, 0, 10, 12, 0));
  });
  afterEach(() => vi.useRealTimers());

  it('uses words for nearby days', () => {
    expect(relativeDay(new Date(2027, 0, 10, 18, 0).toISOString())).toBe('Today');
    expect(relativeDay(new Date(2027, 0, 11, 9, 0).toISOString())).toBe('Tomorrow');
    expect(relativeDay(new Date(2027, 0, 9, 9, 0).toISOString())).toBe('Yesterday');
  });

  it('returns null more than a week away, so callers show the real date', () => {
    expect(relativeDay(new Date(2027, 0, 25).toISOString())).toBeNull();
  });

  it('treats past appointments as not upcoming', () => {
    expect(isUpcoming(new Date(2027, 0, 9).toISOString())).toBe(false);
    expect(isUpcoming(new Date(2027, 0, 11).toISOString())).toBe(true);
    expect(isUpcoming(null)).toBe(false);
  });
});

describe('pluralise', () => {
  it('handles one, many and irregular plurals', () => {
    expect(pluralise(1, 'study')).toBe('1 study');
    expect(pluralise(3, 'trial')).toBe('3 trials');
    expect(pluralise(2, 'study', 'studies')).toBe('2 studies');
  });
});
