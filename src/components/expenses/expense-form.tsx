'use client'

import { useState, useRef, useEffect, useMemo } from 'react'
import { useRouter } from 'next/navigation'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { useDefaultCreditCard } from '@/hooks/use-credit-cards'
import { useCreateExpense } from '@/hooks/use-expenses'
import { useCategoriesByType, useFrequentCategoryIds } from '@/hooks/use-categories'
import { findMatchingMapping, incrementMappingHit, useCategoryMappings } from '@/hooks/use-category-mappings'
import { triggerHaptic } from '@/hooks/use-capacitor'
import { useActiveTemporaryBudgets, useUpdateTemporaryBudgetSpent } from '@/hooks/use-temporary-budgets'
import { useUser, usePartner } from '@/hooks/use-user'
import { toast } from 'sonner'
import { CreditCard, Check, Briefcase } from 'lucide-react'
import { format } from 'date-fns'
import { sv } from 'date-fns/locale'
import { cn } from '@/lib/utils/cn'
import { getErrorMessage } from '@/lib/utils/error-handler'
import { formatCurrency } from '@/lib/utils/formatters'
import { SaveButton } from '@/components/shared/save-button'
import { CategoryQuickPicks } from './category-quick-picks'
import type { Category } from '@/types'

const expenseSchema = z.object({
  amount: z.number().positive('Belopp måste vara positivt'),
  description: z.string().min(1, 'Beskrivning krävs'),
  category_id: z.string().uuid('Välj en kategori').or(z.literal('')),
  date: z.string(),
  is_ccm: z.boolean(),
  cost_assignment: z.enum(['personal', 'shared', 'partner']),
})

type ExpenseFormData = z.infer<typeof expenseSchema>

/** Everything needed to send the expense, or put it back in the form. */
interface ExpenseDraft {
  data: ExpenseFormData
  projectBudgetId: string | null
  projectCategoryId: string | null
  effectiveCategoryId: string
}

const QUICK_PICKS = 5
/** How long the button shows that the expense was saved. */
const SAVED_MS = 1400

