import type { NextRequest } from "next/server"
import { handleUploadPresigned, type HandleUploadPresignedBody } from "@vercel/blob/client"
import { issueSignedToken } from "@vercel/blob"
import { json, requireBearer } from "@/lib/http"
import { RELEASE_ID_RE, FILE_NAME_RE } from "@/lib/releases"

export const dynamic = "force-dynamic"

const MAX_BYTES = 2 * 1024 * 1024 * 1024

/**
 * CI-only (Bearer DROP_UPLOAD_TOKEN): issues a presigned, pathname-scoped PUT for one release file.
 * GitHub Actions uploads straight to the private blob store with it; no blob credential leaves Vercel.
 */
export async function POST(req: NextRequest) {
  const deny = requireBearer(req, "DROP_UPLOAD_TOKEN")
  if (deny) return deny
  const body = (await req.json().catch(() => ({}))) as HandleUploadPresignedBody
  // Only presigned-PUT issuance is served here. Upload-completed callbacks are never configured,
  // so they are refused outright (the SDK's webhook key is therefore never consulted).
  if (body?.type !== "blob.generate-presigned-url") return json({ ok: false, error: "only blob.generate-presigned-url is accepted" }, 400)
  try {
    const result = await handleUploadPresigned({
      body,
      request: req,
      webhookPublicKey: "unused:no-upload-completed-callbacks",
      getSignedToken: async (pathname) => {
        const parts = pathname.split("/")
        if (parts.length !== 3 || parts[0] !== "releases" || !RELEASE_ID_RE.test(parts[1]!) || !FILE_NAME_RE.test(parts[2]!) || parts[2] === "manifest.json") {
          throw new Error(`pathname not allowed: ${pathname}`)
        }
        const validUntil = Date.now() + 15 * 60 * 1000
        const token = await issueSignedToken({ pathname, operations: ["put"], validUntil, maximumSizeInBytes: MAX_BYTES })
        return { token, urlOptions: { validUntil, allowOverwrite: false, addRandomSuffix: false, maximumSizeInBytes: MAX_BYTES } }
      },
    })
    return json(result)
  } catch (e) {
    return json({ ok: false, error: String((e as Error).message || e).slice(0, 300) }, 400)
  }
}
