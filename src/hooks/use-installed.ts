'use client'

import { useSyncExternalStore } from 'react'

function subscribeNoop() {
  return () => {}
}

/**
 * True when the app runs from the home screen instead of a browser tab. Also
 * true on the server, so install hints never flash for those who have it.
 */
export function useIsInstalled(): boolean {
  return useSyncExternalStore(
    subscribeNoop,
    () =>
      window.matchMedia('(display-mode: standalone)').matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true,
    () => true
  )
}

export type PhonePlatform = 'iphone' | 'android' | 'other'

/** Which phone the page is open on; 'other' for computers and on the server. */
export function usePhonePlatform(): PhonePlatform {
  return useSyncExternalStore(
    subscribeNoop,
    () => {
      if (/iphone|ipod/i.test(navigator.userAgent)) return 'iphone'
      if (/android/i.test(navigator.userAgent)) return 'android'
      return 'other'
    },
    () => 'other'
  )
}
