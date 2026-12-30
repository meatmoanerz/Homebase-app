// Disposable PostgreSQL. Deliberately no database URL, production fixtures or network.
import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'

const read = path => readFileSync(new URL('../../' + path, import.meta.url), 'utf8')
const db = new PGlite()
try {
  const initial = read('supabase/migrations/20240101000000_initial.sql')
  const tables = initial.slice(initial.indexOf('CREATE TABLE budgets'), initial.indexOf(');', initial.indexOf('CREATE TABLE expenses')) + 2)
  // Read the policies themselves, so changes to the product rules affect this test.
  const policy = (file, name) => {
    const sql = read('supabase/migrations/' + file)
    const start = sql.indexOf('CREATE POLICY ' + name)
    if (start < 0) throw new Error('Missing policy ' + name)
    return sql.slice(start, sql.indexOf(';', start) + 1)
  }
  await db.exec([
    read('tests/postgres/base.sql'),
    ...initial.match(/CREATE TYPE .*;/g),
    tables,
    read('tests/postgres/extensions.sql'),
    policy('20261224120000_person_without_account.sql', 'expenses_select'),
    policy('20240101000019_rls_performance_optimization.sql', '"expenses_delete"'),
    read('supabase/migrations/20261228120000_atomic_finance.sql'),
    read('supabase/migrations/20261228121000_review_and_lists.sql'),
  ].join('\n'))
  for (const test of ['atomic-writes', 'review-and-lists', 'expense-ownership']) {
    await db.exec(read('tests/' + test + '.sql'))
    console.log(test, 'passed')
  }
} finally {
  await db.close()
}
