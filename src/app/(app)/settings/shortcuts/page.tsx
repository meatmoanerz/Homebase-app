'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { format } from 'date-fns'
import { sv } from 'date-fns/locale'
import { ArrowLeft, Check, CheckCircle2, ChevronDown, Copy, Loader2, Receipt, ShieldCheck, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { useSetCCMEnabled, useUser } from '@/hooks/use-user'
import { useCreditCards } from '@/hooks/use-credit-cards'
import { useIsClient } from '@/hooks/use-is-client'
import { useCreateWalletToken, useRevokeWalletToken, useWalletTokens } from '@/hooks/use-wallet-tokens'
import { cn } from '@/lib/utils/cn'

// Optional ready-made iCloud shortcut links. When set, users install the
// shortcut with one tap and only paste their key.
const WALLET_SHORTCUT_URL = process.env.NEXT_PUBLIC_WALLET_SHORTCUT_URL
const RECEIPT_SHORTCUT_URL = process.env.NEXT_PUBLIC_RECEIPT_SHORTCUT_URL

function copy(text: string, what: string) {
  navigator.clipboard.writeText(text).then(
    () => toast.success(`${what} är kopierad`),
    () => toast.error('Kunde inte kopiera. Håll fingret på texten och välj Kopiera.')
  )
}

function CopyRow({ value, what }: { value: string; what: string }) {
  return (
    <button
      type="button"
      onClick={() => copy(value, what)}
      className="mt-2 w-full flex items-center gap-3 rounded-xl bg-secondary/60 px-3 py-2.5 text-left active:scale-[0.99] transition"
    >
      <code className="flex-1 min-w-0 truncate text-[12px] text-foreground select-all">{value}</code>
      <span className="inline-flex items-center gap-1 text-[12px] font-medium text-hb-cognac shrink-0">
        <Copy className="w-3.5 h-3.5" />
        Kopiera
      </span>
    </button>
  )
}

function Step({ number, title, done, children }: { number: number; title: string; done?: boolean; children: React.ReactNode }) {
  return (
    <Card className="border-0 shadow-sm">
      <CardContent className="py-4 space-y-3">
        <h2 className="flex items-center gap-2.5 text-[15px] font-semibold">
          <span
            className={cn(
              'w-6 h-6 rounded-full grid place-items-center text-[12px] shrink-0',
              done ? 'bg-success text-white' : 'bg-hb-cognac/15 text-hb-cognac'
            )}
          >
            {done ? <Check className="w-3.5 h-3.5" aria-label="Klart" /> : number}
          </span>
          {title}
        </h2>
        {children}
      </CardContent>
    </Card>
  )
}

function Instructions({ children }: { children: React.ReactNode }) {
  return (
    <ol className="list-decimal pl-5 space-y-3 text-[14px] text-muted-foreground marker:text-foreground marker:font-medium [&_strong]:text-foreground [&_strong]:font-medium">
      {children}
    </ol>
  )
}

function Field({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 px-3 py-2">
      <code className="w-20 shrink-0 text-[12px] text-foreground">{name}</code>
      <span className="text-[13px]">{children}</span>
    </div>
  )
}

export default function ShortcutsPage() {
  const router = useRouter()
  const isClient = useIsClient()
  const { data: user } = useUser()
  const { data: cards } = useCreditCards()
  const { data: tokens = [] } = useWalletTokens()
  const setCCMEnabled = useSetCCMEnabled()
  const createToken = useCreateWalletToken()
  const revokeToken = useRevokeWalletToken()
  const [newToken, setNewToken] = useState<string | null>(null)

  const origin = isClient ? window.location.origin : ''
  const walletUrl = `${origin}/api/wallet/kort`
  const receiptUrl = `${origin}/api/receipts/ingest`

  const cardsOn = !!user?.ccm_enabled
  const hasCard = (cards ?? []).length > 0
  const lastUsed = tokens
    .map((t) => t.last_used_at)
    .filter((d): d is string => !!d)
    .sort()
    .at(-1)

  async function handleCreate() {
    const result = await createToken.mutateAsync(user?.first_name || 'Min iPhone').catch(() => null)
    if (result) setNewToken(result.token)
  }

  return (
    <div className="p-4 space-y-3 max-w-lg mx-auto">
      <div className="hidden md:flex items-center gap-3">
        <Button variant="ghost" size="icon" onClick={() => router.back()} aria-label="Tillbaka">
          <ArrowLeft className="w-5 h-5" />
        </Button>
        <h1 className="text-2xl font-bold text-hb-cognac">Koppla Apple Pay</h1>
      </div>

      <p className="text-sm text-muted-foreground">
        Betala med telefonen så hamnar köpet i Homebase av sig självt. Du ställer in det en gång på din iPhone, det tar
        ungefär fem minuter.
      </p>

      {lastUsed && (
        <div className="flex items-start gap-2 rounded-xl bg-success/10 p-3 text-sm">
          <CheckCircle2 className="w-4 h-4 text-success shrink-0 mt-0.5" />
          <span>
            Kopplingen fungerar. Senast använd {format(new Date(lastUsed), 'd MMMM HH:mm', { locale: sv })}. Nya köp
            granskar du under <Link href="/import" className="underline">Importera</Link>.
          </span>
        </div>
      )}

      <Step number={1} title="Lägg till ditt kreditkort" done={cardsOn && hasCard}>
        {!cardsOn ? (
          <>
            <p className="text-[14px] text-muted-foreground">Slå på Kreditkort så att köpen hamnar på rätt faktura.</p>
            <Button
              className="w-full"
              disabled={!user || setCCMEnabled.isPending}
              onClick={() => user && setCCMEnabled.mutate({ userId: user.id, enabled: true })}
            >
              Slå på Kreditkort
            </Button>
          </>
        ) : !hasCard ? (
          <>
            <p className="text-[14px] text-muted-foreground">Homebase behöver veta när fakturan bryts och ska betalas.</p>
            <Button asChild className="w-full">
              <Link href="/settings/ccm">Lägg till kort</Link>
            </Button>
          </>
        ) : (
          <p className="text-[14px] text-muted-foreground">Klart: {(cards ?? []).map((c) => c.name).join(', ')}.</p>
        )}
      </Step>

      <Step number={2} title="Skapa din nyckel" done={!!newToken || tokens.length > 0}>
        {newToken ? (
          <>
            <CopyRow value={newToken} what="Nyckeln" />
            <p className="text-[13px] text-muted-foreground">
              Den visas bara nu. Stäng inte sidan förrän du är klar med steg 3. Tappar du bort nyckeln skapar du en ny.
            </p>
          </>
        ) : (
          <>
            <p className="text-[14px] text-muted-foreground">
              Nyckeln är personlig och gör att köpen hamnar på ditt konto. Dela den inte med någon.
            </p>
            <Button
              className="w-full"
              variant={tokens.length > 0 ? 'outline' : 'default'}
              onClick={handleCreate}
              disabled={createToken.isPending || !user}
            >
              {createToken.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : tokens.length > 0 ? 'Skapa en ny nyckel' : 'Skapa min nyckel'}
            </Button>
          </>
        )}
      </Step>

      <Step number={3} title="Ställ in appen Genvägar">
        {WALLET_SHORTCUT_URL ? (
          <>
            <Button asChild className="w-full">
              <a href={WALLET_SHORTCUT_URL} target="_blank" rel="noopener noreferrer">Hämta genvägen</a>
            </Button>
            <Instructions>
              <li>Klistra in din nyckel när Genvägar frågar efter den.</li>
              <li>
                Gå till fliken <strong>Automatisering</strong>, tryck på <strong>+</strong> och välj{' '}
                <strong>Transaktion</strong> (heter <strong>Wallet</strong> eller <strong>Plånbok</strong> i nyare iOS).
              </li>
              <li>
                Markera <strong>bara dina kreditkort</strong>. Välj <strong>Kör direkt</strong> och tryck på{' '}
                <strong>Nästa</strong>.
              </li>
              <li>Välj genvägen <strong>Köp till Homebase</strong>.</li>
            </Instructions>
          </>
        ) : (
          <Instructions>
            <li>
              Öppna <strong>Genvägar</strong>, gå till fliken <strong>Automatisering</strong> och tryck på{' '}
              <strong>+</strong>.
            </li>
            <li>
              Välj <strong>Transaktion</strong> (heter <strong>Wallet</strong> eller <strong>Plånbok</strong> i nyare iOS).
            </li>
            <li>
              Markera <strong>bara dina kreditkort</strong>. Välj <strong>Kör direkt</strong> och tryck på{' '}
              <strong>Nästa</strong>.
            </li>
            <li>
              Välj <strong>Ny tom automatisering</strong>, sök efter åtgärden <strong>Hämta innehåll i URL</strong> och
              klistra in adressen:
              <CopyRow value={walletUrl} what="Adressen" />
            </li>
            <li>
              Fäll ut åtgärden med pilen. Sätt <strong>Metod</strong> till <strong>POST</strong>.
            </li>
            <li>
              Lägg till de här fälten av typen <strong>Text</strong> under begärans innehåll (<strong>JSON</strong>):
              <div className="mt-2 rounded-xl border border-border divide-y divide-border">
                <Field name="nyckel">{newToken ? 'klistra in nyckeln från steg 2' : 'din nyckel från steg 2'}</Field>
                <Field name="handlare">välj Genvägsinmatning › Handlare</Field>
                <Field name="belopp">välj Genvägsinmatning › Belopp</Field>
                {(cards ?? []).length > 1 && <Field name="kort">välj Genvägsinmatning › kortets namn</Field>}
              </div>
              {newToken && <CopyRow value={newToken} what="Nyckeln" />}
            </li>
          </Instructions>
        )}
      </Step>

      <Step number={4} title="Testa" done={!!lastUsed}>
        <p className="text-[14px] text-muted-foreground">
          Tryck på play-knappen i Genvägar. Står det &quot;Kopplingen fungerar&quot; är du klar, och då blir det grönt här också.
          Ett test sparar inget köp.
        </p>
      </Step>

      <div className="flex items-start gap-2 px-1 py-1 text-[13px] text-muted-foreground">
        <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-success" />
        <span>
          Bara du ser dina nya köp tills du har granskat och sparat dem. Har du en partner kopplad ser ni sedan varandras
          sparade utgifter som vanligt. Andra användare ser dem aldrig.
        </span>
      </div>

      {tokens.length > 0 && (
        <section className="space-y-1.5 pt-2" aria-labelledby="keys-title">
          <h2 id="keys-title" className="px-1 text-[13px] font-medium">Dina nycklar</h2>
          <div className="rounded-2xl bg-card divide-y divide-border overflow-hidden">
            {tokens.map((t) => (
              <div key={t.id} className="flex items-center gap-3 px-4 py-2.5">
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium truncate">{t.cardholder}</p>
                  <p className="text-[12px] text-muted-foreground">
                    Skapad {format(new Date(t.created_at), 'd MMM yyyy', { locale: sv })}
                    {' · '}
                    {t.last_used_at
                      ? `senast använd ${format(new Date(t.last_used_at), 'd MMM HH:mm', { locale: sv })}`
                      : 'inte använd än'}
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Ta bort nyckeln ${t.cardholder}`}
                  disabled={revokeToken.isPending}
                  onClick={() => {
                    if (window.confirm(`Ta bort nyckeln "${t.cardholder}"? Genvägar som använder den slutar fungera.`)) {
                      revokeToken.mutate(t.id)
                    }
                  }}
                >
                  <Trash2 className="w-4 h-4 text-muted-foreground" />
                </Button>
              </div>
            ))}
          </div>
        </section>
      )}

      <details className="group rounded-2xl bg-card overflow-hidden">
        <summary className="flex items-center gap-3 px-4 py-3.5 cursor-pointer list-none [&::-webkit-details-marker]:hidden">
          <Receipt className="w-4 h-4 text-hb-cognac shrink-0" />
          <span className="flex-1">
            <span className="block text-sm font-medium">Dela kvitton till Homebase</span>
            <span className="block text-[12px] text-muted-foreground">Från till exempel Kivra eller ICA</span>
          </span>
          <ChevronDown className="w-4 h-4 text-muted-foreground transition-transform group-open:rotate-180" />
        </summary>
        <div className="px-4 pb-4 space-y-3">
          <p className="text-[14px] text-muted-foreground">
            Dela ett kvitto till genvägen så läses varorna in och kopplas till köpet. Du hittar dem under Kvitton, som du slår
            på under Mer › Funktioner. Använd samma nyckel som ovan.
          </p>
          {RECEIPT_SHORTCUT_URL && (
            <Button asChild className="w-full">
              <a href={RECEIPT_SHORTCUT_URL} target="_blank" rel="noopener noreferrer">Hämta genvägen</a>
            </Button>
          )}
          <Instructions>
            <li>
              Skapa en ny genväg i <strong>Genvägar</strong> och slå på <strong>Visa i delningsblad</strong> i genvägens
              inställningar. Välj att den tar emot <strong>PDF</strong> och <strong>bilder</strong>.
            </li>
            <li>
              Lägg till <strong>Hämta innehåll i URL</strong> med adressen:
              <CopyRow value={receiptUrl} what="Adressen" />
            </li>
            <li>
              Sätt <strong>Metod</strong> till <strong>POST</strong> och lägg till en rubrik som heter{' '}
              <code>Authorization</code> med värdet:
              <CopyRow value={`Bearer ${newToken ?? '<din nyckel>'}`} what="Värdet" />
            </li>
            <li>
              Välj <strong>Fil</strong> som begärans innehåll och sätt den till <strong>Genvägsinmatning</strong>.
            </li>
            <li>Lägg till <strong>Visa avisering</strong> med resultatet.</li>
          </Instructions>
        </div>
      </details>
    </div>
  )
}
