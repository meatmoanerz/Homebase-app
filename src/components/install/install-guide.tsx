'use client'

import { useState } from 'react'
import { MoreVertical, Share, SquarePlus, Smartphone, type LucideIcon } from 'lucide-react'
import { usePhonePlatform } from '@/hooks/use-installed'
import { cn } from '@/lib/utils/cn'

type Platform = 'iphone' | 'android'

const STEPS: Record<Platform, { icon: LucideIcon; title: string; body?: string }[]> = {
  iphone: [
    {
      icon: Share,
      title: 'Tryck på dela-knappen i Safari',
      body: 'Fyrkanten med en pil uppåt. Ser du den inte: tryck på de tre prickarna och välj Dela.',
    },
    {
      icon: SquarePlus,
      title: 'Välj Lägg till på hemskärmen',
      body: 'Bläddra ner i listan. Finns det ett val som heter Öppna som webbapp ska det vara på.',
    },
    { icon: Smartphone, title: 'Tryck på Lägg till', body: 'Homebase ligger nu bland dina andra appar.' },
  ],
  android: [
    { icon: MoreVertical, title: 'Tryck på de tre prickarna i Chrome' },
    { icon: SquarePlus, title: 'Välj Installera app', body: 'Heter Lägg till på startskärmen i vissa telefoner.' },
    { icon: Smartphone, title: 'Tryck på Installera', body: 'Homebase ligger nu bland dina andra appar.' },
  ],
}

/** How to put Homebase on the home screen. Opens on the phone being used. */
export function InstallGuide({ className }: { className?: string }) {
  const detected = usePhonePlatform()
  const [picked, setPicked] = useState<Platform | null>(null)
  const platform: Platform = picked ?? (detected === 'android' ? 'android' : 'iphone')

  return (
    <div className={cn('space-y-4', className)}>
      <div className="flex gap-1 p-1 bg-muted/50 rounded-xl" role="group" aria-label="Välj telefon">
        {(['iphone', 'android'] as const).map((p) => (
          <button
            key={p}
            type="button"
            aria-pressed={platform === p}
            onClick={() => setPicked(p)}
            className={cn(
              'flex-1 py-2 rounded-lg text-sm font-medium transition-colors',
              platform === p ? 'bg-white dark:bg-card shadow-sm text-hb-cognac' : 'text-muted-foreground'
            )}
          >
            {p === 'iphone' ? 'iPhone' : 'Android'}
          </button>
        ))}
      </div>

      <ol className="space-y-3">
        {STEPS[platform].map(({ icon: Icon, title, body }, i) => (
          <li key={title} className="flex gap-3">
            <span className="w-10 h-10 rounded-xl bg-hb-cognac/10 text-hb-cognac grid place-items-center shrink-0" aria-hidden="true">
              <Icon className="w-5 h-5" />
            </span>
            <div className="min-w-0 pt-0.5">
              <p className="text-sm font-medium">
                {i + 1}. {title}
              </p>
              {body && <p className="text-[13px] text-muted-foreground">{body}</p>}
            </div>
          </li>
        ))}
      </ol>

      <p className="text-[13px] text-muted-foreground">
        {platform === 'iphone' && (
          <>
            Öppnade du länken inne i en annan app, till exempel Messenger? Öppna den i Safari först.{' '}
          </>
        )}
        Första gången du öppnar appen kan du behöva logga in igen.
      </p>
    </div>
  )
}
