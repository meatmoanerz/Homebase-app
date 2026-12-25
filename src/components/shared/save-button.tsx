'use client'

import { AnimatePresence, motion } from 'framer-motion'
import { Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils/cn'

interface SaveButtonProps {
  /** True for a moment after a save: the button pulses and shows a check. */
  saved: boolean
  label: string
  savedLabel: string
  className?: string
}

const ease = [0.2, 0, 0, 1] as const

/**
 * Submit button that confirms the save itself, where the finger already is.
 * With reduced motion the colour and the check still change.
 */
export function SaveButton({ saved, label, savedLabel, className }: SaveButtonProps) {
  return (
    <motion.div
      className="relative"
      animate={{ scale: saved ? [1, 1.035, 1] : 1 }}
      transition={{ duration: 0.35, ease }}
    >
      <AnimatePresence>
        {saved && (
          <motion.span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-full bg-success"
            initial={{ opacity: 0.45, scaleX: 1, scaleY: 1 }}
            animate={{ opacity: 0, scaleX: 1.06, scaleY: 1.5 }}
            transition={{ duration: 0.6, ease: 'easeOut' }}
          />
        )}
      </AnimatePresence>
      <Button type="submit" variant={saved ? 'success' : 'default'} className={cn('relative w-full', saved && 'dark:text-hb-nav', className)}>
        {saved ? (
          <>
            <motion.span initial={{ scale: 0.3 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 500, damping: 18 }}>
              <Check aria-hidden="true" />
            </motion.span>
            {savedLabel}
          </>
        ) : (
          label
        )}
      </Button>
      <span role="status" className="sr-only">{saved ? savedLabel : ''}</span>
    </motion.div>
  )
}
