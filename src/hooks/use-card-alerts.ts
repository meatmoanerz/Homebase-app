'use client'

import { useMemo } from 'react'
import { format, startOfDay, subDays } from 'date-fns'
import { useQuery } from '@tanstack/react-query'
import { createClient } from '@/lib/supabase/client'
import { useUser } from '@/hooks/use-user'
import { useCreditCards } from '@/hooks/use-credit-cards'
import { useCCMInvoices } from '@/hooks/use-ccm-invoices'
import { useBudgetByPeriod } from '@/hooks/use-budgets'
import { getCurrentBudgetPeriod, getPeriodProgress } from '@/lib/utils/budget-period'
import { budgetCardPart } from '@/lib/utils/budget-split'
import { getUpcomingInvoices, type CardPurchase, type UpcomingInvoice } from '@/lib/ccm/upcoming'
import { getCardPace, type CardPace } from '@/lib/ccm/pace'

/** Covers the oldest purchase on an invoice that is due now, with room to spare. */
const PURCHASE_DAYS = 100

/** Invoices due soon, and whether card purchases run ahead of the budget. */
export function useCardAlerts(): { upcoming: UpcomingInvoice[]; pace: CardPace | null } {
  const supabase = createClient()
  const { data: user } = useUser()
  const enabled = !!user?.ccm_enabled
  const salaryDay = user?.salary_day || 25
  const period = getCurrentBudgetPeriod(salaryDay)
  const { data: cards } = useCreditCards()
  const { data: invoices } = useCCMInvoices()
  const { data: budget } = useBudgetByPeriod(period.period)
  const { data: purchases } = useQuery({
    queryKey: ['expenses', 'card-alerts'],
    enabled,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('expenses')
        .select('date, amount, credit_card_id, is_group_purchase, group_purchase_total')
        .eq('is_ccm', true)
        .gte('date', format(subDays(new Date(), PURCHASE_DAYS), 'yyyy-MM-dd'))
      if (error) throw error
      return data as CardPurchase[]
    },
  })

  const from = format(period.startDate, 'yyyy-MM-dd')
  const to = format(period.endDate, 'yyyy-MM-dd')

  return useMemo(() => {
    if (!enabled || !purchases) return { upcoming: [], pace: null }
    const upcoming =
      cards && invoices
        ? getUpcomingInvoices({ cards, purchases, invoices, today: startOfDay(new Date()) })
        : []

    // The card part of every row, or the invoice row when nothing is planned by card
    const items = budget?.budget_items ?? []
    const byCard = items
      .filter((i) => !i.category?.excludes_from_expense_total)
      .reduce((sum, i) => sum + budgetCardPart(i), 0)
    const invoiceRow = items
      .filter((i) => i.category?.excludes_from_expense_total)
      .reduce((sum, i) => sum + (Number(i.amount) || 0), 0)
    const spent = purchases
      .filter((p) => p.date >= from && p.date <= to)
      .reduce((sum, p) => sum + Number(p.amount), 0)

    return {
      upcoming,
      pace: getCardPace({ spent, budget: byCard || invoiceRow, elapsed: getPeriodProgress(salaryDay) / 100 }),
    }
  }, [enabled, purchases, cards, invoices, budget, from, to, salaryDay])
}
