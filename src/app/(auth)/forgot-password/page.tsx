'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Loader2, Mail, MailCheck } from 'lucide-react'
import { AuthShell } from '@/components/auth/auth-shell'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RESET_PASSWORD_PATH, createRecoveryClient } from '@/lib/auth/recovery'

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [sending, setSending] = useState(false)
  const [sentTo, setSentTo] = useState('')
  const [error, setError] = useState('')

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSending(true)
    setError('')
    const address = email.trim()
    const { error: sendError } = await createRecoveryClient().auth.resetPasswordForEmail(address, {
      redirectTo: `${window.location.origin}${RESET_PASSWORD_PATH}`,
    })
    setSending(false)
    if (sendError) {
      console.error('Reset password error:', sendError.code, sendError.message)
      setError(
        sendError.status === 429
          ? 'Du har begärt flera mejl nyss. Vänta en stund och försök igen.'
          : 'Det gick inte att skicka mejlet. Försök igen senare.'
      )
      return
    }
    setSentTo(address)
  }

  return (
    <AuthShell
      title="Glömt lösenord"
      description={sentTo ? undefined : 'Skriv din e-postadress, så skickar vi en länk för att välja ett nytt.'}
    >
      {sentTo ? (
        <div role="status" className="space-y-3 text-center">
          <MailCheck className="mx-auto h-8 w-8 text-hb-cognac" aria-hidden="true" />
          <p className="text-sm">
            Finns det ett konto för <strong className="break-all">{sentTo}</strong> har vi skickat en länk dit.
          </p>
          <p className="text-sm text-muted-foreground">
            Länken fungerar en gång och gäller en kort stund. Titta i skräpposten om mejlet inte syns.
          </p>
          <Button variant="outline" className="w-full h-12" onClick={() => setSentTo('')}>
            Skicka igen eller byt adress
          </Button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="email">E-post</Label>
            <div className="relative">
              <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                id="email"
                type="email"
                placeholder="namn@exempel.se"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="pl-10"
                autoComplete="email"
                required
              />
            </div>
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button type="submit" className="w-full h-12" disabled={sending}>
            {sending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Skicka länk
          </Button>
        </form>
      )}
      <p className="text-center text-sm">
        <Link href="/login" className="text-hb-cognac font-medium hover:underline">
          Tillbaka till inloggningen
        </Link>
      </p>
    </AuthShell>
  )
}
