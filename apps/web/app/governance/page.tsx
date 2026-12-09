"use client";

import { useEffect, useState } from "react";
import { ApiKeyField, Status, api, message, splitList, useApiKey, when } from "../../lib/console";

type Integration = { id: string; provider: string; name: string; status: string; scopes: string[]; secret_ref: string | null; created_at: string };
type TrustRoot = { id: string; key_id: string; name: string; algorithm: string; status: string; created_at: string };
type Plugin = { id: string; slug: string; name: string };
type Release = { id: string; version: string; artifact_uri: string; signer: string; status: string; verification_note: string; created_at: string };
type Installation = { id: string; plugin_release_id: string; requested_scopes: string[]; approved_scopes: string[]; status: string; approval_note: string; created_at: string };
type Grant = { id: string; installation_id: string; integration_id: string; status: string; expires_at: string | null; created_at: string };

const EMPTY_RELEASE = { version: "", artifact_uri: "", package_sha256: "", manifest_sha256: "", signature: "", signer: "" };
const RELEASE_LABELS: Record<keyof typeof EMPTY_RELEASE, string> = {
  version: "Version", artifact_uri: "Artifact URL", package_sha256: "Package SHA-256",
  manifest_sha256: "Manifest SHA-256", signature: "Ed25519 signature (base64)", signer: "Signer (trust root key ID)",
};

