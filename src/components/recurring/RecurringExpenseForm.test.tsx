/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

// Popover renders inline.
vi.mock('@/components/ui/popover', () => ({
  Popover: ({ children }: any) => React.createElement('div', null, children),
  PopoverTrigger: ({ children }: any) => React.createElement('div', null, children),
  PopoverContent: ({ children }: any) => React.createElement('div', null, children),
}));

// Calendar works in local days like react-day-picker: it renders a button per local day of
// `defaultMonth` and the month after, asks the form's `disabled` matcher about each day, and
// passes the local-midnight Date to `onDayClick`. Each button is labelled with the local day.
vi.mock('@/components/ui/calendar', () => ({
  Calendar: ({ defaultMonth, disabled, onDayClick }: any) => {
    const days: Date[] = [];
    for (let offset = 0; offset < 2; offset++) {
      const y = defaultMonth.getFullYear();
      const m = defaultMonth.getMonth() + offset;
      const count = new Date(y, m + 1, 0).getDate();
      for (let d = 1; d <= count; d++) days.push(new Date(y, m, d));
    }
    const label = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return React.createElement(
      'div',
      { 'data-testid': 'calendar' },
      days.map((d) =>
        React.createElement(
          'button',
          { key: label(d), type: 'button', 'aria-label': label(d), disabled: disabled(d), onClick: () => onDayClick(d) },
          d.getDate(),
        ),
      ),
    );
  },
}));

// Select forwards its callback through a native select so interactions are real.
vi.mock('@/components/ui/select', () => ({
  Select: ({ children, onValueChange, defaultValue, value, disabled }: any) =>
    React.createElement(
      'select',
      {
        defaultValue,
        value,
        disabled,
        onChange: (e: React.ChangeEvent<HTMLSelectElement>) => onValueChange?.(e.target.value),
      },
      children,
    ),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: ({ children }: { children: React.ReactNode }) => React.createElement(React.Fragment, null, children),
  SelectItem: ({ children, value }: any) => React.createElement('option', { value }, children),
}));

import RecurringExpenseForm from './RecurringExpenseForm';
import type { RecurringExpense } from '@/hooks/useRecurringExpensesQuery';

// 2027-03-09 16:30 UTC = 2027-03-10 00:30 in Manila (PH today is Mar 10) = 2027-03-09 11:30 in New York.
const NOW = new Date('2027-03-09T16:30:00.000Z');

const mockFetch = vi.fn();
global.fetch = mockFetch;

function respond(body: unknown) {
  return Promise.resolve({ ok: true, json: async () => body });
}

function writes(method: 'POST' | 'PATCH') {
  return mockFetch.mock.calls
    .filter(([, init]) => init?.method === method)
    .map(([url, init]) => ({ url, body: JSON.parse(init.body) }));
}

function renderForm(rule?: RecurringExpense) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <RecurringExpenseForm rule={rule} onDone={vi.fn()} />
    </QueryClientProvider>,
  );
}

function mockApi() {
  mockFetch.mockReset();
  mockFetch.mockImplementation((url: string, init?: RequestInit) => {
    if (init?.method === 'POST' || init?.method === 'PATCH') return respond({ id: 'rule-1' });
    if (url.startsWith('/api/accounts')) return respond([{ id: 'acc-1', name: 'BPI' }]);
    if (url.startsWith('/api/cards')) return respond([]);
    if (url.startsWith('/api/expense-types')) return respond([{ id: 'etype-1', name: 'Bills', subcategories: [] }]);
    return respond([]);
  });
}

// The date trigger, by the date it shows (its accessible name also carries the field label).
const dateButton = () => screen.getByText(/^[A-Z][a-z]+ \d{1,2}, \d{4}$/, { selector: 'button' });
const selectHolding = (optionName: string) =>
  screen.getByRole('option', { name: optionName }).closest('select') as HTMLSelectElement;
const enabledDays = () =>
  (screen.getByTestId('calendar').querySelectorAll('button:not([disabled])') as NodeListOf<HTMLButtonElement>);

