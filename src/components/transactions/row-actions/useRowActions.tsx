"use client";

import { useCallback, useMemo, useState } from "react";
import DeleteDialog from "@/components/shared/DeleteDialog";
import CreateExpenseTransactionDrawer from "@/components/forms/CreateExpenseTransactionDrawer";
import CreateExpenseTransactionSheet from "@/components/forms/CreateExpenseTransactionSheet";
import CreateIncomeTransactionDrawer from "@/components/forms/CreateIncomeTransactionDrawer";
import CreateIncomeTransactionSheet from "@/components/forms/CreateIncomeTransactionSheet";
import CreateTransferDrawer from "@/components/forms/CreateTransferDrawer";
import CreateTransferSheet from "@/components/forms/CreateTransferSheet";
import { useExpenseTransactionsQuery, type ExpenseTransaction } from "@/hooks/useExpenseTransactionsQuery";
import { useIncomeTransactionsQuery, type IncomeTransaction } from "@/hooks/useIncomeTransactionsQuery";
import { useTransfersQuery, type TransferTransaction } from "@/hooks/useTransferTransactionsQuery";
import { ChangeCategoryDialog } from "./ChangeCategoryDialog";
import { expensePrefill, incomePrefill, transferPrefill } from "./duplicatePrefill";

type Kind = "expense" | "income" | "transfer";
type Variant = "desktop" | "mobile";
type RowOf<K extends Kind> = K extends "expense"
  ? ExpenseTransaction
  : K extends "income"
    ? IncomeTransaction
    : TransferTransaction;

interface Target<R> {
  row: R | null;
  open: boolean;
}

const FORM_CLASS: Record<Variant, string> = {
  desktop: "hidden md:block",
  mobile: "block md:hidden",
};

const DELETE_TITLE: Record<Kind, string> = {
  expense: "Delete Expense Transaction",
  income: "Delete Income Transaction",
  transfer: "Delete Transfer Transaction",
};

interface DialogsProps<R> {
  variant: Variant;
  duplicate: Target<R> & { nonce: number };
  onDuplicateOpenChange: (open: boolean) => void;
  category: Target<R>;
  onCategoryOpenChange: (open: boolean) => void;
  remove: Target<R>;
  onRemoveOpenChange: (open: boolean) => void;
}

function ExpenseDialogs(props: DialogsProps<ExpenseTransaction>) {
  const { variant, duplicate, category, remove } = props;
  const { deleteExpenseTransaction } = useExpenseTransactionsQuery();
  const Form = variant === "desktop" ? CreateExpenseTransactionSheet : CreateExpenseTransactionDrawer;
  return (
    <>
      {duplicate.row && (
        <Form
          key={duplicate.nonce}
          open={duplicate.open}
          onOpenChange={props.onDuplicateOpenChange}
          className={FORM_CLASS[variant]}
          prefill={expensePrefill(duplicate.row)}
        />
      )}
      <ChangeCategoryDialog
        kind="expense"
        variant={variant}
        row={category.row}
        open={category.open}
        onOpenChange={props.onCategoryOpenChange}
      />
      <DeleteDialog
        open={remove.open}
        onOpenChange={props.onRemoveOpenChange}
        onConfirm={() => {
          if (!remove.row) return;
          props.onRemoveOpenChange(false);
          deleteExpenseTransaction(remove.row.id);
        }}
        title={DELETE_TITLE.expense}
        itemName={remove.row?.name}
      />
    </>
  );
}

function IncomeDialogs(props: DialogsProps<IncomeTransaction>) {
  const { variant, duplicate, category, remove } = props;
  const { deleteIncomeTransaction } = useIncomeTransactionsQuery();
  const Form = variant === "desktop" ? CreateIncomeTransactionSheet : CreateIncomeTransactionDrawer;
  return (
    <>
      {duplicate.row && (
        <Form
          key={duplicate.nonce}
          open={duplicate.open}
          onOpenChange={props.onDuplicateOpenChange}
          className={FORM_CLASS[variant]}
          prefill={incomePrefill(duplicate.row)}
        />
      )}
      <ChangeCategoryDialog
        kind="income"
        variant={variant}
        row={category.row}
        open={category.open}
        onOpenChange={props.onCategoryOpenChange}
      />
      <DeleteDialog
        open={remove.open}
        onOpenChange={props.onRemoveOpenChange}
        onConfirm={() => {
          if (!remove.row) return;
          props.onRemoveOpenChange(false);
          deleteIncomeTransaction(remove.row.id);
        }}
        title={DELETE_TITLE.income}
        itemName={remove.row?.name}
      />
    </>
  );
}

function TransferDialogs(props: DialogsProps<TransferTransaction>) {
  const { variant, duplicate, remove } = props;
  const { deleteTransfer } = useTransfersQuery();
  const Form = variant === "desktop" ? CreateTransferSheet : CreateTransferDrawer;
  return (
    <>
      {duplicate.row && (
        <Form
          key={duplicate.nonce}
          open={duplicate.open}
          onOpenChange={props.onDuplicateOpenChange}
          className={FORM_CLASS[variant]}
          prefill={transferPrefill(duplicate.row)}
        />
      )}
      <DeleteDialog
        open={remove.open}
        onOpenChange={props.onRemoveOpenChange}
        onConfirm={() => {
          if (!remove.row) return;
          props.onRemoveOpenChange(false);
          deleteTransfer(remove.row.id);
        }}
        title={DELETE_TITLE.transfer}
        itemName={remove.row?.name}
      />
    </>
  );
}

export function useRowActions<K extends Kind>({ kind, variant }: { kind: K; variant: Variant }) {
  type Row = RowOf<K>;
  const [duplicateTarget, setDuplicateTarget] = useState<Target<Row> & { nonce: number }>({
    row: null,
    open: false,
    nonce: 0,
  });
  const [category, setCategory] = useState<Target<Row>>({ row: null, open: false });
  const [remove, setRemove] = useState<Target<Row>>({ row: null, open: false });

  const duplicate = useCallback(
    (row: Row) => setDuplicateTarget((t) => ({ row, open: true, nonce: t.nonce + 1 })),
    [],
  );
  const changeCategory = useCallback((row: Row) => setCategory({ row, open: true }), []);
  const requestDelete = useCallback((row: Row) => setRemove({ row, open: true }), []);

  const dialogProps = {
    variant,
    duplicate: duplicateTarget,
    onDuplicateOpenChange: (open: boolean) => setDuplicateTarget((t) => ({ ...t, open })),
    category,
    onCategoryOpenChange: (open: boolean) => setCategory((t) => ({ ...t, open })),
    remove,
    onRemoveOpenChange: (open: boolean) => setRemove((t) => ({ ...t, open })),
  };

  const dialogs =
    kind === "expense" ? (
      <ExpenseDialogs {...(dialogProps as unknown as DialogsProps<ExpenseTransaction>)} />
    ) : kind === "income" ? (
      <IncomeDialogs {...(dialogProps as unknown as DialogsProps<IncomeTransaction>)} />
    ) : (
      <TransferDialogs {...(dialogProps as unknown as DialogsProps<TransferTransaction>)} />
    );

  return useMemo(
    () => ({ duplicate, changeCategory, requestDelete, dialogs }),
    // dialogs is rebuilt from the state below on every change
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [duplicate, changeCategory, requestDelete, duplicateTarget, category, remove, kind, variant],
  );
}
