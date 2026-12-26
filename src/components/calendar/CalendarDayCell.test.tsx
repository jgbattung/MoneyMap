import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { CalendarDayCell } from './CalendarDayCell';
import { CalendarDayBucket } from '@/types/calendar';

const maxAbsNet = 1000;
// Local dates, as the calendar passes them: the cell shows the local day.
const DAY_15 = new Date(2026, 6, 15);
const DAY_16 = new Date(2026, 6, 16);

function makeBucket(overrides: Partial<CalendarDayBucket> = {}): CalendarDayBucket {
  return {
    date: '2026-07-15',
    expense: 0,
    income: 0,
    transfer: 0,
    expenseCount: 0,
    incomeCount: 0,
    transferCount: 0,
    ...overrides,
  };
}

/** A day whose whole net comes from one income (positive) or one expense (negative). */
function netBucket(net: number): CalendarDayBucket {
  return net >= 0
    ? makeBucket({ income: net, incomeCount: 1 })
    : makeBucket({ expense: -net, expenseCount: 1 });
}

const mixedBucket = makeBucket({
  expense: 500,
  income: 2500,
  transfer: 100,
  expenseCount: 1,
  incomeCount: 1,
  transferCount: 1,
});

function getCell(container: HTMLElement): HTMLElement {
  return container.querySelector('[data-slot="calendar-day-cell"]') as HTMLElement;
}

