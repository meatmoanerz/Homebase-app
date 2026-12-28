import { Amount } from '@/components/shared/amount'
import { cn } from '@/lib/utils/cn'
import { formatCurrency } from '@/lib/utils/formatters'
import type { Person } from '@/lib/household/transfer-breakdown'

export const PERSON_BAR: Record<Person, string> = { user: 'bg-hb-tim', partner: 'bg-hb-amanda' }

interface PersonShareRowProps {
  name: string
  total: number
  share: number
  person: Person
  /** How the split came about, e.g. "hälften" */
  rule: string
  note?: string
  className?: string
}

/** "Amortering, 1 000 kr av 2 000 kr, hälften" with a bar for the share. */
export function PersonShareRow({ name, total, share, person, rule, note, className }: PersonShareRowProps) {
  const percent = total > 0 ? Math.min(100, Math.max(0, (share / total) * 100)) : 0
  return (
    <div className={cn('space-y-1.5', className)}>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm font-medium truncate">{name}</span>
        <Amount value={share} className="text-[15px] font-semibold shrink-0" />
      </div>
      <div className="h-1.5 rounded-full bg-surface-line overflow-hidden" aria-hidden="true">
        <div className={cn('h-full rounded-full', PERSON_BAR[person])} style={{ width: `${percent}%` }} />
      </div>
      <p className="text-xs text-muted-foreground">
        av {formatCurrency(total)}, {rule}
        {note && <span className="block">{note}</span>}
      </p>
    </div>
  )
}