export default function GovernancePage() {
  const [apiKey, setApiKey] = useApiKey();
  const [integrations, setIntegrations] = useState<Integration[]>([]);
  const [roots, setRoots] = useState<TrustRoot[]>([]);
  const [plugins, setPlugins] = useState<Plugin[]>([]);
  const [pluginId, setPluginId] = useState("");
  const [releases, setReleases] = useState<Release[]>([]);
  const [installations, setInstallations] = useState<Installation[]>([]);
  const [grants, setGrants] = useState<Grant[]>([]);
  const [integration, setIntegration] = useState({ provider: "", name: "", scopes: "", secret_ref: "" });
  const [root, setRoot] = useState({ key_id: "", name: "", public_key: "" });
  const [release, setRelease] = useState(EMPTY_RELEASE);
  const [install, setInstall] = useState({ plugin_release_id: "", requested_scopes: "" });
  const [grant, setGrant] = useState({ installation_id: "", integration_id: "" });
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function run(action: () => Promise<void>, done = "") {
    setError(""); setNotice("");
    try { await action(); if (done) setNotice(done); } catch (e) { setError(message(e)); }
  }
  const get = <T,>(path: string) => api<T>(path, {}, apiKey);
  const post = <T,>(path: string, body: unknown, withKey = true) =>
    api<T>(path, { method: "POST", body: JSON.stringify(body) }, withKey ? apiKey : "");

  async function loadAll() {
    if (!apiKey) return;
    await run(async () => {
      const [i, r, p, ins, g] = await Promise.all([
        get<Integration[]>("/governance/integrations"),
        get<TrustRoot[]>("/governance/trust-roots"),
        get<Plugin[]>("/developer/plugins"),
        get<Installation[]>("/governance/plugin-installations"),
        get<Grant[]>("/governance/secret-grants"),
      ]);
      setIntegrations(i); setRoots(r); setPlugins(p); setInstallations(ins); setGrants(g);
      if (!pluginId && p[0]) setPluginId(p[0].id);
    });
  }
  async function loadReleases() {
    if (apiKey && pluginId) await run(async () => setReleases(await get<Release[]>("/governance/plugins/" + pluginId + "/releases")));
  }

  useEffect(() => { void loadAll(); }, [apiKey]);
  useEffect(() => { void loadReleases(); }, [apiKey, pluginId]);

  return <main className="shell">
    <section className="hero">
      <p className="eyebrow">NEXUS-Ω / GOVERNANCE</p>
      <h1>Ecosystem Governance</h1>
      <p className="lead">Integrations, signing trust roots, plugin releases and the approvals that let plugins run.</p>
      <p><a href="/developer">Developer</a> · <a href="/execution">Execution</a> · <a href="/audit">Audit</a> · <a href="/dashboard">Dashboard</a></p>
    </section>

    {error && <p role="alert" className="console-error">{error}</p>}
    {notice && <p role="status" className="console-notice">{notice}</p>}

    <section className="console-grid">
      <ApiKeyField value={apiKey} onChange={setApiKey} />
      {!apiKey ? <p className="muted">Add a key with plugin and integration scopes to manage governance. Approvals also need an owner or admin sign-in.</p> : <>

      <article className="console-card">
        <p className="eyebrow">INTEGRATIONS · integration:read / integration:write</p>
        <h2>Integrations</h2>
        <form className="console-form" onSubmit={event => { event.preventDefault(); void run(async () => {
          await post("/governance/integrations", { provider: integration.provider, name: integration.name, scopes: splitList(integration.scopes), secret_ref: integration.secret_ref || null });
          setIntegration({ provider: "", name: "", scopes: "", secret_ref: "" }); await loadAll();
        }, "Integration added."); }}>
          <label>Provider<input required pattern="[a-z0-9][a-z0-9._\-]*" value={integration.provider} onChange={e => setIntegration({ ...integration, provider: e.target.value })} placeholder="github" /></label>
          <label>Name<input required minLength={2} value={integration.name} onChange={e => setIntegration({ ...integration, name: e.target.value })} /></label>
          <label>Scopes (comma separated)<input value={integration.scopes} onChange={e => setIntegration({ ...integration, scopes: e.target.value })} /></label>
          <label>Secret reference (a pointer into your secret manager, never the secret itself)<input value={integration.secret_ref} onChange={e => setIntegration({ ...integration, secret_ref: e.target.value })} placeholder="secret://github-token" /></label>
          <button type="submit">Add integration</button>
        </form>
        <table className="console-table">
          <thead><tr><th>Name</th><th>Provider</th><th>Scopes</th><th>Status</th><th></th></tr></thead>
          <tbody>{integrations.map(item => <tr key={item.id}>
            <td>{item.name}<br /><code>{item.id}</code></td><td>{item.provider}</td><td>{item.scopes.join(", ")}</td><td><Status value={item.status} /></td>
            <td><button type="button" onClick={() => void run(async () => {
              await api("/governance/integrations/" + item.id, { method: "PATCH", body: JSON.stringify({ status: item.status === "active" ? "disabled" : "active" }) }, apiKey);
              await loadAll();
            })}>{item.status === "active" ? "Disable" : "Enable"}</button></td>
          </tr>)}</tbody>
        </table>
      </article>

      <article className="console-card">
        <p className="eyebrow">TRUST ROOTS · OWNER / ADMIN TO CHANGE</p>
        <h2>Signing trust roots</h2>
        <form className="console-form" onSubmit={event => { event.preventDefault(); void run(async () => {
          await post("/governance/trust-roots", root, false); setRoot({ key_id: "", name: "", public_key: "" }); await loadAll();
        }, "Trust root added."); }}>
          <label>Key ID<input required pattern="[A-Za-z0-9._:\-]+" value={root.key_id} onChange={e => setRoot({ ...root, key_id: e.target.value })} /></label>
          <label>Name<input required minLength={2} value={root.name} onChange={e => setRoot({ ...root, name: e.target.value })} /></label>
          <label>Ed25519 public key<input required minLength={40} maxLength={128} value={root.public_key} onChange={e => setRoot({ ...root, public_key: e.target.value })} /></label>
          <button type="submit">Add trust root</button>
        </form>
        <table className="console-table">
          <thead><tr><th>Key ID</th><th>Name</th><th>Status</th><th>Added</th><th></th></tr></thead>
          <tbody>{roots.map(item => <tr key={item.id}>
            <td><code>{item.key_id}</code></td><td>{item.name}</td><td><Status value={item.status} /></td><td>{when(item.created_at)}</td>
            <td>{item.status === "active" && <button type="button" onClick={() => void run(async () => {
              await post("/governance/trust-roots/" + item.id + "/revoke", {}, false); await loadAll();
            }, "Trust root revoked.")}>Revoke</button>}</td>
          </tr>)}</tbody>
        </table>
      </article>

      <article className="console-card">
        <p className="eyebrow">RELEASES · plugin:release, REVIEW BY OWNER / ADMIN</p>
        <h2>Plugin releases</h2>
        {plugins.length === 0 ? <p className="muted">Register a plugin on the Developer page first.</p> : <>
          <label className="console-form">Plugin<select value={pluginId} onChange={e => setPluginId(e.target.value)}>
            {plugins.map(item => <option key={item.id} value={item.id}>{item.name} ({item.slug})</option>)}
          </select></label>
          <form className="console-form" onSubmit={event => { event.preventDefault(); void run(async () => {
            await post("/governance/plugins/" + pluginId + "/releases", release); setRelease(EMPTY_RELEASE); await loadReleases();
          }, "Release submitted for review."); }}>
            {(Object.keys(EMPTY_RELEASE) as (keyof typeof EMPTY_RELEASE)[]).map(field => <label key={field}>{RELEASE_LABELS[field]}
              <input required value={release[field]} onChange={e => setRelease({ ...release, [field]: e.target.value })} /></label>)}
            <button type="submit">Submit release</button>
          </form>
          {releases.some(item => item.status === "pending") && <form className="console-form" onSubmit={event => { event.preventDefault();
            const form = new FormData(event.currentTarget);
            const file = form.get("artifact") as File;
            void run(async () => {
              const bytes = new Uint8Array(await file.arrayBuffer());
              let binary = ""; bytes.forEach(b => { binary += String.fromCharCode(b); });
              await post("/governance/plugin-releases/" + form.get("release") + "/verify-artifact",
                { trust_root_id: form.get("root"), artifact_base64: btoa(binary) }, false);
              await loadReleases();
            }, "Artifact signature checked. You can now verify the release.");
          }}>
            <strong>Check a release artifact (required before verifying)</strong>
            <label>Release<select name="release" required>{releases.filter(item => item.status === "pending").map(item => <option key={item.id} value={item.id}>{item.version}</option>)}</select></label>
            <label>Trust root<select name="root" required>{roots.filter(item => item.status === "active").map(item => <option key={item.id} value={item.id}>{item.key_id}</option>)}</select></label>
            <label>Artifact file<input name="artifact" type="file" required /></label>
            <button type="submit">Check signature</button>
          </form>}
          <table className="console-table">
            <thead><tr><th>Version</th><th>Signer</th><th>Status</th><th>Note</th><th></th></tr></thead>
            <tbody>{releases.map(item => <tr key={item.id}>
              <td>{item.version}<br /><code>{item.id}</code></td><td>{item.signer}</td><td><Status value={item.status} /></td><td>{item.verification_note}</td>
              <td>{item.status === "pending" && <>
                <button type="button" onClick={() => void run(async () => { await post("/governance/plugin-releases/" + item.id + "/verify", { status: "verified", note: "Approved in console" }, false); await loadReleases(); }, "Release verified.")}>Verify</button>
                <button type="button" onClick={() => void run(async () => { await post("/governance/plugin-releases/" + item.id + "/verify", { status: "rejected", note: "Rejected in console" }, false); await loadReleases(); }, "Release rejected.")}>Reject</button>
              </>}</td>
            </tr>)}</tbody>
          </table>
        </>}
      </article>

      <article className="console-card">
        <p className="eyebrow">INSTALLATIONS · plugin:install, APPROVAL BY OWNER / ADMIN</p>
        <h2>Plugin installations</h2>
        <form className="console-form" onSubmit={event => { event.preventDefault(); void run(async () => {
          await post("/governance/plugin-installations", { plugin_release_id: install.plugin_release_id, requested_scopes: splitList(install.requested_scopes) });
          setInstall({ plugin_release_id: "", requested_scopes: "" }); await loadAll();
        }, "Installation requested."); }}>
          <label>Verified release ID<input required value={install.plugin_release_id} onChange={e => setInstall({ ...install, plugin_release_id: e.target.value })} /></label>
          <label>Requested capabilities (comma separated)<input value={install.requested_scopes} onChange={e => setInstall({ ...install, requested_scopes: e.target.value })} /></label>
          <button type="submit">Request installation</button>
        </form>
        <table className="console-table">
          <thead><tr><th>Installation</th><th>Requested</th><th>Approved</th><th>Status</th><th></th></tr></thead>
          <tbody>{installations.map(item => <tr key={item.id}>
            <td><code>{item.id}</code><br /><small>release {item.plugin_release_id.slice(0, 8)}</small></td><td>{item.requested_scopes.join(", ")}</td><td>{item.approved_scopes.join(", ")}</td><td><Status value={item.status} /></td>
            <td>{item.status === "requested" && <button type="button" onClick={() => void run(async () => {
              await post("/governance/plugin-installations/" + item.id + "/approve", { status: "approved", approved_scopes: item.requested_scopes, note: "Approved in console" }, false); await loadAll();
            }, "Installation approved.")}>Approve</button>}
            {item.status === "approved" && <button type="button" onClick={() => void run(async () => {
              await post("/governance/plugin-installations/" + item.id + "/approve", { status: "revoked", note: "Revoked in console" }, false); await loadAll();
            }, "Installation revoked.")}>Revoke</button>}</td>
          </tr>)}</tbody>
        </table>
      </article>

      <article className="console-card">
        <p className="eyebrow">SECRET GRANTS · plugin:execute, APPROVAL BY OWNER / ADMIN</p>
        <h2>Secret grants</h2>
        <form className="console-form" onSubmit={event => { event.preventDefault(); void run(async () => {
          await post("/governance/secret-grants", grant); setGrant({ installation_id: "", integration_id: "" }); await loadAll();
        }, "Secret grant requested."); }}>
          <label>Installation<select required value={grant.installation_id} onChange={e => setGrant({ ...grant, installation_id: e.target.value })}>
            <option value="">Choose…</option>{installations.filter(i => i.status === "approved").map(i => <option key={i.id} value={i.id}>{i.id.slice(0, 8)}</option>)}
          </select></label>
          <label>Integration<select required value={grant.integration_id} onChange={e => setGrant({ ...grant, integration_id: e.target.value })}>
            <option value="">Choose…</option>{integrations.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}
          </select></label>
          <button type="submit">Request grant</button>
        </form>
        <table className="console-table">
          <thead><tr><th>Grant</th><th>Installation</th><th>Status</th><th>Expires</th><th></th></tr></thead>
          <tbody>{grants.map(item => <tr key={item.id}>
            <td><code>{item.id.slice(0, 8)}</code></td><td><code>{item.installation_id.slice(0, 8)}</code></td><td><Status value={item.status} /></td><td>{when(item.expires_at)}</td>
            <td>{item.status === "requested" && <button type="button" onClick={() => void run(async () => {
              const expires = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
              await post("/governance/secret-grants/" + item.id + "/approve", { status: "approved", note: "Approved in console for 24 hours", expires_at: expires }, false); await loadAll();
            }, "Grant approved for 24 hours.")}>Approve 24h</button>}
            {item.status === "approved" && <button type="button" onClick={() => void run(async () => {
              await post("/governance/secret-grants/" + item.id + "/approve", { status: "revoked", note: "Revoked in console" }, false); await loadAll();
            }, "Grant revoked.")}>Revoke</button>}</td>
          </tr>)}</tbody>
        </table>
      </article>
      </>}
    </section>
  </main>;
}
