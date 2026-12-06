"use client";

import { Button } from "@/components/ui/button";

interface MobileSelectionHeaderProps {
  count: number;
  onSelectAll: () => void;
  onDone: () => void;
}

export function MobileSelectionHeader({ count, onSelectAll, onDone }: MobileSelectionHeaderProps) {
  return (
    <div className="flex items-center justify-between gap-2 text-sm">
      <span className="font-medium text-numeric">{count} selected</span>
      <div className="flex items-center gap-1">
        <Button variant="ghost" size="sm" onClick={onSelectAll}>
          Select all
        </Button>
        <Button variant="ghost" size="sm" onClick={onDone}>
          Done
        </Button>
      </div>
    </div>
  );
}
