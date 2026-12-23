import { createHash } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/server'
import { normalizeMerchant, parseWalletAmount, resolveWalletBank, stockholmToday } from '@/lib/amex/wallet'

export const runtime = 'nodejs'

// Receives one Apple Pay purchase from the iPhone Shortcuts "Plånbok"
// automation and puts it in the card's autoimport inbox for review.
// The token identifies the phone, and through it the one user the purchase
// belongs to. Nothing in the request can point it at another account.
//
// POST /api/wallet/kort (any credit card, recognised by its Wallet name)
// Body (JSON or form): { nyckel, handlare, belopp, kort }
//
// Shortcuts made before that keep working:
// POST /api/wallet/amex | /api/wallet/norwegian
// Authorization: Bearer <device token>
// Body: { merchant, amount }
//
// A request with a valid key but no purchase is a test run from the Shortcuts
// editor: it is answered with "works" and saves nothing.

const DOUBLE_FIRE_WINDOW_MS = 2 * 60 * 1000

// URL-segment → expenses.bank. Bank-värdet styr vilket kreditkort utgiften får i CCM.
const ANY_CARD = 'kort'
const WALLET_CARDS: Record<string, string> = {
  amex: 'Amex',
  norwegian: 'Norwegian',
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}

async function readBody(request: NextRequest): Promise<Record<string, unknown>> {
  const contentType = request.headers.get('content-type') ?? ''
  if (contentType.includes('application/json')) {
    return asRecord(await request.json().catch(() => null))
  }
  if (contentType.includes('form')) {
    const form = await request.formData()
    return Object.fromEntries(form.entries())
  }
  const text = await request.text()
  try {
    return asRecord(JSON.parse(text))
  } catch {
    return {}
  }
}

function fail(status: number, error: string) {
  return NextResponse.json({ ok: false, error }, { status })
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ card: string }> }) {
  const { card } = await params
  const slug = card.toLowerCase()
  if (slug !== ANY_CARD && !WALLET_CARDS[slug]) return fail(404, 'Okänt kort')

  const body = await readBody(request)
  const auth = request.headers.get('authorization') ?? ''
  const bodyKey = body.nyckel ?? body.key
  const token = auth.startsWith('Bearer ')
    ? auth.slice(7).trim()
    : typeof bodyKey === 'string' ? bodyKey.trim() : ''
  if (!token) return fail(401, 'Nyckeln saknas i genvägen')

  // The generated database types lag new tables; keep this route locally typed.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const admin = createServiceClient() as any

  const { data: device, error: tokenError } = await admin
    .from('wallet_ingest_tokens')
    .select('id, user_id, cardholder')
    .eq('token_hash', sha256(token))
    .is('revoked_at', null)
    .maybeSingle()
  if (tokenError) return fail(500, 'Kunde inte kontrollera nyckeln')
  if (!device) return fail(401, 'Nyckeln stämmer inte. Skapa en ny i Homebase.')

  const merchant = normalizeMerchant(body.merchant ?? body.handlare)
  const parsed = parseWalletAmount(body.amount ?? body.belopp)
  if (!merchant && !parsed) {
    await admin.from('wallet_ingest_tokens').update({ last_used_at: new Date().toISOString() }).eq('id', device.id)
    return NextResponse.json({ ok: true, test: true, message: 'Kopplingen fungerar. Nästa köp hamnar i Homebase.' })
  }
  if (!merchant) return fail(400, 'Handlare saknas')
  if (!parsed || parsed.amount === 0) return fail(400, 'Ogiltigt belopp')

  let bank = WALLET_CARDS[slug]
  if (!bank) {
    // An extra card may be registered by the partner, so fall back to theirs,
    // the same household rule as the set_expense_credit_card trigger.
    const { data: links } = await admin
      .from('partner_connections')
      .select('user1_id, user2_id')
      .eq('status', 'active')
      .or(`user1_id.eq.${device.user_id},user2_id.eq.${device.user_id}`)
    const household = new Set<string>([device.user_id])
    for (const link of links ?? []) household.add(link.user1_id).add(link.user2_id)
    const { data: cards, error: cardsError } = await admin
      .from('credit_cards')
      .select('issuer, is_default, user_id')
      .in('user_id', [...household])
    if (cardsError) return fail(500, 'Kunde inte läsa dina kort')
    const own = (cards ?? []).filter((c: { user_id: string }) => c.user_id === device.user_id)
    bank = resolveWalletBank(body.kort ?? body.card, own.length > 0 ? own : cards ?? [])
  }

  // Foreign currency: keep the original amount but flag it clearly for review.
  const description = parsed.currency === 'SEK'
    ? merchant
    : `${merchant} [${parsed.currency} – kontrollera SEK]`

  const now = new Date()
  const date = stockholmToday(now)
  const fingerprint = sha256(
    // Amex keeps its original fingerprint so existing rows still dedupe.
    [bank === 'Amex' ? 'wallet' : `wallet-${bank.toLowerCase()}`, date, description.toLocaleUpperCase('sv-SE'), parsed.amount.toFixed(2), device.cardholder].join('|')
  )

  const { data: existing, error: existingError } = await admin
    .from('amex_sync_transactions')
    .select('occurrence_index, first_seen_at')
    .eq('user_id', device.user_id)
    .eq('bank', bank)
    .eq('fingerprint', fingerprint)
    .order('occurrence_index', { ascending: false })
  if (existingError) return fail(500, 'Kunde inte läsa inkorgen')

  const latest = existing?.[0]
  if (latest && now.getTime() - new Date(latest.first_seen_at).getTime() < DOUBLE_FIRE_WINDOW_MS) {
    return NextResponse.json({ ok: true, duplicate: true, message: `Redan sparat: ${merchant}` })
  }

  const { error: insertError } = await admin.from('amex_sync_transactions').insert({
    user_id: device.user_id,
    fingerprint,
    occurrence_index: (latest?.occurrence_index ?? 0) + 1,
    transaction_date: date,
    description,
    amount: parsed.amount,
    cardholder: device.cardholder,
    bank,
    status: 'unreviewed',
    first_seen_at: now.toISOString(),
    last_seen_at: now.toISOString(),
  })
  if (insertError) return fail(500, 'Kunde inte spara transaktionen')

  await admin.from('wallet_ingest_tokens').update({ last_used_at: now.toISOString() }).eq('id', device.id)

  const { data: batch, error: batchError } = await admin.rpc('rebuild_wallet_review_batch', {
    p_user_id: device.user_id,
    p_bank: bank,
  })
  if (batchError) {
    // The row is safely in the inbox; it will be staged on the next rebuild.
    console.error(`[Wallet ${bank}] rebuild failed:`, batchError)
  }

  return NextResponse.json({
    ok: true,
    staged: batch?.staged ?? null,
    batchLocked: batch?.batchLocked ?? null,
    message: `Sparat (${bank}): ${merchant} ${parsed.amount.toFixed(2).replace('.', ',')} ${parsed.currency === 'SEK' ? 'kr' : parsed.currency}`,
  })
}
