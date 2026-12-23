'use client'

import { useState } from 'react'
import Link from 'next/link'
import { CheckCircle2, Loader2 } from 'lucide-react'
import { AuthShell } from '@/components/auth/auth-shell'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useIsClient } from '@/hooks/use-is-client'
import { createClient } from '@/lib/supabase/client'
import { createRecoveryClient, forgetRecoveryLink, readRecoveryLink } from '@/lib/auth/recovery'

export default function ResetPasswordPage() {
  // The link is only known in the browser
  const isClient = useIsClient()

  return (
    <AuthShell title="Välj nytt lösenord">
      {isClient ? <ResetForm /> : <Loader2 className="mx-auto h-6 w-6 animate-spin text-hb-cognac" aria-label="Laddar" />}
    </AuthShell>
  )
}

function ResetForm() {
  const [link] = useState(readRecoveryLink)
  const [client] = useState(createRecoveryClient)
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [saving, setSaving] = useState(false)
  const [done, setDone] = useState(false)
  const [expired, setExpired] = useState(link.status === 'expired')
  const [error, setError] = useState('')

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (link.status !== 'ok') return
    if (password.length < 6) return setError('Lösenordet måste vara minst 6 tecken')
    if (password !== confirm) return setError('Lösenorden matchar inte')
    setSaving(true)
    setError('')

    const { data: current } = await client.auth.getSession()
    if (!current.session) {
      const { error: sessionError } = await client.auth.setSession({
        access_token: link.accessToken,
        refresh_token: link.refreshToken,
      })
      if (sessionError) {
        setSaving(false)
        // No answer from the server says nothing about the link
        if (sessionError.status === undefined || sessionError.status === 0) {
          return setError('Kunde inte nå servern. Försök igen.')
        }
        forgetRecoveryLink()
        return setExpired(true)
      }
    }

    const { data, error: updateError } = await client.auth.updateUser({ password })
    if (updateError) {
      setSaving(false)
      console.error('Update password error:', updateError.code, updateError.message)
      return setError(
        updateError.code === 'same_password'
          ? 'Välj ett annat lösenord än det du haft'
          : updateError.code === 'weak_password'
            ? 'Lösenordet är för svagt. Välj ett längre.'
            : 'Kunde inte byta lösenordet. Försök igen.'
      )
    }

    forgetRecoveryLink()
    // Sign the account out everywhere, so the new password is needed from now on.
    // Another account signed in here is left alone.
    await client.auth.signOut()
    const app = createClient()
    const { data: signedIn } = await app.auth.getSession()
    if (signedIn.session?.user.id === data.user.id) await app.auth.signOut({ scope: 'local' })
    setSaving(false)
    setDone(true)
  }

  if (done) {
    return (
      <div role="status" className="space-y-3 text-center">
        <CheckCircle2 className="mx-auto h-8 w-8 text-success" aria-hidden="true" />
        <p className="font-medium">Lösenordet är bytt</p>
        <p className="text-sm text-muted-foreground">
          Logga in med det nya. Har du Homebase på hemskärmen kan du öppna den och logga in där.
        </p>
        {/* Full page load: the app starts with an empty cache for this account. */}
        <Button className="w-full h-12" onClick={() => window.location.assign('/login')}>
          Logga in
        </Button>
      </div>
    )
  }

  if (expired || link.status !== 'ok') {
    return (
      <div className="space-y-3 text-center">
        <p className="text-sm">
          {expired
            ? 'Länken har gått ut eller redan använts.'
            : 'Öppna sidan från länken i mejlet för att välja ett nytt lösenord.'}
        </p>
        <Button asChild className="w-full h-12">
          <Link href="/forgot-password">Skicka en ny länk</Link>
        </Button>
      </div>
    )
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="password">Nytt lösenord</Label>
        <Input
          id="password"
          type="password"
          placeholder="Minst 6 tecken"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="new-password"
          required
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="confirmPassword">Skriv det en gång till</Label>
        <Input
          id="confirmPassword"
          type="password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          autoComplete="new-password"
          required
        />
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button type="submit" className="w-full h-12" disabled={saving}>
        {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        Byt lösenord
      </Button>
    </form>
  )
}
