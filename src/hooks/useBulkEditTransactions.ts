import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { BulkEditInput } from "@/lib/validations/bulk-edit";
import {
  invalidateAfterTagWrite,
  invalidateAfterTransactionWrite,
} from "./transactionInvalidations";

const LIST_KEYS = {
  expense: ["expenseTransactions"],
  income: ["incomeTransactions"],
  transfer: ["transfers"],
} as const;

async function patchBulk(input: BulkEditInput): Promise<{ updated: number }> {
  const response = await fetch("/api/transactions/bulk", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.error || "Failed to update transactions");
  }
  return response.json();
}

// No optimistic patching: category and date changes move rows across filters
// and budget months, so the post-write refetch is the honest result.
export function useBulkEditTransactions() {
  const queryClient = useQueryClient();

  const mutation = useMutation({
    mutationFn: patchBulk,
    onSuccess: (_data, variables) => {
      invalidateAfterTransactionWrite(
        queryClient,
        LIST_KEYS[variables.kind],
        variables.kind === "transfer" ? [["expenseTransactions"]] : []
      );
      if (variables.action.type === "addTags" || variables.action.type === "removeTags") {
        invalidateAfterTagWrite(queryClient);
      }
    },
  });

  return { bulkEdit: mutation.mutateAsync, isPending: mutation.isPending };
}
