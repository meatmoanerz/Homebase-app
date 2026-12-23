import { randomUUID } from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { createClient, createServiceClient } from '@/lib/supabase/server'
import { MANAGED_PERSON_DOMAIN, isTransferMode } from '@/lib/household/person'

/**
 * Adds a person without an account to the household. The person becomes a real
 * profile that can never sign in, so everything built for a connected partner
 * works unchanged. See supabase/migrations/20261224120000.
 */
export async function POST(request: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })

  const body = await request.json().catch(() => null) as
    | { firstName?: unknown; transferMode?: unknown; transferFrom?: unknown }
    | null
  const firstName = typeof body?.firstName === 'string' ? body.firstName.trim() : ''
  if (!firstName || firstName.length > 60) {
    return NextResponse.json({ error: 'invalid_name' }, { status: 400 })
  }
  const transferMode = isTransferMode(body?.transferMode) ? body.transferMode : 'all'
  const transferFrom =
    transferMode === 'date' && typeof body?.transferFrom === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.transferFrom)
      ? body.transferFrom
      : null
  if (transferMode === 'date' && !transferFrom) {
    return NextResponse.json({ error: 'invalid_date' }, { status: 400 })
  }

  // The new columns and functions are not in the generated types.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const admin = createServiceClient() as any

  // Someone removed earlier comes back with their incomes instead of starting over.
  const { data: earlier } = await admin
    .from('profiles')
    .select('id, first_name')
    .eq('managed_by', user.id) as { data: { id: string; first_name: string }[] | null }
  const known = earlier?.find((p) => p.first_name.toLowerCase() === firstName.toLowerCase())

  let personId = known?.id ?? null
  if (!personId) {
    // Confirmed from the start so that no e-mail is sent; the address cannot
    // receive any, and the ban stops every way of signing in.
    const { data, error } = await admin.auth.admin.createUser({
      email: `${randomUUID()}@${MANAGED_PERSON_DOMAIN}`,
      email_confirm: true,
      ban_duration: '876000h',
      user_metadata: { first_name: firstName },
    })
    if (error || !data?.user) {
      console.error('Create person failed:', error?.message)
      return NextResponse.json({ error: 'server_error' }, { status: 500 })
    }
    personId = data.user.id as string
  }

  const { error: rpcError } = await admin.rpc('create_managed_person', {
    p_owner: user.id,
    p_person: personId,
    p_first_name: firstName,
    p_transfer_mode: transferMode,
    p_transfer_from: transferFrom,
  })

  if (rpcError) {
    if (!known) await admin.auth.admin.deleteUser(personId)
    const connected = String(rpcError.message).includes('already_connected')
    if (!connected) console.error('Connect person failed:', rpcError.message)
    return NextResponse.json(
      { error: connected ? 'already_connected' : 'server_error' },
      { status: connected ? 409 : 500 }
    )
  }

  return NextResponse.json({ personId, firstName })
}
