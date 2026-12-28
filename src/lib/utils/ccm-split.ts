import type { ExpenseWithCategory } from '@/types'

export interface PaymentSplit {
  userAmount: number
  partnerAmount: number
  unregisteredDifference: number
  registeredTotal: number
  actualInvoice: number
  hasWarning: boolean
}

/** Whose purchase it is, seen from the two of you ('outlay' = Utlägg, with its own shares). */
export type CardExpenseKind = 'user' | 'partner' | 'shared' | 'outlay'

export interface CardExpenseSplit {
  kind: CardExpenseKind
  user: number
  partner: number
  /** What the purchase adds to the invoice */
  total: number
  /** Part of the shares above that is collected from others by Swish (outlays) */
  userSwish: number
  partnerSwish: number
}

/** What each of you pays of one card purchase. */
export function splitCardExpense(expense: ExpenseWithCategory, userId: string): CardExpenseSplit {
  const ownerIsUser = expense.user_id === userId
  const amount = expense.amount
  let user = 0
  let partner = 0

  const hasStoredShares =
    expense.is_group_purchase &&
    (expense.group_purchase_user_share != null || expense.group_purchase_partner_share != null)

  if (hasStoredShares) {
    // user_share/partner_share are from the perspective of the expense owner (expense.user_id)
    const ownerShare = expense.group_purchase_user_share || 0
    const otherShare = expense.group_purchase_partner_share || 0
    user = ownerIsUser ? ownerShare : otherShare
    partner = ownerIsUser ? otherShare : ownerShare
  } else if (expense.cost_assignment === 'shared') {
    user = amount / 2
    partner = amount / 2
  } else if (expense.cost_assignment === 'personal') {
    if (ownerIsUser) user = amount
    else partner = amount
  } else if (expense.cost_assignment === 'partner') {
    // 'partner' = den andra personen relativt utgiftens ägare
    if (ownerIsUser) partner = amount
    else user = amount
  }

  if (!expense.is_group_purchase) {
    const kind = expense.cost_assignment === 'shared'
      ? 'shared'
      : (expense.cost_assignment === 'personal') === ownerIsUser ? 'user' : 'partner'
    return { kind, user, partner, total: amount, userSwish: 0, partnerSwish: 0 }
  }

  // Whoever collects the Swish payments pays that part of the invoice
  const swish = expense.group_purchase_swish_amount || 0
  const recipient = expense.group_purchase_swish_recipient
  const userSwish = recipient === 'user' ? swish : recipient === 'shared' ? swish / 2 : 0
  const partnerSwish = recipient === 'partner' ? swish : recipient === 'shared' ? swish / 2 : 0
  return {
    kind: 'outlay',
    user: user + userSwish,
    partner: partner + partnerSwish,
    total: expense.group_purchase_total || amount,
    userSwish,
    partnerSwish,
  }
}

export function calculatePaymentSplit(
  expenses: ExpenseWithCategory[],
  actualInvoiceAmount: number,
  userId: string,
  partnerId: string | null
): PaymentSplit {
  let userRegistered = 0
  let partnerRegistered = 0
  let registeredTotal = 0

  expenses.forEach((expense) => {
    const split = splitCardExpense(expense, userId)
    userRegistered += split.user
    partnerRegistered += split.partner
    registeredTotal += split.total
  })

  const unregisteredDifference = actualInvoiceAmount - registeredTotal
  // Jämför avrundat till hela kronor — samma precision som visas i UI:t.
  // Annars kan öres-diffar ge varningen "registrerat X men fakturan är X".
  const hasWarning =
    Math.round(registeredTotal) > Math.round(actualInvoiceAmount) && actualInvoiceAmount > 0

  // No partner: the whole invoice is yours, whatever the purchases are marked as
  if (!partnerId) {
    return {
      userAmount: Math.max(registeredTotal, actualInvoiceAmount),
      partnerAmount: 0,
      unregisteredDifference: Math.max(0, unregisteredDifference),
      registeredTotal,
      actualInvoice: actualInvoiceAmount,
      hasWarning,
    }
  }

  // Split unregistered difference 50/50
  const userUnregistered = unregisteredDifference > 0 ? unregisteredDifference / 2 : 0
  const partnerUnregistered = unregisteredDifference > 0 ? unregisteredDifference / 2 : 0

  return {
    userAmount: userRegistered + userUnregistered,
    partnerAmount: partnerRegistered + partnerUnregistered,
    unregisteredDifference: Math.max(0, unregisteredDifference),
    registeredTotal,
    actualInvoice: actualInvoiceAmount,
    hasWarning,
  }
}

export interface PersonRef {
  id: string
  first_name: string | null
}

/** Kort textetikett för vem transaktionen är tilldelad, t.ex. "Delad", "Tim", "Amanda", "Utlägg". */
export function getAssignmentLabel(
  expense: Pick<ExpenseWithCategory, 'is_group_purchase' | 'cost_assignment' | 'user_id'>,
  user: PersonRef,
  partner: PersonRef | null
): string {
  if (expense.is_group_purchase) return 'Utlägg'
  if (expense.cost_assignment === 'shared') return 'Delad'
  const ownerIsUser = expense.user_id === user.id
  if (expense.cost_assignment === 'personal') {
    return (ownerIsUser ? user.first_name : partner?.first_name) || 'Personlig'
  }
  // 'partner' = den andra personen relativt utgiftens ägare
  return (ownerIsUser ? partner?.first_name : user.first_name) || 'Partner'
}
