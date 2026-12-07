/**
 * Signed release artifacts uploaded by GitHub Actions (never by the G18).
 * releases/<releaseId>/<file> + releases/<releaseId>/manifest.json, pointer at releases/latest.json.
 */
import { createHash } from "crypto"
import { get, head, issueSignedToken, presignUrl } from "@vercel/blob"
import { readDoc, writeDoc, createDoc } from "./store"

export type ReleaseFile = {
  name: string
  pathname: string
  size: number
  sha256: string
  kind: "bundle" | "tarball" | "installer" | "checksums" | "signature" | "manifest" | "other"
}

export type ReleaseManifest = {
  releaseId: string
  createdAt: string
  repo: string
  ref: string
  commit: string
  runId: string
  runUrl: string
  /** Sigstore keyless identity the bundle was signed with (GitHub Actions OIDC). */
  signer: { identity: string; issuer: string }
  files: ReleaseFile[]
}

export const RELEASE_ID_RE = /^[0-9]{8}T[0-9]{6}Z-[a-f0-9]{7,40}$/
export const FILE_NAME_RE = /^[A-Za-z0-9._-]{1,120}$/
export const DOWNLOAD_URL_TTL_MS = 5 * 60 * 1000

export async function latestRelease(): Promise<ReleaseManifest | null> {
  const d = await readDoc<ReleaseManifest>("releases/latest.json")
  return d?.data ?? null
}

export async function getRelease(releaseId: string): Promise<ReleaseManifest | null> {
  if (!RELEASE_ID_RE.test(releaseId)) return null
  const d = await readDoc<ReleaseManifest>(`releases/${releaseId}/manifest.json`)
  return d?.data ?? null
}

/** Stream the stored blob and hash it server-side, so the manifest can't claim a digest the bytes don't have. */
async function sha256OfBlob(pathname: string): Promise<{ sha256: string; size: number } | null> {
  const r = await get(pathname, { access: "private", useCache: false })
  if (!r || r.statusCode !== 200) return null
  const h = createHash("sha256")
  let size = 0
  const reader = r.stream.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    h.update(value)
    size += value.byteLength
  }
  return { sha256: h.digest("hex"), size }
}

export async function finalizeRelease(m: ReleaseManifest): Promise<{ ok: true; manifest: ReleaseManifest } | { ok: false; error: string; detail?: string }> {
  if (!RELEASE_ID_RE.test(m.releaseId)) return { ok: false, error: "bad_release_id" }
  if (!Array.isArray(m.files) || m.files.length === 0 || m.files.length > 20) return { ok: false, error: "bad_files" }
  if (!m.signer?.identity || !m.signer?.issuer) return { ok: false, error: "missing_signer" }
  const kinds = new Set(m.files.map((f) => f.kind))
  for (const k of ["bundle", "tarball", "installer", "checksums", "signature"] as const) {
    if (!kinds.has(k)) return { ok: false, error: "missing_kind", detail: k }
  }
  const checked: ReleaseFile[] = []
  for (const f of m.files) {
    if (!FILE_NAME_RE.test(f.name)) return { ok: false, error: "bad_file_name", detail: f.name }
    const pathname = `releases/${m.releaseId}/${f.name}`
    try {
      await head(pathname)
    } catch {
      return { ok: false, error: "file_not_uploaded", detail: f.name }
    }
    const actual = await sha256OfBlob(pathname)
    if (!actual) return { ok: false, error: "file_not_readable", detail: f.name }
    if (actual.sha256 !== String(f.sha256).toLowerCase()) return { ok: false, error: "sha256_mismatch", detail: f.name }
    checked.push({ name: f.name, pathname, size: actual.size, sha256: actual.sha256, kind: f.kind })
  }
  const manifest: ReleaseManifest = {
    releaseId: m.releaseId,
    createdAt: new Date().toISOString(),
    repo: String(m.repo).slice(0, 120),
    ref: String(m.ref).slice(0, 200),
    commit: String(m.commit).slice(0, 64),
    runId: String(m.runId).slice(0, 32),
    runUrl: String(m.runUrl).slice(0, 300),
    signer: { identity: String(m.signer.identity).slice(0, 300), issuer: String(m.signer.issuer).slice(0, 200) },
    files: checked,
  }
  try {
    await createDoc(`releases/${m.releaseId}/manifest.json`, manifest)
  } catch {
    return { ok: false, error: "release_exists" }
  }
  await writeDoc("releases/latest.json", manifest)
  return { ok: true, manifest }
}

/** Short-lived (minutes) presigned GET for one private release file. */
export async function presignDownload(pathname: string, filename: string): Promise<{ url: string; expiresAt: string }> {
  const validUntil = Date.now() + DOWNLOAD_URL_TTL_MS
  const token = await issueSignedToken({ pathname, operations: ["get"], validUntil })
  const { presignedUrl } = await presignUrl(token, { access: "private", operation: "get", pathname, validUntil, useCache: false })
  const u = new URL(presignedUrl)
  // Ask the blob CDN to send it as an attachment with the real file name.
  if (!u.searchParams.has("download")) u.searchParams.set("download", "1")
  return { url: u.toString(), expiresAt: new Date(validUntil).toISOString() }
}

export function publicManifest(m: ReleaseManifest) {
  return {
    releaseId: m.releaseId,
    createdAt: m.createdAt,
    repo: m.repo,
    ref: m.ref,
    commit: m.commit,
    runUrl: m.runUrl,
    signer: m.signer,
    files: m.files.map(({ pathname: _p, ...f }) => f),
  }
}
