import { useState } from 'react';

import { render, screen, fireEvent, waitFor } from '../test-config/render';
import { confirm } from '@/lib/confirm';

function TestHarness({ danger }: { danger?: boolean }) {
  const [result, setResult] = useState('none');

  const handleClick = async () => {
    const ok = await confirm('Delete this thing?', { danger });
    setResult(ok ? 'confirmed' : 'cancelled');
  };

  return (
    <div>
      <button onClick={handleClick}>Trigger</button>
      <div data-testid="result">{result}</div>
    </div>
  );
}

async function openModal(danger?: boolean) {
  render(<TestHarness danger={danger} />);
  fireEvent.click(screen.getByText('Trigger'));
  await screen.findByText('Delete this thing?');
}

describe('confirm', () => {
  test('shows nothing until it is called', () => {
    render(<TestHarness />);
    expect(screen.queryByText('Delete this thing?')).not.toBeInTheDocument();
  });

  test('shows the message and resolves true when Confirm is clicked', async () => {
    await openModal();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent('confirmed'));
  });

  test('resolves false when Cancel is clicked', async () => {
    await openModal();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent('cancelled'));
  });

  test('resolves false when Escape is pressed', async () => {
    await openModal();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape', code: 'Escape' });
    await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent('cancelled'));
  });

  test('resolves false when the overlay is clicked', async () => {
    await openModal();
    const overlay = document.querySelector('.mantine-Modal-overlay');
    expect(overlay).not.toBeNull();
    fireEvent.mouseDown(overlay!);
    fireEvent.click(overlay!);
    await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent('cancelled'));
  });

  test('colors the Confirm button red with danger: true', async () => {
    await openModal(true);
    const button = screen.getByRole('button', { name: 'Confirm' });
    expect(button.getAttribute('style')).toContain('--mantine-color-red');
  });

  test('leaves the Confirm button in the primary color without danger', async () => {
    await openModal();
    const button = screen.getByRole('button', { name: 'Confirm' });
    expect(button.getAttribute('style') ?? '').not.toContain('--mantine-color-red');
  });
});
