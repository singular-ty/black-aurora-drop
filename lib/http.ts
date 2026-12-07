import { NextResponse, type NextRequest } from "next/server"
import { safeEqual } from "./crypto"

const NO_STORE = "no-store, no-cache, must-revalidate, private, max-age=0"

export function noStore(res: NextResponse): NextResponse {
  res.headers.set("Cache-Control", NO_STORE)
  res.headers.set("CDN-Cache-Control", "no-store")
  res.headers.set("Vercel-CDN-Cache-Control", "no-store")
  res.headers.set("Pragma", "no-cache")
  res.headers.set("Expires", "0")
  res.headers.set("X-Content-Type-Options", "nosniff")
  res.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive")
  return res
}

export function json(body: unknown, status = 200): NextResponse {
  return noStore(NextResponse.json(body, { status }))
}

function bearer(req: NextRequest): string {
  const h = req.headers.get("authorization") || ""
  return h.toLowerCase().startsWith("bearer ") ? h.slice(7).trim() : ""
}

/** Constant-time bearer check against an env secret. Missing env => always refuse. */
export function requireBearer(req: NextRequest, envName: "DROP_ADMIN_TOKEN" | "DROP_UPLOAD_TOKEN"): NextResponse | null {
  const expected = process.env[envName]
  if (!expected || expected.length < 32) return json({ ok: false, error: "server_not_configured" }, 503)
  const got = bearer(req)
  if (!got || !safeEqual(got, expected)) return json({ ok: false, error: "unauthorized" }, 401)
  return null
}

export function clientIp(req: NextRequest): string {
  return (
    req.headers.get("x-real-ip") ||
    (req.headers.get("x-forwarded-for") || "").split(",")[0]!.trim() ||
    "unknown"
  )
}

export function clientUa(req: NextRequest): string {
  return (req.headers.get("user-agent") || "").slice(0, 200)
}

export async function readJson<T>(req: NextRequest): Promise<Partial<T>> {
  try {
    const text = await req.text()
    if (text.length > 16_384) return {}
    return JSON.parse(text) as Partial<T>
  } catch {
    return {}
  }
}

export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

export function siteOrigin(req: NextRequest): string {
  const env = process.env.DROP_PUBLIC_ORIGIN
  if (env) return env.replace(/\/$/, "")
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || ""
  const proto = req.headers.get("x-forwarded-proto") || "https"
  return `${proto}://${host}`
}
