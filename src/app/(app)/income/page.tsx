"use client"

import CreateIncomeTypeDrawer from '@/components/forms/CreateIncomeTypeDrawer';
import CreateIncomeTypeSheet from '@/components/forms/CreateIncomeTypeSheet';
import EditIncomeDrawer from '@/components/forms/EditIncomeDrawer';
import EditIncomeTypeDrawer from '@/components/forms/EditIncomeTypeDrawer';
import EditIncomeTypeSheet from '@/components/forms/EditIncomeTypeSheet';
import { Icons } from '@/components/icons';
import { EmptyState } from '@/components/shared/EmptyState';
import IncomeCard from '@/components/shared/IncomeCard';
import { PageHeader } from '@/components/shared/PageHeader';
import IncomeTypeCard from '@/components/shared/IncomeTypeCard';
import SkeletonIncomeTypeCard from '@/components/shared/SkeletonIncomeTypeCard';
import { SkeletonIncomeCard } from '@/components/shared/SkeletonIncomeCard';
import IncomeTable from '@/components/tables/income/IncomeTable';
import { Button } from '@/components/ui/button';
import { MobileFilterBar } from "@/components/transactions/filters/MobileFilterBar";
import { BulkActionBar } from "@/components/transactions/bulk/BulkActionBar";
import { MobileSelectionHeader } from "@/components/transactions/bulk/MobileSelectionHeader";
import { useRowSelection } from "@/hooks/useRowSelection";
import { useTransactionFilters } from "@/hooks/useTransactionFilters";
import { useIncomeFilterOptions } from "@/hooks/useTransactionFilterOptions";
import { HandCoins } from 'lucide-react';
import { IncomeTransaction, useIncomeTransactionsQuery } from '@/hooks/useIncomeTransactionsQuery';
import { useIncomeTypesQuery } from '@/hooks/useIncomeTypesQuery'
import React, { useState, useEffect } from 'react'

import { TransactionRowMenu } from '@/components/transactions/row-actions/TransactionRowMenu';
import { useRowActions } from '@/components/transactions/row-actions/useRowActions';

const ITEMS_PER_LOAD = 15;

const calculateMonthlyEarned = (
  transactions: IncomeTransaction[],
  incomeTypeId: string,
  month: Date = new Date(),
): number => {
  const targetMonth = month.getMonth();
  const targetYear = month.getFullYear();

    return transactions
    .filter((transaction) => {

      if (transaction.incomeTypeId !== incomeTypeId) return false;

      const transactionDate = new Date(transaction.date);
      return (
        transactionDate.getMonth() === targetMonth &&
        transactionDate.getFullYear() === targetYear
      );
    })
    .reduce((sum, transaction) => sum + parseFloat(transaction.amount.toString()), 0);
}

