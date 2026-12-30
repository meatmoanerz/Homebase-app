import './alias-hook.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
// @ts-expect-error Node's native TypeScript runner requires the explicit extension.
import { belongsInExpenseQuery, insertExpenseByDate } from '../src/lib/utils/expense-cache.ts'

const range = (period: string) =>
  period === '2026-12' ? { from: '2026-11-25', to: '2026-12-24' } : { from: '2026-10-23', to: '2026-11-24' }
const expense = { id: 'temp_1', date: '2026-12-10', category_id: 'mat', is_ccm: false }
const belongs = (key: unknown[], e = expense) => belongsInExpenseQuery(key, e, range)

test('only the budget period the date falls in gets the expense', () => {
  assert.equal(belongs(['expenses', 'period', '2026-12']), true)
  assert.equal(belongs(['expenses', 'period', '2026-11']), false)
  assert.equal(belongs(['expenses', { period: '2026-11', salaryDay: 25 }]), false)
  assert.equal(belongs(['expenses', { period: '2026-12', salaryDay: 25 }]), true)
})

test('the first and last day belong to the period', () => {
  assert.equal(belongs(['expenses', 'period', '2026-12'], { ...expense, date: '2026-11-25' }), true)
  assert.equal(belongs(['expenses', 'period', '2026-12'], { ...expense, date: '2026-12-24' }), true)
  assert.equal(belongs(['expenses', 'period', '2026-12'], { ...expense, date: '2026-12-25' }), false)
})

test('card lists only get card purchases', () => {
  assert.equal(belongs(['expenses', 'ccm', 1]), false)
  assert.equal(belongs(['expenses', 'card-alerts']), false)
  assert.equal(belongs(['expenses', 'ccm', 1], { ...expense, is_ccm: true }), true)
})

test('category filter, unfiltered lists and unknown lists', () => {
  assert.equal(belongs(['expenses', { categoryId: 'el' }]), false)
  assert.equal(belongs(['expenses', { categoryId: 'mat' }]), true)
  assert.equal(belongs(['expenses', undefined]), true)
  assert.equal(belongs(['expenses', 'recent', 50]), true)
  assert.equal(belongs(['expenses', 'analytics', 'all']), true)
  assert.equal(belongs(['expenses', 'date-range', '2026-12-01', '2026-12-31']), false)
})

test('inserted by date, first among the same day, within the limit', () => {
  const list = [{ id: 'a', date: '2026-12-12' }, { id: 'b', date: '2026-12-10' }, { id: 'c', date: '2026-12-01' }]
  const ids = (key: unknown[], date: string) =>
    insertExpenseByDate(list, { id: 'new', date }, key).map((e: { id: string }) => e.id)
  assert.deepEqual(ids(['expenses', undefined], '2026-12-10'), ['a', 'new', 'b', 'c'])
  assert.deepEqual(ids(['expenses', undefined], '2026-11-01'), ['a', 'b', 'c', 'new'])
  assert.deepEqual(ids(['expenses', 'recent', 3], '2026-12-13'), ['new', 'a', 'b'])
})

test('loaded periods keep their own boundaries when salary day changes', () => {
  const key = ['expenses', 'period', '2026-12', '2026-11-20', '2026-12-17']
  assert.equal(belongs(key, { ...expense, date: '2026-11-22' }), true)
  assert.equal(belongs(key, { ...expense, date: '2026-12-17' }), true)
  assert.equal(belongs(key, { ...expense, date: '2026-12-19' }), false)
})

test('a Sunday payday shifts the end of the December period to Thursday', async () => {
  // Resolve the same module aliases as the app.
  const { getPeriodDates } = await import('@/lib/utils/budget-period')
  const { startDate, endDate } = getPeriodDates('2026-12', 20)
  assert.equal(startDate.toLocaleDateString('sv-SE'), '2026-11-20')
  assert.equal(endDate.toLocaleDateString('sv-SE'), '2026-12-17')
})
