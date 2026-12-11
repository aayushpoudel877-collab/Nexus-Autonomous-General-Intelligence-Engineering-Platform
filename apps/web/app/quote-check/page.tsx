"use client";

import { FormEvent, useState } from "react";
import { API } from "../../lib/console";

type Status = "verified" | "altered" | "not_found";
type Result = { quote: string; status: Status; source: string | null; passage: string | null; similarity: number };
type Report = { results: Result[]; counts: Record<Status, number> };
type Source = { name: string; text: string };

const MAX_SOURCES = 10;
const LABEL: Record<Status, string> = { verified: "Found word for word", altered: "Wording changed", not_found: "Not in your sources" };

const EXAMPLE_ANSWER =
  "According to the council minutes, the bridge closed because \"the steel supports had rusted beyond safe repair\". " +
  "The minutes also say that \"a replacement crossing will open in spring 2027\" and that the mayor called it " +
  "\"the most important project of the decade\".";
const EXAMPLE_SOURCE: Source = {
  name: "Council minutes, 4 March",
  text:
    "The council voted on Tuesday to close the old bridge. Engineers said the steel supports had corroded beyond " +
    "safe repair, and a replacement crossing will open in spring 2027. Residents asked for a temporary ferry.",
};

/** Word-level diff: marks quote words missing from the source and source words the quote left out. */
function diff(quote: string, passage: string) {
  const a = quote.split(/\s+/), b = passage.split(/\s+/);
  const key = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}']/gu, "");
  const lcs = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      lcs[i][j] = key(a[i]) === key(b[j]) ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  const out: { word: string; kind: "same" | "removed" | "added" }[] = [];
  let i = 0, j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && key(a[i]) === key(b[j])) { out.push({ word: b[j], kind: "same" }); i++; j++; }
    else if (i < a.length && (j >= b.length || lcs[i + 1][j] >= lcs[i][j + 1])) out.push({ word: a[i++], kind: "removed" });
    else out.push({ word: b[j++], kind: "added" });
  }
  return out;
}

export default function QuoteCheck() {
  const [answer, setAnswer] = useState("");
  const [sources, setSources] = useState<Source[]>([{ name: "Source 1", text: "" }]);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function updateSource(index: number, change: Partial<Source>) {
    setSources(list => list.map((s, i) => (i === index ? { ...s, ...change } : s)));
  }

  async function check(event: FormEvent) {
    event.preventDefault();
    setError("");
    const filled = sources.filter(s => s.text.trim()).map(s => ({ ...s, name: s.name.trim() || "Untitled source" }));
    if (!answer.trim()) return setError("Paste the AI answer you want to check.");
    if (!filled.length) return setError("Paste the text of at least one source.");
    setBusy(true);
    try {
      const response = await fetch(API + "/quote-check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answer, sources: filled }),
      });
      const body = await response.json().catch(() => ({}));
      if (response.status === 422) throw new Error("That is too much text. The answer can be up to 20,000 characters and each source up to 100,000.");
      if (!response.ok) throw new Error("The checker didn't respond. Check that the NEXUS API is running and try again.");
      setReport(body as Report);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The check failed. Try again.");
      setReport(null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="qc">
      <header className="qc-head">
        <a className="qc-home" href="/">NEXUS</a>
        <h1>Did the AI quote it right?</h1>
        <p>
          Paste an AI answer and the sources it quotes. Every quote is checked against your sources word by word.
          Nothing you paste is saved.
        </p>
      </header>

      <div className="qc-layout">
        <form className="qc-form" onSubmit={check}>
          <label className="qc-field">
            <span>AI answer</span>
            <textarea value={answer} onChange={e => setAnswer(e.target.value)} rows={8} maxLength={20000}
              placeholder={'Paste the answer here. Quotes inside "double quotes" with 4 or more words get checked.'} />
          </label>

          {sources.map((source, index) => (
            <fieldset className="qc-source" key={index}>
              <legend className="qc-visually-hidden">Source {index + 1}</legend>
              <div className="qc-source-top">
                <input aria-label={`Name of source ${index + 1}`} value={source.name} maxLength={120}
                  onChange={e => updateSource(index, { name: e.target.value })} />
                {sources.length > 1 && (
                  <button type="button" className="qc-link" onClick={() => setSources(list => list.filter((_, i) => i !== index))}>
                    Remove
                  </button>
                )}
              </div>
              <textarea aria-label={`Text of source ${index + 1}`} value={source.text} rows={6} maxLength={100000}
                onChange={e => updateSource(index, { text: e.target.value })}
                placeholder="Paste the full text of the article, report, ruling or book passage." />
            </fieldset>
          ))}

          <div className="qc-actions">
            {sources.length < MAX_SOURCES && (
              <button type="button" className="qc-secondary"
                onClick={() => setSources(list => [...list, { name: `Source ${list.length + 1}`, text: "" }])}>
                Add another source
              </button>
            )}
            <button type="button" className="qc-link"
              onClick={() => { setAnswer(EXAMPLE_ANSWER); setSources([EXAMPLE_SOURCE]); setReport(null); setError(""); }}>
              Load an example
            </button>
          </div>
          <button className="qc-primary" type="submit" disabled={busy}>{busy ? "Checking…" : "Check quotes"}</button>
          {error && <p className="qc-error" role="alert">{error}</p>}
        </form>

        <section className="qc-results" aria-live="polite" aria-label="Results">
          {!report && (
            <div className="qc-empty">
              <p>Results show up here.</p>
              <p>A green quote is in your source exactly. An orange one is close, and you'll see which words the AI changed. A red one is not in any source you gave.</p>
            </div>
          )}
          {report && report.results.length === 0 && (
            <div className="qc-empty"><p>No quotes to check. Only text in double quotes with at least 4 words is checked.</p></div>
          )}
          {report && report.results.length > 0 && (
            <>
              <p className="qc-tally">
                <span className="qc-verified">{report.counts.verified} found</span>
                <span className="qc-altered">{report.counts.altered} changed</span>
                <span className="qc-not_found">{report.counts.not_found} not found</span>
              </p>
              <ol className="qc-list">
                {report.results.map((r, index) => (
                  <li key={index} className={`qc-item qc-${r.status}`}>
                    <p className="qc-status">{LABEL[r.status]}{r.source && <> in <cite>{r.source}</cite></>}</p>
                    {r.status === "altered" && r.passage ? (
                      <blockquote>
                        {diff(r.quote, r.passage).map((part, k) =>
                          part.kind === "same" ? <span key={k}>{part.word} </span>
                            : part.kind === "removed" ? <del key={k} title="AI wrote this">{part.word} </del>
                            : <ins key={k} title="The source says this">{part.word} </ins>)}
                      </blockquote>
                    ) : (
                      <blockquote>{r.quote}</blockquote>
                    )}
                    {r.status === "altered" && <p className="qc-note">Struck-through words are what the AI wrote; highlighted words are what the source says.</p>}
                  </li>
                ))}
              </ol>
            </>
          )}
          <p className="qc-fine">
            Found means the words are in your source, not that the claim is true. Paraphrases without quote marks are not checked.
          </p>
        </section>
      </div>
    </main>
  );
}
