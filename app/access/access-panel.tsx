"use client"

import { useEffect, useState } from "react"

type File = { name: string; size: number; sha256: string; kind: string }
type Release = { releaseId: string; createdAt: string; repo: string; ref: string; commit: string; runUrl: string; signer: { identity: string; issuer: string }; files: File[] }
type State =
  | { s: "loading" }
  | { s: "denied"; reason: string }
  | { s: "ok"; label: string; grantExpiresAt: string; downloadsLeft: number; release: Release }

function fmt(n: number) {
  if (n > 1 << 20) return `${(n / (1 << 20)).toFixed(1)} MB`
  if (n > 1 << 10) return `${(n / (1 << 10)).toFixed(1)} KB`
  return `${n} B`
}

export function AccessPanel() {
  const [st, setSt] = useState<State>({ s: "loading" })
  const [grant, setGrant] = useState("")
  const [busy, setBusy] = useState("")

  useEffect(() => {
    const g = sessionStorage.getItem("ba-drop-grant") || ""
    setGrant(g)
    if (!g) {
      setSt({ s: "denied", reason: "NO GRANT IN THIS SESSION" })
      return
    }
    fetch("/api/grant", { method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store", body: JSON.stringify({ grant: g }) })
      .then((r) => r.json())
      .then((d) => (d.ok ? setSt({ s: "ok", label: d.label, grantExpiresAt: d.grantExpiresAt, downloadsLeft: d.downloadsLeft, release: d.release }) : setSt({ s: "denied", reason: String(d.reason || "denied").toUpperCase() })))
      .catch(() => setSt({ s: "denied", reason: "CHANNEL ERROR" }))
  }, [])

  async function download(name: string) {
    setBusy(name)
    try {
      const r = await fetch("/api/download", { method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store", body: JSON.stringify({ grant, file: name }) })
      const d = await r.json()
      if (!d.ok) {
        alert(`DOWNLOAD REFUSED // ${String(d.reason).toUpperCase()}`)
        return
      }
      const a = document.createElement("a")
      a.href = d.url
      a.download = name
      a.rel = "noreferrer"
      document.body.appendChild(a)
      a.click()
      a.remove()
      setSt((prev) => (prev.s === "ok" ? { ...prev, downloadsLeft: d.downloadsLeft } : prev))
    } finally {
      setBusy("")
    }
  }

  if (st.s === "loading") return <div className="center"><p className="f">VERIFYING GRANT<span className="blink">_</span></p></div>
  if (st.s === "denied")
    return (
      <div className="center">
        <p className="k">ACCESS DENIED</p>
        <p className="f">{st.reason}</p>
        <a className="btn" href="/verify">ENTER CODE</a>
      </div>
    )

  const r = st.release
  const bundle = r.files.find((f) => f.kind === "bundle")?.name || "command-hub.bundle"
  const tarball = r.files.find((f) => f.kind === "tarball")?.name || "command-hub.tar.gz"
  const installer = r.files.find((f) => f.kind === "installer")?.name || "install.sh"
  const sums = r.files.find((f) => f.kind === "checksums")?.name || "SHA256SUMS"
  const sig = r.files.find((f) => f.kind === "signature")?.name || "SHA256SUMS.sigstore.json"

  return (
    <div className="col">
      <div>
        <p className="k">ACCESS GRANTED // {st.label.toUpperCase()}</p>
        <h1 className="h" style={{ marginTop: 12 }}>COMMAND HUB DROP</h1>
      </div>
      <div className="box">
        <p className="f" style={{ margin: 0, lineHeight: 1.9 }}>
          RELEASE {r.releaseId}<br />
          SOURCE {r.repo} @ {r.commit.slice(0, 12)} ({r.ref})<br />
          BUILT BY GITHUB ACTIONS · <a href={r.runUrl} target="_blank" rel="noreferrer">RUN</a><br />
          GRANT EXPIRES {new Date(st.grantExpiresAt).toISOString().replace("T", " ").slice(0, 19)} UTC · {st.downloadsLeft} DOWNLOADS LEFT<br />
          EACH LINK IS VALID FOR 5 MINUTES. LEAVING THIS TAB ENDS THE SESSION.
        </p>
      </div>
      <table>
        <thead>
          <tr><th>FILE</th><th>SIZE</th><th>SHA-256</th><th /></tr>
        </thead>
        <tbody>
          {r.files.map((f) => (
            <tr key={f.name}>
              <td>{f.name}</td>
              <td>{fmt(f.size)}</td>
              <td className="hash">{f.sha256}</td>
              <td><button className="btn" disabled={!!busy || st.downloadsLeft <= 0} onClick={() => download(f.name)}>{busy === f.name ? "…" : "GET"}</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="box">
        <p className="k" style={{ marginTop: 0 }}>VERIFY BEFORE YOU INSTALL</p>
        <p className="f" style={{ lineHeight: 1.8 }}>1 · CHECKSUMS (ALL FILES IN ONE FOLDER)</p>
        <pre>{`sha256sum -c ${sums}          # Linux / WSL
shasum -a 256 -c ${sums}      # macOS`}</pre>
        <p className="f" style={{ lineHeight: 1.8 }}>2 · SIGNATURE (SIGSTORE KEYLESS, GITHUB ACTIONS IDENTITY) — needs cosign ≥ 2.2</p>
        <pre>{`cosign verify-blob ${sums} \\
  --bundle ${sig} \\
  --certificate-identity "${r.signer.identity}" \\
  --certificate-oidc-issuer "${r.signer.issuer}"`}</pre>
        <p className="f" style={{ lineHeight: 1.8 }}>3 · INSTALL (REFUSES TO RUN IF CHECKSUMS FAIL)</p>
        <pre>{`bash ${installer} ./${bundle}     # git bundle (full history)
bash ${installer} ./${tarball}    # or the plain source tarball`}</pre>
      </div>
    </div>
  )
}
