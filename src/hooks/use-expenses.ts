'use client'

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { createClient } from '@/lib/supabase/client'
import { assignmentToSave } from '@/hooks/use-user'
import { getInvoicePeriod } from '@/lib/utils/invoice-period'
import { belongsInExpenseQuery, insertExpenseByDate } from '@/lib/utils/expense-cache'
import type { Expense, ExpenseWithCategory, Category, Profile } from '@/types'
import type { InsertTables, UpdateTables } from '@/types/database'
import { getBudgetPeriod, getPeriodDates } from '@/lib/utils/budget-period'
import { readPages } from '@/lib/utils/read-pages'
import { format } from 'date-fns'
import { toast } from 'sonner'
import { handleMutationError, generateTempId } from '@/lib/utils/error-handler'

/**
 * Extended type for optimistic expenses that includes a flag to identify them
 */
export interface OptimisticExpenseWithCategory extends ExpenseWithCategory {
  _isOptimistic?: boolean
}

interface UseExpensesOptions {
  period?: string
  salaryDay?: number
  limit?: number
  categoryId?: string
}

export function useExpenses(options?: UseExpensesOptions) {
  const supabase = createClient()

  return useQuery({
    queryKey: ['expenses', options],
    queryFn: async () => {
      let query = supabase
        .from('expenses')
        .select(`
          *,
          category:categories(*)
        `)
        .order('date', { ascending: false })
        .order('created_at', { ascending: false })

      // Filter by period if provided
      if (options?.period && options?.salaryDay) {
        const { startDate, endDate } = getPeriodDates(options.period, options.salaryDay)
        
        query = query
          .gte('date', format(startDate, 'yyyy-MM-dd'))
          .lte('date', format(endDate, 'yyyy-MM-dd'))
      }

      if (options?.categoryId) {
        query = query.eq('category_id', options.categoryId)
      }

      if (options?.limit) {
        query = query.limit(options.limit)
      }

      const { data, error } = await query
      if (error) throw error
      return data as ExpenseWithCategory[]
    },
  })
}

export function useRecentExpenses(limit: number = 5) {
  const supabase = createClient()

  return useQuery({
    queryKey: ['expenses', 'recent', limit],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('expenses')
        .select(`
          *,
          category:categories(*)
        `)
        .order('date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(limit)

      if (error) throw error
      return data as ExpenseWithCategory[]
    },
  })
}

const importBanks = ['SEB', 'Swedbank', 'Amex', 'Norwegian'] as const

/**
 * Latest transaction date per bank among expenses that came from a
 * transaction file — tells from which date the next bank file must be downloaded.
 */
export function useLatestImportedTransactionDates(userId?: string) {
  const supabase = createClient()

  return useQuery({
    queryKey: ['dashboard', 'latest-csv-transaction-dates', userId],
    enabled: !!userId,
    queryFn: async () => {
      if (!userId) throw new Error('Not authenticated')

      const dates: Record<(typeof importBanks)[number], string | null> = {
        SEB: null,
        Swedbank: null,
        Amex: null,
        Norwegian: null,
      }

      await Promise.all(importBanks.map(async (bank) => {
        const { data, error } = await supabase
          .from('expenses')
          .select('date')
          .eq('user_id', userId)
          .eq('bank', bank)
          // Only transaction files (CSV/Excel read in by the app or by Claude):
          // auto-synced rows must not hide a gap in the downloaded bank files.
          .eq('import_source', 'csv')
          .order('date', { ascending: false })
          .limit(1)
          .maybeSingle()

        if (error) throw error
        const latest = data as { date: string } | null
        dates[bank] = latest?.date ?? null
      }))

      return dates
    },
  })
}

export function useExpensesByPeriod(periodOrSalaryDay: string | number, salaryDay?: number) {
  const supabase = createClient()
  
  // Determine if first arg is a period string or salaryDay
  let periodStr: string
  let dates: { startDate: Date; endDate: Date }
  
  if (typeof periodOrSalaryDay === 'string') {
    // Called with period string and salaryDay
    periodStr = periodOrSalaryDay
    dates = getPeriodDates(periodStr, salaryDay || 25)
  } else {
    // Called with just salaryDay (backward compatible)
    const period = getBudgetPeriod(new Date(), periodOrSalaryDay)
    periodStr = period.period
    dates = { startDate: period.startDate, endDate: period.endDate }
  }

  const from = format(dates.startDate, 'yyyy-MM-dd')
  const to = format(dates.endDate, 'yyyy-MM-dd')
  return useQuery({
    queryKey: ['expenses', 'period', periodStr, from, to],
    queryFn: () => readPages(async (start, end) => {
      const { data, error } = await supabase.from('expenses')
        .select('*, category:categories(*)')
        .gte('date', from).lte('date', to)
        .order('date', { ascending: false }).order('id')
        .range(start, end)
      if (error) throw error
      return data as ExpenseWithCategory[]
    }),
    enabled: !!periodStr,
  })
}

