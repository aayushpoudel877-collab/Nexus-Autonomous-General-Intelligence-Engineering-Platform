"""Check quotes in an AI answer against source texts the user supplies.

Each quote is "verified" (same words, ignoring case, spacing, quote-mark and dash
style), "altered" (a close passage exists), or "not_found". It checks wording only,
never whether the quoted claim is true. Nothing is stored.
"""
from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass
from difflib import SequenceMatcher

MIN_QUOTE_WORDS = 4
MAX_QUOTES = 50
ALTERED_THRESHOLD = 0.8

# Straight or curly double quotes; single quotes are skipped because apostrophes clash.
_QUOTE = re.compile(r'["“„]([^"“”„]+)["”]')
# Words keep inner apostrophes; dashes and other punctuation split words, so dash style never matters.
_WORD = re.compile(r"\w+(?:['’]\w+)*")


@dataclass(frozen=True, slots=True)
class QuoteResult:
    quote: str
    status: str  # verified | altered | not_found
    source: str | None
    passage: str | None
    similarity: float


def _words(text: str) -> tuple[list[str], list[tuple[int, int]]]:
    """Normalized words plus each word's span in the original text."""
    words, spans = [], []
    for match in _WORD.finditer(text):
        words.append(unicodedata.normalize("NFKC", match.group()).casefold().replace("’", "'"))
        spans.append(match.span())
    return words, spans


def extract_quotes(answer: str) -> list[str]:
    quotes = [" ".join(m.group(1).split()) for m in _QUOTE.finditer(answer)]
    return [q for q in quotes if len(_WORD.findall(q)) >= MIN_QUOTE_WORDS][:MAX_QUOTES]


def _find_exact(quote: list[str], words: list[str]) -> int:
    n = len(quote)
    first = quote[0]
    for start, word in enumerate(words):
        if word == first and words[start : start + n] == quote:
            return start
    return -1


def _best_close(quote: list[str], matcher: SequenceMatcher, words: list[str]) -> tuple[float, int, int]:
    """Best (ratio, start, end) for source windows aligned on shared word runs."""
    matcher.set_seq1(quote)
    n = len(quote)
    best = (0.0, 0, 0)
    for i, j, size in matcher.get_matching_blocks():
        if size < 2:
            continue
        for length in (n - 1, n, n + 1):
            for start in {max(0, j - i), max(0, j - i - 1), max(0, j - i + 1)}:
                window = words[start : start + length]
                ratio = SequenceMatcher(None, quote, window, autojunk=False).ratio()
                if ratio > best[0]:
                    best = (ratio, start, start + len(window))
    return best


def check_quotes(answer: str, sources: list[tuple[str, str]]) -> list[QuoteResult]:
    """Check every quote in `answer` against `sources` given as (name, text) pairs."""
    prepared = []
    for name, text in sources:
        words, spans = _words(text)
        matcher = SequenceMatcher(None, autojunk=True)
        matcher.set_seq2(words)
        prepared.append((name, text, words, spans, matcher))

    results = []
    for quote in extract_quotes(answer):
        quote_words, _ = _words(quote)
        found = None
        for name, text, words, spans, _matcher in prepared:
            start = _find_exact(quote_words, words)
            if start >= 0:
                end = start + len(quote_words)
                found = QuoteResult(quote, "verified", name, text[spans[start][0] : spans[end - 1][1]], 1.0)
                break
        if found is None:
            best: tuple[float, str, str] | None = None
            for name, text, words, spans, matcher in prepared:
                ratio, start, end = _best_close(quote_words, matcher, words)
                if end > start and (best is None or ratio > best[0]):
                    best = (ratio, name, text[spans[start][0] : spans[end - 1][1]])
            if best and best[0] >= ALTERED_THRESHOLD:
                found = QuoteResult(quote, "altered", best[1], best[2], round(best[0], 3))
            else:
                found = QuoteResult(quote, "not_found", None, None, round(best[0], 3) if best else 0.0)
        results.append(found)
    return results
