'use client'

import { useState } from 'react'
import { format, parseISO } from 'date-fns'
import { sv } from 'date-fns/locale'
import { ChevronDown } from 'lucide-react'
import { Amount } from '@/components/shared/amount'
import { cn } from '@/lib/utils/cn'
import { formatCurrency } from '@/lib/utils/formatters'
import { formatPeriodMonth } from '@/lib/utils/budget-period'
import type { CardGroup, CardGroupKind, CardInvoiceBreakdown, Person } from '@/lib/household/transfer-breakdown'

interface CardInvoiceBreakdownCardProps {
  invoice: CardInvoiceBreakdown
  person: Person
  personName: string
  otherName: string
}

function groupText(kind: CardGroupKind, personName: string, otherName: string): { title: string; rule: string } {
  switch (kind) {
    case 'own': return { title: `${personName}s egna köp`, rule: 'hela beloppet' }
    case 'shared': return { title: 'Delade köp', rule: 'hälften var' }
    case 'outlay': return { title: 'Utlägg', rule: 'egen del plus det som swishas tillbaka' }
    case 'unregistered': return { title: 'Saknas i Homebase', rule: 'på fakturan men inte bland köpen, hälften var' }
    case 'other': return { title: `${otherName}s egna köp`, rule: `betalas av ${otherName}` }
  }
}

/** One card invoice from one person's side: own purchases, half of the shared ones, and so on. */
export function CardInvoiceBreakdownCard({ invoice, person, personName, otherName }: CardInvoiceBreakdownCardProps) {
  return (
    <section className="rounded-[24px] bg-surface px-4 pt-4 pb-1.5">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="font-semibold truncate">{invoice.name}</h3>
        <Amount value={invoice.share} className="text-[17px] font-semibold shrink-0" />
      </div>
      <p className="text-xs text-muted-foreground mt-0.5 mb-2">
        av fakturan för {formatPeriodMonth(invoice.invoicePeriod)}, {formatCurrency(invoice.total)}
      </p>
      {invoice.groups.map((group) => (
        <GroupRow key={group.kind} group={group} person={person} {...groupText(group.kind, personName, otherName)} />
      ))}
    </section>
  )
}

function GroupRow({ group, person, title, rule }: { group: CardGroup; person: Person; title: string; rule: string }) {
  const [open, setOpen] = useState(false)
  const count = group.items.length
  const isOther = group.kind === 'other'

  const summary = (
    <>
      <span
        aria-hidden="true"
        className={cn('w-2 h-2 rounded-full shrink-0', isOther ? 'bg-muted-foreground/40' : person === 'user' ? 'bg-hb-tim' : 'bg-hb-amanda')}
      />
      <span className="flex-1 min-w-0">
        <span className={cn('block text-sm font-medium', isOther && 'text-muted-foreground')}>{title}</span>
        <span className="block text-xs text-muted-foreground">
          {formatCurrency(group.total)}, {rule}
        </span>
      </span>
      <Amount value={group.share} className={cn('text-sm font-semibold shrink-0', isOther && 'text-muted-foreground font-normal')} />
    </>
  )

  if (count === 0) {
    return <div className="flex items-center gap-3 min-h-14 py-2 border-t border-surface-line pr-6">{summary}</div>
  }

  return (
    <div className="border-t border-surface-line">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="w-full flex items-center gap-3 min-h-14 py-2 text-left"
      >
        {summary}
        <ChevronDown className={cn('w-4 h-4 -ml-1 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} aria-hidden="true" />
      </button>
      {open && (
        <ul className="pb-3 pl-5 space-y-2.5">
          {group.items.map((item) => (
            <li key={item.id} className="flex items-baseline justify-between gap-3 text-[13px]">
              <span className="min-w-0">
                <span className="block truncate">{item.name}</span>
                <span className="block text-xs text-muted-foreground">
                  {format(parseISO(item.date), 'd MMM', { locale: sv })}
                  {Math.round(item.share) !== Math.round(item.total) && `, kostade ${formatCurrency(item.total)}`}
                  {item.swish > 0 && `, varav ${formatCurrency(item.swish)} swishas tillbaka`}
                </span>
              </span>
              <span className="tabular-nums shrink-0">{formatCurrency(isOther ? item.total : item.share)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
