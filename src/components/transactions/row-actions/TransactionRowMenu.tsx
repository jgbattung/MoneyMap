"use client";

import { Copy, Ellipsis, Pencil, Tags, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

interface TransactionRowMenuProps {
  onEdit: () => void;
  onDelete: () => void;
  onDuplicate?: () => void;
  onChangeCategory?: () => void;
  disabled?: boolean;
}

export function TransactionRowMenu({
  onEdit,
  onDelete,
  onDuplicate,
  onChangeCategory,
  disabled,
}: TransactionRowMenuProps) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Row actions"
          disabled={disabled}
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <Ellipsis />
        </Button>
      </DropdownMenuTrigger>
      {/* The menu renders in a portal, but React events still bubble to the parent card */}
      <DropdownMenuContent
        align="end"
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <DropdownMenuItem onClick={onEdit} className="cursor-pointer">
          <Pencil />
          Edit
        </DropdownMenuItem>
        {onDuplicate && (
          <DropdownMenuItem onClick={onDuplicate} className="cursor-pointer">
            <Copy />
            Duplicate
          </DropdownMenuItem>
        )}
        {onChangeCategory && (
          <DropdownMenuItem onClick={onChangeCategory} className="cursor-pointer">
            <Tags />
            Change category
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onClick={onDelete} className="cursor-pointer">
          <Trash2 className="text-text-error" />
          Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
