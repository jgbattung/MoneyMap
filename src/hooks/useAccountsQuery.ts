import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

type Account = {
  id: string;
  name: string;
  accountType: "CHECKING" | "SAVINGS" | "CREDIT_CARD" | "INVESTMENT" | "CASH" | "CRYPTO" | "RETIREMENT" | "REAL_ESTATE" | "PAYROLL" | "E_WALLET" | "OTHER";
  currentBalance: string;
  initialBalance: string;
  addToNetWorth: boolean;
};

interface UseAccountsQueryOptions {
  includeCards?: boolean;
}

const QUERY_KEYS = {
  accounts: (includeCards?: boolean) => ['accounts', { includeCards }] as const,
  account: (id: string) => ['accounts', id] as const,
};

const fetchAccounts = async (includeCards: boolean = false): Promise<Account[]> => {
  const url = includeCards 
    ? '/api/accounts?includeCards=true' 
    : '/api/accounts';
  
  const response = await fetch(url);
  if (!response.ok) throw new Error('Failed to fetch accounts');
  return response.json();
};

const createAccount = async (accountData: Record<string, unknown>): Promise<Account> => {
  const response = await fetch('/api/accounts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(accountData),
  });
  if (!response.ok) throw new Error('Failed to create account');
  return response.json();
};

const updateAccount = async ({ id, ...accountData }: { id: string; [key: string]: unknown }): Promise<Account> => {
  const response = await fetch(`/api/accounts/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(accountData),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.error ?? 'Failed to update account');
  }
  return response.json();
};

const deleteAccount = async (id: string): Promise<void> => {
  const response = await fetch(`/api/accounts/${id}`, {
    method: 'DELETE',
  });

  if (!response.ok) {
    const errorData = await response.json();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const error: any = new Error(errorData.error || "Failed to delete account");
    if (errorData.transactionCount) {
      error.transactionCount = errorData.transactionCount;
    }
    throw error;
  }

  return response.json();
}

export const useAccountsQuery = (options?: UseAccountsQueryOptions) => {
  const queryClient = useQueryClient();
  const includeCards = options?.includeCards ?? false;

  const {
    data: accounts = [],
    isPending,
    error,
    refetch,
  } = useQuery({
    queryKey: QUERY_KEYS.accounts(includeCards),
    queryFn: () => fetchAccounts(includeCards),
    staleTime: 5 * 60 * 1000,
  });

  const createAccountMutation = useMutation({
    mutationFn: createAccount,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
      queryClient.invalidateQueries({ queryKey: ['cards'] });
      queryClient.invalidateQueries({ queryKey: ['netWorth'] });
      queryClient.invalidateQueries({ queryKey: ['netWorthHistory'] });
    },
  });

  const updateAccountMutation = useMutation({
    mutationFn: updateAccount,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
      queryClient.invalidateQueries({ queryKey: ['cards'] });
      queryClient.invalidateQueries({ queryKey: ['netWorth'] });
      queryClient.invalidateQueries({ queryKey: ['netWorthHistory'] });
      queryClient.invalidateQueries({ queryKey: ['recurringExpenses'] });
    },
  });

  const deleteAccountMutation = useMutation({
    mutationFn: deleteAccount,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
      queryClient.invalidateQueries({ queryKey: ['cards'] });
      queryClient.invalidateQueries({ queryKey: ['netWorth'] });
      queryClient.invalidateQueries({ queryKey: ['netWorthHistory'] });
      queryClient.invalidateQueries({ queryKey: ['recurringExpenses'] });
    }
  });

  return {
    accounts,
    isLoading: isPending,
    error: error ? (error instanceof Error ? error.message : 'An error occurred') : null,
    refetch,
    createAccount: createAccountMutation.mutateAsync,
    updateAccount: updateAccountMutation.mutateAsync,
    deleteAccount: deleteAccountMutation.mutateAsync,
    isCreating: createAccountMutation.isPending,
    isUpdating: updateAccountMutation.isPending,
    isDeleting: deleteAccountMutation.isPending,
  };
};

const fetchAccount = async (id: string): Promise<Account> => {
  const response = await fetch(`/api/accounts/${id}`);
  if (!response.ok) throw new Error('Failed to fetch account');
  return response.json();
}

export const useAccountQuery = (id: string) => {
  const { data, isPending, error } = useQuery({
    queryKey: QUERY_KEYS.account(id),
    queryFn: () => fetchAccount(id),
    enabled: !!id,
    staleTime: 5 * 60 * 1000,
  });

  return {
    data,
    isFetching: isPending,
    error: error ? error.message : null,
  };
}