import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Frequency } from "@/lib/recurring";
import type {
  RecurringExpenseInput,
  RecurringExpenseUpdateInput,
} from "@/lib/validations/recurring-expense";

type NamedRef = { id: string; name: string };

export type RecurringExpense = {
  id: string;
  name: string;
  amount: string;
  description: string | null;
  accountId: string;
  expenseTypeId: string;
  expenseSubcategoryId: string | null;
  frequency: Frequency;
  dayOfWeek: number | null;
  dayOfMonth: number | null;
  monthOfYear: number | null;
  nextChargeDate: string;
  lastPostedDate: string | null;
  isPaused: boolean;
  account: NamedRef & { accountType: string };
  expenseType: NamedRef;
  expenseSubcategory: NamedRef | null;
  createdAt: string;
  updatedAt: string;
};

const QUERY_KEYS = {
  recurringExpenses: ['recurringExpenses'] as const,
};

async function readError(response: Response, fallback: string): Promise<Error> {
  try {
    const data = await response.json();
    return new Error(data.error || fallback);
  } catch {
    return new Error(fallback);
  }
}

const fetchRecurringExpenses = async (): Promise<RecurringExpense[]> => {
  const response = await fetch('/api/recurring-expenses');
  if (!response.ok) throw new Error('Failed to fetch recurring expenses');
  return response.json();
};

const createRecurringExpense = async (rule: RecurringExpenseInput): Promise<RecurringExpense> => {
  const response = await fetch('/api/recurring-expenses', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(rule),
  });
  if (!response.ok) throw await readError(response, 'Failed to create recurring expense');
  return response.json();
};

const updateRecurringExpense = async ({
  id,
  ...rule
}: RecurringExpenseUpdateInput & { id: string }): Promise<RecurringExpense> => {
  const response = await fetch(`/api/recurring-expenses/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(rule),
  });
  if (!response.ok) throw await readError(response, 'Failed to update recurring expense');
  return response.json();
};

const setRecurringExpensePaused = async ({
  id,
  isPaused,
}: {
  id: string;
  isPaused: boolean;
}): Promise<RecurringExpense> => {
  const response = await fetch(`/api/recurring-expenses/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ isPaused }),
  });
  if (!response.ok) throw await readError(response, 'Failed to update recurring expense');
  return response.json();
};

const deleteRecurringExpense = async (id: string): Promise<{ message: string }> => {
  const response = await fetch(`/api/recurring-expenses/${id}`, { method: 'DELETE' });
  if (!response.ok) throw await readError(response, 'Failed to delete recurring expense');
  return response.json();
};

export const useRecurringExpensesQuery = () => {
  const queryClient = useQueryClient();

  const {
    data: recurringExpenses = [],
    isPending,
    error,
  } = useQuery({
    queryKey: QUERY_KEYS.recurringExpenses,
    queryFn: fetchRecurringExpenses,
    staleTime: 5 * 60 * 1000,
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.recurringExpenses });
  };

  const createMutation = useMutation({ mutationFn: createRecurringExpense, onSuccess: invalidate });
  const updateMutation = useMutation({ mutationFn: updateRecurringExpense, onSuccess: invalidate });
  const pauseMutation = useMutation({ mutationFn: setRecurringExpensePaused, onSuccess: invalidate });
  const deleteMutation = useMutation({ mutationFn: deleteRecurringExpense, onSuccess: invalidate });

  return {
    recurringExpenses,
    isLoading: isPending,
    error: error ? (error instanceof Error ? error.message : 'An error occurred') : null,
    // The id is generated once here, outside the mutation, so a repeated attempt resends the same
    // id and the server's idempotent create returns the first rule instead of making a second.
    createRecurringExpense: (rule: Omit<RecurringExpenseInput, 'id'>) =>
      createMutation.mutateAsync({ ...rule, id: crypto.randomUUID() }),
    updateRecurringExpense: updateMutation.mutateAsync,
    setRecurringExpensePaused: pauseMutation.mutateAsync,
    deleteRecurringExpense: deleteMutation.mutateAsync,
    isCreating: createMutation.isPending,
    isUpdating: updateMutation.isPending || pauseMutation.isPending,
    isDeleting: deleteMutation.isPending,
  };
};
