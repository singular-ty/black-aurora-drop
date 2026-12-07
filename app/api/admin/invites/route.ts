import type { NextRequest } from "next/server"
import { clientIp, clientUa, json, readJson, requireBearer, siteOrigin } from "@/lib/http"
import { listInvites, mintInvite } from "@/lib/invites"
import { latestRelease, publicManifest } from "@/lib/releases"

export const dynamic = "force-dynamic"

/** GET -> all invites (no codes; codes are never stored) + current release. */
export async function GET(req: NextRequest) {
  const deny = requireBearer(req, "DROP_ADMIN_TOKEN")
  if (deny) return deny
  const [invites, release] = await Promise.all([listInvites(), latestRelease()])
  return json({ ok: true, invites, release: release ? publicManifest(release) : null })
}

/** POST { label?, ttlHours?, maxUses? } -> { link, code } (shown once; send them separately). */
export async function POST(req: NextRequest) {
  const deny = requireBearer(req, "DROP_ADMIN_TOKEN")
  if (deny) return deny
  const body = await readJson<{ label: string; ttlHours: number; maxUses: number }>(req)
  const { invite, code } = await mintInvite({ label: body.label, ttlHours: body.ttlHours, maxUses: body.maxUses, ip: clientIp(req), ua: clientUa(req) })
  const link = `${siteOrigin(req)}/verify?i=${invite.id}`
  return json({ ok: true, invite, code, link, note: "Send the link and the code through different channels. The code is not stored and cannot be shown again." }, 201)
}
