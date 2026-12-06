import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { filterPendingDeletes, usePendingDeleteIds } from '@/lib/undoable-delete';
import { CalendarDayResponse } from '@/types/calendar';

async function fetchCalendarDay(date: string): Promise<CalendarDayResponse> {
  const searchParams = new URLSearchParams({ date });
  const response = await fetch(`/api/calendar/day?${searchParams.toString()}`);

  if (!response.ok) {
    throw new Error('Failed to fetch calendar day');
  }

  return response.json();
}

export const useCalendarDay = (date: string | null) => {
  const { data, isLoading, error } = useQuery({
    queryKey: ['calendarDay', { date }],
    queryFn: () => fetchCalendarDay(date as string),
    enabled: !!date,
    refetchOnWindowFocus: false,
  });

  const pendingDeleteIds = usePendingDeleteIds();
  const visibleData = useMemo(
    () => (data ? { ...data, transactions: filterPendingDeletes(data.transactions, pendingDeleteIds) } : data),
    [data, pendingDeleteIds],
  );

  return {
    data: visibleData,
    isLoading,
    error: error ? (error as Error).message : null,
  };
};
