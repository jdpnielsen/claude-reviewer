import { afterEach, describe, expect, test, vi } from 'vitest';

import { formatHotkey, hotkeyLabel } from '@/lib/keyboard';

const onPlatform = (platform: string) =>
  vi.spyOn(navigator, 'platform', 'get').mockReturnValue(platform);

afterEach(() => {
  vi.restoreAllMocks();
});

describe('formatHotkey', () => {
  test('lists the modifier key as macOS or other systems label it', () => {
    onPlatform('MacIntel');
    expect(formatHotkey('mod+k')).toEqual(['⌘', 'K']);
    onPlatform('Win32');
    expect(formatHotkey('mod+k')).toEqual(['Ctrl', 'K']);
  });

  test('capitalizes keys and leaves out the Shift that "?" is typed with', () => {
    expect(formatHotkey('shift+v')).toEqual(['Shift', 'V']);
    expect(formatHotkey('esc')).toEqual(['Esc']);
    expect(formatHotkey('shift+?')).toEqual(['?']);
    expect(formatHotkey('[')).toEqual(['[']);
  });
});

describe('hotkeyLabel', () => {
  test('joins the keys with "+", except after ⌘', () => {
    onPlatform('MacIntel');
    expect(hotkeyLabel('mod+k')).toBe('⌘K');
    expect(hotkeyLabel('mod+shift+k')).toBe('⌘Shift+K');
    onPlatform('Win32');
    expect(hotkeyLabel('mod+k')).toBe('Ctrl+K');
  });
});
