import webpush from 'web-push'
import type { SupabaseClient } from '@supabase/supabase-js'

export interface PushSubscriptionRow {
  id: string
  user_id: string
  endpoint: string
  p256dh: string
  auth: string
}

export interface PushMessage {
  title: string
  body: string
  url: string
}

/** Sends to each device and removes those that no longer exist. VAPID details must be set. */
export async function sendPushes(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: SupabaseClient<any, any, any>,
  subscriptions: PushSubscriptionRow[],
  messageFor: (sub: PushSubscriptionRow) => PushMessage
): Promise<{ sent: number; removed: number }> {
  let sent = 0
  let removed = 0
  for (const sub of subscriptions) {
    try {
      await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        JSON.stringify(messageFor(sub))
      )
      sent++
    } catch (err) {
      const statusCode = (err as { statusCode?: number })?.statusCode
      if (statusCode === 404 || statusCode === 410) {
        await admin.from('push_subscriptions').delete().eq('id', sub.id)
        removed++
      } else {
        console.error('[Push] send failed:', err)
      }
    }
  }
  return { sent, removed }
}
