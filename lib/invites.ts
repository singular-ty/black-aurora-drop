/**
 * External invite store (private Blob). Only HMAC hashes of codes and grants are stored.
 * Semantics match the hub's local portal: 8-char code, single-use by default, expiry, revoke.
 */
import { codeHash, generateCode, generateId, generateSecret, grantHash, normalizeCode, safeEqual, CODE_LENGTH } from "./crypto"
import { createDoc, listPaths, readDoc, updateDoc } from "./store"
import { latestRelease, type ReleaseManifest } from "./releases"

export type AuditEvent = {
  at: string
  action: "minted" | "redeemed" | "denied" | "download" | "revoked" | "locked" | "grant_denied"
  ip?: string
  ua?: string
  detail?: string
}

export type Grant = {
  hash: string
  releaseId: string
  issuedAt: string
  expiresAt: string
  downloads: number
  maxDownloads: number
}

export type Invite = {
  v: 1
  id: string
  codeHash: string
  label: string
  createdAt: string
  expiresAt: string
  maxUses: number
  uses: number
  revoked: boolean
  revokedAt: string | null
  failedAttempts: number
  locked: boolean
  grants: Grant[]
  audit: AuditEvent[]
}

export type InviteView = Omit<Invite, "codeHash" | "grants"> & {
  status: "active" | "exhausted" | "expired" | "revoked" | "locked"
  grants: Omit<Grant, "hash">[]
}

const GRANT_TTL_MS = 30 * 60 * 1000
const GRANT_MAX_DOWNLOADS = 25
const MAX_FAILED_ON_INVITE = 10
const MAX_TTL_HOURS = 24 * 14

const byHash = (h: string) => `invites/by-hash/${h}.json`
const byId = (id: string) => `invites/by-id/${id}.json`

function now(): string {
  return new Date().toISOString()
}

function pushAudit(inv: Invite, ev: Omit<AuditEvent, "at">): void {
  inv.audit.push({ at: now(), ...ev })
  if (inv.audit.length > 200) inv.audit = inv.audit.slice(-200)
}

export function statusOf(inv: Invite): InviteView["status"] {
  if (inv.revoked) return "revoked"
  if (inv.locked) return "locked"
  if (Date.parse(inv.expiresAt) <= Date.now()) return "expired"
  if (inv.uses >= inv.maxUses) return "exhausted"
  return "active"
}

export function toView(inv: Invite): InviteView {
  const { codeHash: _c, grants, ...rest } = inv
  return { ...rest, status: statusOf(inv), grants: grants.map(({ hash: _h, ...g }) => g) }
}

export async function mintInvite(opts: { label?: string; ttlHours?: number; maxUses?: number; ip?: string; ua?: string }): Promise<{ invite: InviteView; code: string }> {
  const ttlHours = Math.min(Math.max(Number(opts.ttlHours) || 48, 1 / 60), MAX_TTL_HOURS)
  const maxUses = Math.min(Math.max(Math.floor(Number(opts.maxUses) || 1), 1), 10)
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateCode()
    const h = codeHash(code)
    const id = generateId()
    const inv: Invite = {
      v: 1,
      id,
      codeHash: h,
      label: String(opts.label || "external").slice(0, 80),
      createdAt: now(),
      expiresAt: new Date(Date.now() + ttlHours * 3600_000).toISOString(),
      maxUses,
      uses: 0,
      revoked: false,
      revokedAt: null,
      failedAttempts: 0,
      locked: false,
      grants: [],
      audit: [],
    }
    pushAudit(inv, { action: "minted", ip: opts.ip, ua: opts.ua, detail: `ttl=${ttlHours}h maxUses=${maxUses}` })
    try {
      await createDoc(byHash(h), inv)
    } catch {
      continue // astronomically unlikely code collision: retry with a fresh code
    }
    await createDoc(byId(id), { codeHash: h })
    return { invite: toView(inv), code }
  }
  throw new Error("mint_failed")
}

async function hashForId(id: string): Promise<string | null> {
  if (!/^[a-f0-9]{12}$/.test(id)) return null
  const d = await readDoc<{ codeHash: string }>(byId(id))
  return d?.data.codeHash ?? null
}

