"use client";

import { useEffect, useState } from "react";

export const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000/api/v1";
const KEY_STORAGE = "nexus.developerApiKey";

function errorText(body: { detail?: unknown }, status: number): string {
  const detail = body.detail;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    return detail.map((item: { loc?: unknown[]; msg?: string }) =>
      [item.loc?.slice(1).join("."), item.msg].filter(Boolean).join(": ")).join("; ");
  }
  return "Request failed (" + status + ")";
}

/** Call the API. Sends the signed-in session cookie, plus the developer key when given. */
export async function api<T>(path: string, init: RequestInit = {}, apiKey = ""): Promise<T> {
  const response = await fetch(API + path, {
    ...init,
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...(apiKey ? { "X-Nexus-API-Key": apiKey } : {}),
      ...init.headers,
    },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(errorText(body, response.status));
  return body as T;
}

export function message(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong.";
}

export function splitList(value: string): string[] {
  return value.split(",").map(item => item.trim()).filter(Boolean);
}

export function when(value: string | null | undefined): string {
  return value ? new Date(value).toLocaleString() : "—";
}

/** Developer API key kept only for this browser tab (sessionStorage), never sent anywhere but the API. */
export function useApiKey(): [string, (value: string) => void] {
  const [key, setKey] = useState("");
  useEffect(() => { setKey(sessionStorage.getItem(KEY_STORAGE) ?? ""); }, []);
  function update(value: string) {
    setKey(value);
    if (value) sessionStorage.setItem(KEY_STORAGE, value);
    else sessionStorage.removeItem(KEY_STORAGE);
  }
  return [key, update];
}

export function ApiKeyField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [draft, setDraft] = useState("");
  return <article className="console-card">
    <p className="eyebrow">DEVELOPER API KEY</p>
    {value
      ? <p>Using key <code>{value.slice(0, 16)}…</code> for this tab. <button type="button" onClick={() => onChange("")}>Forget key</button></p>
      : <form onSubmit={event => { event.preventDefault(); onChange(draft.trim()); setDraft(""); }} className="console-form">
          <label>Paste a developer API key (create one on the <a href="/developer">Developer</a> page)
            <input type="password" autoComplete="off" value={draft} onChange={event => setDraft(event.target.value)} placeholder="nxk_…" required />
          </label>
          <button type="submit">Use key</button>
        </form>}
    <small className="muted">Plugin, integration and execution APIs authenticate with a scoped key. It is kept only in this browser tab.</small>
  </article>;
}

export function Status({ value }: { value: string }) {
  return <span className={"console-status console-status-" + value}>{value}</span>;
}
