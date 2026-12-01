"use client";

import { createColumnHelper, type Row, type Table } from "@tanstack/react-table";
import { Checkbox } from "@/components/ui/checkbox";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

// Selection API a table passes to its select column through `meta.bulk`.
export interface BulkTableMeta<T extends { id: string }> {
  isSelected: (id: string) => boolean;
  toggle: (id: string) => void;
  setAll: (ids: string[]) => void;
  clear: () => void;
  // A reason string when the row cannot be selected, otherwise null.
  getDisabledReason: (row: Row<T>) => string | null;
}

function getBulk<T extends { id: string }>(table: Table<T>) {
  return (table.options.meta as { bulk?: BulkTableMeta<T> } | undefined)?.bulk;
}

function HeaderCell<T extends { id: string }>({ table }: { table: Table<T> }) {
  const bulk = getBulk(table);
  if (!bulk) return null;

  const selectableIds = table
    .getRowModel()
    .rows.filter((row) => !bulk.getDisabledReason(row))
    .map((row) => row.original.id);
  const selectedCount = selectableIds.filter((id) => bulk.isSelected(id)).length;
  const allSelected = selectableIds.length > 0 && selectedCount === selectableIds.length;

  return (
    <Checkbox
      aria-label="Select all rows on this page"
      checked={allSelected ? true : selectedCount > 0 ? "indeterminate" : false}
      disabled={selectableIds.length === 0}
      onCheckedChange={() => (allSelected || selectedCount > 0 ? bulk.clear() : bulk.setAll(selectableIds))}
    />
  );
}

function RowCell<T extends { id: string }>({ row, table }: { row: Row<T>; table: Table<T> }) {
  const bulk = getBulk(table);
  if (!bulk) return null;

  // An edited row shows no checkbox, so the row's first button stays its date picker.
  const editedRows = (table.options.meta as { editedRows?: Record<string, boolean> } | undefined)?.editedRows;
  if (editedRows?.[row.id]) return null;

  const reason = bulk.getDisabledReason(row);
  const checkbox = (
    <Checkbox
      aria-label="Select row"
      checked={bulk.isSelected(row.original.id)}
      disabled={!!reason}
      onCheckedChange={() => bulk.toggle(row.original.id)}
    />
  );

  if (!reason) return checkbox;

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex">{checkbox}</span>
      </TooltipTrigger>
      <TooltipContent>{reason}</TooltipContent>
    </Tooltip>
  );
}

export function createSelectColumn<T extends { id: string }>() {
  return createColumnHelper<T>().display({
    id: "select",
    header: ({ table }) => <HeaderCell table={table} />,
    cell: ({ row, table }) => <RowCell row={row} table={table} />,
  });
}
