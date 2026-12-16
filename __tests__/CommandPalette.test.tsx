import { describe, expect, test, vi } from 'vitest';

import { fireEvent, render, screen, waitFor } from '../test-config/render';
import { CommandPalette } from '@/components/app-shell/CommandPalette';
import { useRegisterCommands } from '@/lib/commands';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn<(href: string) => void>() }),
}));

function PageCommands({ run }: { run: () => void }) {
  useRegisterCommands('test', [
    { group: 'Review', commands: [{ id: 'next-file', label: 'Next file', hotkey: 'j', run }] },
  ]);
  return null;
}

describe('CommandPalette', () => {
  test('⌘K opens the palette, which lists and runs registered commands', async () => {
    const run = vi.fn<() => void>();
    render(
      <>
        <PageCommands run={run} />
        <CommandPalette />
      </>,
    );
    fireEvent.keyDown(document.documentElement, { key: 'k', metaKey: true, ctrlKey: true });
    const search = await screen.findByPlaceholderText('Search commands, commits and files');
    fireEvent.change(search, { target: { value: 'next' } });
    fireEvent.click(await screen.findByRole('button', { name: /Next file/ }));
    expect(run).toHaveBeenCalledOnce();
  });

  test('lists the keyboard shortcuts without any page commands', async () => {
    render(<CommandPalette />);
    fireEvent.click(screen.getByRole('button', { name: 'Command palette' }));
    expect(await screen.findByText('Keyboard shortcuts')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Next file')).not.toBeInTheDocument());
  });
});
