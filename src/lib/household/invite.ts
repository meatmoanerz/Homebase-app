import type { SupabaseClient } from '@supabase/supabase-js'
import { generateInviteCode, INVITE_TTL_MS } from '@/lib/onboarding/invite-code'
import type { Transfer, TransferMode } from '@/lib/household/person'

// The invite functions are not in the generated types.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Client = SupabaseClient<any, any, any>

export interface InvitePreview {
  inviter_name: string
  /** Name of the person without an account that this invite replaces, if any */
  person_name: string | null
  transfer_mode: TransferMode | null
  transfer_from: string | null
  expense_count: number
}

const JOIN_ERRORS: Record<string, string> = {
  invalid_or_expired_code: 'Koden finns inte eller har gått ut. Be din partner skapa en ny.',
  cannot_join_own_invite: 'Det där är din egen kod. Ange koden du fått av din partner.',
  already_connected: 'Någon av er är redan kopplad till en partner.',
  has_managed_person: 'Du har lagt till en person utan konto. Ta bort den under Mer › Partner och försök igen.',
}

export function inviteErrorText(code: string): string {
  return JOIN_ERRORS[code] ?? 'Kunde inte koppla ihop er. Försök igen.'
}

/** Replaces the user's pending invite with a new code, valid for 24 hours. */
export async function createInvite(supabase: Client, userId: string, transfer: Transfer | null): Promise<string> {
  await supabase.from('partner_connections').delete().eq('initiated_by', userId).eq('status', 'pending')

  const code = generateInviteCode()
  const { error } = await supabase.from('partner_connections').insert({
    user1_id: userId,
    user2_id: userId, // Placeholder until the partner joins
    initiated_by: userId,
    invite_code: code,
    status: 'pending',
    expires_at: new Date(Date.now() + INVITE_TTL_MS).toISOString(),
    ...(transfer ? { transfer_mode: transfer.mode, transfer_from: transfer.mode === 'date' ? transfer.from : null } : {}),
  })
  if (error) throw error
  return code
}

/** Reads what a code means without using it. Throws an error code from JOIN_ERRORS. */
export async function previewInvite(supabase: Client, code: string): Promise<InvitePreview> {
  const { data, error } = await supabase.rpc('preview_partner_invite', { p_invite_code: code.trim().toUpperCase() })
  if (error || !data?.success) throw new Error(data?.error ?? 'server_error')
  return data as InvitePreview
}

/** There is something to take over, so the new user should choose first. */
export function offersTakeover(preview: InvitePreview): boolean {
  return preview.expense_count > 0 || preview.transfer_mode === 'all' || preview.transfer_mode === 'date'
}

export async function joinInvite(
  supabase: Client, code: string, userId: string, takeOver: boolean
): Promise<{ movedExpenses: number }> {
  const { data, error } = await supabase.rpc('join_partner_connection', {
    p_invite_code: code.trim().toUpperCase(),
    p_user_id: userId,
    p_take_over: takeOver,
  })
  if (error || !data?.success) throw new Error(data?.error ?? 'server_error')
  return { movedExpenses: Number(data.moved_expenses) || 0 }
}
