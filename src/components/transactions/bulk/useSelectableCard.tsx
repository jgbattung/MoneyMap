"use client";

import type { ReactNode } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { useLongPress } from "@/hooks/useLongPress";

export interface SelectableCardProps {
  selectionMode?: boolean;
  selected?: boolean;
  selectable?: boolean;
  onLongPress?: () => void;
  onToggleSelect?: () => void;
}

// Shared long-press and selection-mode behavior for the mobile transaction
// cards. Outside selection mode the card renders exactly as before: no
// checkbox, no extra classes, and a tap calls the card's own onClick.
export function useSelectableCard(
  { selectionMode = false, selected = false, selectable = true, onLongPress, onToggleSelect }: SelectableCardProps,
  onClick?: () => void
) {
  const { handlers, consumeClick } = useLongPress({
    enabled: !!onLongPress && selectable && !selectionMode,
    onLongPress: () => onLongPress?.(),
  });

  const handleClick = () => {
    if (consumeClick()) return;
    if (selectionMode) {
      if (selectable) onToggleSelect?.();
      return;
    }
    onClick?.();
  };

  const selectionClassName = selectionMode
    ? ` relative${selected ? " ring-2 ring-primary" : ""}${selectable ? "" : " opacity-50"}`
    : "";

  const indicator: ReactNode = selectionMode ? (
    <Checkbox
      aria-label={selected ? "Selected" : "Not selected"}
      checked={selected}
      disabled={!selectable}
      tabIndex={-1}
      className="pointer-events-none absolute right-3 top-3"
    />
  ) : null;

  return { rootProps: { ...handlers, onClick: handleClick }, selectionClassName, indicator };
}
