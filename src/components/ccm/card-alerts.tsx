'use client'

import { CalendarClock, Gauge } from 'lucide-react'
import { useCardAlerts } from '@/hooks/use-card-alerts'
import { invoiceReminderText } from '@/lib/ccm/upcoming'
import { cardPaceText } from '@/lib/ccm/pace'

/** Notes at the top of the card page: an invoice due soon, or spending ahead of the budget. */
export function CardAlerts() {
  const { upcoming, pace } = useCardAlerts()
  const notes = [
    ...upcoming.map((invoice) => ({
      id: `${invoice.card.id}:${invoice.period}`,
      icon: CalendarClock,
      ...invoiceReminderText(invoice),
    })),
    ...(pace ? [{ id: 'pace', icon: Gauge, ...cardPaceText(pace) }] : []),
  ]
  if (notes.length === 0) return null

  return (
    <div className="space-y-2">
      {notes.map(({ id, icon: Icon, title, body }) => (
        <div key={id} role="status" className="flex items-start gap-3 rounded-2xl bg-hb-amber/15 px-4 py-3">
          <Icon className="w-5 h-5 text-hb-amber shrink-0 mt-0.5" aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-sm font-medium">{title}</p>
            <p className="text-[13px] text-muted-foreground">{body}</p>
          </div>
        </div>
      ))}
    </div>
  )
}
