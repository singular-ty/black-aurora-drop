import type { ReactNode } from "react"
import type { Metadata } from "next"
import "./globals.css"

export const metadata: Metadata = {
  title: "BLACK AURORA LABS — Secure Drop",
  description: "Invite-gated distribution channel.",
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  referrer: "no-referrer",
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <div className="scan" aria-hidden />
        <div className="wrap">{children}</div>
      </body>
    </html>
  )
}
