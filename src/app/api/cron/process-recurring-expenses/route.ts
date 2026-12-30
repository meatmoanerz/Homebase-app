import { writes } from '@/lib/supabase/writes'
import { createServiceClient } from '@/lib/supabase/server'
import { NextResponse } from 'next/server'
import { isCronAuthorized } from '@/lib/cron-auth'

export async function GET(request: Request) {
  if (!isCronAuthorized(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  try {
    const { data, error } = await writes(createServiceClient()).rpc('register_recurring', {
      p_day: new Date().toISOString().slice(0, 10),
      p_due_only: true,
    })
    if (error) throw error
    const message = data.processed
      ? `Successfully processed ${data.processed} recurring expenses`
      : data.skipped ? 'All recurring expenses already processed this month' : 'No recurring expenses scheduled for today'
    return NextResponse.json({ success: true, ...data, message })
  } catch (error) {
    console.error('[Cron] Recurring expense registration failed', error)
    return NextResponse.json({ error: 'Database error' }, { status: 500 })
  }
}

// Also support POST for flexibility with different cron services
export async function POST(request: Request) {
  return GET(request)
}
