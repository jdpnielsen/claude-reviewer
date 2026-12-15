import { describe, expect, it } from 'vitest';

import { formatRelativeDate, parseTimestamp } from '../lib/format';

describe('parseTimestamp', () => {
  it('reads a SQLite CURRENT_TIMESTAMP value as UTC', () => {
    expect(parseTimestamp('2026-12-15 10:30:00').toISOString()).toBe('2026-12-15T10:30:00.000Z');
  });

  it('reads fractional seconds', () => {
    expect(parseTimestamp('2026-12-15 10:30:00.250').toISOString()).toBe(
      '2026-12-15T10:30:00.250Z',
    );
  });

  it('passes a string with a zone through unchanged', () => {
    expect(parseTimestamp('2026-12-15T10:30:00.000Z').toISOString()).toBe(
      '2026-12-15T10:30:00.000Z',
    );
    expect(parseTimestamp('2026-12-15T11:30:00+01:00').toISOString()).toBe(
      '2026-12-15T10:30:00.000Z',
    );
  });
});

describe('formatRelativeDate', () => {
  const now = new Date('2026-12-15T12:00:00Z');

  it('measures a SQLite timestamp from UTC', () => {
    expect(formatRelativeDate('2026-12-15 11:55:00', now)).toBe('5m ago');
  });

  it('uses hours within a day and days within a week', () => {
    expect(formatRelativeDate('2026-12-15 09:00:00', now)).toBe('3h ago');
    expect(formatRelativeDate('2026-12-13 12:00:00', now)).toBe('2d ago');
  });
});
