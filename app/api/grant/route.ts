import type { NextRequest } from "next/server"
import { clientIp, clientUa, json, readJson } from "@/lib/http"
import { useGrant } from "@/lib/invites"
import { getRelease, publicManifest } from "@/lib/releases"

export const dynamic = "force-dynamic"

/** POST { grant } -> release manifest (names, sizes, sha256, signer) for a still-valid grant. Does not consume. */
export async function POST(req: NextRequest) {
  const body = await readJson<{ grant: string }>(req)
  const g = await useGrant(String(body.grant || req.headers.get("x-drop-grant") || ""), { ip: clientIp(req), ua: clientUa(req) })
  if (!g.ok) return json({ ok: false, reason: g.reason }, g.reason === "invalid" ? 403 : 410)
  const m = await getRelease(g.releaseId)
  if (!m) return json({ ok: false, reason: "release_missing" }, 404)
  return json({ ok: true, label: g.label, grantExpiresAt: g.expiresAt, downloadsLeft: g.downloadsLeft, release: publicManifest(m) })
}
