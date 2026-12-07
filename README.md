# black-aurora-drop

BLACK AURORA LABS external drop: the invite-gated download site for the Singular/ty Command Hub
(AURORA BLACK). Runs on Vercel so the operator's laptop is never exposed to the internet.

## Trust model

- **Artifacts** are built, signed (Sigstore keyless, GitHub Actions OIDC identity) and uploaded by the
  `drop-release` workflow in `singular-ty/command-hub`. No laptop ever builds or serves them.
- **Storage** is one *private* Vercel Blob store. Invite state lives there as JSON, written with ETag
  `ifMatch`, so single-use codes can't be double-redeemed by racing requests.
- **Only hashes** are stored: `HMAC-SHA256(DROP_CODE_PEPPER, code)` and the same for download grants.
  The plaintext code is returned once at mint time and never again.
- **Downloads** are presigned private-blob GET URLs valid for 5 minutes, issued only to a holder of a
  valid grant (30 min, max 25 downloads, killed on revoke). Every redeem / download is audited with
  IP, user agent and time.
- **Rate limiting**: Vercel Firewall rule on `/api/redeem`, a flat 900 ms response floor on failures,
  and a lockout after 10 wrong codes against a specific invite link.

## Routes

| Path | What |
|---|---|
| `/` | landing |
| `/verify?i=<inviteId>` | enter the 8-char code (link and code are sent separately) |
| `/access` | files, sizes, sha256, signature-verify + install instructions |
| `POST /api/redeem` `{code, id?}` | single-use redeem -> grant |
| `POST /api/grant` `{grant}` | manifest for a valid grant |
| `GET /api/download?file=` + `X-Drop-Grant` | 302 to a 5-minute presigned URL (`&json=1` for the URL) |
| `GET/POST /api/admin/invites` | list / mint (Bearer `DROP_ADMIN_TOKEN`) |
| `GET/DELETE /api/admin/invites/:id` | audit / revoke |
| `POST /api/admin/release/upload` | CI: presigned PUT per release file (Bearer `DROP_UPLOAD_TOKEN`) |
| `POST /api/admin/release` | CI: finalize; server re-hashes every file before publishing |

## Env (names only)

`DROP_ADMIN_TOKEN`, `DROP_UPLOAD_TOKEN`, `DROP_CODE_PEPPER`, plus the connected private Blob store
(`BLOB_STORE_ID` / `BLOB_READ_WRITE_TOKEN`). See `.env.example`.
