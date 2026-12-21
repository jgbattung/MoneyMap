/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';

// This file renders the real Calendar (react-day-picker), unlike RecurringExpenseForm.test.tsx,
// so the picker's actual navigable range is what is tested.

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

// Popover renders inline so the Calendar is mounted without opening it.
vi.mock('@/components/ui/popover', () => ({
  Popover: ({ children }: any) => React.createElement('div', null, children),
  PopoverTrigger: ({ children }: any) => React.createElement('div', null, children),
  PopoverContent: ({ children }: any) => React.createElement('div', null, children),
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

// Dec 20, 2026 at noon in the Philippines: the default monthly-on-the-20th rule's next
// occurrence after today is Jan 20, 2027, in the next calendar year.
const NOW = new Date('2026-12-20T04:00:00.000Z');

const mockFetch = vi.fn();
global.fetch = mockFetch;

function respond(body: unknown) {
  return Promise.resolve({ ok: true, json: async () => body });
}

const selectHolding = (optionName: string) =>
  screen.getByRole('option', { name: optionName }).closest('select') as HTMLSelectElement;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  mockFetch.mockReset();
  mockFetch.mockImplementation((url: string, init?: RequestInit) => {
    if (init?.method === 'POST') return respond({ id: 'rule-1' });
    if (url.startsWith('/api/accounts')) return respond([{ id: 'acc-1', name: 'BPI' }]);
    if (url.startsWith('/api/cards')) return respond([]);
    if (url.startsWith('/api/expense-types')) return respond([{ id: 'etype-1', name: 'Bills', subcategories: [] }]);
    return respond([]);
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('RecurringExpenseForm date picker range (Regression F11)', () => {
  it('navigates to the next year, picks a valid occurrence there, and submits that day', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const { container } = render(
      <QueryClientProvider client={queryClient}>
        <RecurringExpenseForm onDone={vi.fn()} />
      </QueryClientProvider>,
    );

    const next = screen.getByRole('button', { name: 'Go to the Next Month' });
    expect(next.getAttribute('aria-disabled')).toBeNull(); // DayPicker marks an unreachable month this way
    fireEvent.click(next);

    const jan20 = container.querySelector('td[data-day="2027-01-20"] button') as HTMLButtonElement | null;
    expect(jan20).not.toBeNull();
    expect(jan20!.disabled).toBe(false);
    fireEvent.click(jan20!);

    expect(screen.getByText('January 20, 2027', { selector: 'button' })).toBeTruthy(); // the trigger shows the pick

    fireEvent.change(screen.getByPlaceholderText('e.g., Netflix'), { target: { value: 'Rent' } });
    fireEvent.change(screen.getByPlaceholderText('0'), { target: { value: '15000' } });
    await screen.findByRole('option', { name: 'BPI' });
    await screen.findByRole('option', { name: 'Bills' });
    fireEvent.change(selectHolding('BPI'), { target: { value: 'acc-1' } });
    fireEvent.change(selectHolding('Bills'), { target: { value: 'etype-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create recurring expense' }));

    await waitFor(() =>
      expect(mockFetch.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1),
    );
    const [, init] = mockFetch.mock.calls.find(([, i]) => i?.method === 'POST')!;
    expect(JSON.parse(init.body)).toMatchObject({ dayOfMonth: 20, nextChargeDate: '2027-01-20' });
  });
});
