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
  return pairRows(rows, saved).map((pair) => pair?.kind ?? null)
}

export interface RowPair {
  kind: 'exact' | 'similar'
  /** Index in the saved list */
  saved: number
}

/** The pairing behind matchDuplicates, for those who need to know which expense matched. */
export function pairRows(rows: DuplicateRow[], saved: SavedExpense[]): (RowPair | null)[] {
  const left = saved.map((s, index) => ({ ...s, index, text: normalize(s.description), used: false }))
  const byAmount = new Map<number, typeof left>()
  for (const candidate of left) {
    const key = cents(candidate.amount)
    const group = byAmount.get(key)
    if (group) group.push(candidate)
    else byAmount.set(key, [candidate])
  }
  const result: (RowPair | null)[] = rows.map(() => null)

  rows.forEach((row, i) => {
    const hit = byAmount.get(cents(row.amount))?.find(
      (s) =>
        !s.used &&
        s.date === row.date &&
        (!row.bank || !s.bank || row.bank === s.bank) &&
        s.text === normalize(row.description)
    )
    if (!hit) return
    hit.used = true
    result[i] = { kind: 'exact', saved: hit.index }
  })

  rows.forEach((row, i) => {
    if (result[i] || !row.onCreditCard || !row.bank) return
    const hit = byAmount.get(cents(row.amount))
      ?.filter(
        (s) =>
          !s.used &&
          s.bank === row.bank &&
          daysApart(s.date, row.date) <= CARD_DATE_TOLERANCE_DAYS
      )
      .sort((a, b) => daysApart(a.date, row.date) - daysApart(b.date, row.date))[0]
    if (!hit) return
    hit.used = true
    result[i] = { kind: 'similar', saved: hit.index }
  })

  return result
}

/** Widens a date range so purchases booked a few days apart are still found. */
export function duplicateSearchRange(first: string, last: string): { from: string; to: string } {
  const shift = (date: string, days: number) =>
    new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10)
  return { from: shift(first, -CARD_DATE_TOLERANCE_DAYS), to: shift(last, CARD_DATE_TOLERANCE_DAYS) }
}

export interface StatementRow {
  date: string
  amount: number
  description: string
}

export interface ReconcileResult<S extends StatementRow> {
  /** On the statement but not registered */
  missing: StatementRow[]
  /** Registered on this invoice but not on the statement */
  extra: S[]
  matched: number
}

/**
 * Compares a card statement with what is registered on the card. Matching runs
 * against the whole card, so a purchase that was put on the invoice before or
 * after isn't reported as missing. Only rows for this invoice are reported.
 */
export function reconcileInvoice<S extends StatementRow>(
  statement: StatementRow[],
  registered: S[],
  isOnInvoice: (date: string) => boolean
): ReconcileResult<S> {
  const sameCard = { bank: 'card', onCreditCard: true }
  const pairs = pairRows(
    statement.map((r) => ({ ...r, ...sameCard })),
    registered.map((r) => ({ date: r.date, amount: r.amount, description: r.description, bank: 'card' }))
  )
  const found = new Set(pairs.flatMap((p) => (p ? [p.saved] : [])))

  // A statement only says something about the days it covers
  const dates = statement.map((r) => r.date).sort()
  const covered = (date: string) => dates.length > 0 && date >= dates[0] && date <= dates[dates.length - 1]

  return {
    missing: statement.filter((r, i) => !pairs[i] && isOnInvoice(r.date)),
    extra: registered.filter((r, i) => !found.has(i) && isOnInvoice(r.date) && covered(r.date)),
    matched: statement.filter((r, i) => pairs[i] && isOnInvoice(r.date)).length,
  }
}
