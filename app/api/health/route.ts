import { json } from "@/lib/http"

export const dynamic = "force-dynamic"

export async function GET() {
  const configured = {
    admin: Boolean(process.env.DROP_ADMIN_TOKEN),
    upload: Boolean(process.env.DROP_UPLOAD_TOKEN),
    pepper: Boolean(process.env.DROP_CODE_PEPPER),
    blob: Boolean(process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN),
  }
  return json({ ok: Object.values(configured).every(Boolean), service: "black-aurora-drop", configured })
}
