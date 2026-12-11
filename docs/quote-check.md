# Quote Checker

AI chatbots often make up quotes or change the wording of real ones. The Quote Checker (`/quote-check` in the web app) lets anyone, without an account, paste an AI answer and the text of its sources and see, for each quote:

- **Found word for word**: the same words are in a source. Case, spacing, curly or straight quote marks and dash style are ignored.
- **Wording changed**: a source has a passage that is at least 80% the same. The page shows which words the AI changed.
- **Not in your sources**: nothing close was found.

Only text inside double quotes with at least 4 words is checked. Single-quoted text and paraphrases are not.

It checks wording, not truth: a quote can be found word for word in a source that is itself wrong.

Nothing is stored. Limits: answer up to 20,000 characters, up to 10 sources of up to 100,000 characters each, and the first 50 quotes.

API: `POST /api/v1/quote-check` with `{"answer": "...", "sources": [{"name": "...", "text": "..."}]}`. No sign-in. The code is in `services/rag/quote_check.py`.
