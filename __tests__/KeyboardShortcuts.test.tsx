import { describe, expect, test } from 'vitest';

import { render, screen, fireEvent, waitFor } from '../test-config/render';
import { KeyboardShortcuts } from '@/components/app-shell/KeyboardShortcuts';

describe('KeyboardShortcuts', () => {
  test('the button opens the list of shortcuts', async () => {
    render(<KeyboardShortcuts />);
    fireEvent.click(screen.getByRole('button', { name: 'Keyboard shortcuts' }));
    expect(await screen.findByRole('dialog', { name: 'Keyboard shortcuts' })).toBeInTheDocument();
    expect(screen.getByText('Save the comment, or submit the review')).toBeInTheDocument();
  });

  test('"?" opens and closes the list', async () => {
    render(<KeyboardShortcuts />);
    fireEvent.keyDown(document.documentElement, { key: '?', shiftKey: true });
    expect(await screen.findByRole('dialog', { name: 'Keyboard shortcuts' })).toBeInTheDocument();
    fireEvent.keyDown(document.documentElement, { key: '?', shiftKey: true });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  test('"?" typed in a text field does not open the list', () => {
    render(
      <>
        <textarea aria-label="Comment" />
        <KeyboardShortcuts />
      </>,
    );
    fireEvent.keyDown(screen.getByLabelText('Comment'), { key: '?', shiftKey: true });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
