/**
 * Private Vercel Blob as the only state store.
 * JSON documents are written with optimistic concurrency (ifMatch on the ETag),
 * so single-use redemption can't be double-spent by concurrent requests.
 */
import { BlobPreconditionFailedError, get, list, put } from "@vercel/blob"

export type Doc<T> = { data: T; etag: string }

export async function readDoc<T>(pathname: string): Promise<Doc<T> | null> {
  const r = await get(pathname, { access: "private", useCache: false })
  if (!r || r.statusCode !== 200) return null
  const text = await new Response(r.stream).text()
  return { data: JSON.parse(text) as T, etag: r.blob.etag }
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

/** Read-modify-write with retries on ETag conflict. `mutate` returns null to abort without writing. */
export async function updateDoc<T, R>(
  pathname: string,
  mutate: (current: T) => { next: T; result: R } | { abort: R },
  attempts = 5,
): Promise<{ found: false } | { found: true; result: R; written: boolean }> {
  for (let i = 0; i < attempts; i++) {
    const doc = await readDoc<T>(pathname)
    if (!doc) return { found: false }
    const out = mutate(structuredClone(doc.data))
    if ("abort" in out) return { found: true, result: out.abort, written: false }
    if (await replaceDoc(pathname, out.next, doc.etag)) return { found: true, result: out.result, written: true }
  }
  throw new Error("blob_write_conflict")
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
