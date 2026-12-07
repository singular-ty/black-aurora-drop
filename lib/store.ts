/**
 * Private Vercel Blob as the only state store.
 * JSON documents are written with optimistic concurrency (ifMatch on the ETag),
 * so single-use redemption can't be double-spent by concurrent requests.
 */
import { BlobNotFoundError, BlobPreconditionFailedError, get, head, list, put } from "@vercel/blob"

export type Doc<T> = { data: T; etag: string }

const normEtag = (e: string) => String(e || "").replace(/^W\//, "").replace(/"/g, "")
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * Consistent read: the control-plane `head()` gives the authoritative current ETag; the content GET
 * (cache bypassed) is retried until it serves that same version, so a stale edge copy can never be
 * paired with a newer ETag (or vice versa).
 */
export async function readDoc<T>(pathname: string): Promise<Doc<T> | null> {
  for (let i = 0; i < 6; i++) {
    let raw: string
    try {
      raw = (await head(pathname)).etag
    } catch (e) {
      if (e instanceof BlobNotFoundError) return null
      throw e
    }
    const r = await get(pathname, { access: "private", useCache: false })
    if (!r || r.statusCode !== 200) {
      await sleep(150 * (i + 1))
      continue
    }
    if (normEtag(r.blob.etag) !== normEtag(raw)) {
      await r.stream.cancel().catch(() => undefined)
      await sleep(150 * (i + 1))
      continue
    }
    const text = await new Response(r.stream).text()
    return { data: JSON.parse(text) as T, etag: raw }
  }
  throw new Error("blob_read_inconsistent")
}

/** Create-only write (fails if the pathname exists). */
export async function createDoc<T>(pathname: string, data: T): Promise<void> {
  await put(pathname, JSON.stringify(data), {
    access: "private",
    contentType: "application/json",
    addRandomSuffix: false,
    allowOverwrite: false,
    cacheControlMaxAge: 60,
  })
}

/** Conditional overwrite. Returns false if someone else wrote first. */
export async function replaceDoc<T>(pathname: string, data: T, etag: string): Promise<boolean> {
  try {
    await put(pathname, JSON.stringify(data), {
      access: "private",
      contentType: "application/json",
      addRandomSuffix: false,
      allowOverwrite: true,
      ifMatch: etag,
      cacheControlMaxAge: 60,
    })
    return true
  } catch (e) {
    if (e instanceof BlobPreconditionFailedError) return false
    throw e
  }
}

/** Unconditional overwrite (pointer docs written only by the CI upload path). */
export async function writeDoc<T>(pathname: string, data: T): Promise<void> {
  await put(pathname, JSON.stringify(data), {
    access: "private",
    contentType: "application/json",
    addRandomSuffix: false,
    allowOverwrite: true,
    cacheControlMaxAge: 60,
  })
}

export class WriteConflictError extends Error {
  constructor() {
    super("blob_write_conflict")
  }
}

/**
 * Read-modify-write with ETag precondition and backoff on conflict.
 * `mutate` returns { next, result } to write, or { abort } to return without writing.
 * With `bestEffort`, a persistent conflict returns the computed result unwritten (used only for audit-only
 * writes on refusals, never for anything that grants access).
 */
export async function updateDoc<T, R>(
  pathname: string,
  mutate: (current: T) => { next: T; result: R } | { abort: R },
  opts: { attempts?: number; bestEffort?: (result: R) => boolean } = {},
): Promise<{ found: false } | { found: true; result: R; written: boolean }> {
  const attempts = opts.attempts ?? 7
  let last: R | undefined
  for (let i = 0; i < attempts; i++) {
    const doc = await readDoc<T>(pathname)
    if (!doc) return { found: false }
    const out = mutate(structuredClone(doc.data))
    if ("abort" in out) return { found: true, result: out.abort, written: false }
    last = out.result
    if (await replaceDoc(pathname, out.next, doc.etag)) return { found: true, result: out.result, written: true }
    await sleep(Math.min(120 * 2 ** i, 1500) + Math.floor(Math.random() * 100))
  }
  if (last !== undefined && opts.bestEffort?.(last)) return { found: true, result: last, written: false }
  throw new WriteConflictError()
}

export async function listPaths(prefix: string): Promise<string[]> {
  const out: string[] = []
  let cursor: string | undefined
  do {
    const page = await list({ prefix, cursor, limit: 1000 })
    for (const b of page.blobs) out.push(b.pathname)
    cursor = page.hasMore ? page.cursor : undefined
  } while (cursor)
  return out
}
