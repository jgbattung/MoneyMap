"use client";

import { useState } from "react";
import { CalendarDays, Layers, Tag, TagsIcon, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useBulkEditTransactions } from "@/hooks/useBulkEditTransactions";
import type { BulkEditInput, BulkEditKind } from "@/lib/validations/bulk-edit";
import { BulkActionPanel, bulkActionTitle, type BulkActionKey } from "./BulkActionPanel";

interface BulkActionBarProps {
  kind: BulkEditKind;
  selectedIds: string[];
  onClear: () => void;
  onSuccess: () => void;
  disabled?: boolean;
  variant: "desktop" | "mobile";
}

const ACTIONS: { key: BulkActionKey; label: string; icon: typeof Tag }[] = [
  { key: "addTags", label: "Add tag", icon: Tag },
  { key: "removeTags", label: "Remove tag", icon: TagsIcon },
  { key: "setCategory", label: "Category", icon: Layers },
  { key: "setDate", label: "Date", icon: CalendarDays },
];

const KIND_LABEL: Record<BulkEditKind, string> = {
  expense: "expenses",
  income: "income",
  transfer: "transfers",
};

export function BulkActionBar({
  kind,
  selectedIds,
  onClear,
  onSuccess,
  disabled,
  variant,
}: BulkActionBarProps) {
  const [openAction, setOpenAction] = useState<BulkActionKey | null>(null);
  const { bulkEdit, isPending } = useBulkEditTransactions();
  const count = selectedIds.length;
  const actions = ACTIONS.filter((a) => !(a.key === "setCategory" && kind === "transfer"));

  const apply = async (action: BulkEditInput["action"]) => {
    try {
      const result = await bulkEdit({ kind, ids: selectedIds, action });
      toast.success(`Updated ${result.updated} ${KIND_LABEL[kind]}`);
      setOpenAction(null);
      onSuccess();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to update transactions");
    }
  };

  const panel = (key: BulkActionKey) => (
    <BulkActionPanel
      kind={kind}
      actionKey={key}
      count={count}
      isPending={isPending}
      onCancel={() => setOpenAction(null)}
      onApply={apply}
    />
  );

  if (variant === "desktop") {
    return (
      <div
        role="toolbar"
        aria-label="Bulk actions"
        className="flex flex-wrap items-center gap-2 rounded-lg border border-primary/40 bg-primary/10 px-3 py-2"
      >
        <span className="mr-2 text-sm font-medium text-numeric">{count} selected</span>
        {actions.map(({ key, label, icon: Icon }) => (
          <Popover
            key={key}
            open={openAction === key}
            onOpenChange={(open) => setOpenAction(open ? key : null)}
          >
            <PopoverTrigger asChild>
              <Button variant="outline" size="sm" disabled={disabled || isPending}>
                <Icon />
                {label}
              </Button>
            </PopoverTrigger>
            <PopoverContent align="start" className="max-h-(--radix-popover-content-available-height) w-80 overflow-y-auto">
              {openAction === key && panel(key)}
            </PopoverContent>
          </Popover>
        ))}
        <Button variant="ghost" size="sm" className="ml-auto" onClick={onClear} disabled={isPending}>
          <X />
          Clear
        </Button>
      </div>
    );
  }

  return (
    <>
      <div
        role="toolbar"
        aria-label="Bulk actions"
        className="fixed inset-x-0 bottom-0 z-50 flex items-center gap-1 border-t-2 border-secondary-700 bg-background px-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]"
      >
        <span className="px-2 text-sm font-medium text-numeric">{count}</span>
        <div className="flex flex-1 items-center justify-around">
          {actions.map(({ key, label, icon: Icon }) => (
            <Button
              key={key}
              variant="ghost"
              size="sm"
              className="h-auto flex-col gap-1 px-2 py-1 text-xs"
              disabled={disabled || isPending}
              onClick={() => setOpenAction(key)}
            >
              <Icon />
              {label}
            </Button>
          ))}
        </div>
        <Button variant="ghost" size="sm" onClick={onClear} disabled={isPending}>
          Done
        </Button>
      </div>
      <Drawer
        open={openAction !== null}
        onOpenChange={(open) => !open && !isPending && setOpenAction(null)}
      >
        <DrawerContent className="z-[60]">
          <DrawerHeader className="sr-only">
            <DrawerTitle>{openAction ? bulkActionTitle(openAction) : "Bulk action"}</DrawerTitle>
            <DrawerDescription>Apply to {count} selected</DrawerDescription>
          </DrawerHeader>
          <div className="max-h-[85dvh] overflow-y-auto p-4">{openAction && panel(openAction)}</div>
        </DrawerContent>
      </Drawer>
    </>
  );
}
