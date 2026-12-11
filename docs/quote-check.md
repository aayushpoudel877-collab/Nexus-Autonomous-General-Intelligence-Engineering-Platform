# Quote Checker

AI chatbots often make up quotes, change the wording of real ones, or get numbers wrong. The Quote Checker (`/quote-check` in the web app) lets anyone, without an account, paste an AI answer and its sources and see what holds up. Nothing is stored.

## What it checks

**Quotes.** Every passage in double quotes with at least 4 words is marked:

- **Found word for word**: the same words are in a source. Case, spacing, curly or straight quote marks and dash style are ignored.
- **Wording changed**: a source has a passage that is at least 80% the same. The page strikes through the AI's words and highlights the source's.
- **Not in your sources**: nothing close was found.

Found and changed quotes show the source text around them, so you can see whether a quote was taken out of context.

**Numbers.** Every number in the answer (dates, amounts, percentages) is listed as in a source or not, with its sentence. `2,000` matches `2000`, `3.50` matches `3.5`, and Devanagari digits match Latin ones.

## Sources

Paste text, or load a PDF, Word (.docx), text, Markdown or HTML file of up to 10 MB. The file is read and thrown away. Up to 10 sources; text past 100,000 characters per source is cut, and the page says so.

## Sharing the result

**Copy report** and **Download report** give a plain-text summary of every quote and every number that is not in a source, ready for an email, essay feedback or a case file.

## Limits

- It checks wording, not truth: a quote can be found word for word in a source that is itself wrong.
- Single-quoted text and paraphrases are not checked.
- Answer up to 20,000 characters; the first 50 quotes and 100 numbers.
- 30 checks or file reads per minute per IP address. The count is kept in the API process, so each API worker counts separately.
- It does not fetch web pages by address: a public server that fetches any URL can be used to reach internal systems.

## API

No sign-in.

- `POST /api/v1/quote-check` with `{"answer": "...", "sources": [{"name": "...", "text": "..."}]}` returns `results`, `counts` and `numbers`.
- `POST /api/v1/quote-check/extract` with a multipart `file` returns `{name, text, truncated}`.

Code: `services/rag/quote_check.py`, `services/api/app/routes/quote_check.py`, `apps/web/app/quote-check/page.tsx`.
