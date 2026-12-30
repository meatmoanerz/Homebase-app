'use client'

import { Suspense, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Amount } from '@/components/shared/amount'
import { SettingsPageSkeleton } from '@/components/shared/page-skeletons'
import { CardInvoiceBreakdownCard } from '@/components/household/card-invoice-breakdown-card'
import { PersonShareRow } from '@/components/household/person-share-row'
import { useUser, usePartner } from '@/hooks/use-user'
import { useTransferBreakdown } from '@/hooks/use-household-economy'
import type { BreakdownRow, Person } from '@/lib/household/transfer-breakdown'
import { cn } from '@/lib/utils/cn'
import { formatCurrency } from '@/lib/utils/formatters'
import { formatPeriodDisplay, getCurrentBudgetPeriod } from '@/lib/utils/budget-period'

export default function TransferBreakdownPage() {
  return (
    <Suspense fallback={<SettingsPageSkeleton />}>
      <TransferBreakdown />
    </Suspense>
  )
}

function ruleText(row: BreakdownRow): string {
  const percent = row.total > 0 ? Math.round((row.share / row.total) * 100) : 0
  if (row.rule === 'manual') return `${percent} % enligt budgeten`
  if (row.rule === 'income') return `${percent} % efter inkomst`
  return 'hälften'
}

