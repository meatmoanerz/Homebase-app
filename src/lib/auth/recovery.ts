import { createClient } from '@supabase/supabase-js'

/**
 * Password recovery.
 *
 * The link in the e-mail must work in whichever browser opens it (on an iPhone
 * it is Safari, not the home-screen app it was asked for in), so it uses the
 * implicit flow: the tokens come in the address after #. The app's normal
 * client expects the other flow and signs out whoever is logged in when it
 * sees such an address, so the tokens are moved away before the app starts.
 */

const STORAGE_KEY = 'homebase-recovery'
export const RESET_PASSWORD_PATH = '/reset-password'

/** Inline script for the root layout: runs before any client code. */
export const recoveryLinkScript = `(function(){try{if(location.pathname==='${RESET_PASSWORD_PATH}'&&location.hash){sessionStorage.setItem('${STORAGE_KEY}',location.hash.slice(1));history.replaceState(history.state,'',location.pathname)}}catch(e){}})()`

/** A client of its own: it saves nothing and leaves the signed-in account alone. */
export function createRecoveryClient() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: {
      flowType: 'implicit',
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      storageKey: 'homebase-recovery-auth',
    },
  })
}

export type RecoveryLink =
  | { status: 'ok'; accessToken: string; refreshToken: string }
  | { status: 'expired' }
  | { status: 'missing' }

export function readRecoveryLink(): RecoveryLink {
  let stored: string | null = null
  try {
    stored = sessionStorage.getItem(STORAGE_KEY)
  } catch {
    // Storage can be blocked; the address is read instead.
  }
  const params = new URLSearchParams(stored ?? window.location.hash.slice(1))
  if (params.get('error') || params.get('error_code')) return { status: 'expired' }
  const accessToken = params.get('access_token')
  const refreshToken = params.get('refresh_token')
  if (params.get('type') !== 'recovery' || !accessToken || !refreshToken) return { status: 'missing' }
  return { status: 'ok', accessToken, refreshToken }
}

export function forgetRecoveryLink() {
  try {
    sessionStorage.removeItem(STORAGE_KEY)
  } catch {
    // Nothing was stored then.
  }
}
