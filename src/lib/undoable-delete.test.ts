import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { scheduleUndoableDelete, usePendingDeleteIds } from './undoable-delete';

const showToast = vi.hoisted(() => vi.fn<[
  string, { action: { label: string; onClick: () => void }; onDismiss: () => void }
], number>());
const dismissToast = vi.hoisted(() => vi.fn());
const errorToast = vi.hoisted(() => vi.fn());
vi.mock('sonner', () => ({
  toast: Object.assign(showToast, { dismiss: dismissToast, error: errorToast }),
}));

const request = vi.fn();

function schedule(id: string, onSettled = () => {}, account = { balance: 100 }, hideIds = [id]) {
  act(() => scheduleUndoableDelete({
    hideIds,
    url: '/transactions/' + id,
    message: 'Expense deleted',
    errorMessage: 'Delete failed',
    apply: () => { account.balance += 25; },
    revert: () => { account.balance -= 25; },
    onSettled,
  }));
  return { account, toast: showToast.mock.lastCall![1] };
}

describe('undoable delete', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    vi.stubGlobal('fetch', request.mockResolvedValue({ ok: true }));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('immediately hides the row and offers Undo throughout the five-second window', () => {
    const { result } = renderHook(usePendingDeleteIds);
    const { toast } = schedule('pending');
    expect(result.current.has('pending')).toBe(true);
    expect(showToast.mock.lastCall![0]).toBe('Expense deleted');
    expect(toast.action.label).toBe('Undo');
    vi.advanceTimersByTime(4999);
    expect(request).not.toHaveBeenCalled();
    act(() => toast.action.onClick());
  });

  it('undoes only the chosen row and its balance change, even past expiry', async () => {
    const { result } = renderHook(usePendingDeleteIds);
    const first = schedule('undone');
    const second = schedule('retained');
    expect(first.account.balance).toBe(125);
    act(() => first.toast.action.onClick());
    expect(first.account.balance).toBe(100);
    expect(second.account.balance).toBe(125);
    expect(result.current.has('undone')).toBe(false);
    expect(result.current.has('retained')).toBe(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(request.mock.calls).toEqual([['/transactions/retained', { method: 'DELETE', keepalive: true }]]);
  });

  it('reconciles a refreshed balance only after the last pending Undo', () => {
    const account = { balance: 100 };
    const reconcile = vi.fn(() => { account.balance = 100; });
    const first = schedule('first-undo', reconcile, account);
    const last = schedule('last-undo', reconcile, account);
    act(() => first.toast.action.onClick());
    expect(account.balance).toBe(125);
    // A refetch during the second expense's undo window returns the server balance.
    account.balance = 100;
    act(() => last.toast.action.onClick());
    expect(account.balance).toBe(100);
    expect(reconcile).toHaveBeenCalledTimes(1);
  });

  it.each(['HTTP error', 'network error'])('restores the row and balance on %s after expiry', async (failure) => {
    if (failure === 'HTTP error') request.mockResolvedValueOnce({ ok: false });
    else request.mockRejectedValueOnce(new Error('offline'));
    const { result } = renderHook(usePendingDeleteIds);
    const { account } = schedule('failed');
    expect(result.current.has('failed')).toBe(true);
    expect(account.balance).toBe(125);
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(request.mock.calls).toEqual([['/transactions/failed', { method: 'DELETE', keepalive: true }]]);
    expect(result.current.has('failed')).toBe(false);
    expect(account.balance).toBe(100);
    expect(errorToast).toHaveBeenCalledWith('Delete failed', expect.objectContaining({
      description: 'It has been restored. Please try again.',
    }));
  });

  it.each(['Undo', 'expiry'])('supersedes the fee delete through transfer %s', async (outcome) => {
    const { result } = renderHook(usePendingDeleteIds);
    const feeId = 'covered-fee-' + outcome;
    const transferId = 'covering-transfer-' + outcome;
    const account = { balance: 100 };
    showToast.mockReturnValueOnce(11).mockReturnValueOnce(12);
    const fee = schedule(feeId, undefined, account);
    const transfer = schedule(transferId, undefined, account, [transferId, feeId]);
    expect(dismissToast.mock.calls).toEqual([[11]]);
    act(() => fee.toast.action.onClick());
    expect(account.balance).toBe(125);
    expect(result.current.has(feeId)).toBe(true);
    expect(result.current.has(transferId)).toBe(true);

    if (outcome === 'Undo') act(() => transfer.toast.action.onClick());
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    if (outcome === 'Undo') {
      expect(account.balance).toBe(100);
      expect(result.current.has(feeId)).toBe(false);
      expect(result.current.has(transferId)).toBe(false);
      expect(request.mock.calls).toEqual([]);
    } else {
      expect(request.mock.calls).toEqual([['/transactions/' + transferId, { method: 'DELETE', keepalive: true }]]);
    }
  });

  it.each([
    ['transfer', 'Undo'], ['transfer', 'failure'],
    ['fee', 'Undo'], ['fee', 'failure'],
  ])('keeps the shared fee hidden after %s %s while the other delete is pending', async (which, outcome) => {
    const { result } = renderHook(usePendingDeleteIds);
    const feeId = 'overlapping-fee';
    const transferId = 'overlapping-transfer';
    const transfer = schedule(transferId, undefined, undefined, [transferId, feeId]);
    const fee = schedule(feeId);
    const selected = which === 'transfer' ? transfer : fee;
    const remaining = which === 'transfer' ? fee : transfer;
    try {
      if (outcome === 'Undo') act(() => selected.toast.action.onClick());
      else {
        request.mockResolvedValueOnce({ ok: false });
        await act(async () => { selected.toast.onDismiss(); });
      }
      expect(result.current.has(transferId)).toBe(which === 'fee');
      expect(result.current.has(feeId)).toBe(true);
    } finally {
      act(() => remaining.toast.action.onClick());
    }
    expect(result.current.has(feeId)).toBe(false);
  });

  it('keeps a committed fee hidden after its transfer delete is undone', async () => {
    const { result } = renderHook(usePendingDeleteIds);
    const feeId = 'committed-fee';
    const transferId = 'transfer-of-committed-fee';
    const fee = schedule(feeId);
    await act(async () => { fee.toast.onDismiss(); });
    expect(request.mock.calls).toEqual([['/transactions/' + feeId, { method: 'DELETE', keepalive: true }]]);
    const transfer = schedule(transferId, undefined, undefined, [transferId, feeId]);
    act(() => transfer.toast.action.onClick());
    expect(result.current.has(transferId)).toBe(false);
    expect(result.current.has(feeId)).toBe(true);
  });

  it('commits on dismissal and flushes every remaining delete once on pagehide', async () => {
    const first = schedule('dismissed');
    schedule('leaving-a');
    schedule('leaving-b');
    const options = { method: 'DELETE', keepalive: true };
    first.toast.onDismiss();
    expect(request.mock.calls).toEqual([['/transactions/dismissed', options]]);
    window.dispatchEvent(new Event('pagehide'));
    const expected = [
      ['/transactions/dismissed', options],
      ['/transactions/leaving-a', options],
      ['/transactions/leaving-b', options],
    ];
    expect(request.mock.calls).toHaveLength(3);
    expect(request.mock.calls).toEqual(expect.arrayContaining(expected));
    await vi.advanceTimersByTimeAsync(5000);
    expect(request.mock.calls).toHaveLength(3);
  });
});
