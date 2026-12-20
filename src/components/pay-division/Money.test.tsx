import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import React from 'react';

import { Money } from './Money';

function text(amount: string | number) {
  const { container } = render(<Money amount={amount} />);
  const span = container.querySelector('span') as HTMLElement;
  expect(span.classList.contains('text-numeric')).toBe(true);
  return span.textContent;
}

describe('Money', () => {
  it('formats a plain decimal string from its digits, exact past double precision', () => {
    expect(text('1234.5')).toBe('₱1,234.50');
    // As a double, 86666666666666.49 is 86666666666666.484375 and formats as ...666.48.
    expect(text('86666666666666.49')).toBe('₱86,666,666,666,666.49');
  });

  it('shows a decimal string with redundant leading zeros as before (saved pay-plan line)', () => {
    expect(text('01000.50')).toBe('₱1,000.50');
  });

  it('keeps the parseFloat fallback for strings that are not plain 2 dp decimals', () => {
    expect(text('1234.567')).toBe('₱1,234.57');
    expect(text('abc')).toBe('₱0.00');
  });

  it('formats numbers as before', () => {
    expect(text(1234.5)).toBe('₱1,234.50');
  });
});
