import { createHash, createHmac, randomBytes, timingSafeEqual } from "crypto"

// Same alphabet as the hub's local portal: no 0/O/1/I.
export const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
export const CODE_LENGTH = 8

function pepper(): string {
  const p = process.env.DROP_CODE_PEPPER
  if (!p || p.length < 32) throw new Error("DROP_CODE_PEPPER missing or too short")
  return p
}

export function hmacHex(purpose: string, value: string): string {
  return createHmac("sha256", pepper()).update(`${purpose}\n${value}`).digest("hex")
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex")
}

export function normalizeCode(input: string): string {
  return String(input || "").toUpperCase().replace(/[^A-Z0-9]/g, "")
}

export function generateCode(len = CODE_LENGTH): string {
  // Rejection sampling: 256 % 32 == 0, so a plain modulo is unbiased here.
  const bytes = randomBytes(len)
  let out = ""
  for (let i = 0; i < len; i++) out += CODE_ALPHABET[bytes[i]! % CODE_ALPHABET.length]
  return out
}

export function generateId(): string {
  return randomBytes(6).toString("hex")
}

export function generateSecret(bytes = 32): string {
  return randomBytes(bytes).toString("base64url")
}

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a)
  const bb = Buffer.from(b)
  if (ab.length !== bb.length) return false
  return timingSafeEqual(ab, bb)
}

export function codeHash(code: string): string {
  return hmacHex("invite-code", normalizeCode(code))
}

export function grantHash(grant: string): string {
  return hmacHex("download-grant", grant)
}

export function ipHash(ip: string): string {
  return hmacHex("ip", ip).slice(0, 16)
}
