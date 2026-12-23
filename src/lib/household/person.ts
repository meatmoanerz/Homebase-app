/** A person without an account gets a profile on this domain and can never sign in. */
export const MANAGED_PERSON_DOMAIN = 'person.homebase.invalid'

/** What a new account takes over from the one who has been keeping the books. */
export type TransferMode = 'all' | 'joined' | 'date'

export interface Transfer {
  mode: TransferMode
  /** YYYY-MM-DD, only used when mode is 'date' */
  from: string | null
}

export function isTransferMode(value: unknown): value is TransferMode {
  return value === 'all' || value === 'joined' || value === 'date'
}

export function isTransferComplete(transfer: Transfer): boolean {
  return transfer.mode !== 'date' || /^\d{4}-\d{2}-\d{2}$/.test(transfer.from ?? '')
}

/** True for someone added by the user, false for a partner with an own account. */
export function isManagedPerson(partner: { managed_by?: string | null } | null | undefined): boolean {
  return !!partner?.managed_by
}
