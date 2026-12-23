import { differenceInCalendarDays } from 'date-fns'
import {
  formatDueDate, getCardInvoicePeriod, getInvoicePaymentDate, resolveExpenseCardId, sumCardExpenses,
  type CardInvoice, type CreditCard,
} from '@/lib/utils/credit-cards'
import type { ExpenseWithCategory } from '@/types'

/** How many days before the due date the reminder is sent and shown. */
export const INVOICE_REMINDER_DAYS = 3

/** The columns a card purchase needs here; both the app and the daily job read only these. */
export type CardPurchase = Pick<
  ExpenseWithCategory,
  'date' | 'amount' | 'credit_card_id' | 'is_group_purchase' | 'group_purchase_total'
>

export interface UpcomingInvoice {
  card: CreditCard
  /** Invoice period, YYYY-MM */
  period: string
  /** YYYY-MM-DD */
  dueDate: string
  daysLeft: number
  amount: number
  /** The amount is from the invoice, not only the purchases registered so far */
  isInvoiceAmount: boolean
}

/** Unpaid invoices due today or within the given number of days, soonest first. */
export function getUpcomingInvoices(params: {
  cards: CreditCard[]
  purchases: CardPurchase[]
  invoices: CardInvoice[]
  today: Date
  withinDays?: number
}): UpcomingInvoice[] {
  const { cards, purchases, invoices, today, withinDays = INVOICE_REMINDER_DAYS } = params
  const result: UpcomingInvoice[] = []

  for (const card of cards) {
    const byPeriod = new Map<string, CardPurchase[]>()
    for (const purchase of purchases) {
      if (resolveExpenseCardId(purchase, cards) !== card.id) continue
      const period = getCardInvoicePeriod(purchase.date, card)
      byPeriod.set(period, [...(byPeriod.get(period) ?? []), purchase])
    }
    const cardInvoices = invoices.filter((i) => i.credit_card_id === card.id)
    const periods = new Set([...byPeriod.keys(), ...cardInvoices.map((i) => i.period)])

    for (const period of periods) {
      const daysLeft = differenceInCalendarDays(getInvoicePaymentDate(period, card), today)
      if (daysLeft < 0 || daysLeft > withinDays) continue
      const invoice = cardInvoices.find((i) => i.period === period)
      if (invoice?.paid_at) continue
      const actual = Number(invoice?.actual_amount) || 0
      const amount = actual > 0 ? actual : sumCardExpenses((byPeriod.get(period) ?? []) as ExpenseWithCategory[])
      if (amount <= 0) continue
      result.push({ card, period, dueDate: formatDueDate(period, card), daysLeft, amount, isInvoiceAmount: actual > 0 })
    }
  }

  return result.sort((a, b) => a.daysLeft - b.daysLeft)
}

export function dueInWords(daysLeft: number): string {
  if (daysLeft === 0) return 'i dag'
  if (daysLeft === 1) return 'i morgon'
  return `om ${daysLeft} dagar`
}

/** Title and body for the reminder, the same in the app and as a push. */
export function invoiceReminderText(invoice: UpcomingInvoice): { title: string; body: string } {
  const amount = `${Math.round(invoice.amount).toLocaleString('sv-SE')} kr`
  return {
    title: `${invoice.card.name} förfaller ${dueInWords(invoice.daysLeft)}`,
    body: invoice.isInvoiceAmount
      ? `${amount} ska betalas.`
      : `${amount} enligt köpen i appen. Kontrollera beloppet på fakturan.`,
  }
}
