import { BoundedCache, isFullSha } from '../lib/memo';

describe('BoundedCache', () => {
  test('removes the entry least recently read or set when full', () => {
    const cache = new BoundedCache<number>(2);
    cache.set('a', 1);
    cache.set('b', 2);
    expect(cache.get('a')).toBe(1);
    cache.set('c', 3);
    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('a')).toBe(1);
    expect(cache.get('c')).toBe(3);
  });

  test('setting a key it has replaces the value without removing another entry', () => {
    const cache = new BoundedCache<number>(2);
    cache.set('a', 1);
    cache.set('b', 2);
    cache.set('a', 10);
    expect(cache.get('a')).toBe(10);
    expect(cache.get('b')).toBe(2);
  });
});

describe('isFullSha', () => {
  test('accepts 40- and 64-character lowercase hex SHAs only', () => {
    expect(isFullSha('a'.repeat(40))).toBe(true);
    expect(isFullSha('0123456789abcdef'.repeat(4))).toBe(true);
    expect(isFullSha('a'.repeat(39))).toBe(false);
    expect(isFullSha('a'.repeat(41))).toBe(false);
    expect(isFullSha('A'.repeat(40))).toBe(false);
    expect(isFullSha('HEAD')).toBe(false);
    expect(isFullSha('main')).toBe(false);
  });
});
