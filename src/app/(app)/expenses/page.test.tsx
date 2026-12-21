/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, within } from '@testing-library/react';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

// ---------------------------------------------------------------------------
// Mocks: data hooks and the surfaces this test does not exercise
// ---------------------------------------------------------------------------
vi.mock('@/hooks/useExpenseTransactionsQuery', () => ({
  useExpenseTransactionsQuery: vi.fn(),
}));

vi.mock('@/hooks/useTransactionFilterOptions', () => ({
  useExpenseFilterOptions: () => ({ accounts: [], categories: [], tags: [] }),
}));

vi.mock('@/components/shared/UserMenu', () => ({
  UserMenu: () => React.createElement('div', { 'data-testid': 'user-menu' }),
}));

vi.mock('@/components/forms/CreateExpenseTransactionSheet', () => ({ default: () => null }));
vi.mock('@/components/forms/CreateExpenseTransactionDrawer', () => ({ default: () => null }));

// Exposes whether the edit drawer was opened, and for which row.
vi.mock('@/components/forms/EditExpenseDrawer', () => ({
  default: ({ open, expenseId }: { open: boolean; expenseId: string }) =>
    open ? React.createElement('div', { 'data-testid': 'edit-drawer' }, expenseId) : null,
}));

vi.mock('@/components/tables/expenses/ExpenseTable', () => ({ default: () => null }));
vi.mock('@/components/installments/InstallmentsTabContent', () => ({ default: () => null }));
vi.mock('@/components/transactions/filters/MobileFilterBar', () => ({ MobileFilterBar: () => null }));

import Expenses from './page';
import { useExpenseTransactionsQuery } from '@/hooks/useExpenseTransactionsQuery';

const makeExpense = (id: string, name: string, overrides: Record<string, any> = {}) => ({
  id,
  name,
  amount: '100.00',
  date: '2026-01-15',
  description: null,
  account: { id: 'acc-1', name: 'BDO Savings' },
  expenseType: { id: 'type-1', name: 'Food' },
  expenseSubcategory: null,
  isInstallment: false,
  isSystemGenerated: false,
  installmentDuration: null,
  remainingInstallments: null,
  installmentStartDate: null,
  monthlyAmount: null,
  tags: [],
  ...overrides,
});

const rows = [
  makeExpense('exp-1', 'Groceries'),
  makeExpense('exp-2', 'Netflix'),
  makeExpense('exp-3', 'Transport'),
];

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(React.createElement(QueryClientProvider, { client: qc }, React.createElement(Expenses)));
}

const card = (name: string) => screen.getByText(name).closest('.money-map-card-interactive') as HTMLElement;
const bottomBar = () => screen.queryByRole('toolbar', { name: 'Bulk actions' });

function longPress(el: HTMLElement) {
  fireEvent.pointerDown(el, { clientX: 10, clientY: 10 });
  act(() => {
    vi.advanceTimersByTime(500);
  });
  fireEvent.pointerUp(el);
  // The browser fires a click after the press is released.
  fireEvent.click(el);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.mocked(useExpenseTransactionsQuery).mockReturnValue({
    expenseTransactions: rows,
    hasMore: false,
    isLoading: false,
    isFetchingMore: false,
    error: null,
    total: rows.length,
    totalAmount: '300.00',
  } as any);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('Expenses page - mobile list', () => {
  it('marks only expenses posted by a recurring rule as Recurring', () => {
    vi.mocked(useExpenseTransactionsQuery).mockReturnValue({
      expenseTransactions: [
        makeExpense('exp-1', 'Netflix', { recurringExpenseId: 'rule-1' }),
        makeExpense('exp-2', 'Groceries'),
      ],
      hasMore: false,
      isLoading: false,
      isFetchingMore: false,
      error: null,
      total: 2,
      totalAmount: '200.00',
    } as any);
    renderPage();

    expect(within(card('Netflix')).getByText('Recurring')).toBeTruthy();
    expect(within(card('Groceries')).queryByText('Recurring')).toBeNull();
  });
});

// Protected Behavior 6 (MM-023): mobile selection mode
describe('Expenses page - mobile selection mode', () => {
  it('shows no checkbox and opens the edit drawer on tap outside selection mode', () => {
    renderPage();

    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
    expect(bottomBar()).toBeNull();

    fireEvent.click(card('Netflix'));

    expect(screen.getByTestId('edit-drawer').textContent).toBe('exp-2');
  });

  it('a long-press enters selection mode with that card selected, without opening the edit drawer', () => {
    renderPage();

    longPress(card('Groceries'));

    expect(screen.queryByTestId('edit-drawer')).toBeNull();
    expect(screen.getAllByRole('checkbox')).toHaveLength(3);
    expect(within(card('Groceries')).getByRole('checkbox').getAttribute('aria-checked')).toBe('true');
    expect(within(bottomBar() as HTMLElement).getByText('1')).toBeTruthy();
  });

  it('in selection mode a tap toggles the card instead of opening the edit drawer', () => {
    renderPage();
    longPress(card('Groceries'));

    fireEvent.click(card('Transport'));

    expect(screen.queryByTestId('edit-drawer')).toBeNull();
    expect(within(card('Transport')).getByRole('checkbox').getAttribute('aria-checked')).toBe('true');
    expect(within(bottomBar() as HTMLElement).getByText('2')).toBeTruthy();

    fireEvent.click(card('Groceries'));

    expect(within(card('Groceries')).getByRole('checkbox').getAttribute('aria-checked')).toBe('false');
    expect(within(bottomBar() as HTMLElement).getByText('1')).toBeTruthy();
  });
});
