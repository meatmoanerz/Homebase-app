'use client'

import Image from 'next/image'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

interface AuthShellProps {
  title: string
  description?: string
  children: React.ReactNode
}

/** Logo and card for the signed-out pages. */
export function AuthShell({ title, description, children }: AuthShellProps) {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-4 bg-gradient-to-br from-hb-sand via-hb-sand-deep/30 to-hb-sage/50">
      <div className="w-full max-w-md">
        <div className="flex justify-center mb-8">
          <Image src="/logo-full.svg" alt="Homebase" width={517} height={456} priority className="h-auto w-36 dark:hidden" />
          <Image src="/logo-full-dark.svg" alt="Homebase" width={517} height={456} priority className="hidden h-auto w-36 dark:block" />
        </div>
        <Card className="border-0 shadow-xl bg-white/90 dark:bg-card/90 backdrop-blur">
          <CardHeader className="text-center pb-2">
            <CardTitle className="text-xl">{title}</CardTitle>
            {description && <CardDescription>{description}</CardDescription>}
          </CardHeader>
          <CardContent className="space-y-4">{children}</CardContent>
        </Card>
      </div>
    </div>
  )
}
