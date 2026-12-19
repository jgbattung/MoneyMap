import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import NetWorthProjection from './NetWorthProjection';

vi.mock('recharts', async (importOriginal) => ({
  ...await importOriginal<typeof import('recharts')>(),
  ResponsiveContainer: ({ children }: { children: ReactNode }) => children,
  ComposedChart: ({ data }: { data: unknown[] }) => (
    <output data-testid="chart-data">{JSON.stringify(data)}</output>
  ),
}));

describe('NetWorthProjection', () => {
  const actual = [{ month: 'Dec 2026', netWorth: 9000 }];

  it('shows the signed monthly pace, month range and ending balance and month', () => {
    render(<NetWorthProjection
      actual={actual}
      projected={[
        { month: 'Jan 2027', netWorth: 7750 },
        { month: 'Feb 2027', netWorth: 6500 },
        { month: 'Mar 2027', netWorth: 5250 },
      ]}
      pace={{ amount: -1250, months: 3, fromMonth: 'Oct 2026', toMonth: 'Dec 2026' }}
      target={null}
    />);

    expect(screen.getAllByText('At your current pace')).toHaveLength(1);
    expect(screen.getAllByText('-₱1,250/mo')).toHaveLength(1);
    expect(screen.getAllByText(/average of the last 3 months \(Oct-Dec, Dec so far\)/)).toHaveLength(1);
    expect(screen.getAllByText('₱5,250')).toHaveLength(1);
    expect(screen.getAllByText('by Mar 2027')).toHaveLength(1);
  });

  it.each([
    [0.1, '+₱0.10/mo'],
    [-0.1, '-₱0.10/mo'],
    [1, '+₱1/mo'],
    [1.75, '+₱2/mo'],
  ] as const)('displays a monthly pace of %s as %s', (amount, caption) => {
    render(<NetWorthProjection
      actual={actual}
      projected={[{ month: 'Jan 2027', netWorth: actual[0].netWorth + amount }]}
      pace={{ amount, months: 3, fromMonth: 'Oct 2026', toMonth: 'Dec 2026' }}
      target={null}
    />);

    expect(screen.getAllByText(caption)).toHaveLength(1);
  });

  it('explains insufficient history and plots only actual values', () => {
    render(<NetWorthProjection actual={actual} projected={[]} pace={null} target={null} />);

    expect(screen.getAllByText('Not enough history to project. Needs 3 months of history.')).toHaveLength(1);
    expect(JSON.parse(screen.getByTestId('chart-data').textContent!)).toEqual([
      { month: 'Dec 2026', actual: 9000 },
    ]);
  });
});
