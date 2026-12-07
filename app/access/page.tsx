import { AccessPanel } from "./access-panel"
import { Footer } from "../footer"

export const dynamic = "force-dynamic"

export default function AccessPage() {
  return (
    <main className="wrap">
      <AccessPanel />
      <Footer />
    </main>
  )
}
