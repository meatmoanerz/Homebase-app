import type { SharedAccountSummary } from '@/lib/household/shared-account'
import { splitCardExpense } from '@/lib/utils/ccm-split'
import type { CreditCardBudgetPart } from '@/lib/utils/credit-cards'

export type Person = 'user' | 'partner'

export interface BreakdownRow {
  id: string
  name: string
  /** What it costs the two of you */
  total: number
  /** What this person pays of it */
  share: number
  /** Paid by card and not part of this deposit */
  cardAmount: number
  rule: 'half' | 'income' | 'manual'
}

/** The shared-account rows from one person's side, largest share first. */
export function personRows(summary: SharedAccountSummary, person: Person): BreakdownRow[] {
  return summary.rows
    .filter((row) => row.amount > 0)
    .map((row) => ({
      id: row.categoryId,
      name: row.name,
      total: row.amount,
      share: row[person],
      cardAmount: row.cardAmount,
      rule: row.explicit ? 'manual' as const : row.byIncome ? 'income' as const : 'half' as const,
    }))
    .sort((a, b) => b.share - a.share)
}

/**
 * own           this person's purchases, paid in full
 * shared        split in half
 * outlay        Utlägg: own part plus what this person collects by Swish
 * unregistered  on the invoice but not in Homebase, split in half
 * other         the other person's purchases, 0 kr for this one
 */
export type CardGroupKind = 'own' | 'shared' | 'outlay' | 'unregistered' | 'other'

export interface CardGroupItem {
  id: string
  name: string
  date: string
  total: number
  share: number
  /** Of the share: money this person gets back by Swish */
  swish: number
}

export interface CardGroup {
  kind: CardGroupKind
  total: number
  share: number
  items: CardGroupItem[]
}

export interface CardInvoiceBreakdown {
  id: string
  name: string
  invoicePeriod: string
  total: number
  share: number
  groups: CardGroup[]
}

const GROUP_ORDER: CardGroupKind[] = ['own', 'shared', 'outlay', 'unregistered', 'other']

/** How one person's part of a card invoice adds up. Same split as Kreditkort and the budget row. */
export function cardInvoiceBreakdown(part: CreditCardBudgetPart, userId: string, person: Person): CardInvoiceBreakdown {
  const groups = new Map<CardGroupKind, CardGroup>()
  const group = (kind: CardGroupKind) => {
    const existing = groups.get(kind)
    if (existing) return existing
    const created: CardGroup = { kind, total: 0, share: 0, items: [] }
    groups.set(kind, created)
    return created
  }

  let registered = 0
  for (const expense of part.expenses) {
    const split = splitCardExpense(expense, userId)
    registered += split.total
    const kind: CardGroupKind =
      split.kind === 'shared' || split.kind === 'outlay' ? split.kind : split.kind === person ? 'own' : 'other'
    const target = group(kind)
    target.total += split.total
    target.share += split[person]
    target.items.push({
      id: expense.id,
      name: expense.description || expense.category?.name || 'Köp',
      date: expense.date,
      total: split.total,
      share: split[person],
      swish: person === 'user' ? split.userSwish : split.partnerSwish,
    })
  }

  // Under a krona is rounding, not a missing purchase
  const unregistered = part.amount - registered
  if (unregistered >= 1) {
    const target = group('unregistered')
    target.total = unregistered
    target.share = unregistered / 2
  }

  for (const g of groups.values()) g.items.sort((a, b) => b.share - a.share || b.total - a.total)

  return {
    id: `${part.card.id}-${part.invoicePeriod}`,
    name: part.card.name,
    invoicePeriod: part.invoicePeriod,
    total: part.amount,
    share: person === 'user' ? part.userAmount : part.partnerAmount,
    groups: GROUP_ORDER.flatMap((kind) => groups.get(kind) ?? []),
  }
}
