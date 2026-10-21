import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { OtpInput } from '../components/otp-input';
import { renderWithProviders, screen } from './test-utils';

function Demo({ onComplete }: { onComplete: (v: string) => void }) {
  const [value, setValue] = useState('');
  return <OtpInput value={value} onValueChange={setValue} onComplete={onComplete} />;
}

describe('OtpInput', () => {
  it('fills every box from a paste and fires onComplete', async () => {
    const onComplete = vi.fn();
    const { user } = renderWithProviders(<Demo onComplete={onComplete} />);
    const boxes = screen.getAllByRole('textbox');
    expect(boxes).toHaveLength(6);
    await user.click(boxes[0]!);
    await user.paste('12 34-56');
    expect(boxes.map((box) => (box as HTMLInputElement).value).join('')).toBe('123456');
    expect(onComplete).toHaveBeenCalledWith('123456');
    expect(boxes[5]).toHaveFocus();
  });

  it('types forward and backspaces backward', async () => {
    const onComplete = vi.fn();
    const { user } = renderWithProviders(<Demo onComplete={onComplete} />);
    const boxes = screen.getAllByRole('textbox');
    await user.click(boxes[0]!);
    await user.keyboard('42');
    expect(boxes[0]).toHaveValue('4');
    expect(boxes[1]).toHaveValue('2');
    expect(boxes[2]).toHaveFocus();
    await user.keyboard('{Backspace}');
    expect(boxes[1]).toHaveValue('');
    expect(boxes[1]).toHaveFocus();
    expect(onComplete).not.toHaveBeenCalled();
  });
});
