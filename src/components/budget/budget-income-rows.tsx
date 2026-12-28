'use client'

import Link from 'next/link'
import { User } from 'lucide-react'
import type { PeriodIncome } from '@/lib/budget/period-incomes'
import { formatPeriodMonth } from '@/lib/utils/budget-period'

interface BudgetIncomeRowsProps {
  incomes: PeriodIncome[]
  /** Shown as a heading; leave out without a partner */
  personName?: string
  period: string
  readOnly: boolean
  onUpdate: (id: string, amount: number) => void
}

/** One person's incomes in the budget form, and whether they are the month's own or the preset ones. */
export function BudgetIncomeRows({ incomes, personName, period, readOnly, onUpdate }: BudgetIncomeRowsProps) {
  if (incomes.length === 0) return null
  const month = formatPeriodMonth(period)
  const isPreset = incomes[0].isPreset

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
        {personName ? (
          <p className="font-medium flex items-center gap-1.5">
            <User className="w-3 h-3" aria-hidden="true" /> {personName}
          </p>
        ) : <span />}
        <span>{isPreset ? 'Förinställd inkomst' : `Sparad för ${month}`}</span>
      </div>
      {incomes.map((income) => (
        <div key={income.id} className="flex items-center gap-3 p-2 rounded-lg bg-background/50">
          <span className="flex-1 text-sm truncate">{income.name}</span>
          <div className="relative w-28">
            {readOnly ? (
              <div className="w-full h-9 px-3 pr-8 text-sm rounded-lg bg-muted/30 flex items-center justify-end font-medium">
                {income.amount || 0}
              </div>
            ) : (
              <input
                type="text"
                inputMode="numeric"
                aria-label={personName ? `${income.name}, ${personName}` : income.name}
                value={income.amount || ''}
                onChange={(e) => onUpdate(income.id, parseInt(e.target.value.replace(/\D/g, ''), 10) || 0)}
                placeholder="0"
                className="w-full h-9 px-3 pr-8 text-right text-sm rounded-lg bg-muted focus:outline-none focus:ring-1 focus:ring-hb-cognac"
              />
            )}
            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">kr</span>
          </div>
        </div>
      ))}
      {isPreset && !readOnly && (
        <p className="text-xs text-muted-foreground">
          Ingen inkomst är sparad för {month}.{' '}
          <Link href={`/budget/income?period=${period}`} className="font-semibold underline">Lägg in månadens</Link>
        </p>
      )}
    </div>
  )
}
