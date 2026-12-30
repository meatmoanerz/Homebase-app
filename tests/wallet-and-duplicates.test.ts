import assert from 'node:assert/strict'
import test from 'node:test'
// @ts-expect-error Node's native TypeScript runner requires the explicit extension.
import { resolveWalletBank } from '../src/lib/amex/wallet.ts'
// @ts-expect-error Node's native TypeScript runner requires the explicit extension.
import { duplicateSearchRange, matchDuplicates } from '../src/lib/import/duplicates.ts'

const amex = { issuer: 'Amex', is_default: true }
const norwegian = { issuer: 'Norwegian', is_default: false }
const other = { issuer: null, is_default: false }

test('the card name in Wallet decides the card', () => {
  assert.equal(resolveWalletBank('American Express Gold', [norwegian]), 'Amex')
  assert.equal(resolveWalletBank('SAS Amex Premium', []), 'Amex')
  assert.equal(resolveWalletBank('Bank Norwegian Visa', [amex]), 'Norwegian')
  assert.equal(resolveWalletBank('ICA Banken', [amex, other]), 'Kreditkort')
})

test('without a known name the default card is used', () => {
  assert.equal(resolveWalletBank('', [norwegian, amex]), 'Amex')
  assert.equal(resolveWalletBank(undefined, [other]), 'Kreditkort')
  assert.equal(resolveWalletBank('ICA Banken', [amex]), 'Amex')
  assert.equal(resolveWalletBank(undefined, []), 'Kreditkort')
})

const row = (date: string, amount: number, description: string, bank: string | null = 'Amex', onCreditCard = true) => ({
  date, amount, description, bank, onCreditCard,
})

test('two identical rows with one saved marks only one', () => {
  const coffee = row('2026-12-01', 45, 'Espresso House')
  assert.deepEqual(matchDuplicates([coffee, coffee], [coffee]), ['exact', null])
})

test('an Apple Pay purchase is recognised in the bank file', () => {
  const saved = [row('2026-12-01', 312.5, 'ICA Maxi')]
  assert.deepEqual(matchDuplicates([row('2026-12-03', 312.5, 'ICA MAXI LINDHAGEN STOCKHOLM')], saved), ['similar'])
  assert.deepEqual(matchDuplicates([row('2026-12-05', 312.5, 'ICA MAXI LINDHAGEN')], saved), [null])
  assert.deepEqual(matchDuplicates([row('2026-12-01', 312.51, 'ICA MAXI')], saved), [null])
})

test('similar matching never crosses cards, bank accounts or refunds', () => {
  const saved = [row('2026-12-01', 100, 'ICA')]
  assert.deepEqual(matchDuplicates([row('2026-12-01', 100, 'COOP', 'Norwegian')], saved), [null])
  assert.deepEqual(matchDuplicates([row('2026-12-01', 100, 'COOP', 'SEB', false)], saved), [null])
  assert.deepEqual(matchDuplicates([row('2026-12-01', -100, 'COOP')], saved), [null])
})

test('an exact match wins the saved purchase over a similar one', () => {
  const saved = [row('2026-12-02', 100, 'ICA')]
  assert.deepEqual(matchDuplicates([row('2026-12-01', 100, 'COOP'), row('2026-12-02', 100, 'ica')], saved), [null, 'exact'])
})

test('the search range covers purchases booked a few days apart', () => {
  assert.deepEqual(duplicateSearchRange('2026-12-01', '2026-12-31'), { from: '2026-11-28', to: '2027-01-03' })
})

test('same merchant and date cannot turn a refund into a purchase or cross known banks', () => {
  const purchase = row('2026-03-01', 100, 'ICA')
  const refund = { ...purchase, amount: -100 }
  assert.deepEqual(matchDuplicates([refund], [purchase]), [null])
  assert.deepEqual(matchDuplicates([purchase], [refund]), [null])
  assert.deepEqual(matchDuplicates([{ ...purchase, bank: 'Norwegian' }], [purchase]), [null])
})