const createExpenseKey = ['create-expense']

interface UseCreateExpenseOptions {
  /** Set to false when the caller shows its own error message. */
  errorToast?: boolean
}

export function useCreateExpense({ errorToast = true }: UseCreateExpenseOptions = {}) {
  const supabase = createClient()
  const queryClient = useQueryClient()

  return useMutation({
    mutationKey: createExpenseKey,
    // Offline must fail straight away. By default the mutation waits for the
    // network, and an expense the user believes is saved is lost if the app closes.
    networkMode: 'always',
    mutationFn: async (expense: InsertTables<'expenses'>) => {
      const { data: { user }, error: authError } = await supabase.auth.getUser()
      if (!user) throw authError ?? new Error('Not authenticated')

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase.from('expenses') as any)
        .insert({
          ...expense,
          cost_assignment: assignmentToSave(queryClient, expense.cost_assignment),
          user_id: user.id,
        })
        .select(`
          *,
          category:categories(*)
        `)
        .single()

      if (error) throw error

      const createdExpense = data as ExpenseWithCategory

      // An expense in a savings goal's category counts towards that goal; the DB
      // trigger on expenses writes the contribution
      if (createdExpense.category?.linked_savings_goal_id) {
        queryClient.invalidateQueries({ queryKey: ['savings-goals'] })
        queryClient.invalidateQueries({ queryKey: ['savings-goal-contributions'] })
      }

      return createdExpense
    },
    onMutate: async (newExpense) => {
      // Cancel any outgoing refetches
      await queryClient.cancelQueries({ queryKey: ['expenses'] })

      // Get the category for the optimistic expense
      const categories = queryClient.getQueryData<Category[]>(['categories', undefined])
      const category = newExpense.category_id ? categories?.find(c => c.id === newExpense.category_id) : null

      // Create optimistic expense with temp ID
      const optimisticExpense: OptimisticExpenseWithCategory = {
        id: generateTempId(),
        user_id: newExpense.user_id || '',
        category_id: newExpense.category_id || null,
        amount: newExpense.amount,
        description: newExpense.description,
        date: newExpense.date || format(new Date(), 'yyyy-MM-dd'),
        cost_assignment: assignmentToSave(queryClient, newExpense.cost_assignment || 'shared'),
        assigned_to: newExpense.assigned_to || null,
        is_recurring: newExpense.is_recurring || false,
        recurring_expense_id: newExpense.recurring_expense_id || null,
        is_ccm: newExpense.is_ccm || false,
        is_group_purchase: newExpense.is_group_purchase || false,
        group_purchase_total: newExpense.group_purchase_total || null,
        group_purchase_user_share: newExpense.group_purchase_user_share || null,
        group_purchase_partner_share: newExpense.group_purchase_partner_share || null,
        group_purchase_swish_amount: newExpense.group_purchase_swish_amount || null,
        group_purchase_swish_recipient: newExpense.group_purchase_swish_recipient || null,
        temporary_budget_id: newExpense.temporary_budget_id || null,
        temporary_budget_category_id: newExpense.temporary_budget_category_id || null,
        original_currency: newExpense.original_currency || null,
        original_amount: newExpense.original_amount || null,
        bank: newExpense.bank || null,
        is_refund: newExpense.is_refund || false,
        credit_card_id: newExpense.credit_card_id || null,
        import_source: newExpense.import_source ?? null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        category: category || (newExpense.category_id ? {
          id: newExpense.category_id,
          user_id: '',
          name: 'Laddar...',
          cost_type: 'Variable' as const,
          subcategory: 'Other' as const,
          default_value: 0,
          is_default: false,
          is_shared_expense: false,
          shared_with: null,
          linked_savings_goal_id: null,
          excludes_from_expense_total: false,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        } : null),
        _isOptimistic: true,
      }

      // Only the lists it belongs in, and only those already loaded
      const userSalaryDay = queryClient.getQueryData<Profile | null>(['user'])?.salary_day || 25
      const periodRange = (period: string, salaryDay = userSalaryDay) => {
        const { startDate, endDate } = getPeriodDates(period, salaryDay)
        return { from: format(startDate, 'yyyy-MM-dd'), to: format(endDate, 'yyyy-MM-dd') }
      }
      queryClient
        .getQueriesData<OptimisticExpenseWithCategory[]>({ queryKey: ['expenses'] })
        .forEach(([queryKey, old]) => {
          if (!old || !belongsInExpenseQuery(queryKey, optimisticExpense, periodRange)) return
          queryClient.setQueryData(queryKey, insertExpenseByDate(old, optimisticExpense, queryKey))
        })

      return { tempId: optimisticExpense.id }
    },
    onError: (error, _newExpense, context) => {
      // Take out this expense only: restoring a snapshot would also drop one
      // saved right after it
      if (context) {
        queryClient.setQueriesData<OptimisticExpenseWithCategory[]>({ queryKey: ['expenses'] }, (old) =>
          old?.filter((e) => e.id !== context.tempId)
        )
      }
      if (errorToast) handleMutationError('expense', 'create', error, toast.error)
    },
    onSettled: () => {
      // The last one refetches: a refetch now would hide expenses still on their way
      if (queryClient.isMutating({ mutationKey: createExpenseKey }) > 1) return
      queryClient.invalidateQueries({ queryKey: ['expenses'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard'] })
    },
  })
}

export function useUpdateExpense() {
  const supabase = createClient()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async ({ id, ...updates }: UpdateTables<'expenses'> & { id: string }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase.from('expenses') as any)
        .update(updates)
        .eq('id', id)
        .select(`
          *,
          category:categories(*)
        `)
        .single()

      if (error) throw error
      return data as ExpenseWithCategory
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['expenses'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      // Category, amount or cost assignment may have moved a savings goal
      // contribution (the DB trigger on expenses keeps them in step)
      queryClient.invalidateQueries({ queryKey: ['savings-goals'] })
      queryClient.invalidateQueries({ queryKey: ['savings-goal-contributions'] })
    },
  })
}

