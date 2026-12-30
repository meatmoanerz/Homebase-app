import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'

// Limit the SDK schema to the writes we can type. Older generated tables lack
// Relationships, which makes the current PostgREST client infer never.
type WriteSchema = {
  public: {
    Tables: {
      recurring_expenses: Database['public']['Tables']['recurring_expenses'] & { Relationships: [] }
    }
    Views: Record<never, never>
    Functions: Pick<Database['public']['Functions'],
      'save_budget' | 'register_recurring' | 'complete_manual_review' | 'create_shopping_list' | 'merge_receipt_products'>
  }
}

export function writes(client: SupabaseClient<Database>) {
  return client as unknown as SupabaseClient<WriteSchema>
}
