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

  it('shows the signed monthly pace, completed month range and ending balance and month', () => {
    render(<NetWorthProjection
      actual={actual}
      projected={[
        { month: 'Jan 2027', netWorth: 7750 },
        { month: 'Feb 2027', netWorth: 6500 },
        { month: 'Mar 2027', netWorth: 5250 },
      ]}
      pace={{ amount: -1250, months: 3, fromMonth: 'Sep 2026', toMonth: 'Nov 2026' }}
      target={null}
    />);

    expect(screen.getAllByText('At your current pace')).toHaveLength(1);
    expect(screen.getAllByText('-₱1,250/mo')).toHaveLength(1);
    expect(screen.getAllByText(/average of the last 3 full months \(Sep-Nov\)/)).toHaveLength(1);
    expect(screen.getAllByText('₱5,250')).toHaveLength(1);
    expect(screen.getAllByText('by Mar 2027')).toHaveLength(1);
  });

  it('explains insufficient history and plots only actual values', () => {
    render(<NetWorthProjection actual={actual} projected={[]} pace={null} target={null} />);

    expect(screen.getAllByText('Not enough history to project. Needs 3 full months.')).toHaveLength(1);
    expect(JSON.parse(screen.getByTestId('chart-data').textContent!)).toEqual([
      { month: 'Dec 2026', actual: 9000 },
    ]);
  });
});