export function ExpenseForm() {
  const { data: user } = useUser()
  const { data: partner } = usePartner()
  const { fixed, variable, savings, isLoading: categoriesLoading } = useCategoriesByType()
  const { data: frequentIds, isError: usageFailed } = useFrequentCategoryIds(user?.id)
  const { data: mappings } = useCategoryMappings()
  const createExpense = useCreateExpense({ errorToast: false })
  const router = useRouter()
  const { data: activeProjectBudgets } = useActiveTemporaryBudgets()
  const updateSpent = useUpdateTemporaryBudgetSpent()
  const hasPartner = !!partner
  const [amountDisplay, setAmountDisplay] = useState('')
  const [categorySearch, setCategorySearch] = useState('')
  const [categoryOpen, setCategoryOpen] = useState(false)
  const [selectedProjectBudgetId, setSelectedProjectBudgetId] = useState<string | null>(null)
  const [selectedProjectCategoryId, setSelectedProjectCategoryId] = useState<string | null>(null)
  const [justSaved, setJustSaved] = useState(false)
  const savedTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const mounted = useRef(false)
  const amountInputRef = useRef<HTMLInputElement>(null)
  const categoryInputRef = useRef<HTMLInputElement>(null)
  const categoryDropdownRef = useRef<HTMLDivElement>(null)
  const dateInputRef = useRef<HTMLInputElement>(null)

  const isCCMEnabled = user?.ccm_enabled || false
  const { data: defaultCard } = useDefaultCreditCard()

  const form = useForm<ExpenseFormData>({
    resolver: zodResolver(expenseSchema),
    defaultValues: {
      amount: 0,
      description: '',
      category_id: '',
      date: format(new Date(), 'yyyy-MM-dd'),
      is_ccm: isCCMEnabled, // Default to true if CCM is enabled
      cost_assignment: 'shared', // Default: delad 50/50
    },
  })

  const allCategories = useMemo(() => [...variable, ...fixed, ...savings], [variable, fixed, savings])

  // The form is created before the profile has loaded, so the default above
  // can be false the first time. Apply it once the profile is known, unless
  // the user has already flipped the switch.
  useEffect(() => {
    if (isCCMEnabled && !form.getFieldState('is_ccm').isDirty) form.setValue('is_ccm', true)
  }, [isCCMEnabled, form])
  
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      clearTimeout(savedTimer.current)
    }
  }, [])

  // The rules from the import, on what is being typed. Only a suggestion: a
  // category or project the user picks always wins.
  const description = form.watch('description')
  const pickedCategoryId = form.watch('category_id')
  const suggestion = useMemo(() => {
    const match = findMatchingMapping(description.trim(), mappings ?? [])
    const category = match && allCategories.find(c => c.id === match.category_id)
    return category ? { category, mappingId: match.id } : null
  }, [description, mappings, allCategories])
  const isSuggested = !pickedCategoryId && !selectedProjectBudgetId && !!suggestion

  const selectedCategory = isSuggested
    ? suggestion.category
    : allCategories.find(c => c.id === pickedCategoryId)

  // Most used first. Topped up with variable categories for someone who has
  // not registered much yet.
  const quickPicks = useMemo(() => {
    const used = (frequentIds ?? []).flatMap(id => allCategories.find(c => c.id === id) ?? [])
    return [...new Set([...used, ...variable])]
      .filter(c => !c.excludes_from_expense_total)
      .slice(0, QUICK_PICKS)
  }, [frequentIds, allCategories, variable])

  const selectedProject = activeProjectBudgets?.find(b => b.id === selectedProjectBudgetId)
  const selectedProjectCategory = selectedProject?.temporary_budget_categories?.find(c => c.id === selectedProjectCategoryId)

  const filteredCategories = useMemo(() => {
    if (!categorySearch) return { variable, fixed, savings }
    const search = categorySearch.toLowerCase()
    return {
      variable: variable.filter(c => c.name.toLowerCase().includes(search)),
      fixed: fixed.filter(c => c.name.toLowerCase().includes(search)),
      savings: savings.filter(c => c.name.toLowerCase().includes(search)),
    }
  }, [categorySearch, variable, fixed, savings])

  const filteredProjectBudgets = useMemo(() => {
    if (!activeProjectBudgets?.length) return []
    if (!categorySearch) return activeProjectBudgets
    const search = categorySearch.toLowerCase()
    return activeProjectBudgets.filter(b =>
      b.name.toLowerCase().includes(search) ||
      b.temporary_budget_categories?.some(c => c.name.toLowerCase().includes(search))
    )
  }, [categorySearch, activeProjectBudgets])

  // Auto-focus amount input on mount
  useEffect(() => {
    if (amountInputRef.current) {
      amountInputRef.current.focus()
    }
  }, [])

  // Close dropdown when clicking outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (categoryDropdownRef.current && !categoryDropdownRef.current.contains(event.target as Node)) {
        setCategoryOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  // Shown on the last button when the choice is not one of the quick picks
  const otherSelection = selectedProject
    ? `📁 ${selectedProject.name}${selectedProjectCategory ? ` — ${selectedProjectCategory.name}` : ''}`
    : selectedCategory && !quickPicks.includes(selectedCategory)
      ? selectedCategory.name
      : null

  const handleAmountChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value
    
    if (value === '') {
      setAmountDisplay('')
      form.setValue('amount', 0)
      return
    }
    
    const numValue = parseInt(value.replace(/\D/g, ''), 10)
    if (!isNaN(numValue)) {
      setAmountDisplay(numValue.toString())
      form.setValue('amount', numValue)
    }
  }

  const handleAmountFocus = () => {
    if (amountInputRef.current && amountDisplay) {
      amountInputRef.current.select()
    }
  }

  const handleCategorySelect = (category: Category) => {
    form.setValue('category_id', category.id)
    form.clearErrors('category_id')
    setSelectedProjectBudgetId(null)
    setSelectedProjectCategoryId(null)
    setCategorySearch('')
    setCategoryOpen(false)
  }

  const handleProjectSelect = (budgetId: string, categoryId?: string) => {
    const budget = activeProjectBudgets?.find(b => b.id === budgetId)
    form.clearErrors('category_id')
    setSelectedProjectBudgetId(budgetId)
    setSelectedProjectCategoryId(categoryId || null)
    if (budget?.linked_category_id) {
      form.setValue('category_id', budget.linked_category_id)
    } else {
      form.setValue('category_id', '')
    }
    setCategorySearch('')
    setCategoryOpen(false)
  }

  const formatDisplayDate = (dateStr: string) => {
    try {
      const date = new Date(dateStr)
      return format(date, 'd MMMM yyyy', { locale: sv })
    } catch {
      return dateStr
    }
  }

  function clearForm() {
    setAmountDisplay('')
    setCategorySearch('')
    setSelectedProjectBudgetId(null)
    setSelectedProjectCategoryId(null)
    form.reset({
      amount: 0,
      description: '',
      category_id: '',
      date: format(new Date(), 'yyyy-MM-dd'),
      is_ccm: isCCMEnabled, // Default to true if CCM is enabled
      cost_assignment: 'shared', // Default: delad 50/50
    })
  }

  function restoreForm(draft: ExpenseDraft) {
    clearTimeout(savedTimer.current)
    setJustSaved(false)
    setAmountDisplay(draft.data.amount.toString())
    setSelectedProjectBudgetId(draft.projectBudgetId)
    setSelectedProjectCategoryId(draft.projectCategoryId)
    form.reset(draft.data)
  }

  /** Sends the expense while the form is already free for the next one. */
  async function send(draft: ExpenseDraft) {
    try {
      await createExpense.mutateAsync({
        ...draft.data,
        category_id: draft.effectiveCategoryId,
        user_id: user?.id || '',
        temporary_budget_id: draft.projectBudgetId,
        temporary_budget_category_id: draft.projectCategoryId,
      })
    } catch (error) {
      const message = getErrorMessage('expense', 'create', error)
      const { amount, description, category_id } = form.getValues()
      const isFormFree = mounted.current && !amount && !description && !category_id
      if (isFormFree) {
        restoreForm(draft)
        toast.error(message, { description: 'Det du skrev ligger kvar i formuläret.' })
      } else {
        // The user has moved on, so the expense waits in the message instead
        setJustSaved(false)
        toast.error(message, {
          description: `${draft.data.description}, ${formatCurrency(draft.data.amount)} är inte sparad.`,
          duration: Infinity,
          action: { label: 'Försök igen', onClick: () => void send(draft) },
        })
      }
      return
    }

    // The expense is saved by now, so a failure here must not offer to save it again
    if (draft.projectBudgetId) {
      updateSpent.mutateAsync(draft.projectBudgetId).catch(() => {
        toast.error('Utgiften är sparad, men projektets summa kunde inte uppdateras')
      })
    }
  }

  function onSubmit(data: ExpenseFormData) {
    // Dismiss keyboard on mobile by blurring active element
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur()
    }

    const projectBudget = activeProjectBudgets?.find(b => b.id === selectedProjectBudgetId)
    const effectiveCategoryId = projectBudget?.linked_category_id || data.category_id || (isSuggested && suggestion.category.id)

    if (!effectiveCategoryId) {
      // Every expense needs a budget category. A project not linked to the
      // monthly budget has none, and this form has no second picker for it:
      // send the user to the project page, which asks for one.
      if (projectBudget) {
        toast.error('Välj budgetkategori på projektsidan', {
          description: `${projectBudget.name} är inte kopplat till månadsbudgeten, så utgiften behöver en budgetkategori.`,
          action: { label: 'Öppna projektet', onClick: () => router.push(`/budget/project/${projectBudget.id}`) },
        })
      } else {
        form.setError('category_id', { message: 'Välj en kategori' })
      }
      return
    }

    if (isSuggested) incrementMappingHit(suggestion.mappingId).catch(() => {})
    void send({
      data,
      projectBudgetId: selectedProjectBudgetId,
      projectCategoryId: selectedProjectCategoryId,
      effectiveCategoryId,
    })

    triggerHaptic('medium').catch(() => {})
    clearForm()
    setJustSaved(true)
    clearTimeout(savedTimer.current)
    savedTimer.current = setTimeout(() => setJustSaved(false), SAVED_MS)
    // With a keyboard, go straight to the next amount. On a phone that would
    // slide the keyboard up over the confirmation.
    if (window.matchMedia('(pointer: fine)').matches) amountInputRef.current?.focus()
  }

  // A second tap on the button would only complain about the emptied form
  function handleFormSubmit(e: React.FormEvent<HTMLFormElement>) {
    if (justSaved && !form.getValues('amount')) {
      e.preventDefault()
      return
    }
    void form.handleSubmit(onSubmit)(e)
  }

  const hasFilteredResults = filteredCategories.variable.length > 0 ||
    filteredCategories.fixed.length > 0 ||
    filteredCategories.savings.length > 0 ||
    filteredProjectBudgets.length > 0

  // Common input styles without focus ring - compact height
  const inputStyles = "w-full h-11 px-4 rounded-xl bg-muted text-sm transition-colors focus:outline-none focus:ring-0 focus:border-0"

  return (
    <form onSubmit={handleFormSubmit} className="space-y-4">
      {/* Amount - Compact centered input */}
      <div className="rounded-xl bg-hb-sage/20 py-5 px-6">
        <p className="text-muted-foreground text-xs text-center mb-2">Belopp</p>
        <div className="flex items-baseline justify-center gap-1">
          <input
            ref={amountInputRef}
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            placeholder="0"
            value={amountDisplay}
            onChange={handleAmountChange}
            onFocus={handleAmountFocus}
            className="text-4xl font-bold bg-transparent placeholder:text-muted-foreground/30 caret-hb-cognac tabular-nums text-right"
            style={{ 
              outline: 'none', 
              boxShadow: 'none',
              border: 'none',
              width: `${Math.max((amountDisplay || '0').length, 1) * 1.5}rem`,
              minWidth: '1.5rem',
              maxWidth: '12rem',
              padding: 0,
            }}
            autoFocus
          />
          <span className="text-xl text-muted-foreground font-medium shrink-0">kr</span>
        </div>
        {form.formState.errors.amount && (
          <p className="text-destructive text-xs mt-2 text-center">
            {form.formState.errors.amount.message}
          </p>
        )}
      </div>

      {/* Description */}
      <div className="space-y-2">
        <Label htmlFor="description" className="text-muted-foreground text-sm">Beskrivning</Label>
        <input
          id="description"
          placeholder="Vad köpte du?"
          {...form.register('description')}
          className={cn(inputStyles, "placeholder:text-muted-foreground/50")}
          style={{ outline: 'none', boxShadow: 'none' }}
        />
        {form.formState.errors.description && (
          <p className="text-destructive text-xs">
            {form.formState.errors.description.message}
          </p>
        )}
      </div>

      {/* Category - Searchable dropdown */}
      <div className="space-y-2" ref={categoryDropdownRef}>
        <div className="flex items-baseline justify-between gap-3">
          <Label className="text-muted-foreground text-sm">Kategori</Label>
          {isSuggested && <span className="text-xs text-muted-foreground">Vald utifrån beskrivningen</span>}
        </div>
        <CategoryQuickPicks
          categories={quickPicks}
          selectedId={selectedProject ? null : selectedCategory?.id ?? null}
          onSelect={handleCategorySelect}
          isLoading={categoriesLoading || (!frequentIds && !usageFailed)}
          otherLabel={otherSelection}
          open={categoryOpen}
          onToggle={() => {
            setCategoryOpen(!categoryOpen)
            if (!categoryOpen) setTimeout(() => categoryInputRef.current?.focus(), 0)
          }}
        />
        <div className="relative">
          {categoryOpen && (
            <input
              ref={categoryInputRef}
              type="text"
              aria-label="Sök kategori"
              placeholder="Sök kategori..."
              value={categorySearch}
              onChange={(e) => setCategorySearch(e.target.value)}
              className={cn(inputStyles, "text-base placeholder:text-muted-foreground/50")}
              style={{ outline: 'none', boxShadow: 'none', border: 'none' }}
            />
          )}

          {categoryOpen && (
            <div className="absolute z-50 w-full mt-2 bg-white dark:bg-card rounded-xl shadow-lg border border-border max-h-64 overflow-y-auto">
              {!hasFilteredResults ? (
                <div className="p-4 text-center text-muted-foreground text-sm">
                  Ingen kategori hittades
                </div>
              ) : (
                <>
                  {filteredCategories.variable.length > 0 && (
                    <div>
                      <div className="px-3 py-2 text-xs font-semibold text-muted-foreground bg-muted/50">
                        Rörliga kostnader
                      </div>
                      {filteredCategories.variable.map((cat) => (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => handleCategorySelect(cat)}
                          className="w-full px-4 py-3 text-left hover:bg-muted/50 flex items-center justify-between transition-colors"
                        >
                          <span>{cat.name}</span>
                          {selectedCategory?.id === cat.id && !selectedProjectBudgetId && (
                            <Check className="w-4 h-4 text-hb-cognac" />
                          )}
                        </button>
                      ))}
                    </div>
                  )}
                  {filteredCategories.fixed.length > 0 && (
                    <div>
                      <div className="px-3 py-2 text-xs font-semibold text-muted-foreground bg-muted/50">
                        Fasta kostnader
                      </div>
                      {filteredCategories.fixed.map((cat) => (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => handleCategorySelect(cat)}
                          className="w-full px-4 py-3 text-left hover:bg-muted/50 flex items-center justify-between transition-colors"
                        >
                          <span>{cat.name}</span>
                          {selectedCategory?.id === cat.id && !selectedProjectBudgetId && (
                            <Check className="w-4 h-4 text-hb-cognac" />
                          )}
                        </button>
                      ))}
                    </div>
                  )}
                  {filteredCategories.savings.length > 0 && (
                    <div>
                      <div className="px-3 py-2 text-xs font-semibold text-muted-foreground bg-muted/50">
                        Sparande
                      </div>
                      {filteredCategories.savings.map((cat) => (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => handleCategorySelect(cat)}
                          className="w-full px-4 py-3 text-left hover:bg-muted/50 flex items-center justify-between transition-colors"
                        >
                          <span>{cat.name}</span>
                          {selectedCategory?.id === cat.id && !selectedProjectBudgetId && (
                            <Check className="w-4 h-4 text-hb-cognac" />
                          )}
                        </button>
                      ))}
                    </div>
                  )}
                  {filteredProjectBudgets.length > 0 && (
                    <div>
                      <div className="px-3 py-2 text-xs font-semibold text-muted-foreground bg-muted/50 flex items-center gap-1.5">
                        <Briefcase className="w-3 h-3" />
                        Projektbudgetar
                      </div>
                      {filteredProjectBudgets.map((budget) => (
                        <div key={budget.id}>
                          <button
                            type="button"
                            onClick={() => handleProjectSelect(budget.id)}
                            className="w-full px-4 py-3 text-left hover:bg-muted/50 flex items-center justify-between transition-colors"
                          >
                            <span className="flex items-center gap-2">
                              <Briefcase className="w-3.5 h-3.5 text-muted-foreground" />
                              {budget.name}
                            </span>
                            {selectedProjectBudgetId === budget.id && !selectedProjectCategoryId && (
                              <Check className="w-4 h-4 text-hb-cognac" />
                            )}
                          </button>
                          {budget.temporary_budget_categories?.length > 0 && budget.temporary_budget_categories.map((cat) => (
                            <button
                              key={cat.id}
                              type="button"
                              onClick={() => handleProjectSelect(budget.id, cat.id)}
                              className="w-full pl-10 pr-4 py-2.5 text-left hover:bg-muted/50 flex items-center justify-between transition-colors text-sm"
                            >
                              <span className="text-muted-foreground">{cat.name}</span>
                              {selectedProjectBudgetId === budget.id && selectedProjectCategoryId === cat.id && (
                                <Check className="w-4 h-4 text-hb-cognac" />
                              )}
                            </button>
                          ))}
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
        {form.formState.errors.category_id && !selectedCategory && !selectedProject && (
          <p className="text-destructive text-xs">
            {form.formState.errors.category_id.message}
          </p>
        )}
      </div>

      {/* Date - Mobile-friendly date picker */}
      <div className="space-y-2">
        <Label className="text-muted-foreground text-sm">Datum</Label>
        <div className="relative">
          <input
            ref={dateInputRef}
            type="date"
            value={form.watch('date')}
            onChange={(e) => form.setValue('date', e.target.value)}
            className={cn(
              inputStyles,
              "cursor-pointer absolute inset-0 opacity-0 z-10"
            )}
          />
          <div className={cn(inputStyles, "flex items-center pointer-events-none")}>
            {formatDisplayDate(form.watch('date'))}
          </div>
        </div>
      </div>

      {/* Cost Assignment - Only show if partner is connected */}
      {/* Default (no selection) = shared, selecting a name = that person pays */}
      {hasPartner && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label className="text-muted-foreground text-xs">Vems utgift?</Label>
            <span className="text-[10px] text-muted-foreground">
              {form.watch('cost_assignment') === 'shared' ? 'Delad 50/50' : ''}
            </span>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => form.setValue('cost_assignment', form.watch('cost_assignment') === 'personal' ? 'shared' : 'personal')}
              className={cn(
                "flex-1 py-2 px-3 rounded-lg text-sm font-medium transition-all",
                form.watch('cost_assignment') === 'personal'
                  ? "bg-hb-cognac text-white"
                  : "bg-muted text-muted-foreground hover:bg-muted/80"
              )}
            >
              {user?.first_name || 'Mig'}
            </button>
            <button
              type="button"
              onClick={() => form.setValue('cost_assignment', form.watch('cost_assignment') === 'partner' ? 'shared' : 'partner')}
              className={cn(
                "flex-1 py-2 px-3 rounded-lg text-sm font-medium transition-all",
                form.watch('cost_assignment') === 'partner'
                  ? "bg-hb-cognac text-white"
                  : "bg-muted text-muted-foreground hover:bg-muted/80"
              )}
            >
              {partner?.first_name || 'Partner'}
            </button>
          </div>
        </div>
      )}

      {/* CCM Toggle */}
      {isCCMEnabled && (
        <div className="flex items-center justify-between p-4 rounded-xl bg-hb-sand-deep/20">
          <div className="flex items-center gap-3">
            <CreditCard className="w-5 h-5 text-hb-terracotta" />
            <div>
              <Label htmlFor="is_ccm" className="text-sm font-medium">
                Betald med kreditkort
              </Label>
              <p className="text-xs text-muted-foreground">
                {defaultCard ? `Registreras på ${defaultCard.name}` : 'Hamnar på kortfakturan'}
              </p>
            </div>
          </div>
          <Switch
            id="is_ccm"
            checked={form.watch('is_ccm')}
            onCheckedChange={(checked) => form.setValue('is_ccm', checked)}
          />
        </div>
      )}

      {/* Submit */}
      <SaveButton saved={justSaved} label="Spara utgift" savedLabel="Sparad" />
    </form>
  )
}
