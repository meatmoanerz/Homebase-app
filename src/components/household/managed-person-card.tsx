'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Banknote, Check, ChevronRight, Pencil } from 'lucide-react'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { useRenameHouseholdPerson } from '@/hooks/use-household-person'
import { getInitials } from '@/lib/utils/formatters'

/** The person without an account, on the Partner page. */
export function ManagedPersonCard({ name }: { name: string }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(name)
  const rename = useRenameHouseholdPerson()

  const save = () => {
    const next = draft.trim()
    if (!next || next === name) {
      setEditing(false)
      return
    }
    rename.mutate(next, { onSuccess: () => setEditing(false) })
  }

  return (
    <Card className="border-0 shadow-sm">
      <CardContent className="p-4 space-y-3">
        <div className="flex items-center gap-4">
          <Avatar className="w-14 h-14">
            <AvatarFallback className="bg-hb-sage text-hb-cognac text-lg">{getInitials(name, '')}</AvatarFallback>
          </Avatar>
          {editing ? (
            <form
              className="flex-1 flex gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                save()
              }}
            >
              <Input aria-label="Namn" value={draft} maxLength={60} autoFocus onChange={(e) => setDraft(e.target.value)} className="h-11" />
              <Button type="submit" size="icon" className="h-11 w-11 shrink-0" aria-label="Spara namnet" disabled={!draft.trim() || rename.isPending}>
                <Check className="w-4 h-4" />
              </Button>
            </form>
          ) : (
            <>
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-lg truncate">{name}</p>
                <p className="text-sm text-muted-foreground">Har inget eget konto. Du sköter allt</p>
              </div>
              <Button variant="ghost" size="icon" className="h-11 w-11" aria-label="Ändra namn" onClick={() => setEditing(true)}>
                <Pencil className="w-4 h-4" />
              </Button>
            </>
          )}
        </div>
        <Link href="/budget/income" className="flex items-center gap-3 rounded-xl bg-secondary/50 px-4 py-3 hover:bg-secondary transition-colors">
          <Banknote className="w-5 h-5 text-hb-cognac shrink-0" />
          <span className="flex-1 text-sm">Lägg in {name}s inkomst</span>
          <ChevronRight className="w-4 h-4 text-muted-foreground" />
        </Link>
      </CardContent>
    </Card>
  )
}