describe('CalendarDayCell', () => {
  describe('tint', () => {
    it.each([
      { net: 1000, tone: 'success', strength: '28%' },
      { net: -1000, tone: 'error', strength: '28%' },
      { net: 250, tone: 'success', strength: '17%' },
      { net: -250, tone: 'error', strength: '17%' },
    ])('tints a net of $net against a largest net of 1000 as $tone at $strength', ({ net, tone, strength }) => {
      const { container } = render(
        <CalendarDayCell day={DAY_15} bucket={netBucket(net)} maxAbsNet={maxAbsNet} />
      );

      const cell = getCell(container);
      expect(cell.getAttribute('data-tint')).toBe(tone);
      expect(cell.style.getPropertyValue('--day-tint')).toBe(strength);
      // Mixed into transparent, so it lies over whatever surface the cell sits
      // on instead of replacing it with a darker one.
      expect(cell.className).toContain(`var(--text-${tone})_var(--day-tint),transparent`);
    });
  });

  describe('amounts', () => {
    it.each([
      [999, '+999'],
      [1_000, '+1k'],
      // Rounded to whole pesos first (1,050), then to a tenth of a thousand.
      [1_049.5, '+1.1k'],
      [1_050, '+1.1k'],
      [1_950, '+2k'],
      [-5_335, '-5.3k'],
      [9_949, '+9.9k'],
      [9_950, '+10k'],
      [999_499, '+999k'],
      [999_500, '+1M'],
      [-1_200_000, '-1.2M'],
      [9_950_000, '+10M'],
      // Billions and trillions keep every amount to five characters with its sign.
      [999_499_999, '+999M'],
      [999_500_000, '+1B'],
      [-1_200_000_000, '-1.2B'],
      [9_950_000_000, '+10B'],
      [999_500_000_000, '+1T'],
      [9_950_000_000_000, '+10T'],
    ])('shortens a net of %d to %s for a narrow cell', (net, expected) => {
      render(<CalendarDayCell day={DAY_15} bucket={netBucket(net)} maxAbsNet={10_000_000} />);

      expect(screen.getByTestId('day-amount-short').textContent).toBe(expected);
    });

    it.each([
      [10_306, '+₱10,306'],
      [-5_335, '-₱5,335'],
      [-999_499, '-₱999,499'],
      [999_500, '+₱1M'],
      [-1_200_000, '-₱1.2M'],
      [10_000_000_000, '+₱10B'],
    ])('writes a net of %d as %s for a wide cell', (net, expected) => {
      render(<CalendarDayCell day={DAY_15} bucket={netBucket(net)} maxAbsNet={10_000_000} />);

      expect(screen.getByTestId('day-amount-full').textContent).toBe(expected);
    });

    it('swaps the short amount for the full one at a single cell width', () => {
      render(<CalendarDayCell day={DAY_15} bucket={netBucket(500)} maxAbsNet={maxAbsNet} />);

      const short = screen.getByTestId('day-amount-short').classList;
      const full = screen.getByTestId('day-amount-full').classList;
      expect(short.contains('hidden')).toBe(false);
      expect(full.contains('hidden')).toBe(true);
      expect(short.contains('@min-[82px]/day-cell:hidden')).toBe(true);
      expect(full.contains('@min-[82px]/day-cell:block')).toBe(true);
    });

    it('shows a muted, unsigned zero and no tint when the net rounds to zero pesos', () => {
      const { container } = render(
        <CalendarDayCell
          day={DAY_15}
          bucket={makeBucket({ income: 500, expense: 500.4, incomeCount: 1, expenseCount: 1 })}
          maxAbsNet={maxAbsNet}
        />
      );

      const short = screen.getByTestId('day-amount-short');
      const full = screen.getByTestId('day-amount-full');
      expect(short.textContent).toBe('0');
      expect(full.textContent).toBe('₱0');
      expect(short.className).toContain('text-muted-foreground');
      expect(full.className).toContain('text-muted-foreground');
      expect(getCell(container).hasAttribute('data-tint')).toBe(false);
    });
  });

  describe('transfers', () => {
    it('shows only the Transfer icon on a transfer-only day: no amount, no tint', () => {
      const { container } = render(
        <CalendarDayCell
          day={DAY_15}
          bucket={makeBucket({ transfer: 100, transferCount: 1 })}
          maxAbsNet={maxAbsNet}
        />
      );

      expect(screen.getAllByRole('img', { name: 'Transfer' })).toHaveLength(1);
      expect(getCell(container).textContent).toBe('15');
      expect(getCell(container).hasAttribute('data-tint')).toBe(false);
    });

    it('shows the signed net and the Transfer icon on a mixed day, with no per-channel marks', () => {
      render(<CalendarDayCell day={DAY_15} bucket={mixedBucket} maxAbsNet={2000} />);

      expect(screen.getByTestId('day-amount-full').textContent).toBe('+₱2,000');
      expect(screen.getAllByRole('img', { name: 'Transfer' })).toHaveLength(1);
      expect(screen.queryByTestId('income-bar')).toBeNull();
      expect(screen.queryByTestId('expense-bar')).toBeNull();
      expect(screen.queryByTestId('transfer-dot')).toBeNull();
    });

    it('shows no Transfer icon on a money day without a transfer', () => {
      render(<CalendarDayCell day={DAY_15} bucket={netBucket(500)} maxAbsNet={maxAbsNet} />);

      expect(screen.getByTestId('day-amount-full').textContent).toBe('+₱500');
      expect(screen.queryByRole('img', { name: 'Transfer' })).toBeNull();
    });
  });

  it('leaves a zero-activity day plain: no tint, border, amount or icon', () => {
    const { container } = render(<CalendarDayCell day={DAY_16} maxAbsNet={maxAbsNet} />);

    const cell = getCell(container);
    expect(cell.hasAttribute('data-tint')).toBe(false);
    expect(cell.className).toContain('border-transparent');
    expect(cell.textContent).toBe('16');
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('dims the day number for a zero-activity, non-today day', () => {
    render(<CalendarDayCell day={DAY_16} maxAbsNet={maxAbsNet} />);

    const dayNumber = screen.getByText('16');
    expect(dayNumber.className).toContain('text-muted-foreground/50');
  });

  describe('type scale', () => {
    // The cell is the densest surface in the app. These pin the day number and
    // the full amount to documented DESIGN.md steps.
    //
    // Whether either class reaches the DOM at all depends on `cn` knowing the
    // custom `text-*` utilities - see src/lib/__tests__/utils.test.ts. Without
    // that config tailwind-merge drops them as text-colour conflicts and both
    // figures silently render at inherited body size.
    it('sets the day number at the xs step', () => {
      render(<CalendarDayCell day={DAY_15} bucket={mixedBucket} maxAbsNet={2000} />);

      const dayNumber = screen.getByText('15');
      expect(dayNumber.className).toContain('text-xs');
      expect(dayNumber.className).not.toContain('text-sm');
    });

    it('sets the full amount at the xs step, matching the day number', () => {
      render(<CalendarDayCell day={DAY_15} bucket={mixedBucket} maxAbsNet={2000} />);

      const net = screen.getByText(/₱/);
      expect(net.className).toContain('text-xs');
      expect(net.className).not.toContain('text-xxs');
      expect(net.className).not.toContain('text-xxxs');
      // The mono/tabular treatment must survive the conditional-colour merge.
      expect(net.className).toContain('text-numeric');
    });
  });

  it('binds its own min-height to --cell-size so empty and active days match', () => {
    // `h-full` alone resolves against the parent's height; when the parent only
    // carries a min-height the cell collapses to content height, which made
    // zero-activity days render about half as tall as active ones.
    const { container: activeC } = render(
      <CalendarDayCell day={DAY_15} bucket={netBucket(-500)} maxAbsNet={maxAbsNet} />
    );
    const { container: emptyC } = render(<CalendarDayCell day={DAY_16} maxAbsNet={maxAbsNet} />);

    expect(getCell(activeC).className).toContain('min-h-(--cell-size)');
    expect(getCell(emptyC).className).toContain('min-h-(--cell-size)');
  });

  it('fires onClick when clicked', () => {
    let clicked = false;
    render(
      <CalendarDayCell
        day={DAY_16}
        maxAbsNet={maxAbsNet}
        onClick={() => {
          clicked = true;
        }}
      />
    );

    screen.getByRole('button').click();
    expect(clicked).toBe(true);
  });

  describe('interactive prop', () => {
    it('renders a button by default', () => {
      const { container } = render(<CalendarDayCell day={DAY_16} maxAbsNet={maxAbsNet} />);

      expect(container.querySelector('button[data-slot="calendar-day-cell"]')).toBeTruthy();
      expect(container.querySelector('div[data-slot="calendar-day-cell"]')).toBeNull();
    });

    it('renders a plain div with no button semantics when interactive is false', () => {
      const { container } = render(
        <CalendarDayCell day={DAY_16} maxAbsNet={maxAbsNet} interactive={false} />
      );

      expect(container.querySelector('button[data-slot="calendar-day-cell"]')).toBeNull();
      const cell = container.querySelector('div[data-slot="calendar-day-cell"]') as HTMLElement;
      expect(cell).toBeTruthy();
      expect(cell.hasAttribute('type')).toBe(false);
      expect(cell.hasAttribute('tabindex')).toBe(false);
      expect(cell.hasAttribute('disabled')).toBe(false);
    });

    it('drops hover/focus-affordance classes when interactive is false', () => {
      const { container } = render(
        <CalendarDayCell day={DAY_16} maxAbsNet={maxAbsNet} interactive={false} />
      );

      expect(getCell(container).className).not.toMatch(/hover:|focus-visible:/);
    });

    it('still renders its content (day number, amount, transfer icon) when non-interactive', () => {
      render(
        <CalendarDayCell day={DAY_15} bucket={mixedBucket} maxAbsNet={2000} interactive={false} />
      );

      expect(screen.getByText('15')).toBeTruthy();
      expect(screen.getByTestId('day-amount-short').textContent).toBe('+2k');
      expect(screen.getByRole('img', { name: 'Transfer' })).toBeTruthy();
    });

    it('does not forward onClick-adjacent button props onto the div', () => {
      let clicked = false;
      const { container } = render(
        <CalendarDayCell
          day={DAY_16}
          maxAbsNet={maxAbsNet}
          interactive={false}
          onClick={() => {
            clicked = true;
          }}
        />
      );

      getCell(container).click();
      // Non-interactive cells intentionally do not wire up onClick even if passed.
      expect(clicked).toBe(false);
    });
  });
});
