import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';

// ---------------------------------------------------------------------------
// Mocks — every child section replaced with a simple marker div so this test
// stays focused on page-level composition (which sections render, in what
// order), not each section's own internals (already covered elsewhere).
// ---------------------------------------------------------------------------

vi.mock('@/components/shared/UserMenu', () => ({
  UserMenu: () => React.createElement('div', { 'data-testid': 'user-menu' }),
}));

vi.mock('@/components/dashboard/MobileHeroSummary', () => ({
  MobileHeroSummary: () => React.createElement('div', { 'data-testid': 'mobile-hero-summary' }),
}));

vi.mock('@/components/dashboard/NetWorthSection', () => ({
  default: () => React.createElement('div', { 'data-testid': 'net-worth-section' }),
}));

vi.mock('@/components/shared/BudgetStatus', () => ({
  BudgetStatus: () => React.createElement('div', { 'data-testid': 'budget-status' }),
}));

vi.mock('@/components/dashboard/RecentTransactions', () => ({
  default: () => React.createElement('div', { 'data-testid': 'recent-transactions' }),
}));

vi.mock('@/components/dashboard/AccountsSummary', () => ({
  AccountsSummary: () => React.createElement('div', { 'data-testid': 'accounts-summary' }),
}));

vi.mock('@/components/calendar/DashboardActivityStrip', () => ({
  DashboardActivityStrip: () => React.createElement('div', { 'data-testid': 'dashboard-activity-strip' }),
}));

// ---------------------------------------------------------------------------
// Import after mocks
// ---------------------------------------------------------------------------
import Dashboard from './page';

const mockFetch = vi.fn();
global.fetch = mockFetch;

function stubRules(rules: unknown[]) {
  mockFetch.mockImplementation((url: string) =>
    Promise.resolve({ ok: true, json: async () => (url === '/api/recurring-expenses' ? rules : []) }),
  );
}

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <Dashboard />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mockFetch.mockReset();
  stubRules([]);
});

describe('Dashboard page', () => {
  it('renders the "Dashboard" heading', () => {
    renderPage();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Dashboard');
  });

  it('renders every existing section', () => {
    renderPage();

    expect(screen.getByTestId('mobile-hero-summary')).toBeTruthy();
    expect(screen.getByTestId('net-worth-section')).toBeTruthy();
    expect(screen.getByTestId('budget-status')).toBeTruthy();
    expect(screen.getByTestId('recent-transactions')).toBeTruthy();
    expect(screen.getByTestId('accounts-summary')).toBeTruthy();
  });

  it('renders the activity strip', () => {
    renderPage();
    expect(screen.getByTestId('dashboard-activity-strip')).toBeTruthy();
  });

  it('mounts the activity strip inside a money-map-card, after NetWorthSection and before the budgets/recent-transactions grid', () => {
    const { container } = renderPage();

    const stripCard = screen.getByTestId('dashboard-activity-strip').closest('.money-map-card');
    expect(stripCard).toBeTruthy();

    const children = Array.from(container.firstElementChild!.children);
    const netWorthIndex = children.findIndex((el) => el.querySelector('[data-testid="net-worth-section"]') || el.getAttribute('data-testid') === 'net-worth-section');
    const stripIndex = children.findIndex((el) => el.contains(screen.getByTestId('dashboard-activity-strip')));
    const gridIndex = children.findIndex((el) => el.querySelector('[data-testid="budget-status"]'));

    expect(netWorthIndex).toBeGreaterThanOrEqual(0);
    expect(stripIndex).toBeGreaterThan(netWorthIndex);
    expect(gridIndex).toBeGreaterThan(stripIndex);
  });
});

