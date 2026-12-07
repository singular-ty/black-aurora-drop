import type { NextRequest } from "next/server"
import { NextResponse } from "next/server"
import { clientIp, clientUa, json, noStore, readJson } from "@/lib/http"
import { useGrant } from "@/lib/invites"
import { getRelease, presignDownload, FILE_NAME_RE } from "@/lib/releases"
import { WriteConflictError } from "@/lib/store"

export const dynamic = "force-dynamic"

async function handle(req: NextRequest, grant: string, file: string, mode: "json" | "redirect") {
  if (!FILE_NAME_RE.test(file)) return json({ ok: false, reason: "bad_file" }, 400)
  const ip = clientIp(req)
  const ua = clientUa(req)
  const peek = await useGrant(grant, { ip, ua })
  if (!peek.ok) return json({ ok: false, reason: peek.reason }, peek.reason === "invalid" ? 403 : 410)
  const m = await getRelease(peek.releaseId)
  const f = m?.files.find((x) => x.name === file)
  if (!m || !f) return json({ ok: false, reason: "not_found" }, 404)
  const g = await useGrant(grant, { ip, ua, consume: `${m.releaseId}/${f.name}` })
  if (!g.ok) return json({ ok: false, reason: g.reason }, 410)
  const signed = await presignDownload(f.pathname, f.name)
  console.log(JSON.stringify({ evt: "download", invite: g.inviteId, file: f.name, ip, ua }))
  if (mode === "redirect") return noStore(NextResponse.redirect(signed.url, 302))
  return json({ ok: true, url: signed.url, expiresAt: signed.expiresAt, name: f.name, size: f.size, sha256: f.sha256, downloadsLeft: g.downloadsLeft })
}

/**
 * GET /api/download?file=<name>  (grant in `X-Drop-Grant` header, or `grant` query for curl)
 * -> 302 to a presigned private-blob URL valid for 5 minutes. `&json=1` returns the URL instead.
 */
async function guarded(fn: () => Promise<NextResponse>): Promise<NextResponse> {
  try {
    return await fn()
  } catch (e) {
    if (e instanceof WriteConflictError) return json({ ok: false, reason: "busy" }, 503)
    throw e
  }
}

export async function GET(req: NextRequest) {
  const u = req.nextUrl
  const grant = req.headers.get("x-drop-grant") || u.searchParams.get("grant") || ""
  return guarded(() => handle(req, grant, u.searchParams.get("file") || "", u.searchParams.get("json") === "1" ? "json" : "redirect"))
}

/** POST { grant, file } -> { url, expiresAt, sha256 } (used by the access page). */
export async function POST(req: NextRequest) {
  const body = await readJson<{ grant: string; file: string }>(req)
  return guarded(() => handle(req, String(body.grant || ""), String(body.file || ""), "json"))
}
