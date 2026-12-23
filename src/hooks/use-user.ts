'use client'

import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { createClient } from '@/lib/supabase/client'
import { toast } from 'sonner'
import type { Profile } from '@/types'

export function useUser() {
  const supabase = createClient()

  // Auth changes (sign-in, sign-out, account switch) are handled centrally
  // by AuthSessionGuard, which clears or refreshes the cache.
  return useQuery({
    queryKey: ['user'],
    queryFn: async () => {
      // The session is read from the cookie (no network round trip unless it
      // needs refreshing). The middleware has already verified it on page
      // load, and RLS checks the token on every query.
      const { data: { session }, error: authError } = await supabase.auth.getSession()

      if (authError) {
        console.error('Auth error:', authError)
        return null
      }

      const user = session?.user
      if (!user) {
        return null
      }

      // Then get the profile
      const { data: profile, error: profileError } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', user.id)
        .maybeSingle()  // Use maybeSingle instead of single to avoid error on no results

      if (profileError) {
        console.error('Profile fetch error:', profileError)
        // If profile doesn't exist, return a minimal profile from auth
        return {
          id: user.id,
          email: user.email || '',
          first_name: user.user_metadata?.first_name || user.email?.split('@')[0] || '',
          last_name: user.user_metadata?.last_name || '',
          salary_day: 25,
          onboarding_completed: false,
          currency: 'SEK',
          language: 'sv',
          theme: 'light',
          ccm_enabled: false,
          ccm_invoice_break_date: 1,
          avatar_url: null,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        } as Profile
      }

      if (!profile) {
        // Profile doesn't exist yet - return minimal profile
        return {
          id: user.id,
          email: user.email || '',
          first_name: user.user_metadata?.first_name || user.email?.split('@')[0] || '',
          last_name: user.user_metadata?.last_name || '',
          salary_day: 25,
          onboarding_completed: false,
          currency: 'SEK',
          language: 'sv',
          theme: 'light',
          ccm_enabled: false,
          ccm_invoice_break_date: 1,
          avatar_url: null,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        } as Profile
      }

      return profile as Profile
    },
    staleTime: 5 * 60 * 1000, // 5 minutes
    retry: 1,
  })
}

/** Turn the credit card manager (CCM) on or off for the current user. */
export function useSetCCMEnabled() {
  const supabase = createClient()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async ({ userId, enabled }: { userId: string; enabled: boolean }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase as any)
        .from('profiles')
        .update({ ccm_enabled: enabled })
        .eq('id', userId)
      if (error) throw error
    },
    onMutate: async ({ enabled }) => {
      await queryClient.cancelQueries({ queryKey: ['user'] })
      const previous = queryClient.getQueryData<Profile | null>(['user'])
      if (previous) queryClient.setQueryData<Profile>(['user'], { ...previous, ccm_enabled: enabled })
      return { previous }
    },
    onSuccess: (_data, { enabled }) => {
      toast.success(enabled ? 'Kreditkort är påslaget' : 'Kreditkort är avstängt')
    },
    onError: (_error, _vars, context) => {
      if (context?.previous) queryClient.setQueryData(['user'], context.previous)
      toast.error('Kunde inte spara inställningen')
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['user'] })
    },
  })
}

export function usePartner() {
  return useQuery({
    queryKey: ['partner'],
    queryFn: async () => {
      const response = await fetch('/api/partner', { cache: 'no-store' })
      const data = await response.json()

      // An error is not the same as "no partner": null is only returned when
      // the user is known to be on their own (see useDefaultAssignment).
      if (data.error) throw new Error(data.error)

      return (data.partner ?? null) as Profile | null
    },
    staleTime: 10 * 60 * 1000 // 10 min — sällan ändrad,
  })
}

/**
 * The assignment to save. Without a partner there is no one to share with, so
 * "shared" is stored as the user's own; otherwise the expense would be split
 * in half the day a partner joins, and card invoices would be split already now.
 */
export function assignmentToSave<T extends string | null | undefined>(
  queryClient: QueryClient,
  assignment: T
): T | 'personal' {
  const solo = queryClient.getQueryData(['partner']) === null
  return solo && assignment === 'shared' ? 'personal' : assignment
}

export function usePartnerConnection() {
  return useQuery({
    queryKey: ['partner-connection'],
    queryFn: async () => {
      const response = await fetch('/api/partner', { cache: 'no-store' })
      const data = await response.json()
      
      if (data.error) {
        console.error('usePartnerConnection: API error:', data.error)
        return null
      }
      
      return data.connection || null
    },
    staleTime: 10 * 60 * 1000 // 10 min — sällan ändrad,
  })
}