const Income = () => {
  const { incomeTypes, isLoading: isLoadingTypes, error: typesError } = useIncomeTypesQuery();
  const [displayCount, setDisplayCount] = useState(ITEMS_PER_LOAD);
  
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearchTerm, setDebouncedSearchTerm] = useState('');
  const filterState = useTransactionFilters();
  const { preset, filters, queryDates } = filterState;
  const filterOptions = useIncomeFilterOptions();
  const selection = useRowSelection();
  const clearSelection = selection.clear;

  const { incomeTransactions, hasMore, isLoading, isFetchingMore, total, totalAmount } = useIncomeTransactionsQuery({
    skip: 0,
    take: displayCount,
    search: debouncedSearchTerm,
    ...queryDates,
    filters,
  });
  
  const [createIncomeTypeSheetOpen, setCreateIncomeTypeSheetOpen] = useState(false);
  const [createIncomeTypeDrawerOpen, setCreateIncomeTypeDrawerOpen] = useState(false);
  const [editIncomeTypeSheetOpen, setEditIncomeTypeSheetOpen] = useState(false);
  const [editIncomeTypeDrawerOpen, setEditIncomeTypeDrawerOpen] = useState(false);
  const [selectedIncomeTypeId, setSelectedIncomeTypeId] = useState<string>('');
  const [selectedIncomeTransactionId, setSelectedIncomeTransactionId] = useState<string>('');
  const [editIncomeTransactionDrawerOpen, setEditIncomeTransactionDrawerOpen] = useState(false);

  // Debounce effect — 500ms delay, min 2 chars before firing (clears on empty)
  useEffect(() => {
    const timer = setTimeout(() => {
      if (searchTerm.length === 0 || searchTerm.length >= 2) {
        setDebouncedSearchTerm(searchTerm);
      }
    }, 500);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  useEffect(() => {
    setDisplayCount(ITEMS_PER_LOAD);
  }, [debouncedSearchTerm, preset, filters]);

  // Leave selection mode when the search or filters change
  useEffect(() => {
    clearSelection();
  }, [debouncedSearchTerm, preset, filters, clearSelection]);

  const sortedIncomeTypes = [...incomeTypes].sort((a, b) => {
    if (a.monthlyTarget && b.monthlyTarget) {
      return parseFloat(b.monthlyTarget) - parseFloat(a.monthlyTarget);
    }
    if (!a.monthlyTarget && b.monthlyTarget) {
      return 1;
    }
    if (a.monthlyTarget && !b.monthlyTarget) {
      return -1;
    }
    return 0;
  });

  const handleIncomeTypeClick = (budgetId: string) => {
    setSelectedIncomeTypeId(budgetId);

    if (window.innerWidth >= 768) {
      setEditIncomeTypeSheetOpen(true);
    } else {
      setEditIncomeTypeDrawerOpen(true);
    }
  }

  const rowActions = useRowActions({ kind: 'income', variant: 'mobile' });

  const handleIncomeTransactionCardClick = (incomeTransactionId: string) => {
    setSelectedIncomeTransactionId(incomeTransactionId);
    setEditIncomeTransactionDrawerOpen(true);
  };

  const handleLoadMore = () => {
    setDisplayCount(prev => prev + ITEMS_PER_LOAD);
  };


  return (
    <div className="max-w-7xl mx-auto px-4 pt-0 pb-36 md:pb-6 flex flex-col">
      <PageHeader
        title="Income"
        actions={
          <>
            <button
              onClick={() => setCreateIncomeTypeSheetOpen(true)}
              className="hidden md:flex gap-2 items-center border rounded-md bg-secondary-600 hover:bg-secondary-700 px-4 py-2 text-base transition-all"
            >
              <Icons.createAccount size={20} />
              <span>Add income category</span>
            </button>
            <button
              onClick={() => setCreateIncomeTypeDrawerOpen(true)}
              className="hidden max-md:flex gap-2 items-center border rounded-md bg-secondary-600 hover:bg-secondary-700 px-4 py-2 text-sm transition-all"
            >
              <Icons.createAccount size={16} />
              <span>Add income category</span>
            </button>
          </>
        }
      />
      <CreateIncomeTypeSheet
        open={createIncomeTypeSheetOpen}
        onOpenChange={setCreateIncomeTypeSheetOpen}
        className='hidden md:block'
      />
      <CreateIncomeTypeDrawer
        open={createIncomeTypeDrawerOpen}
        onOpenChange={setCreateIncomeTypeDrawerOpen}
        className='md:hidden'
      />
      
      <EditIncomeTypeSheet
        open={editIncomeTypeSheetOpen}
        onOpenChange={setEditIncomeTypeSheetOpen}
        className='hidden md:block'
        incomeTypeId={selectedIncomeTypeId}
      />

      <EditIncomeTypeDrawer
        open={editIncomeTypeDrawerOpen}
        onOpenChange={setEditIncomeTypeDrawerOpen}
        className='md:hidden'
        incomeTypeId={selectedIncomeTypeId}
      />

      <div className="my-3 md:my-6 lg:mt-12 lg:mb-6">
        <h2 className="text-lg font-semibold md:text-xl lg:text-2xl">
          Income Categories
        </h2>
        <p className="text-muted-foreground mt-2 text-sm md:text-base">
          Track your income sources and monthly targets.
        </p>
      </div>

      {isLoadingTypes ? (
        <div className='grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 mt-2'>
          {Array.from({ length: 4 }, (_, index) => (
            <SkeletonIncomeTypeCard key={index} />
          ))}
        </div>
      ) : typesError ? (
      <div className='flex-1 flex flex-col items-center justify-center py-16'>
        <Icons.error
          className='h-24 w-24 mb-10'
          strokeWidth={1.25}
        />
        <div className='flex flex-col px-4 items-center justify-center gap-3 text-center'>
          <p className='text-2xl min-md:text-4xl font-semibold'>Failed to load income types</p>
          <p className='text-muted-foreground'>{typesError}</p>
        </div>
        <Button
          onClick={() => window.location.reload()}
          className="mt-10"
        >
          Try again
        </Button>
      </div>
      ) : incomeTypes.length === 0 ? (
      <EmptyState
        icon={HandCoins}
        title="No income categories yet"
        description="Add your first income category to start tracking earnings."
        action={{
          label: "Add your first income category",
          onClick: () => {
            if (window.innerWidth >= 768) {
              setCreateIncomeTypeSheetOpen(true);
            } else {
              setCreateIncomeTypeDrawerOpen(true);
            }
          },
        }}
        variant="page"
      />
      ) : (
      <div className='grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4'>
        {sortedIncomeTypes
          .filter(income => income.name.toLowerCase() !== 'uncategorized')
          .map((income) => {
            const incomeEarned = calculateMonthlyEarned(incomeTransactions, income.id);

            return (
              <IncomeTypeCard
                key={income.id}
                name={income.name}
                monthlyTarget={income.monthlyTarget}
                incomeAmount={incomeEarned}
                onClick={() => handleIncomeTypeClick(income.id)}
              />
            )
          })}
      </div>
      )}

      <div>
        <div className="my-3 md:my-6 lg:mt-12 lg:mb-6">
          <h2 className="text-lg font-semibold md:text-xl lg:text-2xl">
            Income Transactions
          </h2>
          <p className="text-muted-foreground mt-2 text-sm md:text-base">
            View and manage your income history.
          </p>
        </div>

        <div className="md:hidden space-y-4">
          <MobileFilterBar
            kind="income"
            filterState={filterState}
            options={filterOptions}
            searchTerm={searchTerm}
            onSearchChange={setSearchTerm}
            searchPlaceholder="Search income..."
            isLoading={isLoading}
            isSearching={debouncedSearchTerm.length > 0}
            total={total}
            totalAmount={totalAmount}
          />

          {isLoading ? (
            <div className='grid grid-cols-1 gap-4'>
              {Array.from({ length: 4 }, (_, index) => (
                <SkeletonIncomeCard key={index} />
              ))}
            </div>
          ) : incomeTransactions.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-8">
              <p className="text-muted-foreground">No transactions match your filters.</p>
            </div>
          ) : (
            <>
              {selection.selectionMode && (
                <>
                  <MobileSelectionHeader
                    count={selection.count}
                    onSelectAll={() => selection.setAll(incomeTransactions.map((income) => income.id))}
                    onDone={selection.clear}
                  />
                  <BulkActionBar
                    kind="income"
                    variant="mobile"
                    selectedIds={selection.selectedIds}
                    onClear={selection.clear}
                    onSuccess={selection.clear}
                  />
                </>
              )}
              {incomeTransactions.map((income) => (
                <IncomeCard
                  key={income.id}
                  id={income.id}
                  name={income.name}
                  amount={income.amount.toString()}
                  date={income.date}
                  description={income.description}
                  account={income.account}
                  incomeType={income.incomeType}
                  tags={income.tags}
                  onClick={() => handleIncomeTransactionCardClick(income.id)}
                  actions={
                    <TransactionRowMenu
                      onEdit={() => handleIncomeTransactionCardClick(income.id)}
                      onDelete={() => rowActions.requestDelete(income)}
                      onDuplicate={() => rowActions.duplicate(income)}
                      onChangeCategory={() => rowActions.changeCategory(income)}
                    />
                  }
                  selectionMode={selection.selectionMode}
                  selected={selection.isSelected(income.id)}
                  onLongPress={() => selection.enterSelectionMode(income.id)}
                  onToggleSelect={() => selection.toggle(income.id)}
                />
              ))}
              
              {isFetchingMore && (
                <div className='grid grid-cols-1 gap-4 mt-4'>
                  {Array.from({ length: 3 }, (_, index) => (
                    <SkeletonIncomeCard key={index} />
                  ))}
                </div>
              )}

              {hasMore && !isFetchingMore && (
                <Button
                  variant="outline"
                  className="w-full mt-4"
                  onClick={handleLoadMore}
                >
                  Load More
                </Button>
              )}
            </>
          )}
        </div>

        <div className="hidden md:block mb-4">
          <IncomeTable />
        </div>
      </div>

      {rowActions.dialogs}

      <EditIncomeDrawer
        open={editIncomeTransactionDrawerOpen}
        onOpenChange={setEditIncomeTransactionDrawerOpen}
        // Keeps the load-error buttons under the message here; Calendar shows them at the bottom.
        className='md:hidden *:data-[slot=drawer-footer]:mt-0'
        incomeTransactionId={selectedIncomeTransactionId}
      />
    </div>
  )
}

export default Income