export async function listInvites(): Promise<InviteView[]> {
  const paths = await listPaths("invites/by-hash/")
  const docs = await Promise.all(paths.map((p) => readDoc<Invite>(p)))
  return docs
    .filter((d): d is NonNullable<typeof d> => Boolean(d))
    .map((d) => toView(d.data))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

export async function getInvite(id: string): Promise<InviteView | null> {
  const h = await hashForId(id)
  if (!h) return null
  const d = await readDoc<Invite>(byHash(h))
  return d ? toView(d.data) : null
}

export async function revokeInvite(id: string, ip?: string, ua?: string): Promise<InviteView | null> {
  const h = await hashForId(id)
  if (!h) return null
  const r = await updateDoc<Invite, InviteView>(byHash(h), (inv) => {
    if (inv.revoked) return { abort: toView(inv) }
    inv.revoked = true
    inv.revokedAt = now()
    inv.grants = inv.grants.map((g) => ({ ...g, expiresAt: now() }))
    pushAudit(inv, { action: "revoked", ip, ua })
    return { next: inv, result: toView(inv) }
  })
  return r.found ? r.result : null
}

export type RedeemResult =
  | { ok: true; grant: string; grantExpiresAt: string; label: string; release: ReleaseManifest }
  | { ok: false; reason: "invalid" | "revoked" | "expired" | "exhausted" | "locked" | "no_release" }

/** Redeem a code exactly once (per maxUses). Wrong code against a known invite id counts toward a lockout. */
export async function redeem(input: { code: string; id?: string; ip: string; ua: string }): Promise<RedeemResult> {
  const code = normalizeCode(input.code)
  const id = String(input.id || "").toLowerCase()
  if (code.length !== CODE_LENGTH) return { ok: false, reason: "invalid" }
  const h = codeHash(code)

  if (id) {
    const expected = await hashForId(id)
    if (expected && !safeEqual(expected, h)) {
      await updateDoc<Invite, null>(byHash(expected), (inv) => {
        inv.failedAttempts += 1
        pushAudit(inv, { action: "denied", ip: input.ip, ua: input.ua, detail: "wrong code for invite link" })
        if (inv.failedAttempts >= MAX_FAILED_ON_INVITE && !inv.locked) {
          inv.locked = true
          pushAudit(inv, { action: "locked", detail: `${inv.failedAttempts} failed attempts` })
        }
        return { next: inv, result: null }
      }, { bestEffort: () => true }).catch(() => undefined)
      return { ok: false, reason: "invalid" }
    }
  }

  const release = await latestRelease()
  const r = await updateDoc<Invite, RedeemResult>(byHash(h), (inv) => {
    const st = statusOf(inv)
    if (st !== "active") {
      pushAudit(inv, { action: "denied", ip: input.ip, ua: input.ua, detail: `status=${st}` })
      return { next: inv, result: { ok: false, reason: st } }
    }
    if (!release) return { abort: { ok: false, reason: "no_release" } }
    const secret = `${inv.id}.${generateSecret(32)}`
    const g: Grant = {
      hash: grantHash(secret),
      releaseId: release.releaseId,
      issuedAt: now(),
      expiresAt: new Date(Math.min(Date.now() + GRANT_TTL_MS, Date.parse(inv.expiresAt) + GRANT_TTL_MS)).toISOString(),
      downloads: 0,
      maxDownloads: GRANT_MAX_DOWNLOADS,
    }
    inv.uses += 1
    inv.grants.push(g)
    pushAudit(inv, { action: "redeemed", ip: input.ip, ua: input.ua, detail: `release=${release.releaseId}` })
    return { next: inv, result: { ok: true, grant: secret, grantExpiresAt: g.expiresAt, label: inv.label, release } }
  }, { bestEffort: (res) => !res.ok })
  if (!r.found) return { ok: false, reason: "invalid" }
  return r.result
}

export type GrantCheck =
  | { ok: true; inviteId: string; label: string; releaseId: string; expiresAt: string; downloadsLeft: number }
  | { ok: false; reason: "invalid" | "expired" | "revoked" | "exhausted" }

/** Validate a download grant; when `consume` is set, count one download against it (audited). */
export async function useGrant(grant: string, opts: { consume?: string; ip: string; ua: string }): Promise<GrantCheck> {
  const s = String(grant || "")
  const dot = s.indexOf(".")
  if (dot !== 12 || s.length < 40) return { ok: false, reason: "invalid" }
  const id = s.slice(0, 12)
  const h = await hashForId(id)
  if (!h) return { ok: false, reason: "invalid" }
  const gh = grantHash(s)
  const r = await updateDoc<Invite, GrantCheck>(byHash(h), (inv) => {
    const g = inv.grants.find((x) => safeEqual(x.hash, gh))
    if (!g) return { abort: { ok: false, reason: "invalid" } }
    const deny = (reason: "expired" | "revoked" | "exhausted"): { next: Invite; result: GrantCheck } => {
      pushAudit(inv, { action: "grant_denied", ip: opts.ip, ua: opts.ua, detail: reason })
      return { next: inv, result: { ok: false, reason } }
    }
    if (inv.revoked) return deny("revoked")
    if (Date.parse(g.expiresAt) <= Date.now()) return deny("expired")
    if (g.downloads >= g.maxDownloads) return deny("exhausted")
    const result: GrantCheck = {
      ok: true,
      inviteId: inv.id,
      label: inv.label,
      releaseId: g.releaseId,
      expiresAt: g.expiresAt,
      downloadsLeft: g.maxDownloads - g.downloads - (opts.consume ? 1 : 0),
    }
    if (!opts.consume) return { abort: result }
    g.downloads += 1
    pushAudit(inv, { action: "download", ip: opts.ip, ua: opts.ua, detail: opts.consume })
    return { next: inv, result }
  }, { bestEffort: (res) => !res.ok })
  if (!r.found) return { ok: false, reason: "invalid" }
  return r.result
}
