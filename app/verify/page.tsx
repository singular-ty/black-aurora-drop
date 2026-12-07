import { Suspense } from "react"
import { VerifyForm } from "./verify-form"
import { Footer } from "../footer"

export const dynamic = "force-dynamic"

export default function VerifyPage() {
  return (
    <main className="wrap">
      <Suspense fallback={<div className="center"><p className="f">LOADING_</p></div>}>
        <VerifyForm />
      </Suspense>
      <Footer />
    </main>
  )
}
