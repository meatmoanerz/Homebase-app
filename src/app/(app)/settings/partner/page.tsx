'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useUser, usePartner, usePartnerConnection } from '@/hooks/use-user'
import { createClient } from '@/lib/supabase/client'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog'
import { LoadingPage } from '@/components/shared/loading-spinner'
import { HouseholdEconomySettings } from '@/components/household/household-economy-settings'
import { getInitials } from '@/lib/utils/formatters'
import { inviteErrorText, joinInvite, offersTakeover, previewInvite, type InvitePreview } from '@/lib/household/invite'
import { isManagedPerson, isTransferComplete, type Transfer } from '@/lib/household/person'
import { useAddHouseholdPerson } from '@/hooks/use-household-person'
import { AddPersonFields } from '@/components/household/add-person-fields'
import { ManagedPersonCard } from '@/components/household/managed-person-card'
import { InviteCodeCard } from '@/components/household/invite-code-card'
import { TakeoverChoice } from '@/components/household/takeover-choice'
import { motion } from 'framer-motion'
import { ArrowLeft, Users, UserPlus, Check, AlertCircle, Unlink, Calendar } from 'lucide-react'
import { toast } from 'sonner'
import { format } from 'date-fns'
import { sv } from 'date-fns/locale'
import { useQueryClient } from '@tanstack/react-query'

