'use client'

import { ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils/cn'
import type { Category } from '@/types'

interface CategoryQuickPicksProps {
  categories: Category[]
  selectedId: string | null
  onSelect: (category: Category) => void
  isLoading?: boolean
  /** The current choice when it is not one of the quick picks. */
  otherLabel: string | null
  /** Whether the full list is open. */
  open: boolean
  onToggle: () => void
}

const chipClass = (selected: boolean) =>
  cn(
    'h-11 px-4 rounded-full text-sm font-medium transition-[background-color,color,transform] duration-150 active:scale-[0.97]',
    selected ? 'bg-hb-cognac text-hb-nav' : 'bg-muted text-muted-foreground hover:bg-muted/80'
  )

/** The user's most used categories as one-tap buttons, with the full list behind the last one. */
export function CategoryQuickPicks({
  categories,
  selectedId,
  onSelect,
  isLoading,
  otherLabel,
  open,
  onToggle,
}: CategoryQuickPicksProps) {
  if (isLoading) {
    return (
      <div className="flex flex-wrap gap-2" aria-hidden="true">
        {[72, 96, 84, 110, 76].map((width) => (
          <div key={width} style={{ width }} className="h-11 rounded-full bg-muted animate-pulse" />
        ))}
      </div>
    )
  }

  return (
    <div role="group" aria-label="Kategori" className="flex flex-wrap gap-2">
      {categories.map((category) => {
        const selected = category.id === selectedId
        return (
          <button
            key={category.id}
            type="button"
            aria-pressed={selected}
            onClick={() => onSelect(category)}
            className={chipClass(selected)}
          >
            {category.name}
          </button>
        )
      })}
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className={cn(chipClass(!!otherLabel), 'inline-flex max-w-full items-center gap-1.5')}
      >
        <span className="truncate">{otherLabel ?? 'Fler'}</span>
        <ChevronDown aria-hidden="true" className={cn('w-4 h-4 shrink-0 transition-transform', open && 'rotate-180')} />
      </button>
    </div>
  )
}
