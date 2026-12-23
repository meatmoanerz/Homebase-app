/** Warn only when card spending is this much ahead of the calendar (share of the budget). */
const MARGIN = 0.15
/** The first days say little: rent-like purchases often land at once. */
const MIN_ELAPSED = 0.25

export interface CardPace {
  status: 'over' | 'ahead'
  spent: number
  budget: number
  /** Share of the card budget that is used, in whole percent */
  usedPercent: number
  /** Share of the period that has passed, in whole percent */
  elapsedPercent: number
}

/**
 * Compares card purchases with the card part of the budget. Returns null when
 * all is well or when there is no card budget to compare with.
 */
export function getCardPace(params: { spent: number; budget: number; elapsed: number }): CardPace | null {
  const { spent, budget } = params
  if (budget <= 0 || spent <= 0) return null
  const elapsed = Math.min(Math.max(params.elapsed, 0), 1)
  const used = spent / budget
  const base = {
    spent, budget,
    usedPercent: Math.round(used * 100),
    elapsedPercent: Math.round(elapsed * 100),
  }
  if (spent > budget) return { status: 'over', ...base }
  if (elapsed >= MIN_ELAPSED && used - elapsed > MARGIN) return { status: 'ahead', ...base }
  return null
}

export function cardPaceText(pace: CardPace): { title: string; body: string } {
  const kr = (n: number) => `${Math.round(n).toLocaleString('sv-SE')} kr`
  return pace.status === 'over'
    ? {
        title: 'Kortköpen är över budgeten',
        body: `Kortköpen är uppe i ${kr(pace.spent)}. Budgeten för perioden är ${kr(pace.budget)}.`,
      }
    : {
        title: 'Kortköpen går fortare än budgeten',
        body: `${pace.usedPercent} % av kortbudgeten är använd, men bara ${pace.elapsedPercent} % av perioden har gått.`,
      }
}
