import type { NextRequest } from "next/server"
import { clientIp, clientUa, json, readJson, sleep } from "@/lib/http"
import { redeem } from "@/lib/invites"
import { WriteConflictError } from "@/lib/store"
import { publicManifest } from "@/lib/releases"

export const dynamic = "force-dynamic"
export const maxDuration = 30

/** POST { code, id? } -> single-use redemption; returns a short-lived download grant. Rate limited by Vercel Firewall. */
export async function POST(req: NextRequest) {
  const started = Date.now()
  const body = await readJson<{ code: string; id: string }>(req)
  const ip = clientIp(req)
  const ua = clientUa(req)
  let r: Awaited<ReturnType<typeof redeem>>
  try {
    r = await redeem({ code: String(body.code || ""), id: body.id ? String(body.id) : undefined, ip, ua })
  } catch (e) {
    if (e instanceof WriteConflictError) return json({ ok: false, reason: "busy", message: "CHANNEL BUSY // RETRY IN A FEW SECONDS" }, 503)
    throw e
  }
  if (!r.ok) {
    console.log(JSON.stringify({ evt: "redeem_denied", reason: r.reason, ip, ua }))
    // Flatten timing so a wrong code and a used code look the same from outside.
    const wait = 900 - (Date.now() - started)
    if (wait > 0) await sleep(wait)
    const status = r.reason === "no_release" ? 503 : r.reason === "invalid" ? 403 : 410
    const message =
      r.reason === "no_release" ? "NO SIGNED RELEASE PUBLISHED YET" : r.reason === "invalid" ? "ACCESS DENIED // CODE NOT RECOGNIZED" : `ACCESS DENIED // INVITE ${r.reason.toUpperCase()}`
    return json({ ok: false, reason: r.reason, message }, status)
  }
  console.log(JSON.stringify({ evt: "redeemed", ip, ua, release: r.release.releaseId }))
  return json({ ok: true, grant: r.grant, grantExpiresAt: r.grantExpiresAt, label: r.label, release: publicManifest(r.release) })
}
