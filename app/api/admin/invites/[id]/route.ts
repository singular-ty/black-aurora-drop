import type { NextRequest } from "next/server"
import { clientIp, clientUa, json, requireBearer } from "@/lib/http"
import { getInvite, revokeInvite } from "@/lib/invites"

export const dynamic = "force-dynamic"

type Ctx = { params: Promise<{ id: string }> }

/** GET -> one invite with its audit log (redeem/download IP, UA, time). */
export async function GET(req: NextRequest, ctx: Ctx) {
  const deny = requireBearer(req, "DROP_ADMIN_TOKEN")
  if (deny) return deny
  const inv = await getInvite((await ctx.params).id)
  return inv ? json({ ok: true, invite: inv }) : json({ ok: false, error: "not_found" }, 404)
}

/** DELETE -> revoke (also kills any outstanding download grants). */
export async function DELETE(req: NextRequest, ctx: Ctx) {
  const deny = requireBearer(req, "DROP_ADMIN_TOKEN")
  if (deny) return deny
  const inv = await revokeInvite((await ctx.params).id, clientIp(req), clientUa(req))
  return inv ? json({ ok: true, invite: inv }) : json({ ok: false, error: "not_found" }, 404)
}
