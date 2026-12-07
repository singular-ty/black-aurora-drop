"use client"

import { useRef, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"

const LEN = 8
const ALPHABET = /[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]/

export function VerifyForm() {
  const router = useRouter()
  const params = useSearchParams()
  const inviteId = (params.get("i") || "").toLowerCase()
  const [chars, setChars] = useState<string[]>(Array(LEN).fill(""))
  const [status, setStatus] = useState<"idle" | "busy" | "error">("idle")
  const [msg, setMsg] = useState("")
  const refs = useRef<(HTMLInputElement | null)[]>([])

  const clean = (s: string) => s.toUpperCase().split("").filter((c) => ALPHABET.test(c))

  async function submit(code: string) {
    setStatus("busy")
    setMsg("")
    try {
      const res = await fetch("/api/redeem", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ code, id: inviteId || undefined }),
      })
      const data = await res.json()
      if (data.ok) {
        sessionStorage.setItem("ba-drop-grant", data.grant)
        router.replace("/access")
        return
      }
      setStatus("error")
      setMsg(data.message || "ACCESS DENIED")
    } catch {
      setStatus("error")
      setMsg("ACCESS DENIED // CHANNEL ERROR")
    }
    setChars(Array(LEN).fill(""))
    setTimeout(() => refs.current[0]?.focus(), 50)
  }

  function setAt(i: number, value: string) {
    const v = clean(value)
    if (v.length === 0) {
      const next = [...chars]
      next[i] = ""
      setChars(next)
      return
    }
    const next = [...chars]
    let j = i
    for (const c of v) {
      if (j >= LEN) break
      next[j++] = c
    }
    setChars(next)
    if (j < LEN) refs.current[j]?.focus()
    if (next.every(Boolean)) void submit(next.join(""))
  }

  return (
    <div className="center">
      <p className="k">BLACK AURORA LABS</p>
      <p className="k" style={{ color: "rgba(255,255,255,.7)" }}>ENTER ACCESS CODE</p>
      <div className="rule" />
      <div className="cells" onPaste={(e) => { e.preventDefault(); setAt(0, e.clipboardData.getData("text")) }}>
        {chars.map((c, i) => (
          <input
            key={i}
            ref={(el) => { refs.current[i] = el }}
            className="cell"
            value={c}
            maxLength={LEN}
            inputMode="text"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            disabled={status === "busy"}
            aria-label={`code character ${i + 1}`}
            onChange={(e) => setAt(i, e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Backspace" && !chars[i] && i > 0) refs.current[i - 1]?.focus()
            }}
          />
        ))}
      </div>
      <div style={{ height: 24 }}>
        {status === "busy" && <p className="f">AUTHENTICATING<span className="blink">_</span></p>}
        {status === "error" && <p className="f" style={{ color: "rgba(255,255,255,.75)" }}>{msg}</p>}
        {status === "idle" && <p className="f">AWAITING INPUT<span className="blink">_</span></p>}
      </div>
      <p className="f">[PASTE] SUPPORTED · CODES ARE SINGLE-USE</p>
    </div>
  )
}
