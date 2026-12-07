import type { NextRequest } from "next/server"
import { json, readJson, requireBearer } from "@/lib/http"
import { finalizeRelease, latestRelease, publicManifest, type ReleaseManifest } from "@/lib/releases"

export const dynamic = "force-dynamic"
export const maxDuration = 300

/** CI-only: POST manifest after uploading files. Server re-hashes every file before publishing it as latest. */
export async function POST(req: NextRequest) {
  const deny = requireBearer(req, "DROP_UPLOAD_TOKEN")
  if (deny) return deny
  const m = (await readJson<ReleaseManifest>(req)) as ReleaseManifest
  const r = await finalizeRelease(m)
  return r.ok ? json({ ok: true, release: publicManifest(r.manifest) }, 201) : json(r, 400)
}

/** Admin or CI: current release. */
export async function GET(req: NextRequest) {
  const deny = requireBearer(req, "DROP_ADMIN_TOKEN") && requireBearer(req, "DROP_UPLOAD_TOKEN")
  if (deny) return deny
  const m = await latestRelease()
  return json({ ok: true, release: m ? publicManifest(m) : null })
}
