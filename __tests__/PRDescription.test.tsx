import { vi } from 'vitest';

/**
 * Tests for the PR description on the Conversation tab: that it renders as
 * markdown, in full unless clamped, the Edit / Add description entry points, the Write/Preview editor, saving (and keeping the
 * draft when a save fails), and that cancelling a changed draft asks first.
 */
import { act, fireEvent, render, screen, waitFor, within } from '../test-config/render';
import PRDescription from '@/components/pr/conversation/PRDescription';

function renderDescription(
  description: string,
  onSave = vi.fn<(v: string) => Promise<void>>(async () => {}),
) {
  const utils = render(<PRDescription description={description} onSave={onSave} />);
  return { ...utils, onSave };
}

const textarea = () => screen.getByRole('textbox', { name: 'Markdown' }) as HTMLTextAreaElement;

describe('PRDescription', () => {
  test('the description renders as markdown, not as literal source text', () => {
    renderDescription('## Why\n\nIt uses `flags` and a list:\n\n- one\n- two');

    expect(screen.getByRole('heading', { name: 'Why' })).toBeInTheDocument();
    expect(screen.getByText('flags').tagName).toBe('CODE');
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    // The raw markdown must not survive as text.
    expect(screen.queryByText(/## Why/)).not.toBeInTheDocument();
  });

  test('a fenced code block in the description keeps its line breaks', () => {
    const { container } = renderDescription(
      'Run it:\n\n```bash\nclaude-reviewer update abc123\n```',
    );

    // A <pre> is what preserves the newlines a plain <p> would have collapsed.
    expect(container.querySelector('.markdown-body pre')).not.toBeNull();
    expect(container.textContent).toContain('claude-reviewer update abc123');
  });

  test('the description shows in full unless clamped', () => {
    const { container, rerender } = renderDescription('## Why\n\nBecause.');
    expect(container.querySelector('.mantine-Spoiler-root')).toBeNull();

    rerender(<PRDescription description={'## Why\n\nBecause.'} clamp onSave={async () => {}} />);
    expect(container.querySelector('.mantine-Spoiler-root')).not.toBeNull();
  });

  test('an empty description offers "Add description" and no description block', () => {
    const { container } = renderDescription('');
    expect(screen.getByRole('button', { name: /add description/i })).toBeInTheDocument();
    expect(container.querySelector('.markdown-body')).toBeNull();
  });

  test('Edit opens the editor seeded with the raw markdown', () => {
    renderDescription('## Why\n\nBecause.');
    fireEvent.click(screen.getByRole('button', { name: /edit/i }));
    expect(textarea().value).toBe('## Why\n\nBecause.');
  });

  test('Preview renders the draft as markdown', () => {
    renderDescription('');
    fireEvent.click(screen.getByRole('button', { name: /add description/i }));
    fireEvent.change(textarea(), { target: { value: '## Heading' } });
    fireEvent.click(screen.getByRole('tab', { name: 'Preview' }));
    expect(
      within(screen.getByRole('tabpanel')).getByRole('heading', { level: 2 }).textContent,
    ).toBe('Heading');
  });

  test('Save sends the draft and closes the editor', async () => {
    const { onSave } = renderDescription('old');
    fireEvent.click(screen.getByRole('button', { name: /edit/i }));
    fireEvent.change(textarea(), { target: { value: 'new' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(onSave).toHaveBeenCalledWith('new');
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
  });

  test('Cmd+Enter saves', async () => {
    const { onSave } = renderDescription('old');
    fireEvent.click(screen.getByRole('button', { name: /edit/i }));
    fireEvent.change(textarea(), { target: { value: 'new' } });
    fireEvent.keyDown(textarea(), { key: 'Enter', metaKey: true });
    await waitFor(() => expect(onSave).toHaveBeenCalledWith('new'));
  });

  test('a failed save keeps the editor open with the draft and shows the error', async () => {
    const onSave = vi.fn<(v: string) => Promise<void>>(async () => {
      throw new Error('boom');
    });
    renderDescription('old', onSave);
    fireEvent.click(screen.getByRole('button', { name: /edit/i }));
    fireEvent.change(textarea(), { target: { value: 'draft' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('boom');
    expect(textarea().value).toBe('draft');
  });

  test('cancelling an unchanged draft closes without asking', () => {
    renderDescription('old');
    fireEvent.click(screen.getByRole('button', { name: /edit/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  test('cancelling a changed draft asks first, and declining keeps it', async () => {
    renderDescription('old');
    fireEvent.click(screen.getByRole('button', { name: /edit/i }));
    fireEvent.change(textarea(), { target: { value: 'changed' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    });

    expect(await screen.findByText('Discard your changes to the description?')).toBeInTheDocument();
    // The dialog's own Cancel is the second one on screen.
    const cancels = screen.getAllByRole('button', { name: 'Cancel' });
    await act(async () => {
      fireEvent.click(cancels[cancels.length - 1]);
    });
    expect(textarea().value).toBe('changed');
  });

  test('the toolbar applies formatting to the selection', () => {
    renderDescription('');
    fireEvent.click(screen.getByRole('button', { name: /add description/i }));
    const el = textarea();
    fireEvent.change(el, { target: { value: 'make this loud' } });
    el.setSelectionRange(10, 14);
    fireEvent.click(screen.getByRole('button', { name: 'Bold' }));
    expect(el.value).toBe('make this **loud**');
  });
});
