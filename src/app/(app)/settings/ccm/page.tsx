'use client'

import { useState, useMemo } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useUser, usePartner, useSetCCMEnabled } from '@/hooks/use-user'
import { useCCMExpenses } from '@/hooks/use-expenses'
import { useCCMInvoices, useUpsertCCMInvoice, useSetCCMPeriodPaid, type CCMInvoice } from '@/hooks/use-ccm-invoices'
import { useDeleteExpense } from '@/hooks/use-expenses'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { LoadingPage } from '@/components/shared/loading-spinner'
import { motion, AnimatePresence } from 'framer-motion'
import { ExpenseEditDialog } from '@/components/expenses/expense-edit-dialog'
import { ArrowLeft, CreditCard, AlertTriangle, Trash2, ChevronDown, ChevronUp, Calendar, Check, CheckCircle2, Undo2, Receipt, Plus, Pencil, Star, Nfc, Upload, FileSearch } from 'lucide-react'
import { toast } from 'sonner'
import { formatCurrency, formatDayOrdinal, formatRelativeDate } from '@/lib/utils/formatters'
import { format } from 'date-fns'
import { sv } from 'date-fns/locale'
import { cn } from '@/lib/utils/cn'
import type { ExpenseWithCategory } from '@/types'
import { UtlaggDialog } from '@/components/ccm/utlagg-dialog'
import { calculatePaymentSplit, getAssignmentLabel } from '@/lib/utils/ccm-split'
import { useCreditCards, type CreditCard as CreditCardType } from '@/hooks/use-credit-cards'
import { groupExpensesByCardAndPeriod, getInvoicePaymentDate, getCardInvoicePeriod, sumCardExpenses } from '@/lib/utils/credit-cards'
import { CreditCardDialog } from '@/components/ccm/credit-card-dialog'
import { Amount } from '@/components/shared/amount'
import { CardAlerts } from '@/components/ccm/card-alerts'
import { ReconcileDialog } from '@/components/ccm/reconcile-dialog'
import { CreditCard3D } from '@/components/ccm/credit-card-3d'



function formatInvoicePeriod(period: string): string {
  const [year, month] = period.split('-')
  const date = new Date(parseInt(year), parseInt(month) - 1, 1)
  return format(date, 'MMMM yyyy', { locale: sv })
}

function getInvoiceStatus(period: string, card: CreditCardType): 'current' | 'upcoming' | 'past' {
  // Fakturan som dagens köp hamnar på = pågående
  const currentPeriod = getCardInvoicePeriod(format(new Date(), 'yyyy-MM-dd'), card)

  if (period === currentPeriod) return 'current'
  if (period > currentPeriod) return 'upcoming'
  return 'past'
}

/** What the invoice costs: the amount on it once entered, otherwise the purchases so far. */
function invoiceTotal(expenses: ExpenseWithCategory[], invoice: CCMInvoice | undefined): number {
  return invoice?.actual_amount ? Number(invoice.actual_amount) : sumCardExpenses(expenses)
}

/** The due date has passed. */
function isOverdue(period: string, card: CreditCardType): boolean {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  return getInvoicePaymentDate(period, card) < today
}

interface InvoicePeriodCardProps {
  card: CreditCardType
  period: string
  expenses: ExpenseWithCategory[]
  /** All purchases on the card, for matching against a statement */
  cardExpenses: ExpenseWithCategory[]
  invoice: CCMInvoice | undefined
  user: { id: string; first_name: string | null }
  partner: { id: string; first_name: string | null } | null
  onDelete: (id: string, description: string) => void
  onEdit: (expense: ExpenseWithCategory) => void
  onUpdateInvoice: (cardId: string, period: string, amount: number) => void
  onTogglePaid: (cardId: string, period: string, paid: boolean, actualAmount: number) => void
}

