export interface DuplicateRow {
  date: string
  amount: number
  description: string
  bank: string | null
  onCreditCard: boolean
}

export interface SavedExpense {
  date: string
  amount: number
  description: string
  bank: string | null
}

export type DuplicateKind = 'exact' | 'similar' | null

/** Apple Pay reports the purchase day, the bank file sometimes the booking day. */
const CARD_DATE_TOLERANCE_DAYS = 3

function normalize(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, ' ')
}

function cents(amount: number): number {
  return Math.round(amount * 100)
}

function daysApart(a: string, b: string): number {
  return Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000
}

/**
 * Finds file rows that are already saved. Each saved expense can only match
 * one row, so two identical coffees with one saved marks a single row.
 *
 * - exact: same date, amount and text
 * - similar: a card purchase with the same amount on the same card within a few
 *   days, but another text. That is what a purchase looks like when it first
 *   came in through Apple Pay ("ICA Maxi") and then shows up in the bank's
 *   file ("ICA MAXI LINDHAGEN STOCKHOLM").
 */
export function matchDuplicates(rows: DuplicateRow[], saved: SavedExpense[]): DuplicateKind[] {
  const left = saved.map((s) => ({ ...s, text: normalize(s.description), used: false }))
  const result: DuplicateKind[] = rows.map(() => null)

  rows.forEach((row, i) => {
    const hit = left.find(
      (s) =>
        !s.used &&
        s.date === row.date &&
        Math.abs(cents(s.amount)) === Math.abs(cents(row.amount)) &&
        s.text === normalize(row.description)
    )
    if (!hit) return
    hit.used = true
    result[i] = 'exact'
  })

  rows.forEach((row, i) => {
    if (result[i] || !row.onCreditCard || !row.bank) return
    const hit = left
      .filter(
        (s) =>
          !s.used &&
          s.bank === row.bank &&
          cents(s.amount) === cents(row.amount) &&
          daysApart(s.date, row.date) <= CARD_DATE_TOLERANCE_DAYS
      )
      .sort((a, b) => daysApart(a.date, row.date) - daysApart(b.date, row.date))[0]
    if (!hit) return
    hit.used = true
    result[i] = 'similar'
  })

  return result
}

/** Widens a date range so purchases booked a few days apart are still found. */
export function duplicateSearchRange(first: string, last: string): { from: string; to: string } {
  const shift = (date: string, days: number) =>
    new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10)
  return { from: shift(first, -CARD_DATE_TOLERANCE_DAYS), to: shift(last, CARD_DATE_TOLERANCE_DAYS) }
}
