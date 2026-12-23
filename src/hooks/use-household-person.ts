'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { createClient } from '@/lib/supabase/client'
import type { Transfer } from '@/lib/household/person'

export async function addHouseholdPerson(firstName: string, transfer: Transfer): Promise<void> {
  const response = await fetch('/api/partner/person', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ firstName, transferMode: transfer.mode, transferFrom: transfer.from }),
  })
  if (response.ok) return
  const body = await response.json().catch(() => ({}))
  throw new Error(body.error || 'server_error')
}

/** Add someone in the household who has no account of their own. */
export function useAddHouseholdPerson() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ firstName, transfer }: { firstName: string; transfer: Transfer }) =>
      addHouseholdPerson(firstName, transfer),
    onSuccess: async (_, { firstName }) => {
      // Budgets, splits and labels all depend on who is in the household
      await queryClient.invalidateQueries()
      toast.success(`${firstName.trim()} är tillagd`)
    },
    onError: (error) => {
      toast.error(
        error.message === 'already_connected'
          ? 'Du har redan någon i hushållet'
          : 'Kunde inte lägga till personen. Försök igen.'
      )
    },
  })
}

export function useRenameHouseholdPerson() {
  const supabase = createClient()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (firstName: string) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any).rpc('rename_managed_person', { p_first_name: firstName })
      if (error || !data) throw error ?? new Error('not_renamed')
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries()
      toast.success('Namnet är ändrat')
    },
    onError: () => toast.error('Kunde inte ändra namnet. Försök igen.'),
  })
}
