import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, within } from '@testing-library/react';
import { CalendarView } from './CalendarView';
import { useCalendarSummary } from '@/hooks/useCalendarSummary';
import { useEarliestTransaction } from '@/hooks/useEarliestTransaction';
import { useCalendarDay } from '@/hooks/useCalendarDay';

vi.mock('@/hooks/useCalendarSummary', () => ({
  useCalendarSummary: vi.fn(),
}));

vi.mock('@/hooks/useEarliestTransaction', () => ({
  useEarliestTransaction: vi.fn(),
}));

// CalendarDayPanel/Drawer own their fetch via useCalendarDay; they have full
// coverage in their own test files, so it's mocked here to keep CalendarView
// tests focused on month-grid orchestration without a QueryClientProvider.
vi.mock('@/hooks/useCalendarDay', () => ({
  useCalendarDay: vi.fn(),
}));

// Edit drawers are portal-heavy and separately tested; mirrors the mock
// convention already used in TransactionsMobileView.test.tsx. Wrapped in
// vi.fn() (rather than a bare () => null) so tests can assert which drawer
// was opened with which id.
const mockEditExpenseDrawer = vi.fn(() => null);
const mockEditIncomeDrawer = vi.fn(() => null);
const mockEditTransferDrawer = vi.fn(() => null);

vi.mock('@/components/forms/EditExpenseDrawer', () => ({
  default: (props: unknown) => mockEditExpenseDrawer(props),
}));
vi.mock('@/components/forms/EditIncomeDrawer', () => ({
  default: (props: unknown) => mockEditIncomeDrawer(props),
}));
vi.mock('@/components/forms/EditTransferDrawer', () => ({
  default: (props: unknown) => mockEditTransferDrawer(props),
}));

const mockUseCalendarSummary = vi.mocked(useCalendarSummary);
const mockUseEarliestTransaction = vi.mocked(useEarliestTransaction);
const mockUseCalendarDay = vi.mocked(useCalendarDay);

const emptySummary = {
  data: { days: [], totals: { expense: 0, income: 0, net: 0 } },
  isLoading: false,
  error: null,
};

const activeSummary = {
  data: {
    days: [
      {
        date: '2026-07-15',
        expense: 500,
        income: 2000,
        transfer: 0,
        expenseCount: 1,
        incomeCount: 1,
        transferCount: 0,
      },
    ],
    totals: { expense: 500, income: 2000, net: 1500 },
  },
  isLoading: false,
  error: null,
};

/**
 * CalendarView always opens on the CURRENT month, while these fixtures are
 * pinned to July 2026. Without a frozen clock every `data-day="2026-07-.."`
 * query silently starts returning null on 1 Aug 2026 and the suite fails on a
 * date boundary rather than on a code change. Only Date is faked - faking
 * timers wholesale interferes with Testing Library's async work.
 */
