import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { useRecurringExpensesQuery } from './useRecurringExpensesQuery';

const mockFetch = vi.fn();
global.fetch = mockFetch;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const ruleInput = {
  name: 'Netflix',
  amount: '549.00',
  accountId: 'acc-1',
  expenseTypeId: 'etype-1',
  expenseSubcategoryId: null,
  description: null,
  frequency: 'MONTHLY' as const,
  dayOfWeek: null,
  dayOfMonth: 15,
  monthOfYear: null,
  nextChargeDate: '2027-03-15',
};

beforeEach(() => {
  mockFetch.mockReset();
});

describe('createRecurringExpense - client id (P11)', () => {
  it('a create retried after a failed response sends the same client id on both attempts', async () => {
    // Same retry policy as the app (src/app/providers.tsx), without the delay.
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: 1, retryDelay: 0 } },
    });
    const wrapper = ({ children }: { children: React.ReactNode }) =>
      React.createElement(QueryClientProvider, { client: queryClient }, children);

    let postAttempts = 0;
    mockFetch.mockImplementation((_url: string, init?: RequestInit) => {
      if (init?.method !== 'POST') {
        return Promise.resolve({ ok: true, json: async () => [] });
      }
      postAttempts += 1;
      // First attempt: the rule is committed but the response is lost; the retry gets the rule.
      if (postAttempts === 1) return Promise.reject(new TypeError('Failed to fetch'));
      return Promise.resolve({ ok: true, json: async () => ({ id: 'rule-1', ...ruleInput }) });
    });

    const { result } = renderHook(() => useRecurringExpensesQuery(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => {
      await result.current.createRecurringExpense(ruleInput);
    });

    const postBodies = mockFetch.mock.calls
      .filter(([, init]) => init?.method === 'POST')
      .map(([, init]) => JSON.parse(init.body));
    expect(postBodies).toHaveLength(2);
    expect(postBodies[0].id).toMatch(UUID_RE);
    expect(postBodies[1].id).toBe(postBodies[0].id);
  });
});
