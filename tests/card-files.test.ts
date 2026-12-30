import assert from 'node:assert/strict'
import test from 'node:test'
// @ts-expect-error Node's native TypeScript runner requires the explicit extension.
import { csvToRows, parseCardRows } from '../src/lib/import/bank-parsers.ts'
// @ts-expect-error Node's native TypeScript runner requires the explicit extension.
import { reconcileInvoice } from '../src/lib/import/duplicates.ts'
// @ts-expect-error Node's native TypeScript runner requires the explicit extension.
import { getCardPace } from '../src/lib/ccm/pace.ts'

type Tx = { date: string; amount: number; description: string; bank: string }
const read = (csv: string) => parseCardRows(csvToRows(csv)) as { transactions: Tx[]; errors: string[] }

test('purchases as minus, with a balance column', () => {
  const { transactions } = read(
    'Datum;Text;Typ;Budgetgrupp;Belopp;Saldo\n2026-12-03;ICA Maxi;Köp;;-1 234,50 kr;5 000,00 kr\n2026-12-01;Retur Zalando;;;299,00 kr;6 234,50 kr\n'
  )
  assert.deepEqual(transactions.map((t) => t.amount), [1234.5, -299])
  assert.equal(transactions[0].bank, 'Kreditkort')
})

test('purchases as plus, and the payment of the invoice is left out', () => {
  const { transactions } = read(
    'Kontoutdrag Mastercard\nDatum,Bokfört,Specifikation,Ort,Valuta,Belopp\n2026-11-30,2026-12-02,SAS,STOCKHOLM,SEK,"899,00"\n2026-12-01,2026-12-01,Inbetalning,,,"-5000,00"\n2026-12-04,2026-12-05,Coop,,,"-120,00"\n'
  )
  assert.deepEqual(transactions.map((t) => [t.date, t.description, t.amount]), [
    ['2026-12-02', 'SAS', 899],
    ['2026-12-05', 'Coop', -120],
  ])
})

test('a file that cannot be read safely gives an error instead of a guess', () => {
  assert.equal(read('Datum;Text;Belopp\n2026-12-01;A;100\n2026-12-02;B;-100\n').transactions.length, 0)
  assert.equal(read('a;b;c\n1;2;3\n').transactions.length, 0)
})

test('reconciliation lists what is missing on both sides, for this invoice only', () => {
  const december = (date: string) => date >= '2026-12-01'
  const result = reconcileInvoice(
    [
      { date: '2026-11-20', amount: 10, description: 'Förra fakturan' },
      { date: '2026-12-01', amount: 100, description: 'Coop' },
      { date: '2026-12-02', amount: 100, description: 'Coop' },
      { date: '2026-12-09', amount: 50, description: 'SL' },
    ],
    [
      { date: '2026-12-01', amount: 100, description: 'Coop' },
      { date: '2026-12-05', amount: 70, description: 'Bio' },
      { date: '2026-12-20', amount: 30, description: 'Efter filens sista dag' },
    ],
    december
  )
  assert.deepEqual(result.missing.map((m: { date: string }) => m.date), ['2026-12-02', '2026-12-09'])
  assert.deepEqual(result.extra.map((m: { description: string }) => m.description), ['Bio'])
  assert.equal(result.matched, 1)
})

test('the pace warning waits for the period and allows a margin', () => {
  assert.equal(getCardPace({ spent: 400, budget: 1000, elapsed: 0.1 }), null)
  assert.equal(getCardPace({ spent: 600, budget: 1000, elapsed: 0.5 }), null)
  assert.equal(getCardPace({ spent: 700, budget: 1000, elapsed: 0.5 })?.status, 'ahead')
  assert.equal(getCardPace({ spent: 1001, budget: 1000, elapsed: 0.05 })?.status, 'over')
  assert.equal(getCardPace({ spent: 500, budget: 0, elapsed: 0.5 }), null)
})

test('refund on statement does not reconcile a purchase', () => {
  const purchase = { date: '2026-03-01', description: 'ICA', amount: 100 }
  const refund = { ...purchase, amount: -100 }
  assert.deepEqual(reconcileInvoice([refund], [purchase], () => true), {
    matched: 0, missing: [refund], extra: [purchase],
  })
})
