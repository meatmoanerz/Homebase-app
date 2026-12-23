'use client'

import { ChevronDown } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { TransferChoice } from '@/components/household/transfer-choice'
import type { Transfer } from '@/lib/household/person'

interface AddPersonFieldsProps {
  name: string
  onNameChange: (name: string) => void
  transfer: Transfer
  onTransferChange: (transfer: Transfer) => void
}

/** Name of someone without an account, and what happens if they get one. */
export function AddPersonFields({ name, onNameChange, transfer, onTransferChange }: AddPersonFieldsProps) {
  const who = name.trim() || 'personen'
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="personName">Vad heter personen?</Label>
        <Input
          id="personName"
          placeholder="Förnamn"
          value={name}
          maxLength={60}
          autoComplete="off"
          autoCapitalize="words"
          onChange={(e) => onNameChange(e.target.value)}
          className="h-12"
        />
        <p className="text-xs text-muted-foreground">
          Du sköter allt från ditt konto. Budget, köp och fakturor delas upp mellan er precis som om {who} hade ett eget.
        </p>
      </div>
      <details className="group rounded-xl border border-border">
        <summary className="flex items-center gap-3 px-4 py-3 cursor-pointer list-none [&::-webkit-details-marker]:hidden">
          <span className="flex-1 min-w-0">
            <span className="block text-sm font-medium">Om {who} skaffar konto senare</span>
            <span className="block text-xs text-muted-foreground">
              {transfer.mode === 'all' ? 'Allt följer med' : transfer.mode === 'joined' ? 'Det nya följer med' : 'Följer med från ett datum'}
              . Går att ändra när som helst
            </span>
          </span>
          <ChevronDown className="h-4 w-4 text-muted-foreground transition-transform group-open:rotate-180" />
        </summary>
        <div className="px-4 pb-4">
          <TransferChoice name={name} value={transfer} onChange={onTransferChange} />
        </div>
      </details>
    </div>
  )
}