function InvoicePeriodCard({ card, period, expenses, cardExpenses, invoice, user, partner, onDelete, onEdit, onUpdateInvoice, onTogglePaid }: InvoicePeriodCardProps) {
  const [expanded, setExpanded] = useState(false)
  const [editingAmount, setEditingAmount] = useState(false)
  const [reconciling, setReconciling] = useState(false)
  const [invoiceInput, setInvoiceInput] = useState(invoice?.actual_amount?.toString() || '')

  const status = getInvoiceStatus(period, card)
  const paymentDate = getInvoicePaymentDate(period, card)
  const actualAmount = invoice?.actual_amount || 0

  const paymentSplit = useMemo(() => {
    return calculatePaymentSplit(expenses, actualAmount, user.id, partner?.id || null)
  }, [expenses, actualAmount, user.id, partner?.id])

  const handleSaveInvoice = () => {
    const amount = parseFloat(invoiceInput) || 0
    onUpdateInvoice(card.id, period, amount)
    setEditingAmount(false)
  }

  return (
    <Card className="border-0 shadow-sm overflow-hidden">
      <CardHeader
        className="py-3 px-4 bg-muted/30 cursor-pointer"
        onClick={() => setExpanded(!expanded)}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 flex-wrap">
            <div>
              <CardTitle className="text-sm font-semibold capitalize">
                {formatInvoicePeriod(period)}
              </CardTitle>
              <p className="text-[10px] text-muted-foreground">Betalas {format(paymentDate, 'd MMM', { locale: sv })}</p>
            </div>
            {status === 'current' && (
              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-hb-terracotta/20 text-hb-terracotta font-medium">
                Pågående
              </span>
            )}
            {status === 'upcoming' && (
              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-hb-tim/20 text-hb-tim font-medium">
                Kommande
              </span>
            )}
            {invoice?.paid_at && (
              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-success/20 text-success font-medium inline-flex items-center gap-1">
                <CheckCircle2 className="w-3 h-3" />
                Betald
              </span>
            )}
            {paymentSplit.hasWarning && (
              <AlertTriangle className="w-4 h-4 text-amber-500" />
            )}
          </div>
          <div className="flex items-center gap-2">
            <span className="text-sm font-bold text-hb-terracotta">
              {formatCurrency(invoiceTotal(expenses, invoice))}
            </span>
            {expanded ? (
              <ChevronUp className="w-4 h-4 text-muted-foreground" />
            ) : (
              <ChevronDown className="w-4 h-4 text-muted-foreground" />
            )}
          </div>
        </div>
      </CardHeader>

      <AnimatePresence>
        {expanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2 }}
          >
            <CardContent className="p-0">
              {/* Invoice Amount Input */}
              <div className="p-4 bg-hb-sand-deep/10 border-b">
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <Receipt className="w-4 h-4 text-hb-terracotta" />
                    <span className="text-sm font-medium">Faktiskt fakturabelopp</span>
                  </div>
                  {!editingAmount && actualAmount > 0 && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 text-xs"
                      onClick={(e) => {
                        e.stopPropagation()
                        setEditingAmount(true)
                        setInvoiceInput(actualAmount.toString())
                      }}
                    >
                      Ändra
                    </Button>
                  )}
                </div>

                {editingAmount || actualAmount === 0 ? (
                  <div className="flex gap-2">
                    <div className="flex-1 relative">
                      <input
                        type="number"
                        value={invoiceInput}
                        onChange={(e) => setInvoiceInput(e.target.value)}
                        placeholder="Ange belopp från fakturan"
                        className="w-full h-10 px-3 rounded-lg bg-white dark:bg-input text-sm border border-border"
                        onClick={(e) => e.stopPropagation()}
                      />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">kr</span>
                    </div>
                    <Button
                      size="sm"
                      className="h-10"
                      onClick={(e) => {
                        e.stopPropagation()
                        handleSaveInvoice()
                      }}
                    >
                      <Check className="w-4 h-4" />
                    </Button>
                  </div>
                ) : (
                  <p className="font-serif-kpi text-lg font-bold text-hb-terracotta"><Amount value={actualAmount} /></p>
                )}

                {Math.round(paymentSplit.unregisteredDifference) >= 1 && (
                  <p className="mt-2 text-xs text-muted-foreground">
                    {formatCurrency(paymentSplit.unregisteredDifference)} på fakturan är inte registrerat.
                  </p>
                )}

                <Button
                  variant="outline"
                  size="sm"
                  className="w-full mt-3"
                  onClick={(e) => {
                    e.stopPropagation()
                    setReconciling(true)
                  }}
                >
                  <FileSearch className="w-4 h-4 mr-2" />
                  Stäm av mot en fil från banken
                </Button>
                <ReconcileDialog
                  open={reconciling}
                  onOpenChange={setReconciling}
                  card={card}
                  period={period}
                  periodLabel={formatInvoicePeriod(period)}
                  cardExpenses={cardExpenses}
                  invoiceAmount={actualAmount}
                />

                {/* Warning if registered > actual */}
                {paymentSplit.hasWarning && (
                  <div className="mt-3 p-2 rounded-lg bg-amber-50 dark:bg-amber-900/30 border border-amber-200 dark:border-amber-800 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                    <div className="text-xs text-amber-800 dark:text-amber-200">
                      <p className="font-medium">Registrerat mer än fakturan</p>
                      <p>Du har registrerat {formatCurrency(paymentSplit.registeredTotal)} men fakturan är {formatCurrency(actualAmount)}. Kontrollera om något är dubbelregistrerat eller har fel datum.</p>
                    </div>
                  </div>
                )}
              </div>

              {/* Payment Split */}
              {partner && actualAmount > 0 && (
                <div className="p-4 bg-hb-tim/5 border-b">
                  <p className="text-xs font-medium text-muted-foreground mb-3">Betalningsfördelning</p>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="p-3 rounded-lg bg-white dark:bg-card shadow-sm">
                      <p className="text-xs text-muted-foreground">{user.first_name || 'Du'}</p>
                      <p className="font-serif-kpi text-lg font-bold text-hb-cognac"><Amount value={paymentSplit.userAmount} /></p>
                    </div>
                    <div className="p-3 rounded-lg bg-white dark:bg-card shadow-sm">
                      <p className="text-xs text-muted-foreground">{partner.first_name || 'Partner'}</p>
                      <p className="font-serif-kpi text-lg font-bold text-hb-cognac"><Amount value={paymentSplit.partnerAmount} /></p>
                    </div>
                  </div>
                  {Math.round(paymentSplit.unregisteredDifference) >= 1 && (
                    <p className="text-xs text-muted-foreground mt-2">
                      * Inkluderar {formatCurrency(paymentSplit.unregisteredDifference / 2)} var för oregistrerade utgifter
                    </p>
                  )}
                </div>
              )}

              {/* Expense List */}
              {expenses.length === 0 ? (
                <div className="p-8 text-center">
                  <CreditCard className="w-8 h-8 mx-auto text-muted-foreground/30 mb-2" />
                  <p className="text-sm text-muted-foreground">Inga utgifter denna period</p>
                </div>
              ) : (
                expenses.map((expense, index) => (
                  <div
                    key={expense.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => onEdit(expense)}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onEdit(expense) } }}
                    className={cn(
                      "flex items-center justify-between p-4 hover:bg-muted/30 active:bg-muted/50 active:scale-[0.99] transition w-full text-left cursor-pointer",
                      index !== expenses.length - 1 && "border-b border-border"
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-sm truncate">{expense.description}</p>
                      <p className="text-xs text-muted-foreground truncate">
                        {expense.category?.name ? `${expense.category.name} • ` : ''}
                        {formatRelativeDate(expense.date)} • {getAssignmentLabel(expense, user, partner)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {(() => {
                        const amount = expense.is_group_purchase ? (expense.group_purchase_total || expense.amount) : expense.amount
                        const isRefund = amount < 0
                        return (
                          <span className={cn('font-semibold', isRefund ? 'text-success' : 'text-hb-terracotta')}>
                            {isRefund ? '+' : '-'}{formatCurrency(Math.abs(amount))}
                          </span>
                        )
                      })()}
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-muted-foreground hover:text-destructive"
                        aria-label={`Ta bort ${expense.description}`}
                        onClick={(e) => {
                          e.stopPropagation()
                          onDelete(expense.id, expense.description)
                        }}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                ))
              )}

              {/* Paid toggle */}
              <div className="p-3 border-t border-border bg-muted/20">
                {invoice?.paid_at ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="w-full text-muted-foreground"
                    onClick={(e) => {
                      e.stopPropagation()
                      onTogglePaid(card.id, period, false, invoice?.actual_amount || 0)
                    }}
                  >
                    <Undo2 className="w-4 h-4 mr-2" />
                    Markera som obetald
                  </Button>
                ) : (
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-full text-success border-success/30 hover:bg-success/10"
                    onClick={(e) => {
                      e.stopPropagation()
                      onTogglePaid(card.id, period, true, invoice?.actual_amount || 0)
                    }}
                  >
                    <CheckCircle2 className="w-4 h-4 mr-2" />
                    Markera som betald
                  </Button>
                )}
              </div>
            </CardContent>
          </motion.div>
        )}
      </AnimatePresence>
    </Card>
  )
}