function rule(overrides: Partial<RecurringExpense> = {}): RecurringExpense {
  return {
    id: 'rule-1',
    name: 'Netflix',
    amount: '549.00',
    description: null,
    accountId: 'acc-1',
    expenseTypeId: 'etype-1',
    expenseSubcategoryId: null,
    frequency: 'MONTHLY',
    dayOfWeek: null,
    dayOfMonth: 15,
    monthOfYear: null,
    nextChargeDate: '2027-01-15T00:00:00.000Z',
    lastPostedDate: '2026-12-15T00:00:00.000Z',
    isPaused: false,
    account: { id: 'acc-1', name: 'BPI', accountType: 'SAVINGS' },
    expenseType: { id: 'etype-1', name: 'Bills' },
    expenseSubcategory: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

const TIMEZONES: Array<[string, number]> = [
  ['UTC', 0],
  ['Asia/Manila', -480],
  ['America/New_York', 300], // EST in March before the DST switch on Mar 14, 2027
];

describe.each(TIMEZONES)('RecurringExpenseForm next charge date in %s (AC2, AC4)', (tz, offset) => {
  const originalTz = process.env.TZ;

  beforeAll(() => {
    process.env.TZ = tz;
  });

  afterAll(() => {
    process.env.TZ = originalTz;
  });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    mockApi();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('runs in the intended timezone', () => {
    // Fails rather than silently testing the wrong zone if the fork pool setting is lost.
    expect(new Date(2027, 2, 9).getTimezoneOffset()).toBe(offset);
  });

  it('on create shows the first occurrence on or after PH today, keeps that day selectable, and submits it', async () => {
    renderForm();

    // Default schedule is monthly on PH today's day (the 10th); the UTC/NY local day is still the 9th.
    expect(dateButton().textContent).toBe('March 10, 2027');
    expect([...enabledDays()].map((b) => b.getAttribute('aria-label'))).toEqual(['2027-03-10', '2027-04-10']);

    fireEvent.change(screen.getByPlaceholderText('e.g., Netflix'), { target: { value: 'Rent' } });
    fireEvent.change(screen.getByPlaceholderText('0'), { target: { value: '15000' } });
    await screen.findByRole('option', { name: 'BPI' });
    await screen.findByRole('option', { name: 'Bills' });
    fireEvent.change(selectHolding('BPI'), { target: { value: 'acc-1' } });
    fireEvent.change(selectHolding('Bills'), { target: { value: 'etype-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create recurring expense' }));

    await waitFor(() => expect(writes('POST')).toHaveLength(1));
    expect(writes('POST')[0].body).toMatchObject({
      name: 'Rent',
      frequency: 'MONTHLY',
      dayOfMonth: 10,
      nextChargeDate: '2027-03-10',
    });
  });

  it('on edit a schedule change without a pick previews the recomputed date and omits nextChargeDate', async () => {
    renderForm(rule());
    expect(dateButton().textContent).toBe('January 15, 2027');

    fireEvent.change(selectHolding('20'), { target: { value: '20' } });
    await waitFor(() => expect(dateButton().textContent).toBe('March 20, 2027'));

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(writes('PATCH')).toHaveLength(1));
    const { url, body } = writes('PATCH')[0];
    expect(url).toBe('/api/recurring-expenses/rule-1');
    expect(body.dayOfMonth).toBe(20);
    expect(body).not.toHaveProperty('nextChargeDate');
  });

  it('on edit restoring the original schedule previews the stored date', async () => {
    renderForm(rule());

    fireEvent.change(selectHolding('20'), { target: { value: '20' } });
    await waitFor(() => expect(dateButton().textContent).toBe('March 20, 2027'));
    fireEvent.change(selectHolding('15'), { target: { value: '15' } });

    await waitFor(() => expect(dateButton().textContent).toBe('January 15, 2027'));
  });

  it('on edit a picked date is shown and sent as picked', async () => {
    renderForm(rule({ nextChargeDate: '2027-03-15T00:00:00.000Z' }));

    fireEvent.click(screen.getByRole('button', { name: '2027-04-15' }));
    expect(dateButton().textContent).toBe('April 15, 2027');

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(writes('PATCH')).toHaveLength(1));
    expect(writes('PATCH')[0].body.nextChargeDate).toBe('2027-04-15');
  });
});

describe('RecurringExpenseForm next charge date label (Regression F14)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    mockApi();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('the date trigger is found by its field label and its name also carries the shown date', () => {
    renderForm(rule());

    const trigger = screen.getByRole('button', { name: /^next charge date/i });
    expect(trigger.textContent).toBe('January 15, 2027');
    // Browsers name an element that lists itself in aria-labelledby from its own content
    // (accname 2B then 2F); dom-accessibility-api drops that self-reference, so the full name
    // is assembled here from the referenced elements, in order, as a browser does.
    const name = (trigger.getAttribute('aria-labelledby') ?? '')
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent ?? '')
      .join(' ');
    expect(name).toBe('Next charge date January 15, 2027');
  });
});
