'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, FileSearch, Loader2, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { createClient } from '@/lib/supabase/client'
import { useUser, usePartner } from '@/hooks/use-user'
import { useCategoryMappings, findMatchingMapping } from '@/hooks/use-category-mappings'
import { useDefaultAssignment } from '@/hooks/use-assignment-options'
import { decodeCsvBuffer, isXlsxBuffer, parseBankCsv, parseBankXlsx, type BankParseResult } from '@/lib/import/bank-parsers'
import { reconcileInvoice, type StatementRow } from '@/lib/import/duplicates'
import { OTHER_CARD_BANK } from '@/lib/amex/wallet'
import { getCardInvoicePeriod, type CreditCard } from '@/lib/utils/credit-cards'
import { formatCurrency, formatRelativeDate } from '@/lib/utils/formatters'
import type { ExpenseWithCategory } from '@/types'

interface ReconcileDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  card: CreditCard
  period: string
  periodLabel: string
  /** Everything registered on the card, not only this invoice */
  cardExpenses: ExpenseWithCategory[]
  invoiceAmount: number
}

function readStatement(buffer: ArrayBuffer, issuer: string | null): Promise<BankParseResult> {
  if (isXlsxBuffer(buffer)) return parseBankXlsx(buffer, issuer === 'Norwegian' ? 'auto' : OTHER_CARD_BANK)
  return Promise.resolve(parseBankCsv(decodeCsvBuffer(buffer), issuer === 'Amex' ? 'Amex' : OTHER_CARD_BANK))
}

const total = (rows: { amount: number }[]) => rows.reduce((sum, r) => sum + r.amount, 0)

