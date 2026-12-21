"use client"

import React, { useState } from 'react'
import { useSelectableCard, type SelectableCardProps } from '@/components/transactions/bulk/useSelectableCard'
import { format } from 'date-fns'
import { Icons } from '../icons'
import { Badge } from '../ui/badge'
import { ChevronDownIcon } from 'lucide-react'
import { motion, AnimatePresence } from 'framer-motion'
import { MOTION_DURATION } from '@/lib/motion'

interface ExpenseCardProps extends SelectableCardProps {
  id: string;
  name: string;
  amount: string;
  date: string;
  description?: string | null;
  account: {
    id: string;
    name: string;
  };
  expenseType: {
    id: string;
    name: string;
  };
  expenseSubcategory?: {
    id: string;
    name: string;
  } | null;
  isInstallment: boolean;
  isRecurring?: boolean;
  installmentDuration?: number | null;
  remainingInstallments?: number | null;
  installmentStartDate?: string | null;
  monthlyAmount?: string | null;
  tags?: { id: string; name: string; color: string }[];
  onClick?: () => void;
  actions?: React.ReactNode;
}

const ExpenseCard = ({
  name,
  amount,
  date,
  account,
  expenseType,
  expenseSubcategory,
  isInstallment,
  isRecurring,
  installmentDuration,
  remainingInstallments,
  installmentStartDate,
  monthlyAmount,
  tags,
  onClick,
  actions,
  ...selectionProps
}: ExpenseCardProps) => {
  const [isExpanded, setIsExpanded] = useState(false);

  const totalAmount = parseFloat(amount);
  const monthly = monthlyAmount ? parseFloat(monthlyAmount) : null;
  
  const formattedAmount = totalAmount.toLocaleString('en-PH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });

  const formattedMonthly = monthly?.toLocaleString('en-PH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });

  const displayDate = isInstallment && installmentStartDate 
    ? format(new Date(installmentStartDate), 'MMM d, yyyy')
    : format(new Date(date), 'MMM d, yyyy');

  const paidInstallments = installmentDuration && remainingInstallments 
    ? installmentDuration - remainingInstallments 
    : 0;

  const handleExpandClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    setIsExpanded(!isExpanded);
  };

  const { rootProps, selectionClassName, indicator } = useSelectableCard(selectionProps, onClick);

  return (
    <div
      className={`money-map-card-interactive flex flex-col gap-3 cursor-pointer${selectionClassName}`}
      {...rootProps}
    >
      {indicator}
      <div className='flex items-center gap-2'>
        <div className='p-2 bg-primary/10 rounded-lg'>
          <Icons.addExpense size={20} className='text-primary' />
        </div>
        <p className='text-foreground font-bold md:text-lg lg:text-xl'>{name}</p>
        {actions && !selectionProps.selectionMode && <div className='ml-auto -my-2'>{actions}</div>}
      </div>

      {isInstallment && (
        <Badge variant="secondary" className="text-xs">
          Installment
        </Badge>
      )}
      {isRecurring && (
        <Badge variant="secondary" className="text-xs">
          Recurring
        </Badge>
      )}
      <p className='text-muted-foreground text-xs font-bold'>
        {expenseType.name}
        {expenseSubcategory && ` > ${expenseSubcategory.name}`}
      </p>

      {tags && tags.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {tags.slice(0, 3).map((tag) => (
            <Badge
              key={tag.id}
              variant="outline"
              className="text-xs px-2 py-0 h-5 gap-1"
            >
              <span
                className="w-2 h-2 rounded-full flex-shrink-0"
                style={{ backgroundColor: tag.color }}
              />
              {tag.name}
            </Badge>
          ))}
          {tags.length > 3 && (
            <span className="text-xs text-muted-foreground self-center">
              +{tags.length - 3} more
            </span>
          )}
        </div>
      )}

      <div className='flex items-end justify-between'>
        <p className='text-muted-foreground text-xs'>{displayDate}</p>

        {isInstallment && (
          <div className='flex items-center justify-center'>
            <button
              onClick={handleExpandClick}
              className='flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors'
            >
              <span>Installment details</span>
              <motion.div
                animate={{ rotate: isExpanded ? 180 : 0 }}
                transition={{ duration: 0.3 }}
              >
                <ChevronDownIcon size={14} />
              </motion.div>
            </button>
          </div>
        )}

        <div className='flex flex-col items-end ml-auto'>
          <div className='flex items-baseline justify-center gap-1'>
            <span className='text-muted-foreground font-light text-xs md:text-md'>₱</span>
            <p className='text-numeric text-foreground md:text-md lg:text-lg'>
              {isInstallment ? formattedMonthly : formattedAmount}
            </p>
          </div>
          <p className='text-muted-foreground text-xs mt-1'>{account.name}</p>
        </div>
      </div>

      <AnimatePresence>
        {isInstallment && isExpanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: MOTION_DURATION.micro, ease: 'easeInOut' }}
            className='overflow-hidden'
          >
            <div className='mt-2 p-3 bg-neutral-800 rounded-md space-y-2 text-xs'>
              <div className='flex justify-between'>
                <span className='text-muted-foreground'>Start Date:</span>
                <span className='font-medium'>{displayDate}</span>
              </div>
              <div className='flex justify-between'>
                <span className='text-muted-foreground'>Installment:</span>
                <span className='font-medium'>
                  {paidInstallments}/{installmentDuration}
                </span>
              </div>
              <div className='flex justify-between'>
                <span className='text-muted-foreground'>Remaining Installments:</span>
                <span className='font-medium'>{remainingInstallments} of {installmentDuration}</span>
              </div>
              <div className='flex justify-between'>
              <span className='text-muted-foreground'>Total Charged:</span>
              <span className='font-medium'>
                ₱{((installmentDuration! - remainingInstallments!) * parseFloat(monthlyAmount!)).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                <span className='text-muted-foreground text-xs ml-1'>
                  of ₱{parseFloat(amount).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              </span>
            </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

export default ExpenseCard