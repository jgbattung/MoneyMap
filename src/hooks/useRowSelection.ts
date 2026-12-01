import { useCallback, useMemo, useState } from "react";
import { toast } from "sonner";
import { BULK_EDIT_MAX } from "@/lib/validations/bulk-edit";

export function useRowSelection() {
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [selectionMode, setSelectionMode] = useState(false);

  const toggle = useCallback(
    (id: string) => {
      if (!selected.has(id) && selected.size >= BULK_EDIT_MAX) {
        toast.error(`You can select up to ${BULK_EDIT_MAX}`);
        return;
      }
      setSelected((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });
    },
    [selected]
  );

  const setAll = useCallback((ids: string[]) => {
    setSelected(new Set(ids.slice(0, BULK_EDIT_MAX)));
  }, []);

  const clear = useCallback(() => {
    setSelected((prev) => (prev.size === 0 ? prev : new Set()));
    setSelectionMode(false);
  }, []);

  const enterSelectionMode = useCallback((id: string) => {
    setSelectionMode(true);
    setSelected(new Set([id]));
  }, []);

  const isSelected = useCallback((id: string) => selected.has(id), [selected]);
  const selectedIds = useMemo(() => Array.from(selected), [selected]);

  return {
    selectedIds,
    count: selected.size,
    selectionMode,
    isSelected,
    toggle,
    setAll,
    clear,
    enterSelectionMode,
  };
}
