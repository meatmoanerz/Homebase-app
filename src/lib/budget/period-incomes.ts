/** An income row in the budget form. */
export interface PeriodIncome {
  id: string
  name: string
  amount: number
  isUser: boolean
  /** The preset income from the profile: nothing is saved for this person in the period */
  isPreset: boolean
}

interface SavedIncome {
  id: string
  name: string
  amount: number
}

/** An amount typed in the budget form, and the source amount it replaced. */
export interface IncomeEdit {
  amount: number
  base: number
}

export type IncomeEdits = Record<string, IncomeEdit>

/**
 * What each person budgets with: the incomes saved for the period, else that
 * person's preset incomes. Decided per person, so one of you having saved the
 * month doesn't drop the other one's income to nothing.
 */
export function resolvePeriodIncomes(
  saved: (SavedIncome & { is_own: boolean })[],
  presetUser: SavedIncome[],
  presetPartner: SavedIncome[]
): PeriodIncome[] {
  const forPerson = (isUser: boolean, preset: SavedIncome[]): PeriodIncome[] => {
    const own = saved.filter((i) => i.is_own === isUser)
    const isPreset = own.length === 0
    return (isPreset ? preset : own).map((i) => ({
      id: i.id,
      name: i.name,
      amount: Number(i.amount) || 0,
      isUser,
      isPreset,
    }))
  }
  return [...forPerson(true, presetUser), ...forPerson(false, presetPartner)]
}

/** Typed amounts on top of the source. An edit lapses when the income it replaced has been changed since. */
export function applyIncomeEdits(incomes: PeriodIncome[], edits: IncomeEdits): PeriodIncome[] {
  return incomes.map((income) => {
    const edit = edits[income.id]
    return edit && edit.base === income.amount ? { ...income, amount: edit.amount } : income
  })
}

/**
 * Edits from a stored draft. Drafts used to hold every income as a list, with
 * no way to tell a typed amount from a copied one; those are left out.
 */
export function readIncomeEdits(value: unknown): IncomeEdits {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  return Object.fromEntries(
    Object.entries(value as Record<string, Partial<IncomeEdit>>).filter(
      ([, edit]) => typeof edit?.amount === 'number' && typeof edit?.base === 'number'
    )
  ) as IncomeEdits
}
