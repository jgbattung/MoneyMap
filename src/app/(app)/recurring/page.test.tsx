import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';

// Boundaries pulled in by the page header's user menu.
vi.mock('@/lib/auth-client', () => ({
  useSession: () => ({ data: null, isPending: false }),
  signOut: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/recurring',
}));

import Recurring from './page';

const mockFetch = vi.fn();
global.fetch = mockFetch;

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
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

const rules = [
  {
    ...base,
    id: 'r1',
    name: 'Rent',
    amount: '1000.00',
    frequency: 'MONTHLY',
    dayOfMonth: 15,
    nextChargeDate: '2027-03-15T00:00:00.000Z',
    lastPostedDate: '2027-02-15T00:00:00.000Z',
  },
  {
    ...base,
    id: 'r2',
    name: 'Gym',
    amount: '100.00',
    frequency: 'WEEKLY',
    dayOfWeek: 1,
    nextChargeDate: '2027-03-15T00:00:00.000Z',
    account: { id: 'acc-2', name: 'Tonik', accountType: 'SAVINGS' },
  },
  {
    ...base,
    id: 'r3',
    name: 'Domain',
    amount: '1200.00',
    frequency: 'YEARLY',
    monthOfYear: 3,
    dayOfMonth: 15,
    nextChargeDate: '2027-03-15T00:00:00.000Z',
    isPaused: true,
  },
];

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <Recurring />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mockFetch.mockReset();
  mockFetch.mockImplementation((url: string) =>
    Promise.resolve({ ok: true, json: async () => (url === '/api/recurring-expenses' ? rules : []) }),
  );
});

describe('Recurring page (AC7)', () => {
  it('shows the monthly recurring total over active rules only, in pesos with the numeric style', async () => {
    renderPage();

    // Rent 1000 + Gym 100 x 52/12 (433.33); the paused yearly Domain is excluded.
    const total = await screen.findByText('₱1,433.33');
    expect(total.classList.contains('text-numeric')).toBe(true);
  });

  it('shows a total beyond double precision exactly to the centavo', async () => {
    // Regression F20: two weekly 9999999999999.98 rules total 86666666666666.49 a month.
    const big = [
      { ...rules[1], id: 'b1', amount: '9999999999999.98' },
      { ...rules[1], id: 'b2', amount: '9999999999999.98' },
    ];
    mockFetch.mockImplementation((url: string) =>
      Promise.resolve({ ok: true, json: async () => (url === '/api/recurring-expenses' ? big : []) }),
    );
    renderPage();

    expect(await screen.findByText('₱86,666,666,666,666.49')).toBeTruthy();
  });

  it('lists each rule with its account, schedule in words, next date or Paused, and last charged date', async () => {
    renderPage();

    const rent = (await screen.findByText('Rent')).closest('button') as HTMLElement;
    expect(rent.textContent).toContain('₱1,000.00');
    expect(rent.textContent).toContain('BPI - Monthly on the 15th');
    expect(rent.textContent).toContain('Next: Mar 15, 2027');
    expect(rent.textContent).toContain('Last charged: Feb 15, 2027');

    const gym = screen.getByText('Gym').closest('button') as HTMLElement;
    expect(gym.textContent).toContain('Tonik - Weekly on Monday');
    expect(gym.textContent).toContain('Next: Mar 15, 2027');
    expect(gym.textContent).toContain('Not charged yet');

    const domain = screen.getByText('Domain').closest('button') as HTMLElement;
    expect(domain.textContent).toContain('Yearly on Mar 15');
    expect(domain.textContent).toContain('Paused');
    expect(domain.textContent).not.toContain('Next:');
  });
});
