import type React from "react"
import type { Metadata } from "next"
import localFont from "next/font/local"
import "./globals.css"
import { AuthProvider } from "@/context/auth-context"
import { Toaster } from "@/components/ui/toaster"

// A Instrument Sans mora no repositório (app/fonts, licença OFL ao lado): com
// next/font/google ela era baixada do Google no build, e uma falha nesse
// download derrubava o deploy (S14-F-fonte-local). O arquivo é a fonte
// variável reduzida a largura normal, peso 400 a 600 e os glifos de latin e
// latin-ext. O navegador a recebe do próprio domínio, sem pedido ao Google.
const instrumentSans = localFont({
  src: "./fonts/instrument-sans.woff2",
  weight: "400 600",
  style: "normal",
  display: "swap",
  variable: "--font-instrument-sans",
})

export const metadata: Metadata = {
  title: "Avori",
  description: "Roteiro, reservas e despesas do grupo no mesmo lugar.",
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="pt-BR">
      <body className={`${instrumentSans.variable} font-sans antialiased`}>
        <AuthProvider>{children}</AuthProvider>
        {/* Sem isto, toda chamada a toast() no app é um no-op silencioso. */}
        <Toaster />
      </body>
    </html>
  )
}
