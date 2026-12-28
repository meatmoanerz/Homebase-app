'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createClient } from '@/lib/supabase/client'
import type { BankFreshnessRow } from '@/lib/import/freshness'

/**
 * Per person and bank: latest transaction and last upload from a bank file
 * (files where every row was already saved count too, see useLogBankFile),
 * for the household (RLS shows own and partner's rows). Under ['dashboard'] so
 * it refreshes when expenses are added.
 */
export function useImportFreshness(enabled = true) {
  const supabase = createClient()

  return useQuery({
    queryKey: ['dashboard', 'import-freshness'],
    enabled,
    queryFn: async (): Promise<BankFreshnessRow[]> => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any).rpc('import_freshness')
      if (error) throw error
      return (data as BankFreshnessRow[]) || []
    },
    staleTime: 60_000,
  })
}

/**
 * Remembers that a bank file has been read in. Saved rows alone don't tell: a
 * file whose purchases were all here already leaves none. One log row per bank.
 */
export function useLogBankFile() {
  const supabase = createClient()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (rows: { bank: string | null; date: string }[]) => {
      const datesByBank = new Map<string, string[]>()
      for (const row of rows) {
        if (!row.bank || !row.date) continue
        datesByBank.set(row.bank, [...(datesByBank.get(row.bank) ?? []), row.date])
      }
      if (datesByBank.size === 0) return
      const uploads = Array.from(datesByBank, ([bank, dates]) => {
        dates.sort()
        return { bank, first_date: dates[0], last_date: dates[dates.length - 1], row_count: dates.length }
      })
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase.from('bank_file_uploads' as any) as any).insert(uploads)
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['dashboard', 'import-freshness'] })
    },
    // The purchases are saved either way; at worst the reminder stays
    onError: (error) => console.error('Could not log the bank file:', error),
  })
}
