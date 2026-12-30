/**
 * Which cached expense lists a newly saved expense belongs in. Every list lives
 * under ['expenses', ...], so an optimistic insert has to look at the key: a
 * purchase today must not show up in last month or on the credit card.
 */

interface CacheableExpense {
  id: string
  date: string
  category_id: string | null
  is_ccm: boolean
}

interface ListOptions {
  period?: string
  salaryDay?: number
  limit?: number
  categoryId?: string
}

/** First and last day (yyyy-MM-dd) of a budget period. */
export type PeriodRange = (period: string, salaryDay?: number) => { from: string; to: string }

/** Unknown keys give false: that list gets the expense from the refetch instead. */
export function belongsInExpenseQuery(
  queryKey: readonly unknown[],
  expense: CacheableExpense,
  periodRange: PeriodRange
): boolean {
  const [, kind, arg] = queryKey
  const inPeriod = (period: string, salaryDay?: number) => {
    const { from, to } = periodRange(period, salaryDay)
    return expense.date >= from && expense.date <= to
  }

  if (kind == null) return true
  if (typeof kind === 'object') {
    const options = kind as ListOptions
    if (options.categoryId && options.categoryId !== expense.category_id) return false
    return options.period && options.salaryDay ? inPeriod(options.period, options.salaryDay) : true
  }

  switch (kind) {
    case 'recent':
    case 'analytics':
      return true
    case 'period': {
      const [, , , from, to] = queryKey
      if (typeof from === 'string' && typeof to === 'string') return expense.date >= from && expense.date <= to
      return typeof arg === 'string' && inPeriod(arg)
    }
    case 'ccm':
    case 'card-alerts':
      return expense.is_ccm
    default:
      return false
  }
}

/** Puts the expense where its date sorts (newest first) and keeps the list's own limit. */
export function insertExpenseByDate<T extends { date: string }>(
  list: T[],
  expense: T,
  queryKey: readonly unknown[]
): T[] {
  const at = list.findIndex((e) => e.date <= expense.date)
  const next = at === -1 ? [...list, expense] : [...list.slice(0, at), expense, ...list.slice(at)]
  const [, kind, arg] = queryKey
  const limit = kind === 'recent' ? arg : (kind as ListOptions | null | undefined)?.limit
  return typeof limit === 'number' ? next.slice(0, limit) : next
}