export default function PartnerSettingsPage() {
  const router = useRouter()
  const supabase = createClient()
  const queryClient = useQueryClient()
  
  const { data: user, isLoading: userLoading } = useUser()
  const { data: partner, isLoading: partnerLoading, refetch: refetchPartner } = usePartner()
  const { data: connection, refetch: refetchConnection } = usePartnerConnection()
  
  const [inviteCode, setInviteCode] = useState('')
  const [invitePreview, setInvitePreview] = useState<InvitePreview | null>(null)
  const [personName, setPersonName] = useState('')
  const [personTransfer, setPersonTransfer] = useState<Transfer>({ mode: 'all', from: null })
  const addPerson = useAddHouseholdPerson()
  const [joining, setJoining] = useState(false)
  const [error, setError] = useState('')
  const [showDisconnectDialog, setShowDisconnectDialog] = useState(false)
  const [disconnecting, setDisconnecting] = useState(false)

  if (userLoading || partnerLoading) {
    return <LoadingPage />
  }

  async function join(takeOver: boolean) {
    if (!user) return
    setJoining(true)
    setError('')
    try {
      const { movedExpenses } = await joinInvite(supabase, inviteCode, user.id, takeOver)
      toast.success(movedExpenses > 0 ? `Ni är ihopkopplade och ${movedExpenses} köp är dina` : 'Ni är nu ihopkopplade!')
      // Who owns what may have changed everywhere, not only here
      await queryClient.invalidateQueries()
    } catch (err) {
      setError(inviteErrorText((err as Error).message))
    } finally {
      setInvitePreview(null)
      setJoining(false)
    }
  }

  async function joinWithCode() {
    if (!user || !inviteCode) return
    setJoining(true)
    setError('')
    try {
      const preview = await previewInvite(supabase, inviteCode)
      if (offersTakeover(preview)) {
        setInvitePreview(preview)
        setJoining(false)
      } else {
        await join(true)
      }
    } catch (err) {
      setError(inviteErrorText((err as Error).message))
      setJoining(false)
    }
  }

  async function disconnectPartner() {
    if (!connection) return
    setDisconnecting(true)

    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase as any)
        .from('partner_connections')
        .update({ status: 'revoked' })
        .eq('id', connection.id)

      if (error) {
        console.error('Disconnect error:', error)
        toast.error('Kunde inte koppla från')
      } else {
        toast.success(managed ? `${partner?.first_name} är borttagen` : 'Du har kopplat från din partner')
        setShowDisconnectDialog(false)
        
        // Refresh data
        await refetchPartner()
        await refetchConnection()
        await queryClient.invalidateQueries()
      }
    } catch (err) {
      console.error('Disconnect error:', err)
      toast.error('Ett fel uppstod')
    }

    setDisconnecting(false)
  }

  const managed = isManagedPerson(partner)
  const savedTransfer: Transfer = {
    mode: connection?.transfer_mode ?? 'all',
    from: connection?.transfer_from ?? null,
  }

  const connectedSince = connection?.created_at 
    ? format(new Date(connection.created_at), "d MMMM yyyy", { locale: sv })
    : null

  return (
    <div className="p-4 space-y-5">
      {/* Header (mobile shows title + back in the app header) */}
      <motion.div
        initial={{ opacity: 0, y: -10 }}
        animate={{ opacity: 1, y: 0 }}
        className="hidden md:flex items-center gap-4"
      >
        <Button variant="ghost" size="icon" onClick={() => router.back()}>
          <ArrowLeft className="w-5 h-5" />
        </Button>
        <div>
          <h1 className="text-xl font-bold text-hb-cognac">Partner</h1>
          <p className="text-sm text-muted-foreground">Dela budget med din partner</p>
        </div>
      </motion.div>

      {/* Error message */}
      {error && (
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className="flex items-center gap-2 p-3 rounded-lg bg-destructive/10 text-destructive text-sm"
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          {error}
        </motion.div>
      )}

      {partner && connection ? (
        /* Connected Partner */
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1 }}
          className="space-y-4"
        >
          {managed ? (
            <>
              <ManagedPersonCard key={partner.first_name} name={partner.first_name} />
              <InviteCodeCard
                userId={user!.id}
                title={`Har ${partner.first_name} skaffat konto?`}
                description={`Skapa en kod. När ${partner.first_name} anger den i sin app kopplas ni ihop och kontot tar platsen här.`}
                personName={partner.first_name}
                initialTransfer={savedTransfer}
              />
            </>
          ) : (
          <Card className="border-0 shadow-sm">
            <CardHeader className="pb-2">
              <CardTitle className="text-base flex items-center gap-2">
                <Check className="w-5 h-5 text-success" />
                Kopplad med partner
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center gap-4 p-4 rounded-xl bg-success/10">
                <Avatar className="w-16 h-16">
                  <AvatarImage src={partner.avatar_url || undefined} />
                  <AvatarFallback className="bg-hb-sage text-hb-cognac text-xl">
                    {getInitials(partner.first_name, partner.last_name)}
                  </AvatarFallback>
                </Avatar>
                <div className="flex-1">
                  <p className="font-semibold text-lg">{partner.first_name} {partner.last_name}</p>
                  <p className="text-sm text-muted-foreground">{partner.email}</p>
                </div>
              </div>
              
              {connectedSince && (
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Calendar className="w-4 h-4" />
                  <span>Kopplade sedan {connectedSince}</span>
                </div>
              )}

              <div className="pt-2">
                <h4 className="text-sm font-medium mb-2">Ni delar nu:</h4>
                <ul className="text-sm text-muted-foreground space-y-1">
                  <li className="flex items-center gap-2">
                    <Check className="w-4 h-4 text-success" />
                    Varandras utgifter
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="w-4 h-4 text-success" />
                    Gemensamma budgetar
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="w-4 h-4 text-success" />
                    Fördelning av kostnader
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="w-4 h-4 text-success" />
                    Realtidssynkronisering
                  </li>
                </ul>
              </div>
            </CardContent>
          </Card>
          )}

          <HouseholdEconomySettings />

          {/* Disconnect button */}
          <Card className="border-0 shadow-sm border-destructive/20">
            <CardContent className="p-4">
              <Button
                variant="outline"
                className="w-full text-destructive border-destructive/30 hover:bg-destructive/10 hover:text-destructive"
                onClick={() => setShowDisconnectDialog(true)}
              >
                <Unlink className="w-4 h-4 mr-2" />
                {managed ? `Ta bort ${partner.first_name}` : 'Koppla från partner'}
              </Button>
            </CardContent>
          </Card>
        </motion.div>
      ) : (
        /* Not Connected */
        <>
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 }}
          >
            <InviteCodeCard
              userId={user!.id}
              title="Bjud in partner"
              description="Skicka koden till din partner, som anger den när hen skapat sitt konto."
              initialTransfer={{ mode: 'joined', from: null }}
            />
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.15 }}
          >
            <Card className="border-0 shadow-sm">
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2">
                  <UserPlus className="w-5 h-5" />
                  Lägg till någon utan konto
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <AddPersonFields
                  name={personName}
                  onNameChange={setPersonName}
                  transfer={personTransfer}
                  onTransferChange={setPersonTransfer}
                />
                <Button
                  className="w-full"
                  disabled={!personName.trim() || !isTransferComplete(personTransfer) || addPerson.isPending}
                  onClick={() => addPerson.mutate({ firstName: personName, transfer: personTransfer })}
                >
                  {addPerson.isPending ? 'Lägger till...' : personName.trim() ? `Lägg till ${personName.trim()}` : 'Lägg till'}
                </Button>
              </CardContent>
            </Card>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2 }}
          >
            <Card className="border-0 shadow-sm">
              <CardHeader>
                <CardTitle className="text-base">Har du fått en kod?</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {invitePreview ? (
                  <TakeoverChoice preview={invitePreview} pending={joining} onChoose={join} />
                ) : (
                  <>
                    <div className="space-y-2">
                      <Label htmlFor="inviteCode">Ange kod</Label>
                      <Input
                        id="inviteCode"
                        placeholder="ABC123"
                        value={inviteCode}
                        onChange={(e) => {
                          setInviteCode(e.target.value.toUpperCase())
                          setError('')
                        }}
                        className="text-center text-lg tracking-widest"
                        maxLength={6}
                      />
                    </div>
                    <Button 
                      onClick={joinWithCode} 
                      disabled={!inviteCode || inviteCode.length < 6 || joining}
                      className="w-full"
                    >
                      {joining ? 'Går med...' : 'Gå med'}
                    </Button>
                  </>
                )}
              </CardContent>
            </Card>
          </motion.div>

          {/* Info */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.3 }}
          >
            <Card className="border-0 shadow-sm bg-hb-tim/10">
              <CardContent className="p-4">
                <div className="flex gap-3">
                  <Users className="w-5 h-5 text-hb-tim shrink-0 mt-0.5" />
                  <div className="text-sm">
                    <p className="font-medium text-hb-cognac mb-1">Vad händer när ni är kopplade?</p>
                    <ul className="text-muted-foreground space-y-1">
                      <li>• Ni ser varandras utgifter</li>
                      <li>• Dela gemensamma budgetar</li>
                      <li>• Fördela kostnader mellan er</li>
                      <li>• Synka i realtid</li>
                    </ul>
                  </div>
                </div>
              </CardContent>
            </Card>
          </motion.div>
        </>
      )}

      {/* Disconnect Dialog */}
      <Dialog open={showDisconnectDialog} onOpenChange={setShowDisconnectDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <AlertCircle className="w-5 h-5" />
              {managed ? `Ta bort ${partner?.first_name}?` : 'Koppla från partner?'}
            </DialogTitle>
            <DialogDescription className="pt-2">
              {managed ? (
                <>
                  Dina köp och budgetar finns kvar. {partner?.first_name}s inkomster och del av kostnaderna slutar
                  räknas. Lägger du till {partner?.first_name} igen med samma namn kommer allt tillbaka.
                </>
              ) : (
                <>
                  Är du säker på att du vill koppla från {partner?.first_name}? 
                  <br /><br />
                  <strong>Detta innebär att:</strong>
                  <ul className="list-disc list-inside mt-2 space-y-1">
                    <li>Ni slutar dela utgifter</li>
                    <li>Gemensamma budgetar separeras</li>
                    <li>Båda måste bjuda in varandra igen för att koppla ihop på nytt</li>
                  </ul>
                </>
              )}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button 
              variant="outline" 
              onClick={() => setShowDisconnectDialog(false)}
              disabled={disconnecting}
            >
              Avbryt
            </Button>
            <Button 
              variant="destructive" 
              onClick={disconnectPartner}
              disabled={disconnecting}
            >
              {managed ? (disconnecting ? 'Tar bort...' : 'Ta bort') : disconnecting ? 'Kopplar från...' : 'Ja, koppla från'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
