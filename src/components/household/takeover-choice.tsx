'use client'

import { format } from 'date-fns'
import { sv } from 'date-fns/locale'
import { ArrowRight, Download, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { InvitePreview } from '@/lib/household/invite'

interface TakeoverChoiceProps {
  preview: InvitePreview
  pending: boolean
  onChoose: (takeOver: boolean) => void
}

/** Shown to the one who got a code, before anything is moved. */
export function TakeoverChoice({ preview, pending, onChoose }: TakeoverChoiceProps) {
  const { inviter_name: inviter, expense_count: count } = preview
  const since = preview.transfer_from
    ? ` från och med ${format(new Date(`${preview.transfer_from}T00:00:00`), 'd MMMM yyyy', { locale: sv })}`
    : ''

  return (
    <div className="space-y-3">
      <div>
        <h3 className="font-medium">
          {count > 0 ? `${inviter} har redan skrivit in dina köp` : `${inviter} delar historiken med dig`}
        </h3>
        <p className="text-sm text-muted-foreground mt-1">
          {count > 0
            ? `${count === 1 ? 'Ett köp är registrerat' : `${count.toLocaleString('sv-SE')} köp är registrerade`} som ${count === 1 ? 'ditt' : 'dina'}${since}. Vill du ta över?`
            : `Du kan se hushållets utgifter${since}, eller börja från i dag.`}
        </p>
      </div>
      <Button
        className="w-full h-auto min-h-14 justify-start px-4 py-3"
        disabled={pending}
        onClick={() => onChoose(true)}
      >
        {pending ? <Loader2 className="mr-3 h-5 w-5 animate-spin shrink-0" /> : <Download className="mr-3 h-5 w-5 shrink-0" />}
        <span className="text-left whitespace-normal">
          <span className="block font-medium">{count > 0 ? 'Ja, ta över' : 'Visa historiken'}</span>
          <span className="block text-xs opacity-80">
            {count > 0 ? 'Köpen flyttas till ditt konto och ni ser båda historiken' : 'Du ser utgifterna som om du varit med hela tiden'}
          </span>
        </span>
      </Button>
      <Button
        variant="outline"
        className="w-full h-auto min-h-14 justify-start px-4 py-3"
        disabled={pending}
        onClick={() => onChoose(false)}
      >
        <ArrowRight className="mr-3 h-5 w-5 shrink-0" />
        <span className="text-left whitespace-normal">
          <span className="block font-medium">Nej, börja från i dag</span>
          <span className="block text-xs text-muted-foreground">Det gamla stannar hos {inviter}</span>
        </span>
      </Button>
      <p className="text-xs text-muted-foreground">
        Valet går inte att ändra efteråt.
        {preview.person_name ? ' Inkomster som lagts in åt dig följer alltid med, så att era budgetar stämmer.' : ''}
      </p>
    </div>
  )
}
