import Link from "next/link"
import { Footer } from "./footer"

export default function Landing() {
  return (
    <main className="wrap">
      <div className="center">
        <p className="k">BLACK AURORA LABS</p>
        <h1 className="h">SECURE DROP</h1>
        <div className="rule" />
        <p className="f" style={{ maxWidth: 460, lineHeight: 1.8 }}>
          THIS CHANNEL IS INVITE-ONLY. ACCESS REQUIRES AN 8-CHARACTER CODE ISSUED BY THE OPERATOR.
          CODES ARE SINGLE-USE AND EXPIRE. ALL ACCESS IS LOGGED.
        </p>
        <Link className="btn" href="/verify">
          ENTER CODE
        </Link>
      </div>
      <Footer />
    </main>
  )
}