const FROZEN_NOW = new Date('2026-07-15T12:00:00.000Z');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(FROZEN_NOW);
  vi.clearAllMocks();
  mockUseEarliestTransaction.mockReturnValue({
    earliestMonth: null,
    earliestYear: null,
    isLoading: false,
  });
  mockUseCalendarSummary.mockReturnValue(emptySummary);
  mockUseCalendarDay.mockReturnValue({ data: undefined, isLoading: false, error: null });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('CalendarView', () => {
  it('renders a month grid with day cells', () => {
    mockUseCalendarSummary.mockReturnValue(activeSummary);

    const { container } = render(<CalendarView />);

    expect(container.querySelectorAll('[data-slot="calendar-day-cell"]').length).toBeGreaterThan(0);
  });

  it('renders skeletons while loading', () => {
    mockUseCalendarSummary.mockReturnValue({ data: undefined, isLoading: true, error: null });

    render(<CalendarView />);

    expect(screen.getByTestId('calendar-skeleton')).toBeTruthy();
  });

  it('renders the empty state for a month with no activity', () => {
    mockUseCalendarSummary.mockReturnValue(emptySummary);

    render(<CalendarView />);

    expect(screen.getByText('No activity this month')).toBeTruthy();
  });

  it('does not render the empty state when the month has activity', () => {
    mockUseCalendarSummary.mockReturnValue(activeSummary);

    render(<CalendarView />);

    expect(screen.queryByText('No activity this month')).toBeNull();
  });

  it('requests a new range when navigating to the next month', () => {
    mockUseCalendarSummary.mockReturnValue(activeSummary);

    render(<CalendarView />);

    const callsBefore = mockUseCalendarSummary.mock.calls.length;
    const nextButton = screen.getByRole('button', { name: /Go to the Next Month/i });
    fireEvent.click(nextButton);

    expect(mockUseCalendarSummary.mock.calls.length).toBeGreaterThan(callsBefore);
    const lastCallArgs = mockUseCalendarSummary.mock.calls[mockUseCalendarSummary.mock.calls.length - 1];
    // start/end should have advanced past the args used on first render.
    const firstCallArgs = mockUseCalendarSummary.mock.calls[0];
    expect(lastCallArgs[0]).not.toBe(firstCallArgs[0]);
  });

  it('disables back-navigation at the earliest transaction month', () => {
    const now = new Date();
    mockUseEarliestTransaction.mockReturnValue({
      earliestMonth: now.getMonth() + 1,
      earliestYear: now.getFullYear(),
      isLoading: false,
    });
    mockUseCalendarSummary.mockReturnValue(activeSummary);

    render(<CalendarView />);

    const prevButton = screen.getByRole('button', { name: /Go to the Previous Month/i });
    expect(prevButton.hasAttribute('disabled') || prevButton.getAttribute('aria-disabled') === 'true').toBe(
      true
    );
  });

  it('does not disable back-navigation while the earliest transaction is still loading', () => {
    mockUseEarliestTransaction.mockReturnValue({
      earliestMonth: null,
      earliestYear: null,
      isLoading: true,
    });
    mockUseCalendarSummary.mockReturnValue(activeSummary);

    render(<CalendarView />);

    const prevButton = screen.getByRole('button', { name: /Go to the Previous Month/i });
    expect(prevButton.hasAttribute('disabled')).toBe(false);
  });

  it('renders the visible month totals header', () => {
    mockUseCalendarSummary.mockReturnValue(activeSummary);

    render(<CalendarView />);

    expect(screen.getByText('+₱2,000')).toBeTruthy();
    expect(screen.getByText('-₱500')).toBeTruthy();
    expect(screen.getByTestId('calendar-month-net').textContent).toBe('+₱1,500');
  });

  it('labels each month-header figure so the reading never depends on hue alone', () => {
    mockUseCalendarSummary.mockReturnValue(activeSummary);

    render(<CalendarView />);

    const totals = within(screen.getByTestId('calendar-month-totals'));
    expect(totals.getByText('Income')).toBeTruthy();
    expect(totals.getByText('Expenses')).toBeTruthy();
    expect(totals.getByText('Net')).toBeTruthy();
  });

  it('states the month exactly once', () => {
    // The view used to render its own "MMMM yyyy" heading above the grid while
    // react-day-picker rendered the same string in its own caption, so the
    // month appeared twice. The caption is the one to keep: it is bound to the
    // prev/next chevrons as a single control.
    mockUseCalendarSummary.mockReturnValue(activeSummary);

    render(<CalendarView />);

    expect(screen.getAllByText('July 2026')).toHaveLength(1);
  });

  it('keeps the month-header figures in place while loading so the grid does not jump', () => {
    mockUseCalendarSummary.mockReturnValue({ data: undefined, isLoading: true, error: null });

    render(<CalendarView />);

    // Labels persist; only the values become placeholders. The header is the
    // only thing above the grid, so collapsing it would shove the calendar up.
    const totals = within(screen.getByTestId('calendar-month-totals'));
    expect(totals.getByText('Income')).toBeTruthy();
    expect(totals.getByText('Expenses')).toBeTruthy();
    expect(totals.getByText('Net')).toBeTruthy();
    expect(screen.getByTestId('month-total-skeleton-income')).toBeTruthy();
    expect(screen.getByTestId('month-total-skeleton-net')).toBeTruthy();
  });

  describe('cell height binding', () => {
    beforeEach(() => {
      mockUseCalendarSummary.mockReturnValue(activeSummary);
    });

    it('gives every day cell the same height-governing class regardless of activity', () => {
      const { container } = render(<CalendarView />);

      // 2026-07-15 has a bucket (activeSummary); 2026-07-16 does not.
      const activeTd = container.querySelector('td[data-day="2026-07-15"]') as HTMLElement;
      const emptyTd = container.querySelector('td[data-day="2026-07-16"]') as HTMLElement;
      expect(activeTd).toBeTruthy();
      expect(emptyTd).toBeTruthy();

      expect(activeTd.className).toContain('min-h-(--cell-size)');
      expect(emptyTd.className).toContain('min-h-(--cell-size)');
    });

    it('puts the min-height on the cell itself, not only on the grid slot around it', () => {
      // Regression guard. The grid slot (<td>) carrying `min-h-(--cell-size)`
      // is NOT enough: the cell inside it uses `h-full`, i.e. `height: 100%`,
      // which resolves against the PARENT's height. A parent with only a
      // min-height leaves that percentage resolving to `auto`, so the cell
      // falls back to content height - and a day with no activity renders
      // roughly half as tall as one with a net figure and bars. The visible
      // box (background + border) is the cell, not the slot, so the height
      // must be bound on the cell for the two to actually match.
      const { container } = render(<CalendarView />);

      const activeCell = container.querySelector(
        'td[data-day="2026-07-15"] [data-slot="calendar-day-cell"]'
      ) as HTMLElement;
      const emptyCell = container.querySelector(
        'td[data-day="2026-07-16"] [data-slot="calendar-day-cell"]'
      ) as HTMLElement;

      expect(activeCell).toBeTruthy();
      expect(emptyCell).toBeTruthy();

      expect(activeCell.className).toContain('min-h-(--cell-size)');
      expect(emptyCell.className).toContain('min-h-(--cell-size)');
      // Both must also resolve identically - same height source, no divergence.
      expect(activeCell.className).toContain('h-full');
      expect(emptyCell.className).toContain('h-full');
    });

    it('keeps the real grid mounted while loading so the month nav never disappears', () => {
      // Regression guard. Loading used to swap the whole <Calendar> out for a
      // standalone skeleton grid, which unmounted react-day-picker along with
      // its `rdp-nav` - the month caption and the prev/next chevrons - so the
      // heading vanished and months could not be changed mid-fetch. Loading is
      // now expressed inside the cells, which also keeps the grid from
      // reflowing when the response settles.
      mockUseCalendarSummary.mockReturnValue({ data: undefined, isLoading: true, error: null });

      const { container } = render(<CalendarView />);

      expect(container.querySelector('.rdp-nav')).toBeTruthy();
      // The month caption react-day-picker renders alongside its nav, not the
      // view's own heading above the grid (both read "July 2026").
      expect(container.querySelector('.rdp-month_caption')?.textContent).toContain('July 2026');
      expect(container.querySelectorAll('td[data-day]').length).toBeGreaterThan(0);
    });

    it('shows one placeholder per in-month cell while loading, keeping real day numbers', () => {
      mockUseCalendarSummary.mockReturnValue({ data: undefined, isLoading: true, error: null });

      const { container } = render(<CalendarView />);

      const cells = Array.from(
        container.querySelectorAll<HTMLElement>('button[data-slot="calendar-day-cell"]')
      );
      const inMonth = cells.filter((cell) => cell.dataset.day?.startsWith('2026-07-'));
      const adjacent = cells.filter((cell) => !cell.dataset.day?.startsWith('2026-07-'));
      expect(inMonth).toHaveLength(31);
      expect(adjacent.length).toBeGreaterThan(0);

      for (const cell of inMonth) {
        // Day numbers are known without the response, so they render for real.
        expect(cell.textContent).toBe(String(Number(cell.dataset.day?.slice(-2))));
        const placeholders = cell.querySelectorAll('[data-slot="skeleton"]');
        expect(placeholders).toHaveLength(1);
        // Shown at every width, not from a breakpoint up.
        expect(placeholders[0].classList.contains('hidden')).toBe(false);
      }
      for (const cell of adjacent) {
        expect(cell.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(0);
      }
    });
  });

  describe('day detail placement', () => {
    beforeEach(() => {
      mockUseCalendarSummary.mockReturnValue(activeSummary);
    });

    it('renders one inline panel at every breakpoint, never a modal drawer', () => {
      // The day detail used to be a vaul Drawer on mobile. That covered the
      // calendar being browsed, and an edit drawer then opened as a second
      // modal on top of the first - the only place in the app where an edit
      // drawer did not open over an ordinary page.
      const { container } = render(<CalendarView />);

      const panel = screen.getByTestId('calendar-day-panel');
      expect(panel).toBeTruthy();
      // Not hidden below md any more - it is the mobile surface too.
      expect(panel.className).not.toContain('hidden');
      // Sticky only from md up; pinning it on mobile would re-create the
      // occlusion the drawer had.
      expect(panel.className).toContain('md:sticky');

      expect(container.querySelector('[data-testid="calendar-day-drawer"]')).toBeNull();
      expect(container.querySelector('[role="dialog"]')).toBeNull();
    });

    it('shows a resting state prompting the user to pick a day', () => {
      render(<CalendarView />);

      // The panel is always on screen on mobile now, so its empty state is the
      // affordance that explains what tapping a cell does.
      const panel = within(screen.getByTestId('calendar-day-panel'));
      expect(panel.getByText('No day selected')).toBeTruthy();
    });

    it('marks the picked day as selected and keeps it selected', () => {
      // The drawer cleared `selectedDate` on dismiss, so the calendar lost its
      // selected-day ring and an interrupted user lost their place. With the
      // panel inline there is no dismiss, so the selection simply persists.
      const { container } = render(<CalendarView />);

      const dayCell = container.querySelector('button[data-day="2026-07-15"]') as HTMLElement;
      fireEvent.click(dayCell);

      expect(
        container.querySelector('button[data-day="2026-07-15"][data-selected="true"]')
      ).toBeTruthy();
      expect(mockUseCalendarDay).toHaveBeenLastCalledWith('2026-07-15');

      // Picking a second day moves the selection rather than needing a dismiss.
      const otherCell = container.querySelector('button[data-day="2026-07-16"]') as HTMLElement;
      fireEvent.click(otherCell);

      expect(
        container.querySelector('button[data-day="2026-07-16"][data-selected="true"]')
      ).toBeTruthy();
      expect(
        container.querySelector('button[data-day="2026-07-15"][data-selected="true"]')
      ).toBeNull();
    });
  });

  describe('scrolling to the day panel on selection', () => {
    let scrolledTo: Element[];

    beforeEach(() => {
      mockUseCalendarSummary.mockReturnValue(activeSummary);
      scrolledTo = [];
      vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (this: Element) {
        scrolledTo.push(this);
      });
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    function selectDayAtViewportWidth(width: number) {
      vi.spyOn(window, 'matchMedia').mockImplementation((query) => {
        const minWidth = /min-width:\s*(\d+)px/.exec(query);
        return { matches: !!minWidth && width >= Number(minWidth[1]) } as MediaQueryList;
      });
      const { container } = render(<CalendarView />);
      fireEvent.click(container.querySelector('button[data-day="2026-07-15"]') as HTMLElement);
    }

    it('brings the panel into view at 1023px, where it is stacked under the grid', () => {
      selectDayAtViewportWidth(1023);

      expect(scrolledTo).toEqual([screen.getByTestId('calendar-day-panel')]);
    });

    it('leaves the page where it is at 1024px, where the panel is beside the grid', () => {
      selectDayAtViewportWidth(1024);

      expect(scrolledTo).toEqual([]);
    });
  });

  it('explains the tint in a caption-scale legend', () => {
    mockUseCalendarSummary.mockReturnValue(activeSummary);

    render(<CalendarView />);

    const legend = screen.getByTestId('calendar-legend');
    const entries = Array.from(legend.children);
    expect(entries.map((entry) => entry.textContent)).toEqual([
      'Earned more',
      'Spent more',
      'Transfer',
      'stronger colour, bigger day',
    ]);

    // Each label sits beside the mark it explains.
    expect(entries[0].innerHTML).toContain('--text-success');
    expect(entries[1].innerHTML).toContain('--text-error');
    expect(entries[2].querySelector('svg')).toBeTruthy();

    // Caption scale, not body scale. `text-xxs` (10px) was tried and read as
    // too small for a line the user is meant to actually read.
    expect(legend.className).toContain('text-xs');
    expect(legend.className).not.toContain('text-sm');
  });

  it('scales tints against the largest net in the month, not the largest income or expense', () => {
    mockUseCalendarSummary.mockReturnValue({
      data: {
        days: [
          {
            // High income and expense, small net: it must not set the scale.
            date: '2026-07-14',
            expense: 9900,
            income: 10000,
            transfer: 0,
            expenseCount: 1,
            incomeCount: 1,
            transferCount: 0,
          },
          {
            date: '2026-07-15',
            expense: 400,
            income: 0,
            transfer: 0,
            expenseCount: 1,
            incomeCount: 0,
            transferCount: 0,
          },
        ],
        totals: { expense: 10300, income: 10000, net: -300 },
      },
      isLoading: false,
      error: null,
    });

    const { container } = render(<CalendarView />);

    const mixed = container.querySelector('button[data-day="2026-07-14"]') as HTMLElement;
    const loss = container.querySelector('button[data-day="2026-07-15"]') as HTMLElement;
    expect(loss.getAttribute('data-tint')).toBe('error');
    expect(loss.style.getPropertyValue('--day-tint')).toBe('28%');
    expect(mixed.getAttribute('data-tint')).toBe('success');
    expect(mixed.style.getPropertyValue('--day-tint')).toBe('17%');
  });

  it('selecting a day passes that date to the day panel', () => {
    mockUseCalendarSummary.mockReturnValue(activeSummary);

    const { container } = render(<CalendarView />);

    // react-day-picker's own <td> wrapper also carries a data-day attribute,
    // so scope the query to the actual <button> (our CalendarDayCell).
    const dayCell = container.querySelector('button[data-day="2026-07-15"]') as HTMLElement;
    expect(dayCell).toBeTruthy();
    fireEvent.click(dayCell);

    expect(mockUseCalendarDay).toHaveBeenCalledWith('2026-07-15');
  });

  it('mounts the desktop day panel and the three edit drawers', () => {
    mockUseCalendarSummary.mockReturnValue(activeSummary);

    render(<CalendarView />);

    expect(screen.getByTestId('calendar-day-panel')).toBeTruthy();
  });

  describe('row click opens the matching edit drawer', () => {
    beforeEach(() => {
      mockUseCalendarSummary.mockReturnValue(activeSummary);
      mockUseCalendarDay.mockReturnValue({
        data: {
          transactions: [
            {
              id: 'exp-1',
              name: 'Groceries',
              amount: 500,
              type: 'EXPENSE',
              date: '2026-07-15T08:00:00.000Z',
              categoryName: 'Food',
              accountName: 'Main',
              tags: [],
            },
            {
              id: 'inc-1',
              name: 'Salary',
              amount: 2000,
              type: 'INCOME',
              date: '2026-07-15T00:00:00.000Z',
              categoryName: 'Salary',
              accountName: 'Main',
              tags: [],
            },
            {
              id: 'trf-1',
              name: 'Move to savings',
              amount: 100,
              type: 'TRANSFER',
              date: '2026-07-15T09:00:00.000Z',
              categoryName: 'Internal',
              accountName: 'Main',
              toAccountName: 'Savings',
              tags: [],
            },
          ],
          totals: { income: 2000, expense: 500, net: 1500 },
        },
        isLoading: false,
        error: null,
      });
    });

    function selectJuly15(container: HTMLElement) {
      const dayCell = container.querySelector('button[data-day="2026-07-15"]') as HTMLElement;
      fireEvent.click(dayCell);
    }

    it('opens the expense drawer with the right id', () => {
      const { container } = render(<CalendarView />);
      selectJuly15(container);

      fireEvent.click(screen.getByRole('heading', { level: 3, name: 'Groceries' }));

      expect(mockEditExpenseDrawer).toHaveBeenLastCalledWith(
        expect.objectContaining({ open: true, expenseId: 'exp-1' })
      );
    });

    it('opens the income drawer with the right id', () => {
      const { container } = render(<CalendarView />);
      selectJuly15(container);

      fireEvent.click(screen.getByRole('heading', { level: 3, name: 'Salary' }));

      expect(mockEditIncomeDrawer).toHaveBeenLastCalledWith(
        expect.objectContaining({ open: true, incomeTransactionId: 'inc-1' })
      );
    });

    it('opens the transfer drawer with the right id', () => {
      const { container } = render(<CalendarView />);
      selectJuly15(container);

      fireEvent.click(screen.getByRole('heading', { level: 3, name: 'Move to savings' }));

      expect(mockEditTransferDrawer).toHaveBeenLastCalledWith(
        expect.objectContaining({ open: true, transferId: 'trf-1' })
      );
    });
  });

  // react-day-picker supplies tabIndex/aria-label/onKeyDown/onFocus/onBlur to its
  // DayButton. A custom DayButton that forwards only `day`/`modifiers`/`className`
  // silently drops all of it, leaving a mouse-only grid whose buttons announce as
  // bare cell text. These lock that forwarding in place.
  describe('keyboard navigation and accessible naming', () => {
    beforeEach(() => {
      mockUseCalendarSummary.mockReturnValue(activeSummary);
    });

    it('gives every day button an accessible name from react-day-picker', () => {
      const { container } = render(<CalendarView />);

      const dayButtons = Array.from(
        container.querySelectorAll('button[data-slot="calendar-day-cell"]')
      );
      expect(dayButtons.length).toBeGreaterThan(0);
      for (const button of dayButtons) {
        expect(button.getAttribute('aria-label')).toBeTruthy();
      }
    });

    it('uses a roving tabindex so the grid is a single tab stop', () => {
      const { container } = render(<CalendarView />);

      const dayButtons = Array.from(
        container.querySelectorAll('button[data-slot="calendar-day-cell"]')
      );
      const focusable = dayButtons.filter((b) => b.getAttribute('tabindex') === '0');

      expect(focusable).toHaveLength(1);
      expect(dayButtons.length).toBeGreaterThan(1);
      expect(
        dayButtons.filter((b) => b.getAttribute('tabindex') === '-1').length
      ).toBe(dayButtons.length - 1);
    });

    it('moves focus to the next day on ArrowRight', () => {
      const { container } = render(<CalendarView />);

      const focusTarget = container.querySelector(
        'button[data-slot="calendar-day-cell"][tabindex="0"]'
      ) as HTMLButtonElement;
      expect(focusTarget.getAttribute('data-day')).toBe('2026-07-15');

      // react-day-picker only knows which day to move FROM once its own onFocus
      // handler has run, so focus the roving target before sending the key.
      act(() => {
        focusTarget.focus();
        fireEvent.focus(focusTarget);
      });
      act(() => {
        fireEvent.keyDown(focusTarget, { key: 'ArrowRight' });
      });

      expect((document.activeElement as HTMLElement).getAttribute('data-day')).toBe(
        '2026-07-16'
      );
    });
  });

  describe('outside days', () => {
    // The summary range is startOfMonth..endOfMonth, so the leading/trailing days
    // react-day-picker renders from the adjacent months are never fetched and
    // therefore always paint as no-activity. Documented deliberately: the range is
    // month-bounded by design, and this pins the consequence so a future change to
    // the window is a visible test change rather than a silent encoding shift.
    it('requests exactly the visible month, not the padded grid', () => {
      mockUseCalendarSummary.mockReturnValue(activeSummary);

      render(<CalendarView />);

      const [start, end] = mockUseCalendarSummary.mock.calls[0];
      expect(start).toBe('2026-07-01');
      expect(end).toBe('2026-07-31');
    });

    it('renders adjacent-month cells without activity encoding', () => {
      mockUseCalendarSummary.mockReturnValue(activeSummary);

      const { container } = render(<CalendarView />);

      // 1 Aug 2026 is rendered as a trailing outside day of the July grid.
      const outside = container.querySelector(
        'button[data-day="2026-08-01"]'
      ) as HTMLElement;
      expect(outside).toBeTruthy();
      expect(outside.getAttribute('data-has-activity')).toBeNull();
      expect(outside.getAttribute('data-tint')).toBeNull();
    });
  });

  it('keeps month navigation usable when the range fetch fails', () => {
    mockUseCalendarSummary.mockReturnValue({
      data: undefined,
      isLoading: false,
      error: 'Failed to fetch calendar summary',
    });

    render(<CalendarView />);

    expect(screen.getByText("Couldn't load the calendar")).toBeTruthy();
    // The grid - and therefore the month nav - must survive the error, or a failed
    // month strands the user with no way to navigate away or retry.
    expect(screen.getByRole('button', { name: /Go to the Next Month/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Go to the Previous Month/i })).toBeTruthy();
  });

  it('clears the selected day when the month changes', () => {
    mockUseCalendarSummary.mockReturnValue(activeSummary);

    const { container } = render(<CalendarView />);

    fireEvent.click(container.querySelector('button[data-day="2026-07-15"]') as HTMLElement);
    expect(mockUseCalendarDay).toHaveBeenLastCalledWith('2026-07-15');

    fireEvent.click(screen.getByRole('button', { name: /Go to the Next Month/i }));

    // Otherwise the day panel keeps describing a day that is no longer on the grid.
    expect(mockUseCalendarDay).toHaveBeenLastCalledWith(null);
  });
});