describe('Dashboard upcoming charges (AC15)', () => {
  const base = {
    description: null,
    accountId: 'acc-1',
    expenseTypeId: 'etype-1',
    expenseSubcategoryId: null,
    dayOfWeek: null,
    dayOfMonth: null,
    monthOfYear: null,
    lastPostedDate: null,
    isPaused: false,
    account: { id: 'acc-1', name: 'BPI', accountType: 'SAVINGS' },
    expenseType: { id: 'etype-1', name: 'Bills' },
    expenseSubcategory: null,
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: '2027-01-01T00:00:00.000Z',
  };

  // Day 31 clamps to Feb 28.
  const rent = {
    ...base,
    id: 'rent',
    name: 'Rent',
    amount: '15000.00',
    frequency: 'MONTHLY',
    dayOfMonth: 31,
    nextChargeDate: '2027-02-28T00:00:00.000Z',
  };
  // Wednesdays; Feb 17 and Feb 24 are overdue and not posted yet.
  const gym = {
    ...base,
    id: 'gym',
    name: 'Gym',
    amount: '549.50',
    frequency: 'WEEKLY',
    dayOfWeek: 3,
    nextChargeDate: '2027-02-17T00:00:00.000Z',
    account: { id: 'acc-2', name: 'Tonik', accountType: 'SAVINGS' },
  };

  // Still Feb 24 in UTC but already Feb 25 in the Philippines: the window ends Mar 3.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2027-02-24T16:30:00.000Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  async function findCard() {
    const heading = await screen.findByRole('heading', { name: 'Upcoming charges' });
    return heading.closest('.money-map-card') as HTMLElement;
  }

  /** Waits for exactly these rows, in this order; each row must contain all its texts. */
  async function expectRows(card: HTMLElement, expected: string[][]) {
    await waitFor(() => {
      const rows = within(card).queryAllByRole('listitem').map((row) => row.textContent ?? '');
      expect(rows).toEqual(
        expected.map((texts) =>
          expect.stringMatching(
            new RegExp(texts.map((t) => `(?=.*${t.replace(/[.$]/g, '\\$&')})`).join('')),
          ),
        ),
      );
    });
  }

  function expectRecurringLink(card: HTMLElement) {
    expect(within(card).getByRole('link').getAttribute('href')).toBe('/recurring');
  }

  it('lists every unposted charge due through the sixth day after today (PH), oldest first, and links to Recurring', async () => {
    const dayAfterWindow = {
      ...base,
      id: 'internet',
      name: 'Internet',
      amount: '1699.00',
      frequency: 'MONTHLY',
      dayOfMonth: 4,
      nextChargeDate: '2027-03-04T00:00:00.000Z',
    };
    stubRules([rent, dayAfterWindow, gym]);
    renderPage();

    const card = await findCard();
    await expectRows(card, [
      ['Gym', 'Tonik', '₱549.50', 'Feb 17, 2027'],
      ['Gym', 'Tonik', '₱549.50', 'Feb 24, 2027'],
      ['Rent', 'BPI', '₱15,000.00', 'Feb 28, 2027'],
      ['Gym', 'Tonik', '₱549.50', 'Mar 3, 2027'],
    ]);
    expect(within(card).queryByText('Monthly recurring total')).toBeNull();
    expectRecurringLink(card);
  });

  it('does not list a charge that was already posted today', async () => {
    const postedToday = {
      ...base,
      id: 'phone',
      name: 'Phone',
      amount: '999.00',
      frequency: 'MONTHLY',
      dayOfMonth: 25,
      lastPostedDate: '2027-02-25T00:00:00.000Z',
      nextChargeDate: '2027-03-25T00:00:00.000Z',
    };
    stubRules([postedToday, rent]);
    renderPage();

    await expectRows(await findCard(), [['Rent', 'BPI', '₱15,000.00', 'Feb 28, 2027']]);
  });

  it('does not list a paused rule whose next charge date is in the window', async () => {
    stubRules([{ ...gym, isPaused: true }, rent]);
    renderPage();

    await expectRows(await findCard(), [['Rent', 'BPI', '₱15,000.00', 'Feb 28, 2027']]);
  });

  it('shows the monthly recurring total over active rules when nothing is due in the window', async () => {
    const insurance = {
      ...base,
      id: 'insurance',
      name: 'Insurance',
      amount: '1200.00',
      frequency: 'YEARLY',
      monthOfYear: 6,
      dayOfMonth: 1,
      nextChargeDate: '2027-06-01T00:00:00.000Z',
    };
    const water = {
      ...base,
      id: 'water',
      name: 'Water',
      amount: '1000.00',
      frequency: 'MONTHLY',
      dayOfMonth: 15,
      nextChargeDate: '2027-03-15T00:00:00.000Z',
    };
    stubRules([insurance, water, { ...gym, isPaused: true }]);
    renderPage();

    // Water 1000 + Insurance 1200 / 12; the paused Gym is excluded.
    const card = await findCard();
    expect(await within(card).findByText('₱1,100.00')).toBeTruthy();
    expect(within(card).getByText('Monthly recurring total')).toBeTruthy();
    expect(within(card).queryAllByRole('listitem')).toHaveLength(0);
    expectRecurringLink(card);
  });

  it('says the charges failed to load instead of showing a zero total', async () => {
    mockFetch.mockImplementation(() =>
      Promise.resolve({ ok: false, status: 500, json: async () => ({ error: 'Internal server error' }) }),
    );
    renderPage();

    const card = await findCard();
    expect(await within(card).findByText('Failed to load upcoming charges')).toBeTruthy();
    expect(card.textContent).not.toContain('₱');
  });
});
