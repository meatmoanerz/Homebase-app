'use client'

import { useEffect, useState } from 'react'
import { ChevronDown, Copy, LinkIcon, Loader2, UserPlus } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { TransferChoice } from '@/components/household/transfer-choice'
import { createClient } from '@/lib/supabase/client'
import { createInvite } from '@/lib/household/invite'
import { isTransferComplete, isTransferMode, type Transfer } from '@/lib/household/person'

interface InviteCodeCardProps {
  userId: string
  title: string
  description: string
  /** Set when the invite replaces a person without an account */
  personName?: string
  initialTransfer: Transfer
}

interface Invite {
  code: string
  transfer: Transfer
}

/** Creates an invite code, with the choice of what the new account takes over. */
export function InviteCodeCard({ userId, title, description, personName, initialTransfer }: InviteCodeCardProps) {
  const [transfer, setTransfer] = useState<Transfer>(initialTransfer)
  const [invite, setInvite] = useState<Invite | null>(null)
  const [creating, setCreating] = useState(false)

  // A code made earlier is still valid for 24 hours
  useEffect(() => {
    let active = true
    async function loadPending() {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data } = await (createClient() as any)
        .from('partner_connections')
        .select('*')
        .eq('initiated_by', userId)
        .eq('status', 'pending')
        .gt('expires_at', new Date().toISOString())
        .maybeSingle()
      if (!active || !data?.invite_code) return
      const saved: Transfer = isTransferMode(data.transfer_mode)
        ? { mode: data.transfer_mode, from: data.transfer_from }
        : { mode: 'joined', from: null }
      setInvite({ code: data.invite_code, transfer: saved })
      setTransfer(saved)
    }
    loadPending()
    return () => { active = false }
  }, [userId])

  const changed = !!invite && (invite.transfer.mode !== transfer.mode || invite.transfer.from !== transfer.from)

  async function handleCreate() {
    setCreating(true)
    try {
      setInvite({ code: await createInvite(createClient(), userId, transfer), transfer })
      toast.success('Koden är klar att skicka')
    } catch (error) {
      console.error('Error creating invite:', error)
      toast.error('Kunde inte skapa en kod. Försök igen.')
    } finally {
      setCreating(false)
    }
  }

  return (
    <Card className="border-0 shadow-sm">
      <CardHeader>
        <CardTitle className="text-base flex items-center gap-2">
          <LinkIcon className="w-5 h-5" />
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">{description}</p>

        <details className="group rounded-xl border border-border" open={!!personName}>
          <summary className="flex items-center gap-3 px-4 py-3 cursor-pointer list-none [&::-webkit-details-marker]:hidden">
            <span className="flex-1 text-sm font-medium">Vad ska följa med?</span>
            <ChevronDown className="h-4 w-4 text-muted-foreground transition-transform group-open:rotate-180" />
          </summary>
          <div className="px-4 pb-4">
            <TransferChoice name={personName} value={transfer} onChange={setTransfer} />
          </div>
        </details>

        {invite && !changed ? (
          <div className="p-4 bg-hb-sage/20 rounded-xl text-center">
            <p className="text-sm text-muted-foreground mb-2">Din inbjudningskod:</p>
            <div className="flex items-center justify-center gap-2">
              <span className="text-2xl font-bold tracking-widest text-hb-cognac">{invite.code}</span>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Kopiera koden"
                onClick={() => {
                  navigator.clipboard.writeText(invite.code)
                  toast.success('Koden är kopierad')
                }}
              >
                <Copy className="h-4 w-4" />
              </Button>
            </div>
            <p className="text-xs text-muted-foreground mt-2">Giltig i 24 timmar</p>
          </div>
        ) : (
          <>
            <Button onClick={handleCreate} className="w-full" disabled={creating || !isTransferComplete(transfer)}>
              {creating ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <UserPlus className="w-4 h-4 mr-2" />}
              {changed ? 'Skapa en ny kod med valet' : 'Skapa inbjudningskod'}
            </Button>
            {changed && (
              <p className="text-xs text-muted-foreground">Koden {invite?.code} gäller med det gamla valet tills du skapar en ny.</p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}
