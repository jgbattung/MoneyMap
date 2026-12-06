import { useSyncExternalStore } from "react";
import { toast } from "sonner";

export const UNDO_WINDOW_MS = 5000;

export interface UndoableDelete {
  hideIds: string[];
  url: string;
  message: string;
  description?: string;
  errorMessage: string;
  apply: () => void;
  revert: () => void;
  onSettled: () => void;
}

type State = "pending" | "committing" | "done" | "undone" | "failed";

interface Entry {
  d: UndoableDelete;
  state: State;
  timer: ReturnType<typeof setTimeout> | undefined;
  toastId: string | number | undefined;
}

const EMPTY: ReadonlySet<string> = new Set();
let hidden: ReadonlySet<string> = EMPTY;
const listeners = new Set<() => void>();
const entries = new Set<Entry>();
let pagehideRegistered = false;

function emit(next: ReadonlySet<string>) {
  hidden = next;
  listeners.forEach((l) => l());
}

const claims = new Map<string, number>();

function claim(ids: string[]) {
  ids.forEach((id) => claims.set(id, (claims.get(id) ?? 0) + 1));
  emit(new Set(claims.keys()));
}

function release(ids: string[]) {
  ids.forEach((id) => {
    const n = (claims.get(id) ?? 0) - 1;
    if (n > 0) claims.set(id, n);
    else claims.delete(id);
  });
  emit(new Set(claims.keys()));
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function cancel(entry: Entry, reconcile: boolean) {
  if (entry.state !== "pending") return;
  entry.state = "undone";
  clearTimeout(entry.timer);
  entries.delete(entry);
  release(entry.d.hideIds);
  entry.d.revert();
  // Skipped while other deletes are pending: a refetch would drop their optimistic
  // deltas, and the last one to settle reconciles.
  if (reconcile && entries.size === 0) entry.d.onSettled();
  toast.dismiss(entry.toastId);
}

function undo(entry: Entry) {
  cancel(entry, true);
}

function commit(entry: Entry) {
  if (entry.state !== "pending") return;
  entry.state = "committing";
  clearTimeout(entry.timer);
  entries.delete(entry);
  toast.dismiss(entry.toastId);
  const { d } = entry;

  const fail = () => {
    entry.state = "failed";
    release(entry.d.hideIds);
    d.revert();
    toast.error(d.errorMessage, {
      description: "It has been restored. Please try again.",
      duration: 6000,
    });
    d.onSettled();
  };

  fetch(d.url, { method: "DELETE", keepalive: true })
    .then((res) => {
      if (!res.ok) {
        fail();
        return;
      }
      entry.state = "done";
      d.onSettled();
    })
    .catch(fail);
}

function registerPagehide() {
  if (pagehideRegistered || typeof window === "undefined") return;
  pagehideRegistered = true;
  window.addEventListener("pagehide", () => {
    Array.from(entries).forEach(commit);
  });
}

export function scheduleUndoableDelete(d: UndoableDelete): void {
  registerPagehide();
  const entry: Entry = {
    d,
    state: "pending",
    timer: undefined,
    toastId: undefined,
  };
  entries.add(entry);
  claim(d.hideIds);
  // A delete covering every id of a pending one supersedes it: the server delete
  // of the covering row already removes the rest, so the covered request is never sent.
  // The new entry claims first so a covered id never drops to zero claims.
  const covering = new Set(d.hideIds);
  Array.from(entries).forEach((e) => {
    if (e !== entry && e.d.hideIds.every((id) => covering.has(id))) cancel(e, false);
  });
  d.apply();
  entry.toastId = toast(d.message, {
    description: d.description,
    duration: UNDO_WINDOW_MS,
    action: { label: "Undo", onClick: () => undo(entry) },
    onDismiss: () => commit(entry),
  });
  entry.timer = setTimeout(() => commit(entry), UNDO_WINDOW_MS);
}

export function usePendingDeleteIds(): ReadonlySet<string> {
  return useSyncExternalStore(
    subscribe,
    () => hidden,
    () => EMPTY,
  );
}

export function filterPendingDeletes<T extends { id: string }>(
  rows: T[],
  hidden: ReadonlySet<string>,
): T[] {
  if (hidden.size === 0) return rows;
  return rows.filter((r) => !hidden.has(r.id));
}