interface CreditCardSectionProps {
  card: CreditCardType
  periods: Map<string, ExpenseWithCategory[]>
  invoiceMap: Map<string, CCMInvoice>
  defaultExpanded: boolean
  user: { id: string; first_name: string | null }
  partner: { id: string; first_name: string | null } | null
  onEditCard: (card: CreditCardType) => void
  onDelete: (id: string, description: string) => void
  onEdit: (expense: ExpenseWithCategory) => void
  onUpdateInvoice: (cardId: string, period: string, amount: number) => void
  onTogglePaid: (cardId: string, period: string, paid: boolean, actualAmount: number) => void
  onMarkPaid: (card: CreditCardType, periods: string[]) => void
  markingPaid: boolean
}

function CreditCardSection({
  card,
  periods,
  invoiceMap,
  defaultExpanded,
  user,
  partner,
  onEditCard,
  onMarkPaid,
  markingPaid,
  ...handlers
}: CreditCardSectionProps) {
  const [expanded, setExpanded] = useState(defaultExpanded)
  const [showPaid, setShowPaid] = useState(false)

  const invoiceFor = (period: string) => invoiceMap.get(`${card.id}:${period}`)
  const entries = Array.from(periods.entries())
  const cardExpenses = useMemo(() => Array.from(periods.values()).flat(), [periods])
  const unpaid = entries.filter(([period]) => !invoiceFor(period)?.paid_at)
  const paid = entries.filter(([period]) => !!invoiceFor(period)?.paid_at)
  const unpaidTotal = unpaid.reduce((sum, [period, exps]) => sum + invoiceTotal(exps, invoiceFor(period)), 0)
  const overdue = unpaid.map(([period]) => period).filter((period) => isOverdue(period, card))

  const renderPeriod = ([period, expenses]: [string, ExpenseWithCategory[]]) => (
    <InvoicePeriodCard
      key={period}
      card={card}
      period={period}
      expenses={expenses}
      cardExpenses={cardExpenses}
      invoice={invoiceFor(period)}
      user={user}
      partner={partner}
      {...handlers}
    />
  )

  return (
    <Card className="border-0 shadow-sm overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded(v => !v)}
        className="w-full p-4 flex items-center justify-between hover:bg-muted/30 transition-colors"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-full bg-hb-terracotta/15 flex items-center justify-center shrink-0">
            <CreditCard className="w-5 h-5 text-hb-terracotta" />
          </div>
          <div className="text-left min-w-0">
            <div className="flex items-center gap-1.5">
              <h2 className="font-semibold text-hb-cognac truncate">{card.name}</h2>
              {card.is_default && (
                <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-hb-terracotta/15 text-hb-terracotta font-medium inline-flex items-center gap-0.5">
                  <Star className="w-2.5 h-2.5" />
                  Standard
                </span>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              Bryts den {formatDayOrdinal(card.invoice_break_date)} · betalas den {formatDayOrdinal(card.due_day)}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0 ml-2">
          <div className="text-right">
            <p className="font-serif-kpi font-bold text-hb-terracotta"><Amount value={unpaidTotal} /></p>
            <p className="text-[10px] text-muted-foreground">obetalt</p>
          </div>
          <ChevronDown className={cn('w-5 h-5 text-muted-foreground transition-transform', expanded && 'rotate-180')} />
        </div>
      </button>

      <AnimatePresence>
        {expanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="overflow-hidden"
          >
            <div className="px-3 pb-3 space-y-3">
              {unpaid.length === 0 && paid.length === 0 ? (
                <div className="py-6 text-center">
                  <p className="text-sm font-medium">Kortet är klart. Nu behövs dina köp</p>
                  <p className="text-[13px] text-muted-foreground mt-1 mb-4">
                    Koppla Apple Pay så kommer nya köp in av sig själva
                    , och läs in en fil för dem du redan gjort.
                  </p>
                  <div className="flex flex-col gap-2">
                    <Button asChild>
                      <Link href="/settings/shortcuts"><Nfc className="w-4 h-4 mr-2" />Koppla Apple Pay</Link>
                    </Button>
                    <Button asChild variant="outline">
                      <Link href="/import"><Upload className="w-4 h-4 mr-2" />Läs in en fil från {card.issuer ?? 'banken'}</Link>
                    </Button>
                  </div>
                </div>
              ) : (
                <>
                  {overdue.length > 0 && (
                    <div className="rounded-xl bg-secondary/60 p-3 space-y-2">
                      <p className="text-[13px]">
                        {overdue.length === 1
                          ? 'En faktura har passerat förfallodagen men är inte markerad som betald.'
                          : `${overdue.length} fakturor har passerat förfallodagen men är inte markerade som betalda.`}
                      </p>
                      <Button
                        variant="outline"
                        size="sm"
                        className="w-full"
                        disabled={markingPaid}
                        onClick={() => onMarkPaid(card, overdue)}
                      >
                        <CheckCircle2 className="w-4 h-4 mr-2" />
                        {overdue.length === 1 ? 'Markera den som betald' : 'Markera dem som betalda'}
                      </Button>
                    </div>
                  )}
                  {unpaid.map(renderPeriod)}
                </>
              )}

              {paid.length > 0 && (
                <div className="space-y-3">
                  <button
                    onClick={() => setShowPaid(v => !v)}
                    className="w-full flex items-center justify-between px-1 py-1 text-sm text-muted-foreground hover:text-foreground transition-colors"
                  >
                    <span className="flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-success" />
                      Betalda perioder ({paid.length})
                    </span>
                    <ChevronDown className={cn('w-4 h-4 transition-transform', showPaid && 'rotate-180')} />
                  </button>
                  <AnimatePresence>
                    {showPaid && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        className="space-y-3 overflow-hidden"
                      >
                        {paid.map(renderPeriod)}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              )}

              <Button
                variant="ghost"
                size="sm"
                className="w-full text-muted-foreground"
                onClick={() => onEditCard(card)}
              >
                <Pencil className="w-3.5 h-3.5 mr-2" />
                Kortinställningar
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </Card>
  )
}

export default function CCMDashboardPage() {
  const router = useRouter()
  const { data: user, isLoading: userLoading } = useUser()
  const { data: partner } = usePartner()
  const { data: allCcmExpenses = [], isLoading: expensesLoading, isError: cardReadFailed } = useCCMExpenses()
  const { data: cards = [], isLoading: cardsLoading } = useCreditCards()
  const { data: invoices = [] } = useCCMInvoices()
  const deleteExpense = useDeleteExpense()
  const upsertInvoice = useUpsertCCMInvoice()
  const setPeriodPaid = useSetCCMPeriodPaid()
  const setCCMEnabled = useSetCCMEnabled()
  const [groupPurchaseOpen, setGroupPurchaseOpen] = useState(false)
  const [editExpense, setEditExpense] = useState<ExpenseWithCategory | null>(null)
  const [editDialogOpen, setEditDialogOpen] = useState(false)
  const [editGroupPurchase, setEditGroupPurchase] = useState<ExpenseWithCategory | null>(null)
  const [editGroupPurchaseOpen, setEditGroupPurchaseOpen] = useState(false)
  const [cardDialogOpen, setCardDialogOpen] = useState(false)
  const [editingCard, setEditingCard] = useState<CreditCardType | null>(null)
  const [pendingDeletes, setPendingDeletes] = useState<Set<string>>(() => new Set())

  const handleEditExpense = (expense: ExpenseWithCategory) => {
    if (expense.is_group_purchase) {
      setEditGroupPurchase(expense)
      setEditGroupPurchaseOpen(true)
    } else {
      setEditExpense(expense)
      setEditDialogOpen(true)
    }
  }

  // Rows waiting in the undo window are already gone from the view
  const ccmExpenses = useMemo(
    () => (pendingDeletes.size ? allCcmExpenses.filter((e) => !pendingDeletes.has(e.id)) : allCcmExpenses),
    [allCcmExpenses, pendingDeletes]
  )
  const groupedByCard = useMemo(() => groupExpensesByCardAndPeriod(ccmExpenses, cards), [ccmExpenses, cards])

  const invoiceMap = useMemo(() => {
    const map = new Map<string, CCMInvoice>()
    invoices.forEach((inv) => map.set(`${inv.credit_card_id}:${inv.period}`, inv))
    return map
  }, [invoices])

  const openNewCard = () => {
    setEditingCard(null)
    setCardDialogOpen(true)
  }

  const openEditCard = (card: CreditCardType) => {
    setEditingCard(card)
    setCardDialogOpen(true)
  }

  // Undo window: the row is hidden at once, the delete only runs when the
  // toast closes without "Ångra" being pressed.
  const handleDelete = (id: string, description: string) => {
    const restore = () => setPendingDeletes((prev) => {
      const next = new Set(prev)
      next.delete(id)
      return next
    })
    setPendingDeletes((prev) => new Set(prev).add(id))

    let settled = false
    const commit = () => {
      if (settled) return
      settled = true
      // The hook rolls back and shows an error toast if the delete fails
      deleteExpense.mutate(id, { onSettled: restore })
    }
    toast(`"${description}" borttagen`, {
      duration: 5000,
      action: {
        label: 'Ångra',
        onClick: () => {
          settled = true
          restore()
        },
      },
      onAutoClose: commit,
      onDismiss: commit,
    })
  }

  const handleUpdateInvoice = async (cardId: string, period: string, amount: number) => {
    try {
      await upsertInvoice.mutateAsync({ creditCardId: cardId, period, actual_amount: amount })
      toast.success('Fakturabelopp sparat')
    } catch {
      toast.error('Kunde inte spara fakturabelopp')
    }
  }

  const handleTogglePaid = async (cardId: string, period: string, paid: boolean, actualAmount: number) => {
    try {
      await setPeriodPaid.mutateAsync({ creditCardId: cardId, period, paid, actualAmount })
      toast.success(paid ? 'Period markerad som betald' : 'Period markerad som obetald')
    } catch {
      toast.error('Kunde inte uppdatera perioden')
    }
  }

  // Importing history leaves every old invoice unpaid; settle them in one go.
  const handleMarkPaid = async (card: CreditCardType, periods: string[]) => {
    const count = periods.length === 1 ? 'fakturan' : `${periods.length} fakturor`
    try {
      await Promise.all(
        periods.map((period) =>
          setPeriodPaid.mutateAsync({
            creditCardId: card.id,
            period,
            paid: true,
            actualAmount: invoiceMap.get(`${card.id}:${period}`)?.actual_amount || 0,
          })
        )
      )
      toast.success(`Markerade ${count} som ${periods.length === 1 ? 'betald' : 'betalda'}`)
    } catch {
      toast.error('Kunde inte markera alla fakturor. Försök igen.')
    }
  }

  if (cardReadFailed) return <p role="alert">Kunde inte läsa kortköpen. Försök igen.</p>
  if (userLoading || expensesLoading || cardsLoading) {
    return <LoadingPage />
  }

  if (!user?.ccm_enabled) {
    return (
      <div className="p-4 space-y-6">
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className="hidden md:flex items-center gap-4"
        >
          <Button variant="ghost" size="icon" onClick={() => router.back()}>
            <ArrowLeft className="w-5 h-5" />
          </Button>
          <div>
            <h1 className="text-xl font-bold text-hb-cognac">Kreditkort</h1>
          </div>
        </motion.div>

        <Card className="border-0 shadow-sm">
          <CardContent className="py-12 text-center">
            <CreditCard className="w-12 h-12 mx-auto text-muted-foreground/30 mb-3" />
            <p className="text-muted-foreground font-medium">Kreditkort är inte påslaget</p>
            <p className="text-sm text-muted-foreground/70 mt-1 mb-4">
              Slå på det så ser du vad nästa faktura blir, köp för köp
            </p>
            <Button
              variant="outline"
              size="sm"
              disabled={!user || setCCMEnabled.isPending}
              onClick={() => user && setCCMEnabled.mutate({ userId: user.id, enabled: true })}
            >
              <CreditCard className="w-4 h-4 mr-2" />
              Slå på Kreditkort
            </Button>
            <p className="text-xs text-muted-foreground/70 mt-3">
              Kan stängas av under Mer → Funktioner
            </p>
          </CardContent>
        </Card>
      </div>
    )
  }

  const totalCCM = sumCardExpenses(ccmExpenses)
  const unpaidByCard = cards.map(card => {
    const periods = groupedByCard.get(card.id) || new Map<string, ExpenseWithCategory[]>()
    const unpaid = Array.from(periods.entries())
      .filter(([period]) => !invoiceMap.get(`${card.id}:${period}`)?.paid_at)
      .reduce((sum, [period, exps]) => sum + invoiceTotal(exps, invoiceMap.get(`${card.id}:${period}`)), 0)
    return { card, unpaid }
  })
  // Without a card, purchases are not on any invoice yet: all of them are unpaid.
  const totalUnpaid = cards.length === 0 ? totalCCM : unpaidByCard.reduce((s, c) => s + c.unpaid, 0)
  // Next payment date among unpaid invoices, for the line on the 3D card
  const nextDue = cards
    .flatMap((card) =>
      Array.from((groupedByCard.get(card.id) || new Map<string, ExpenseWithCategory[]>()).keys())
        .filter((period) => !invoiceMap.get(`${card.id}:${period}`)?.paid_at && !isOverdue(period, card))
        .map((period) => getInvoicePaymentDate(period, card))
    )
    .sort((a, b) => a.getTime() - b.getTime())[0]
  const nextDueLabel = nextDue
    ? new Intl.DateTimeFormat('sv-SE', { day: 'numeric', month: 'short' }).format(nextDue)
    : null
  const userRef = { id: user.id, first_name: user.first_name }
  const partnerRef = partner ? { id: partner.id, first_name: partner.first_name } : null

  return (
    <div className="p-4 space-y-4">
      {/* Header */}
      <motion.div
        initial={{ opacity: 0, y: -10 }}
        animate={{ opacity: 1, y: 0 }}
        className="hidden md:flex items-center gap-4"
      >
        <Button variant="ghost" size="icon" onClick={() => router.back()} aria-label="Tillbaka">
          <ArrowLeft className="w-5 h-5" />
        </Button>
        <h1 className="text-xl font-bold text-hb-cognac">Kreditkort</h1>
      </motion.div>

      {/* Summary Card — alla kort */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.05 }}
      >
        <CreditCard3D
          label={cards.length === 1 ? cards[0].name : cards.length > 1 ? 'Alla kort' : 'Kreditkort'}
          caption={nextDueLabel ? `Obetalt · nästa förfaller ${nextDueLabel}` : 'Obetalt'}
          amount={totalUnpaid}
          footerLeft={`${ccmExpenses.length} ${ccmExpenses.length === 1 ? 'utgift' : 'utgifter'}`}
          footerRight={`${formatCurrency(totalCCM)} totalt`}
        />
        {cards.length > 1 && (
          <div className="mt-1 rounded-[24px] bg-card divide-y divide-border overflow-hidden">
            {unpaidByCard.map(({ card, unpaid }) => (
              <div key={card.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                <span className="truncate text-muted-foreground">{card.name}</span>
                <Amount value={unpaid} className="shrink-0 text-[14px]" />
              </div>
            ))}
          </div>
        )}
      </motion.div>

      <CardAlerts />

      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.1 }}
      >
        <Button
          variant="outline"
          onClick={() => setGroupPurchaseOpen(true)}
          className="w-full text-hb-cognac border-hb-cognac/30 hover:bg-hb-cognac/10"
        >
          <Plus className="w-4 h-4 mr-2" />
          Registrera utlägg
        </Button>
      </motion.div>

      {/* Kort */}
      {cards.length === 0 ? (
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.15 }}
        >
          <Card className="border-0 shadow-sm">
            <CardContent className="py-12 text-center">
              <CreditCard className="w-12 h-12 mx-auto text-muted-foreground/30 mb-3" />
              <p className="text-muted-foreground">Inga kreditkort ännu</p>
              <p className="text-sm text-muted-foreground/70 mt-1 mb-4">
                {ccmExpenses.length > 0
                  ? `Du har ${ccmExpenses.length === 1 ? '1 köp' : `${ccmExpenses.length} köp`} på kreditkort. Lägg till kortet så hamnar de på rätt faktura.`
                  : 'Lägg till ditt första kort för att börja spåra fakturor'}
              </p>
              <Button size="sm" onClick={openNewCard}>
                <Plus className="w-4 h-4 mr-2" />
                Lägg till kreditkort
              </Button>
            </CardContent>
          </Card>
        </motion.div>
      ) : (
        <div className="space-y-3">
          <p className="label-caps text-muted-foreground px-1 -mb-1">
            {cards.length === 1 ? '1 kort' : `${cards.length} kort`}
          </p>
          {cards.map((card, index) => (
            <motion.div
              key={card.id}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.15 + index * 0.05 }}
            >
              <CreditCardSection
                card={card}
                periods={groupedByCard.get(card.id) || new Map()}
                invoiceMap={invoiceMap}
                defaultExpanded={cards.length === 1}
                user={userRef}
                partner={partnerRef}
                onEditCard={openEditCard}
                onDelete={handleDelete}
                onEdit={handleEditExpense}
                onUpdateInvoice={handleUpdateInvoice}
                onTogglePaid={handleTogglePaid}
                onMarkPaid={handleMarkPaid}
                markingPaid={setPeriodPaid.isPending}
              />
            </motion.div>
          ))}

          <button
            type="button"
            onClick={openNewCard}
            className="w-full p-4 rounded-xl border-2 border-dashed border-border text-sm text-muted-foreground hover:border-hb-terracotta/50 hover:text-hb-terracotta transition-colors flex items-center justify-center gap-2"
          >
            <Plus className="w-4 h-4" />
            Lägg till kreditkort
          </button>
        </div>
      )}

      <div className="flex items-center gap-2 text-xs text-muted-foreground px-1">
        <Calendar className="w-3.5 h-3.5" />
        <span>Köp hamnar på standardkortet — byt kort genom att öppna transaktionen</span>
      </div>

      {cards.length > 0 && ccmExpenses.length > 0 && (
        <Link
          href="/settings/shortcuts"
          className="flex items-center gap-3 rounded-2xl bg-card px-4 py-3.5 hover:bg-secondary/40 transition-colors"
        >
          <Nfc className="w-5 h-5 text-hb-cognac shrink-0" />
          <span className="flex-1 min-w-0">
            <span className="block text-sm font-medium">Få in köpen automatiskt</span>
            <span className="block text-[12px] text-muted-foreground">Koppla Apple Pay på din iPhone</span>
          </span>
          <ChevronDown className="w-4 h-4 text-muted-foreground -rotate-90 shrink-0" />
        </Link>
      )}

      <UtlaggDialog
        open={groupPurchaseOpen}
        onOpenChange={setGroupPurchaseOpen}
      />

      <UtlaggDialog
        open={editGroupPurchaseOpen}
        onOpenChange={(open) => {
          setEditGroupPurchaseOpen(open)
          if (!open) setEditGroupPurchase(null)
        }}
        editExpense={editGroupPurchase}
      />

      <ExpenseEditDialog
        expense={editExpense}
        open={editDialogOpen}
        onOpenChange={setEditDialogOpen}
      />

      <CreditCardDialog
        open={cardDialogOpen}
        onOpenChange={setCardDialogOpen}
        card={editingCard}
        isOnlyCard={cards.length === 0 || (cards.length === 1 && editingCard?.id === cards[0].id)}
      />
    </div>
  )
}
