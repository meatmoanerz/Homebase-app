/** The caller must order by a unique key and propagate read errors. */
export async function readPages<T>(read: (from: number, to: number) => Promise<T[]>): Promise<T[]> {
  const rows: T[] = []
  for (;;) {
    const page = await read(rows.length, rows.length + 999)
    rows.push(...page)
    if (page.length < 1000) return rows
  }
}
