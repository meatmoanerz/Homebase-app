import assert from 'node:assert/strict'
import test from 'node:test'
import './alias-hook.mjs'

const { cardInvoiceBreakdown } = await import('@/lib/household/transfer-breakdown')
const { getCreditCardAmountsForBudget } = await import('@/lib/utils/credit-cards')

const card = {
  id: 'amex', user_id: 'tim', name: 'Amex', issuer: 'Amex', invoice_break_date: 2, due_day: 27,
  is_default: true, sort_order: 0, created_at: '', updated_at: '',
}
const expense = (id: string, amount: number, cost_assignment: string, extra: object = {}) => ({
  id, user_id: 'tim', date: '2026-11-15', description: id, amount, cost_assignment,
  is_ccm: true, credit_card_id: 'amex', is_group_purchase: false, category: null, ...extra,
})
const expenses = [
  expense('tims', 1000, 'personal'),
  expense('delad', 600, 'shared'),
  expense('amandas', 400, 'partner'),
  // Dinner for 500: 100 each is theirs, the other 300 is swished to Tim
  expense('middag', 200, 'shared', {
    is_group_purchase: true, group_purchase_total: 500, group_purchase_user_share: 100,
    group_purchase_partner_share: 100, group_purchase_swish_amount: 300, group_purchase_swish_recipient: 'user',
  }),
]

function partsFor(actual_amount: number) {
  return getCreditCardAmountsForBudget({
    budgetPeriod: '2027-01', cards: [card], userId: 'tim', partnerId: 'amanda', salaryDay: 25,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expenses: expenses as any,
    invoices: [{ credit_card_id: 'amex', period: '2026-12', actual_amount, paid_at: null }],
  }).parts
}
const shares = (person: 'user' | 'partner', invoice = 2600) => {
  const breakdown = cardInvoiceBreakdown(partsFor(invoice)[0], 'tim', person)
  return { breakdown, byKind: Object.fromEntries(breakdown.groups.map((g) => [g.kind, g.share])) }
}

test('each side of the invoice is made up of its groups', () => {
  assert.deepEqual(shares('user').byKind, { own: 1000, shared: 300, outlay: 400, unregistered: 50, other: 0 })
  assert.deepEqual(shares('partner').byKind, { own: 400, shared: 300, outlay: 100, unregistered: 50, other: 0 })
})

test('groups add up to the share, and both shares to the invoice', () => {
  const user = shares('user').breakdown
  const partner = shares('partner').breakdown
  for (const side of [user, partner]) {
    assert.equal(side.groups.reduce((s, g) => s + g.share, 0), side.share)
    assert.equal(side.groups.reduce((s, g) => s + g.total, 0), side.total)
  }
  assert.equal(user.share + partner.share, 2600)
})

test('what comes back by Swish is told apart from the own part', () => {
  const outlay = shares('user').breakdown.groups.find((g) => g.kind === 'outlay')
  assert.equal(outlay?.items[0].swish, 300)
  assert.equal(shares('partner').breakdown.groups.find((g) => g.kind === 'outlay')?.items[0].swish, 0)
})

test('the 2,600 invoice allocates the Swish reimbursement once to its recipient', () => {
  assert.equal(shares('user').breakdown.share, 1750)
  assert.equal(shares('partner').breakdown.share, 850)
})
