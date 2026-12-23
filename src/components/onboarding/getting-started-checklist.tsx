'use client'

import Link from 'next/link'
import { motion } from 'framer-motion'
import { Check, ChevronRight, X } from 'lucide-react'
import { useUser } from '@/hooks/use-user'
import { useIncomes } from '@/hooks/use-incomes'
import { useBudgets } from '@/hooks/use-budgets'
import { useRecentExpenses } from '@/hooks/use-expenses'
import { useHasIncomeForCurrentPeriod } from '@/hooks/use-monthly-incomes'
import { useIntros, useMarkIntroSeen } from '@/hooks/use-modules'
import { useCreditCards } from '@/hooks/use-credit-cards'
import { useIsInstalled } from '@/hooks/use-installed'
import { cn } from '@/lib/utils/cn'

const CHECKLIST_KEY = 'checklist'

interface Item {
  id: string
  title: string
  body: string
  href?: string
  done: boolean
}

/**
 * "Kom igång" on the overview for new users. Each item ticks itself off from
 * real data, and the card disappears when everything is done or dismissed.
 */
export function GettingStartedChecklist() {
  const { data: user } = useUser()
  const { ready, hasSeen } = useIntros()
  const markSeen = useMarkIntroSeen()
  const { data: incomes, isLoading: incomesLoading } = useIncomes()
  const { data: budgets, isLoading: budgetsLoading } = useBudgets()
  const { data: expenses, isLoading: expensesLoading } = useRecentExpenses(1)
  const { data: hasPeriodIncome } = useHasIncomeForCurrentPeriod()
  const installed = useIsInstalled()
  const { data: cards } = useCreditCards()

  if (!user || !ready || hasSeen(CHECKLIST_KEY)) return null
  if (incomesLoading || budgetsLoading || expensesLoading) return null

  const items: Item[] = [
    {
      id: 'income',
      title: 'Lägg in din lön',
      body: 'Så vet budgeten hur mycket du har att fördela',
      href: '/budget/income',
      done: !!hasPeriodIncome || (incomes ?? []).some((i) => i.user_id === user.id),
    },
    // Only for those who chose credit cards during onboarding
    ...(user.ccm_enabled
      ? [
          {
            id: 'card',
            title: 'Lägg till ditt kreditkort',
            body: 'Så ser du vad nästa faktura blir',
            href: '/settings/ccm',
            done: (cards ?? []).length > 0,
          },
        ]
      : []),
    {
      id: 'expense',
      title: 'Lägg in eller importera utgifter',
      body: 'Skriv in ett köp eller läs in en fil från banken',
      href: '/import',
      done: (expenses ?? []).length > 0,
    },
    {
      id: 'budget',
      title: 'Skapa din första budget',
      body: 'Bestäm vad varje kategori får kosta den här perioden',
      href: '/budget/new',
      done: (budgets ?? []).length > 0,
    },
    {
      id: 'install',
      title: 'Lägg Homebase på hemskärmen',
      body: 'Öppnas som en app och kan skicka påminnelser',
      href: '/settings/install',
      done: installed,
    },
  ]

  const doneCount = items.filter((i) => i.done).length
  if (doneCount === items.length) return null

  const dismiss = () => markSeen.mutate({ userId: user.id, key: CHECKLIST_KEY })

  return (
    <motion.section initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} aria-labelledby="getting-started-title">
      <div className="flex items-baseline justify-between pb-2 pr-1">
        <h2 id="getting-started-title" className="px-1 text-[13px] font-medium">
          Kom igång
        </h2>
        <div className="flex items-center gap-2">
          <span className="text-[12px] text-muted-foreground">
            {doneCount} av {items.length} klart
          </span>
          <button
            type="button"
            onClick={dismiss}
            className="p-1 -m-1 rounded-md text-muted-foreground hover:text-foreground"
            aria-label="Dölj Kom igång"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
      <div className="rounded-[24px] bg-surface divide-y divide-surface-line overflow-hidden">
        {items.map((item) => {
          const content = (
            <>
              <span
                className={cn(
                  'w-6 h-6 rounded-full border grid place-items-center shrink-0',
                  item.done ? 'bg-hb-green border-hb-green text-white' : 'border-muted-foreground/40'
                )}
                aria-hidden="true"
              >
                {item.done && <Check className="w-3.5 h-3.5" />}
              </span>
              <span className="flex-1 min-w-0 text-left">
                <span className={cn('block text-[14px] font-medium', item.done && 'line-through text-muted-foreground')}>
                  {item.title}
                </span>
                {!item.done && <span className="block text-[12px] text-muted-foreground">{item.body}</span>}
              </span>
              {!item.done && <ChevronRight className="w-4 h-4 text-muted-foreground/60 shrink-0" />}
              <span className="sr-only">{item.done ? '(klart)' : '(inte klart)'}</span>
            </>
          )
          const rowClass = 'w-full flex items-center gap-3 px-4 py-3 hover:bg-surface-hover transition-colors'

          return item.done || !item.href ? (
            <div key={item.id} className={rowClass}>
              {content}
            </div>
          ) : (
            <Link key={item.id} href={item.href} className={rowClass}>
              {content}
            </Link>
          )
        })}
      </div>
    </motion.section>
  )
}
