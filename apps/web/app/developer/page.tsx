"use client";

import { useEffect, useState } from "react";
import { ApiKeyField, Status, api, message, useApiKey, when } from "../../lib/console";

type ApiKey = { id: string; name: string; key_prefix: string; scopes: string[]; expires_at: string | null; last_used_at: string | null; revoked_at: string | null; created_at: string };
type Plugin = { id: string; slug: string; name: string; version: string; description: string; status: string; created_at: string };

const SCOPES = ["developer:read", "developer:write", "plugin:read", "plugin:write", "plugin:release", "plugin:install", "plugin:execute", "integration:read", "integration:write"];
const DEFAULT_SCOPES = ["developer:read", "plugin:read", "integration:read"];

export default function DeveloperPage() {
  const [apiKey, setApiKey] = useApiKey();
  const [keys, setKeys] = useState<ApiKey[]>([]);
  const [plugins, setPlugins] = useState<Plugin[]>([]);
  const [keyName, setKeyName] = useState("");
  const [keyScopes, setKeyScopes] = useState<string[]>(DEFAULT_SCOPES);
  const [newSecret, setNewSecret] = useState("");
  const [plugin, setPlugin] = useState({ slug: "", name: "", version: "0.1.0", description: "", manifest: "{}" });
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function run(action: () => Promise<void>, done = "") {
    setError(""); setNotice("");
    try { await action(); if (done) setNotice(done); } catch (e) { setError(message(e)); }
  }

  const loadKeys = () => run(async () => setKeys(await api<ApiKey[]>("/developer/api-keys")));
  const loadPlugins = () => run(async () => setPlugins(apiKey ? await api<Plugin[]>("/developer/plugins", {}, apiKey) : []));

  useEffect(() => { void loadKeys(); }, []);
  useEffect(() => { void loadPlugins(); }, [apiKey]);

  return <main className="shell">
    <section className="hero">
      <p className="eyebrow">NEXUS-Ω / DEVELOPER</p>
      <h1>Developer Ecosystem</h1>
      <p className="lead">Issue scoped API keys and register plugins for your organization.</p>
      <p><a href="/dashboard">Dashboard</a> · <a href="/governance">Governance</a> · <a href="/execution">Execution</a> · <a href="/audit">Audit</a></p>
    </section>

    {error && <p role="alert" className="console-error">{error}</p>}
    {notice && <p role="status" className="console-notice">{notice}</p>}

    <section className="console-grid">
      <article className="console-card">
        <p className="eyebrow">API KEYS · OWNER / ADMIN</p>
        <h2>Scoped API keys</h2>
        <form className="console-form" onSubmit={event => { event.preventDefault(); void run(async () => {
          const created = await api<ApiKey & { secret: string }>("/developer/api-keys", { method: "POST", body: JSON.stringify({ name: keyName, scopes: keyScopes }) });
          setNewSecret(created.secret); setKeyName(""); await loadKeys();
        }); }}>
          <label>Key name<input required minLength={2} maxLength={120} value={keyName} onChange={e => setKeyName(e.target.value)} placeholder="e.g. CI pipeline" /></label>
          <fieldset><legend>Scopes</legend>
            {SCOPES.map(scope => <label key={scope} className="console-check"><input type="checkbox" checked={keyScopes.includes(scope)}
              onChange={e => setKeyScopes(current => e.target.checked ? [...current, scope] : current.filter(item => item !== scope))} />{scope}</label>)}
          </fieldset>
          <button type="submit">Create key</button>
        </form>
        {newSecret && <div className="console-secret">
          <strong>Copy this key now. It won't be shown again.</strong>
          <code>{newSecret}</code>
          <button type="button" onClick={() => { setApiKey(newSecret); setNewSecret(""); }}>Use it in this tab</button>
        </div>}
        <table className="console-table">
          <thead><tr><th>Name</th><th>Prefix</th><th>Scopes</th><th>Last used</th><th></th></tr></thead>
          <tbody>{keys.map(key => <tr key={key.id}>
            <td>{key.name}</td><td><code>{key.key_prefix}</code></td><td>{key.scopes.join(", ")}</td><td>{when(key.last_used_at)}</td>
            <td>{key.revoked_at ? <Status value="revoked" /> : <button type="button" onClick={() => void run(async () => {
              await api("/developer/api-keys/" + key.id + "/revoke", { method: "POST" }); await loadKeys();
            }, "Key revoked.")}>Revoke</button>}</td>
          </tr>)}</tbody>
        </table>
        {keys.length === 0 && <p className="muted">No keys yet. Owners and admins can create them here.</p>}
      </article>

      <ApiKeyField value={apiKey} onChange={setApiKey} />

      <article className="console-card">
        <p className="eyebrow">PLUGINS · plugin:read / plugin:write</p>
        <h2>Registered plugins</h2>
        {apiKey ? <>
          <form className="console-form" onSubmit={event => { event.preventDefault(); void run(async () => {
            await api("/developer/plugins", { method: "POST", body: JSON.stringify({ ...plugin, manifest: JSON.parse(plugin.manifest || "{}") }) }, apiKey);
            setPlugin({ slug: "", name: "", version: "0.1.0", description: "", manifest: "{}" }); await loadPlugins();
          }, "Plugin registered."); }}>
            <label>Slug<input required pattern="[a-z0-9][a-z0-9\-._]*" value={plugin.slug} onChange={e => setPlugin({ ...plugin, slug: e.target.value })} placeholder="my-plugin" /></label>
            <label>Name<input required minLength={2} value={plugin.name} onChange={e => setPlugin({ ...plugin, name: e.target.value })} /></label>
            <label>Version<input required value={plugin.version} onChange={e => setPlugin({ ...plugin, version: e.target.value })} /></label>
            <label>Description<textarea rows={2} value={plugin.description} onChange={e => setPlugin({ ...plugin, description: e.target.value })} /></label>
            <label>Manifest (JSON)<textarea rows={3} value={plugin.manifest} onChange={e => setPlugin({ ...plugin, manifest: e.target.value })} /></label>
            <button type="submit">Register plugin</button>
          </form>
          <table className="console-table">
            <thead><tr><th>Plugin</th><th>Version</th><th>Status</th><th></th></tr></thead>
            <tbody>{plugins.map(item => <tr key={item.id}>
              <td><strong>{item.name}</strong><br /><code>{item.slug}</code></td><td>{item.version}</td><td><Status value={item.status} /></td>
              <td><button type="button" onClick={() => void run(async () => {
                await api("/developer/plugins/" + item.id, { method: "PATCH", body: JSON.stringify({ status: item.status === "active" ? "disabled" : "active" }) }, apiKey);
                await loadPlugins();
              })}>{item.status === "active" ? "Disable" : "Enable"}</button></td>
            </tr>)}</tbody>
          </table>
          {plugins.length === 0 && <p className="muted">No plugins registered yet.</p>}
        </> : <p className="muted">Add a developer API key above to see and register plugins.</p>}
      </article>
    </section>
  </main>;
}
