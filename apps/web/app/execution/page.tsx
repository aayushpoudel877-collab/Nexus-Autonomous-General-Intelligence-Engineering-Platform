"use client";

import { useEffect, useState } from "react";
import { ApiKeyField, Status, api, message, splitList, useApiKey, when } from "../../lib/console";

type Installation = { id: string; approved_scopes: string[]; status: string };
type Execution = {
  id: string; installation_id: string; entrypoint: string; capabilities: string[]; status: string;
  timeout_seconds: number; network_policy: string; attempt_count: number; error_code: string | null;
  failure_reason: string | null; result_json: Record<string, unknown>; input_json: Record<string, unknown>;
  created_at: string; started_at: string | null; finished_at: string | null;
};

const FINISHED = ["succeeded", "failed", "cancelled", "timed_out"];
const EMPTY_FORM = { installation_id: "", entrypoint: "", input_json: "{}", capabilities: "", timeout_seconds: 300 };

export default function ExecutionPage() {
  const [apiKey, setApiKey] = useApiKey();
  const [installations, setInstallations] = useState<Installation[]>([]);
  const [requests, setRequests] = useState<Execution[]>([]);
  const [selected, setSelected] = useState<Execution | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function run(action: () => Promise<void>, done = "") {
    setError(""); setNotice("");
    try { await action(); if (done) setNotice(done); } catch (e) { setError(message(e)); }
  }

  async function load() {
    if (!apiKey) return;
    await run(async () => {
      const [rows, ins] = await Promise.all([
        api<Execution[]>("/execution/requests", {}, apiKey),
        api<Installation[]>("/governance/plugin-installations", {}, apiKey),
      ]);
      setRequests(rows);
      setSelected(current => current && (rows.find(row => row.id === current.id) ?? current));
      setInstallations(ins.filter(item => item.status === "approved"));
    });
  }

  useEffect(() => { void load(); }, [apiKey]);

  function choose(id: string) {
    const installation = installations.find(item => item.id === id);
    setForm({ ...form, installation_id: id, capabilities: installation ? installation.approved_scopes.join(", ") : form.capabilities });
  }

  return <main className="shell">
    <section className="hero">
      <p className="eyebrow">NEXUS-Ω / EXECUTION</p>
      <h1>Controlled Execution</h1>
      <p className="lead">Queue plugin runs against approved installations and follow them through the sandbox worker.</p>
      <p><a href="/governance">Governance</a> · <a href="/developer">Developer</a> · <a href="/audit">Audit</a></p>
    </section>

    {error && <p role="alert" className="console-error">{error}</p>}
    {notice && <p role="status" className="console-notice">{notice}</p>}

    <section className="console-grid">
      <ApiKeyField value={apiKey} onChange={setApiKey} />
      {!apiKey ? <p className="muted">Add a key with the plugin:execute scope to queue and follow executions.</p> : <>

      <article className="console-card">
        <p className="eyebrow">NEW REQUEST · plugin:execute</p>
        <h2>Queue an execution</h2>
        {installations.length === 0
          ? <p className="muted">No approved installations yet. Approve one on the <a href="/governance">Governance</a> page first.</p>
          : <form className="console-form" onSubmit={event => { event.preventDefault(); void run(async () => {
              await api("/execution/requests", { method: "POST", body: JSON.stringify({
                installation_id: form.installation_id,
                idempotency_key: "console-" + crypto.randomUUID(),
                entrypoint: form.entrypoint,
                input_json: JSON.parse(form.input_json || "{}"),
                capabilities: splitList(form.capabilities),
                timeout_seconds: Number(form.timeout_seconds),
                network_policy: "none",
              }) }, apiKey);
              setForm(EMPTY_FORM); await load();
            }, "Execution queued."); }}>
              <label>Installation<select required value={form.installation_id} onChange={e => choose(e.target.value)}>
                <option value="">Choose…</option>{installations.map(item => <option key={item.id} value={item.id}>{item.id.slice(0, 8)} · {item.approved_scopes.join(", ")}</option>)}
              </select></label>
              <label>Entrypoint<input required maxLength={240} value={form.entrypoint} onChange={e => setForm({ ...form, entrypoint: e.target.value })} placeholder="main:run" /></label>
              <label>Input (JSON)<textarea rows={3} value={form.input_json} onChange={e => setForm({ ...form, input_json: e.target.value })} /></label>
              <label>Capabilities (comma separated, within the approved set)<input required value={form.capabilities} onChange={e => setForm({ ...form, capabilities: e.target.value })} /></label>
              <label>Timeout (seconds)<input type="number" min={1} value={form.timeout_seconds} onChange={e => setForm({ ...form, timeout_seconds: Number(e.target.value) })} /></label>
              <small className="muted">Runs with no network access. Network allowlists and secret grants can be set through the API.</small>
              <button type="submit">Queue execution</button>
            </form>}
      </article>

      <article className="console-card">
        <p className="eyebrow">REQUESTS</p>
        <h2>Execution requests <button type="button" onClick={() => void load()}>Refresh</button></h2>
        <table className="console-table">
          <thead><tr><th>Entrypoint</th><th>Status</th><th>Attempts</th><th>Queued</th><th></th></tr></thead>
          <tbody>{requests.map(item => <tr key={item.id}>
            <td><code>{item.entrypoint}</code><br /><small>{item.id.slice(0, 8)}</small></td><td><Status value={item.status} /></td><td>{item.attempt_count}</td><td>{when(item.created_at)}</td>
            <td><button type="button" onClick={() => void run(async () => setSelected(await api<Execution>("/execution/requests/" + item.id, {}, apiKey)))}>Details</button>
              {!FINISHED.includes(item.status) && <button type="button" onClick={() => void run(async () => {
                await api("/execution/requests/" + item.id + "/cancel", { method: "POST", body: JSON.stringify({ reason: "Cancelled in console" }) }, apiKey); await load();
              }, "Cancellation requested.")}>Cancel</button>}</td>
          </tr>)}</tbody>
        </table>
        {requests.length === 0 && <p className="muted">No executions yet.</p>}
      </article>

      {selected && <article className="console-card">
        <p className="eyebrow">DETAILS</p>
        <h2><code>{selected.entrypoint}</code> <Status value={selected.status} /></h2>
        <p className="muted">Started {when(selected.started_at)} · Finished {when(selected.finished_at)} · Network {selected.network_policy} · Timeout {selected.timeout_seconds}s</p>
        {selected.failure_reason && <p className="console-error">{selected.error_code}: {selected.failure_reason}</p>}
        <p><strong>Input</strong></p><pre className="console-pre">{JSON.stringify(selected.input_json, null, 2)}</pre>
        <p><strong>Result</strong></p><pre className="console-pre">{JSON.stringify(selected.result_json, null, 2)}</pre>
        <button type="button" onClick={() => setSelected(null)}>Close</button>
      </article>}
      </>}
    </section>
  </main>;
}
