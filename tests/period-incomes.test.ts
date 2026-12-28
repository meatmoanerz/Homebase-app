import assert from 'node:assert/strict'
import test from 'node:test'
// @ts-expect-error Node's native TypeScript runner requires the explicit extension.
import { applyIncomeEdits, readIncomeEdits, resolvePeriodIncomes } from '../src/lib/budget/period-incomes.ts'

type Row = { id: string; amount: number; isUser: boolean; isPreset: boolean }
const presetTim = [{ id: 'p-tim', name: 'Lön', amount: 30000 }]
const presetAmanda = [{ id: 'p-amanda', name: 'Lön', amount: 28000 }]
const tim = { id: 'm-tim', name: 'Lön', amount: 31000, is_own: true }
const amanda = [
  { id: 'm-amanda', name: 'Lön', amount: 29000, is_own: false },
  { id: 'm-fp', name: 'Föräldrapenning', amount: 1000, is_own: false },
]
const brief = (rows: Row[]) => rows.map((r) => [r.id, r.amount, r.isPreset])

test('the incomes saved for the month win over the preset ones', () => {
  assert.deepEqual(brief(resolvePeriodIncomes([tim, ...amanda], presetTim, presetAmanda)), [
    ['m-tim', 31000, false], ['m-amanda', 29000, false], ['m-fp', 1000, false],
  ])
})

test('the one who has not saved the month falls back alone', () => {
  assert.deepEqual(brief(resolvePeriodIncomes([tim], presetTim, presetAmanda)), [
    ['m-tim', 31000, false], ['p-amanda', 28000, true],
  ])
})

test('a typed amount stays until the saved income changes', () => {
  const edits = { 'm-tim': { amount: 33000, base: 31000 } }
  assert.equal(applyIncomeEdits(resolvePeriodIncomes([tim], [], []), edits)[0].amount, 33000)
  assert.equal(applyIncomeEdits(resolvePeriodIncomes([{ ...tim, amount: 32000 }], [], []), edits)[0].amount, 32000)
})

test('old drafts, which copied every income, do not override anything', () => {
  assert.deepEqual(readIncomeEdits([{ id: 'p-tim', amount: 30000 }]), {})
  assert.deepEqual(readIncomeEdits({ a: { amount: 1, base: 2 }, b: { amount: 1 } }), { a: { amount: 1, base: 2 } })
})
