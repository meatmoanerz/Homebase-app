import test from 'node:test'
import assert from 'node:assert/strict'
// @ts-expect-error Node's native TypeScript runner requires the explicit extension.
import { readPages } from '../src/lib/utils/read-pages.ts'

for (const size of [999, 1000, 1001]) {
  test(`all ${size} rows are read exactly once`, async () => {
    const source = Array.from({ length: size }, (_, i) => i)
    assert.deepEqual(await readPages(async (from, to) => source.slice(from, to + 1)), source)
  })
}

test('a failed second page never returns an incomplete balance', async () => {
  await assert.rejects(readPages(async from => {
    if (from) throw new Error('offline')
    return Array(1000).fill(1)
  }), /offline/)
})
