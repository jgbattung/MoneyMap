import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BulkActionBar } from './BulkActionBar';

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

// The tag picker has its own tests; here it only needs to report a chosen tag.
vi.mock('@/components/shared/TagInput', () => ({
  TagInput: ({ onChange }: { onChange: (ids: string[]) => void }) =>
    React.createElement('input', {
      'data-testid': 'tag-input',
      onChange: (e: React.ChangeEvent<HTMLInputElement>) => onChange(e.target.value ? [e.target.value] : []),
    }),
}));

vi.mock('@/hooks/useExpenseTypesQuery', () => ({
  useExpenseTypesQuery: () => ({ budgets: [] }),
}));

vi.mock('@/hooks/useIncomeTypesQuery', () => ({
  useIncomeTypesQuery: () => ({ incomeTypes: [] }),
}));

import { toast } from 'sonner';

const mockFetch = vi.fn();
global.fetch = mockFetch;

function renderBar(props: { onClear: () => void; onSuccess: () => void }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    React.createElement(
      QueryClientProvider,
      { client: qc },
      React.createElement(BulkActionBar, {
        kind: 'expense',
        variant: 'desktop',
        selectedIds: ['e1', 'e2'],
        ...props,
      })
    )
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

// Protected Behavior 7
describe('BulkActionBar - failed action', () => {
  it('shows the server error in a toast and keeps the selection and the panel', async () => {
    mockFetch.mockResolvedValue({
      ok: false,
      json: () => Promise.resolve({ error: 'A transaction can have at most 10 tags' }),
    });
    const onClear = vi.fn();
    const onSuccess = vi.fn();
    renderBar({ onClear, onSuccess });

    fireEvent.click(screen.getByRole('button', { name: /Add tag/ }));
    fireEvent.change(await screen.findByTestId('tag-input'), { target: { value: 'tag-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply to 2' }));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('A transaction can have at most 10 tags')
    );
    expect(JSON.parse(mockFetch.mock.calls[0][1].body)).toEqual({
      kind: 'expense',
      ids: ['e1', 'e2'],
      action: { type: 'addTags', tagIds: ['tag-1'] },
    });
    expect(onSuccess).not.toHaveBeenCalled();
    expect(onClear).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    expect(screen.getByText('2 selected')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Apply to 2' })).toBeTruthy();
  });
});
