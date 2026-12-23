'use client'

import { format } from 'date-fns'
import { Input } from '@/components/ui/input'
import { useIsClient } from '@/hooks/use-is-client'
import type { Transfer, TransferMode } from '@/lib/household/person'
import { cn } from '@/lib/utils/cn'

interface TransferChoiceProps {
  /** The other person's name; leave out when it isn't known yet */
  name?: string
  value: Transfer
  onChange: (value: Transfer) => void
}

/** What the other person takes over the day they get an account of their own. */
export function TransferChoice({ name, value, onChange }: TransferChoiceProps) {
  const isClient = useIsClient()
  const who = name?.trim() || 'din partner'
  const options: { mode: TransferMode; title: string; body: string }[] = [
    { mode: 'all', title: 'Allt från början', body: `Som om ${who} hade använt appen hela tiden` },
    { mode: 'joined', title: 'Från dagen ni kopplas ihop', body: 'Det som är äldre stannar hos dig' },
    { mode: 'date', title: 'Från ett datum du väljer', body: 'Till exempel när ni flyttade ihop' },
  ]

  return (
    <div className="space-y-2">
      <div role="radiogroup" aria-label={`Vad ska följa med till ${who}?`} className="space-y-2">
        {options.map((option) => {
          const selected = value.mode === option.mode
          return (
            <button
              key={option.mode}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => onChange({ mode: option.mode, from: option.mode === 'date' ? value.from : null })}
              className={cn(
                'w-full flex items-start gap-3 rounded-xl border p-3 text-left transition-colors',
                selected ? 'bg-hb-sage/20 ring-1 ring-hb-cognac' : 'border-border hover:bg-muted/40'
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  'mt-0.5 w-4 h-4 rounded-full shrink-0 grid place-items-center',
                  selected ? 'bg-hb-cognac' : 'border border-muted-foreground/50'
                )}
              >
                {selected && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-medium">{option.title}</span>
                <span className="block text-xs text-muted-foreground">{option.body}</span>
              </span>
            </button>
          )
        })}
      </div>
      {value.mode === 'date' && (
        <Input
          type="date"
          aria-label="Från och med"
          max={isClient ? format(new Date(), 'yyyy-MM-dd') : undefined}
          value={value.from ?? ''}
          onChange={(e) => onChange({ mode: 'date', from: e.target.value || null })}
          className="h-12"
        />
      )}
      <p className="text-xs text-muted-foreground">
        {who.charAt(0).toUpperCase() + who.slice(1)} ser också dina utgifter från samma dag. Budgetar och fakturor
        är gemensamma och syns alltid.
      </p>
    </div>
  )
}