export function useDeleteExpense() {
  const supabase = createClient()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from('expenses')
        .delete()
        .eq('id', id)
        .select('id').single()

      if (error) throw error
    },
    onMutate: async (deletedId) => {
      // Cancel any outgoing refetches to avoid overwriting optimistic update
      await queryClient.cancelQueries({ queryKey: ['expenses'] })

      // Snapshot current data for all expense queries
      const previousExpenses = queryClient.getQueriesData<ExpenseWithCategory[]>({
        queryKey: ['expenses'],
      })

      // Optimistically remove the expense from all queries
      queryClient.setQueriesData<ExpenseWithCategory[]>(
        { queryKey: ['expenses'] },
        (old) => {
          if (!old) return []
          return old.filter((expense) => expense.id !== deletedId)
        }
      )

      return { previousExpenses }
    },
    onError: (error, _deletedId, context) => {
      // Rollback to previous data on error
      if (context?.previousExpenses) {
        context.previousExpenses.forEach(([queryKey, data]) => {
          queryClient.setQueryData(queryKey, data)
        })
      }
      handleMutationError('expense', 'delete', error, toast.error)
    },
    onSettled: () => {
      // Always refetch after error or success to ensure consistency
      queryClient.invalidateQueries({ queryKey: ['expenses'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      // Also invalidate savings goals in case the expense was linked to one
      queryClient.invalidateQueries({ queryKey: ['savings-goals'] })
      queryClient.invalidateQueries({ queryKey: ['savings-goal-contributions'] })
    },
  })
}

/**
 * Get CCM (Credit Card) expenses grouped by invoice period
 * Invoice period is based on the user's ccm_invoice_break_date setting
 */
export function useCCMExpenses() {
  const supabase = createClient()
  return useQuery({
    queryKey: ['expenses', 'ccm'],
    queryFn: () => readPages(async (start, end) => {
      const { data, error } = await supabase.from('expenses')
        .select('*, category:categories(*)')
        .eq('is_ccm', true)
        .order('date', { ascending: false }).order('id')
        .range(start, end)
      if (error) throw error
      return data as ExpenseWithCategory[]
    }),
  })
}

/**
 * Group CCM expenses by invoice period
 */
export function groupExpensesByInvoicePeriod(
  expenses: ExpenseWithCategory[],
  invoiceBreakDate: number
): Map<string, ExpenseWithCategory[]> {
  const grouped = new Map<string, ExpenseWithCategory[]>()

  expenses.forEach((expense) => {
    const period = getInvoicePeriod(expense.date, invoiceBreakDate)
    const existing = grouped.get(period) || []
    grouped.set(period, [...existing, expense])
  })

  // Sort periods in descending order (newest first)
  const sortedPeriods = Array.from(grouped.keys()).sort((a, b) => b.localeCompare(a))
  const sortedMap = new Map<string, ExpenseWithCategory[]>()
  sortedPeriods.forEach((period) => {
    sortedMap.set(period, grouped.get(period)!)
  })

  return sortedMap
}
