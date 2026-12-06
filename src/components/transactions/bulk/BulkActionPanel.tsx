"use client";

import { useState } from "react";
import { format } from "date-fns";
import { TagInput } from "@/components/shared/TagInput";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { useExpenseTypesQuery } from "@/hooks/useExpenseTypesQuery";
import { useIncomeTypesQuery } from "@/hooks/useIncomeTypesQuery";
import { formatDateForAPI } from "@/lib/utils";
import type { BulkEditInput, BulkEditKind } from "@/lib/validations/bulk-edit";

export type BulkActionKey = BulkEditInput["action"]["type"];

const NONE = "__none__";

const TITLES: Record<BulkActionKey, string> = {
  addTags: "Add tags",
  removeTags: "Remove tags",
  setCategory: "Change category",
  setDate: "Change date",
};

interface BulkActionPanelProps {
  kind: BulkEditKind;
  actionKey: BulkActionKey;
  count: number;
  isPending: boolean;
  onCancel: () => void;
  onApply: (action: BulkEditInput["action"]) => void;
}

export function bulkActionTitle(key: BulkActionKey) {
  return TITLES[key];
}

export function BulkActionPanel({
  kind,
  actionKey,
  count,
  isPending,
  onCancel,
  onApply,
}: BulkActionPanelProps) {
  const [tagIds, setTagIds] = useState<string[]>([]);
  const [categoryId, setCategoryId] = useState("");
  const [subcategoryId, setSubcategoryId] = useState(NONE);
  const [date, setDate] = useState<Date | undefined>();
  const { budgets } = useExpenseTypesQuery();
  const { incomeTypes } = useIncomeTypesQuery();

  const types = kind === "expense" ? budgets : incomeTypes;
  const subcategories =
    kind === "expense"
      ? (budgets.find((b) => b.id === categoryId)?.subcategories ?? [])
      : [];

  let value: BulkEditInput["action"] | null = null;
  if (actionKey === "addTags" || actionKey === "removeTags") {
    value = tagIds.length > 0 ? { type: actionKey, tagIds } : null;
  } else if (actionKey === "setCategory") {
    value = categoryId
      ? {
          type: "setCategory",
          categoryId,
          subcategoryId: subcategoryId === NONE ? null : subcategoryId,
        }
      : null;
  } else if (date) {
    value = { type: "setDate", date: formatDateForAPI(date) };
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="text-sm font-medium">{TITLES[actionKey]}</div>

      {(actionKey === "addTags" || actionKey === "removeTags") && (
        <TagInput selectedTagIds={tagIds} onChange={setTagIds} disabled={isPending} />
      )}

      {actionKey === "setCategory" && (
        <div className="flex flex-col gap-3">
          <Select
            value={categoryId}
            onValueChange={(v) => {
              setCategoryId(v);
              setSubcategoryId(NONE);
            }}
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
            <Select value={subcategoryId} onValueChange={setSubcategoryId}>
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
      )}

      {actionKey === "setDate" && (
        <div className="flex flex-col items-center gap-2">
          <Calendar
            mode="single"
            selected={date}
            onSelect={setDate}
            disabled={(d) => d > new Date()}
          />
          {date && (
            <span className="text-sm text-muted-foreground">{format(date, "MMM d, yyyy")}</span>
          )}
        </div>
      )}

      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel} disabled={isPending}>
          Cancel
        </Button>
        <Button
          type="button"
          onClick={() => value && onApply(value)}
          disabled={!value || isPending}
        >
          {isPending && <Spinner />}
          Apply to {count}
        </Button>
      </div>
    </div>
  );
}
