"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import {
  useExpenseTransactionsQuery,
  type ExpenseTransaction,
} from "@/hooks/useExpenseTransactionsQuery";
import {
  useIncomeTransactionsQuery,
  type IncomeTransaction,
} from "@/hooks/useIncomeTransactionsQuery";
import { useExpenseTypesQuery } from "@/hooks/useExpenseTypesQuery";
import { useIncomeTypesQuery } from "@/hooks/useIncomeTypesQuery";

const NONE = "__none__";

type CategoryRow = ExpenseTransaction | IncomeTransaction;

interface ChangeCategoryDialogProps {
  kind: "expense" | "income";
  variant: "desktop" | "mobile";
  row: CategoryRow | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const tagIdsOf = (row: CategoryRow) => (row.tags ?? []).map((t) => t.id);

function ChangeCategoryForm({
  kind,
  row,
  onClose,
  Footer,
}: {
  kind: "expense" | "income";
  row: CategoryRow;
  onClose: () => void;
  Footer: React.ElementType;
}) {
  const { budgets } = useExpenseTypesQuery();
  const { incomeTypes } = useIncomeTypesQuery();
  const { updateExpenseTransaction, isUpdating: isUpdatingExpense } =
    useExpenseTransactionsQuery();
  const { updateIncomeTransaction, isUpdating: isUpdatingIncome } =
    useIncomeTransactionsQuery();

  const initialCategoryId =
    kind === "expense"
      ? (row as ExpenseTransaction).expenseTypeId
      : (row as IncomeTransaction).incomeTypeId;
  const initialSubcategoryId =
    kind === "expense" ? ((row as ExpenseTransaction).expenseSubcategoryId ?? NONE) : NONE;

  const [categoryId, setCategoryId] = useState(initialCategoryId);
  const [subcategoryId, setSubcategoryId] = useState(initialSubcategoryId);

  const types = kind === "expense" ? budgets : incomeTypes;
  const subcategories =
    kind === "expense" ? (budgets.find((b) => b.id === categoryId)?.subcategories ?? []) : [];

  const isPending = kind === "expense" ? isUpdatingExpense : isUpdatingIncome;
  const unchanged =
    categoryId === initialCategoryId &&
    (kind === "income" || subcategoryId === initialSubcategoryId);

  const handleSave = async () => {
    try {
      if (kind === "expense") {
        const r = row as ExpenseTransaction;
        await updateExpenseTransaction({
          id: r.id,
          name: r.name,
          amount: r.amount,
          accountId: r.accountId,
          expenseTypeId: categoryId,
          expenseSubcategoryId: subcategoryId === NONE ? null : subcategoryId,
          date: r.date,
          description: r.description,
          isInstallment: r.isInstallment,
          installmentDuration: r.installmentDuration,
          installmentStartDate: r.installmentStartDate,
          tagIds: tagIdsOf(r),
        } as Parameters<typeof updateExpenseTransaction>[0]);
        toast.success("Expense updated successfully", { duration: 5000 });
      } else {
        const r = row as IncomeTransaction;
        await updateIncomeTransaction({
          id: r.id,
          name: r.name,
          amount: r.amount,
          accountId: r.accountId,
          incomeTypeId: categoryId,
          date: r.date,
          description: r.description,
          tagIds: tagIdsOf(r),
        } as Parameters<typeof updateIncomeTransaction>[0]);
        toast.success("Income updated successfully", { duration: 5000 });
      }
      onClose();
    } catch (error) {
      toast.error(`Failed to update ${kind}`, {
        description:
          error instanceof Error
            ? error.message
            : "Please check your information and try again.",
        duration: 6000,
      });
    }
  };

  return (
    <>
      <div className="flex flex-col gap-3 px-4 md:px-0">
        <Select
          value={categoryId}
          onValueChange={(v) => {
            setCategoryId(v);
            setSubcategoryId(NONE);
          }}
          disabled={isPending}
        >
          <SelectTrigger className="w-full" aria-label="Category">
            <SelectValue placeholder={kind === "expense" ? "Expense type" : "Income type"} />
          </SelectTrigger>
          <SelectContent>
            {types.map((t) => (
              <SelectItem key={t.id} value={t.id}>
                {t.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {kind === "expense" && subcategories.length > 0 && (
          <Select value={subcategoryId} onValueChange={setSubcategoryId} disabled={isPending}>
            <SelectTrigger className="w-full" aria-label="Subcategory">
              <SelectValue placeholder="Subcategory" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>None</SelectItem>
              {subcategories.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>
      <Footer>
        <Button type="button" onClick={handleSave} disabled={isPending || unchanged || !categoryId}>
          {isPending && <Spinner />}
          Save
        </Button>
        <Button type="button" variant="outline" onClick={onClose} disabled={isPending}>
          Cancel
        </Button>
      </Footer>
    </>
  );
}

export function ChangeCategoryDialog({
  kind,
  variant,
  row,
  open,
  onOpenChange,
}: ChangeCategoryDialogProps) {
  const close = () => onOpenChange(false);
  const description = row ? `Choose a new category for ${row.name}.` : "";

  if (variant === "mobile") {
    return (
      <Drawer open={open} onOpenChange={onOpenChange}>
        <DrawerContent>
          <DrawerHeader>
            <DrawerTitle>Change category</DrawerTitle>
            <DrawerDescription>{description}</DrawerDescription>
          </DrawerHeader>
          {row && <ChangeCategoryForm key={row.id} kind={kind} row={row} onClose={close} Footer={DrawerFooter} />}
        </DrawerContent>
      </Drawer>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Change category</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {row && <ChangeCategoryForm key={row.id} kind={kind} row={row} onClose={close} Footer={DialogFooter} />}
      </DialogContent>
    </Dialog>
  );
}