/** Compares the bank's file with the invoice and lists what differs. */
export function ReconcileDialog({ open, onOpenChange, ...props }: ReconcileDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md max-h-[85dvh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        {open && <ReconcileBody {...props} onClose={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function ReconcileBody({
  card, period, periodLabel, cardExpenses, invoiceAmount, onClose,
}: Omit<ReconcileDialogProps, 'open' | 'onOpenChange'> & { onClose: () => void }) {
  const router = useRouter()
  const queryClient = useQueryClient()
  const { data: user } = useUser()
  const { data: partner } = usePartner()
  const { data: mappings = [] } = useCategoryMappings()
  const defaultAssignment = useDefaultAssignment()
  const [statement, setStatement] = useState<StatementRow[] | null>(null)
  const [error, setError] = useState('')
  const [reading, setReading] = useState(false)
  const [sending, setSending] = useState(false)

  // Shared purchases with friends are on the invoice with their full amount
  const registered = useMemo(
    () => cardExpenses.map((e) => ({
      id: e.id,
      date: e.date,
      description: e.description,
      amount: Number(e.is_group_purchase ? e.group_purchase_total || e.amount : e.amount),
    })),
    [cardExpenses]
  )
  const result = useMemo(
    () => statement && reconcileInvoice(statement, registered, (date) => getCardInvoicePeriod(date, card) === period),
    [statement, registered, card, period]
  )
  const nothingInPeriod = !!result && result.matched === 0 && result.missing.length === 0

  async function handleFile(file: File | undefined) {
    if (!file) return
    setReading(true)
    setError('')
    try {
      const parsed = await readStatement(await file.arrayBuffer(), card.issuer)
      if (parsed.transactions.length === 0) {
        setError(parsed.errors[0] ?? 'Hittade inga köp i filen.')
      } else {
        setStatement(parsed.transactions.map(({ date, amount, description }) => ({ date, amount, description })))
        if (parsed.errors.length > 0) setError(`${parsed.errors.length} rader i filen gick inte att läsa.`)
      }
    } catch (err) {
      console.error('Statement error:', err)
      setError('Kunde inte läsa filen. Ladda upp den CSV- eller Excel-fil du fått från banken.')
    } finally {
      setReading(false)
    }
  }

  /** Puts the missing purchases among those waiting for review, like the automatic import. */
  async function handleAddMissing() {
    if (!user || !result) return
    setSending(true)
    const bank = card.issuer === 'Amex' || card.issuer === 'Norwegian' ? card.issuer : OTHER_CARD_BANK
    const batchId = crypto.randomUUID()
    const rows = result.missing.map((row) => {
      const match = findMatchingMapping(row.description, mappings, bank)
      const assignment = match?.cost_assignment ?? defaultAssignment
      return {
        batch_id: batchId,
        credit_card_id: card.id,
        user_id: user.id,
        bank,
        date: row.date,
        description: row.description,
        amount: row.amount,
        category_id: match?.category_id ?? null,
        cost_assignment: partner ? assignment : 'personal',
        is_ccm: true,
        match_source: match ? 'mappning' : 'blank',
      }
    })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error: insertError } = await (createClient().from('import_staging') as any).insert(rows)
    if (insertError) {
      console.error('Staging error:', insertError)
      toast.error('Kunde inte lägga till köpen. Försök igen.')
      setSending(false)
      return
    }
    await queryClient.invalidateQueries({ queryKey: ['import-staging'] })
    toast.success(rows.length === 1 ? '1 köp väntar på att granskas' : `${rows.length} köp väntar på att granskas`)
    onClose()
    router.push('/import')
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Stäm av {periodLabel}</DialogTitle>
        <DialogDescription>
          {result
            ? `${card.name}, jämfört med filen du laddade upp`
            : `Ladda upp filen med transaktioner från ${card.name}, så ser du vilka köp som saknas i Homebase.`}
        </DialogDescription>
      </DialogHeader>

      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

      {(!result || nothingInPeriod) && (
        <>
          {nothingInPeriod && (
            <p className="text-sm">Filen har inga köp som hör till den här fakturan. Prova en fil för rätt månad.</p>
          )}
          <label className="flex flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-border p-8 text-center cursor-pointer hover:border-hb-cognac/50 focus-within:border-hb-cognac">
            {reading ? <Loader2 className="w-6 h-6 animate-spin text-hb-cognac" /> : <Upload className="w-6 h-6 text-hb-cognac" />}
            <span className="text-sm font-medium">Välj fil</span>
            <span className="text-xs text-muted-foreground">CSV eller Excel från banken, inte PDF</span>
            <input
              type="file"
              className="sr-only"
              disabled={reading}
              onChange={(e) => {
                void handleFile(e.target.files?.[0])
                e.target.value = ''
              }}
            />
          </label>
        </>
      )}

      {result && !nothingInPeriod && (
        <div className="space-y-4">
          <p className="flex items-center gap-2 text-sm">
            <CheckCircle2 className="w-4 h-4 text-success shrink-0" />
            {result.matched === 1 ? '1 köp stämmer' : `${result.matched} köp stämmer`}
          </p>

          {result.missing.length === 0 && result.extra.length === 0 && (
            <p className="text-sm font-medium">Allt på fakturan finns i Homebase.</p>
          )}

          {result.missing.length > 0 && (
            <section className="space-y-2">
              <Heading title={`Saknas i Homebase (${result.missing.length})`} amount={total(result.missing)} />
              <Rows rows={result.missing} />
              <Button className="w-full" onClick={handleAddMissing} disabled={sending || !user}>
                {sending ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <FileSearch className="w-4 h-4 mr-2" />}
                {result.missing.length === 1 ? 'Granska och lägg till köpet' : `Granska och lägg till ${result.missing.length} köp`}
              </Button>
            </section>
          )}

          {result.extra.length > 0 && (
            <section className="space-y-2">
              <Heading title={`Finns bara i Homebase (${result.extra.length})`} amount={total(result.extra)} />
              <Rows rows={result.extra} />
              <p className="text-xs text-muted-foreground">
                De kan ligga på nästa faktura, vara dubbletter eller ha fel belopp.
              </p>
            </section>
          )}

          {invoiceAmount > 0 && (
            <p className="text-xs text-muted-foreground">
              Fakturan är {formatCurrency(invoiceAmount)}. Med det som saknas blir köpen i Homebase{' '}
              {formatCurrency(
                total(registered.filter((r) => getCardInvoicePeriod(r.date, card) === period)) + total(result.missing)
              )}
              .
            </p>
          )}
          <Button variant="ghost" size="sm" className="w-full text-muted-foreground" onClick={() => { setStatement(null); setError('') }}>
            Välj en annan fil
          </Button>
        </div>
      )}
    </>
  )
}

function Heading({ title, amount }: { title: string; amount: number }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <h3 className="text-sm font-semibold">{title}</h3>
      <span className="text-sm tabular-nums text-muted-foreground">{formatCurrency(amount)}</span>
    </div>
  )
}

function Rows({ rows }: { rows: StatementRow[] }) {
  return (
    <ul className="divide-y divide-border rounded-xl bg-secondary/40 px-3">
      {rows.map((row, i) => (
        <li key={i} className="flex items-center justify-between gap-3 py-2.5 text-sm">
          <span className="min-w-0">
            <span className="block truncate">{row.description}</span>
            <span className="block text-xs text-muted-foreground">{formatRelativeDate(row.date)}</span>
          </span>
          <span className="tabular-nums shrink-0">{formatCurrency(row.amount)}</span>
        </li>
      ))}
    </ul>
  )
}