/** How the transfer to the shared account adds up, from one person's side. */
function TransferBreakdown() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { data: user, isLoading: userLoading } = useUser()
  const { data: partner, isLoading: partnerLoading } = usePartner()
  const [person, setPerson] = useState<Person>('user')

  const period = searchParams.get('period') || getCurrentBudgetPeriod(user?.salary_day || 25).period
  const { settings, incomeSplit, budget, summary, cardRow, costRows, invoiceParts, cardReadFailed, isLoading } = useTransferBreakdown(period, person)

  if (cardReadFailed) return <p role="alert">Kortunderlaget kunde inte läsas. Försök igen.</p>
  if (userLoading || partnerLoading || isLoading || !user) return <SettingsPageSkeleton />

  const userName = user.first_name || 'Du'
  const partnerName = partner?.first_name || 'Partner'
  const name = person === 'user' ? userName : partnerName
  const otherName = person === 'user' ? partnerName : userName

  if (!partner || !budget || summary.total === 0) {
    return (
      <div className="p-4 space-y-3 text-center text-sm text-muted-foreground">
        <p>
          {!partner
            ? 'Koppla en partner för att se hur kostnaderna delas.'
            : !budget
              ? `Ingen budget finns för ${formatPeriodDisplay(period)}.`
              : 'Inga gemensamma kostnader i budgeten för perioden.'}
        </p>
        <Link href="/settings/shared-account" className="inline-block font-semibold text-foreground underline">Till Gemensam ekonomi</Link>
      </div>
    )
  }

  const deposit = summary[person]
  const depositPercent = Math.round((deposit / summary.total) * 100)
  const costShare = costRows.reduce((sum, r) => sum + r.share, 0)
  const costTotal = costRows.reduce((sum, r) => sum + r.total, 0)

  const cardsNow = Math.round(invoiceParts.reduce((sum, i) => sum + i.share, 0))
  const cardDiff = cardRow ? cardRow.share - cardsNow : 0
  // The other person's rounding may land here: a few kronor is not a different split
  const cardDiffers = cardRow !== null && Math.abs(cardDiff) > 5

  const income = person === 'user' ? incomeSplit.userIncome : incomeSplit.partnerIncome
  // Positive: this person sends the Swish
  const swish = person === 'user' ? incomeSplit.equalization : -incomeSplit.equalization
  const bucket = income - swish

  return (
    <div className="p-4 space-y-6">
      <div className="hidden md:flex items-center gap-4">
        <Button variant="ghost" size="icon" onClick={() => router.back()} aria-label="Tillbaka">
          <ArrowLeft className="w-5 h-5" />
        </Button>
        <h1 className="text-xl font-bold text-hb-cognac">Så räknas det</h1>
      </div>

      <div className="space-y-3">
        <div role="radiogroup" aria-label="Visa för" className="flex gap-1 bg-secondary rounded-full p-1">
          {([['user', userName], ['partner', partnerName]] as const).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={person === value}
              onClick={() => setPerson(value)}
              className={cn(
                'flex-1 min-h-10 rounded-full px-3 text-sm font-medium transition-colors',
                person !== value
                  ? 'text-muted-foreground'
                  : value === 'user' ? 'bg-hb-tim-soft text-foreground' : 'bg-hb-amanda-soft text-foreground'
              )}
            >
              {label}
            </button>
          ))}
        </div>

        <section className="dark slab rounded-[24px] p-5 text-foreground">
          <p className="text-[13px] text-muted-foreground">{name} för över för {formatPeriodDisplay(period)}</p>
          <Amount value={deposit} className="block text-[34px] leading-tight font-semibold mt-1" />
          <p className="text-[13px] text-muted-foreground mt-1">
            {depositPercent} % av {formatCurrency(summary.total)} till gemensamt konto
          </p>
          <div className="flex h-2.5 gap-0.5 rounded-full overflow-hidden mt-4" aria-hidden="true">
            <div className={cn('bg-hb-tim', person !== 'user' && 'opacity-35')} style={{ width: `${(summary.user / summary.total) * 100}%` }} />
            <div className={cn('flex-1 bg-hb-amanda', person !== 'partner' && 'opacity-35')} />
          </div>
          <div className="flex justify-between text-xs text-muted-foreground mt-2">
            <span>{userName} {formatCurrency(summary.user)}</span>
            <span>{partnerName} {formatCurrency(summary.partner)}</span>
          </div>

          {cardRow && costRows.length > 0 && (
            <dl className="mt-4 pt-4 border-t border-border space-y-2 text-sm">
              <div className="flex justify-between gap-3"><dt>Del av kreditkorten</dt><dd><Amount value={cardRow.share} /></dd></div>
              <div className="flex justify-between gap-3"><dt>Del av gemensamma kostnader</dt><dd><Amount value={costShare} prefix="+ " /></dd></div>
            </dl>
          )}
        </section>
      </div>

      {cardRow && (
        <section className="space-y-2.5">
          <SectionHeading title="Kreditkort" share={cardRow.share} total={cardRow.total} />
          {cardDiffers && (
            <p className="rounded-2xl bg-hb-amber/15 px-4 py-3 text-[13px] leading-snug">
              {invoiceParts.length === 0
                ? `Det finns inga kortköp för perioden att visa. ${formatCurrency(cardRow.share)} kommer från budgeten.`
                : `Budgeten säger ${formatCurrency(cardRow.share)}, men köpen på korten ger ${formatCurrency(cardsNow)}. Överföringen följer budgeten.`}{' '}
              <Link href={`/budget/${budget.id}/edit`} className="font-semibold underline">Ändra i budgeten</Link>
            </p>
          )}
          {invoiceParts.map((invoice) => (
            <CardInvoiceBreakdownCard key={`${person}-${invoice.id}`} invoice={invoice} person={person} personName={name} otherName={otherName} />
          ))}
        </section>
      )}

      {costRows.length > 0 && (
        <section className="space-y-2.5">
          <SectionHeading title="Gemensamma kostnader" share={costShare} total={costTotal} />
          <div className="rounded-[24px] bg-surface px-4 py-4 space-y-4">
            {costRows.map((row) => (
              <PersonShareRow
                key={row.id}
                name={row.name}
                total={row.total}
                share={row.share}
                person={person}
                rule={ruleText(row)}
                note={row.cardAmount > 0 ? `Utöver det går ${formatCurrency(row.cardAmount)} på kortet och kommer med en senare faktura` : undefined}
              />
            ))}
          </div>
        </section>
      )}

      {income > 0 && (
        <section className="space-y-2.5">
          <h2 className="text-[15px] font-semibold">{name}s pengar efter överföringarna</h2>
          <dl className="rounded-[24px] bg-surface px-4 py-3 text-sm">
            <ReceiptLine label="Inkomst" value={income} />
            {swish !== 0 && (
              <>
                <ReceiptLine
                  label={swish > 0 ? `Swish till ${otherName}` : `Swish från ${otherName}`}
                  value={Math.abs(swish)}
                  prefix={swish > 0 ? '− ' : '+ '}
                />
                <ReceiptLine label="Lika mycket var att utgå från" value={bucket} strong />
              </>
            )}
            <ReceiptLine label="Till gemensamt konto" value={deposit} prefix="− " />
            <ReceiptLine label="Kvar på eget konto" value={bucket - deposit} strong />
          </dl>
          {settings.model === 'equal' && !incomeSplit.bothRegistered && (
            <p className="text-xs text-muted-foreground">Inkomsterna delas lika först när ni båda har sparat inkomst för perioden.</p>
          )}
        </section>
      )}
    </div>
  )
}

function SectionHeading({ title, share, total }: { title: string; share: number; total: number }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <h2 className="text-[15px] font-semibold">{title}</h2>
      <p className="text-[13px] text-muted-foreground">{formatCurrency(share)} av {formatCurrency(total)}</p>
    </div>
  )
}

function ReceiptLine({ label, value, prefix, strong }: { label: string; value: number; prefix?: string; strong?: boolean }) {
  return (
    <div className={cn('flex items-center justify-between gap-3 min-h-10', strong && 'font-semibold border-t border-surface-line')}>
      <dt>{label}</dt>
      <dd><Amount value={value} prefix={prefix} /></dd>
    </div>
  )
}
