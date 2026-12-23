'use client'

import { useRouter } from 'next/navigation'
import { ArrowLeft, CheckCircle2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { InstallGuide } from '@/components/install/install-guide'
import { useIsInstalled } from '@/hooks/use-installed'
import { useIsClient } from '@/hooks/use-is-client'

export default function InstallPage() {
  const router = useRouter()
  const isClient = useIsClient()
  const installed = useIsInstalled()

  return (
    <div className="p-4 space-y-4 max-w-lg mx-auto">
      <div className="hidden md:flex items-center gap-3">
        <Button variant="ghost" size="icon" onClick={() => router.back()} aria-label="Tillbaka">
          <ArrowLeft className="w-5 h-5" />
        </Button>
        <h1 className="text-2xl font-bold text-hb-cognac">Installera appen</h1>
      </div>

      <p className="text-sm text-muted-foreground">
        Lägg Homebase på hemskärmen så öppnas den som en vanlig app, utan webbläsarens knappar, och kan skicka
        påminnelser. Det tar en halv minut.
      </p>

      {isClient && installed && (
        <div className="flex items-center gap-2 rounded-xl bg-success/10 p-3 text-sm">
          <CheckCircle2 className="w-4 h-4 text-success shrink-0" />
          Klart. Du använder redan Homebase som app på den här enheten.
        </div>
      )}

      <Card className="border-0 shadow-sm">
        <CardContent className="py-5">
          <InstallGuide />
        </CardContent>
      </Card>
    </div>
  )
}
