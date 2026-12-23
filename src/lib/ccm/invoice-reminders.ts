import type { SupabaseClient } from '@supabase/supabase-js'
import { stockholmToday } from '@/lib/amex/wallet'
import { getUpcomingInvoices, invoiceReminderText, INVOICE_REMINDER_DAYS, type CardPurchase } from '@/lib/ccm/upcoming'
import { sendPushes, type PushSubscriptionRow } from '@/lib/push/send'
import type { CardInvoice, CreditCard } from '@/lib/utils/credit-cards'

const PURCHASE_DAYS = 100
const PAGE = 1000

/**
 * Pushes the amount of every card invoice that is due in exactly
 * INVOICE_REMINDER_DAYS days, once per invoice, to those in the household who
 * have turned on notifications. Uses the service role, so each query is limited
 * to one household at a time.
 */
export async function sendInvoiceReminders(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: SupabaseClient<any, any, any>,
  now = new Date()
): Promise<number> {
  const day = stockholmToday(now)
  const today = new Date(`${day}T00:00:00`)
  const since = new Date(today)
  since.setDate(since.getDate() - PURCHASE_DAYS)

  const { data: subscriptions, error } = await admin
    .from('push_subscriptions')
    .select('id, user_id, endpoint, p256dh, auth') as { data: PushSubscriptionRow[] | null; error: Error | null }
  if (error) throw error
  const userIds = [...new Set((subscriptions ?? []).map((s) => s.user_id))]
  if (userIds.length === 0) return 0

  const [{ data: off, error: offError }, { data: profiles, error: profilesError }] = await Promise.all([
    admin.from('notification_settings').select('user_id').eq('invoice_reminder_enabled', false).in('user_id', userIds),
    admin.from('profiles').select('id').eq('ccm_enabled', true).in('id', userIds),
  ])
  if (offError || profilesError) throw offError ?? profilesError
  const muted = new Set((off ?? []).map((r) => r.user_id as string))

  let sent = 0
  for (const { id: userId } of (profiles ?? []) as { id: string }[]) {
    if (muted.has(userId)) continue

    const { data: connection } = await admin
      .from('partner_connections')
      .select('user1_id, user2_id')
      .eq('status', 'active')
      .or(`user1_id.eq.${userId},user2_id.eq.${userId}`)
      .maybeSingle()
    const household = connection ? [connection.user1_id as string, connection.user2_id as string] : [userId]

    const { data: cards } = await admin
      .from('credit_cards').select('*').in('user_id', household)
      .order('sort_order').order('created_at') as { data: CreditCard[] | null }
    if (!cards?.length) continue
    const { data: invoices } = await admin
      .from('ccm_invoices')
      .select('credit_card_id, period, actual_amount, paid_at')
      .in('credit_card_id', cards.map((c) => c.id)) as { data: CardInvoice[] | null }

    const purchases: CardPurchase[] = []
    for (let from = 0; ; from += PAGE) {
      const { data, error: purchaseError } = await admin
        .from('expenses')
        .select('date, amount, credit_card_id, is_group_purchase, group_purchase_total')
        .in('user_id', household)
        .eq('is_ccm', true)
        .gte('date', since.toISOString().slice(0, 10))
        .order('id')
        .range(from, from + PAGE - 1) as { data: CardPurchase[] | null; error: Error | null }
      if (purchaseError) throw purchaseError
      purchases.push(...(data ?? []))
      if ((data ?? []).length < PAGE) break
    }

    const due = getUpcomingInvoices({ cards, purchases, invoices: invoices ?? [], today })
      .filter((invoice) => invoice.daysLeft === INVOICE_REMINDER_DAYS)
    const devices = (subscriptions ?? []).filter((s) => s.user_id === userId)
    for (const invoice of due) {
      const message = { ...invoiceReminderText(invoice), url: '/settings/ccm' }
      sent += (await sendPushes(admin, devices, () => message)).sent
    }
  }
  return sent
}
