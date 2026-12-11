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
MAX_NUMBERS = 100
ALTERED_THRESHOLD = 0.8
CONTEXT_CHARS = 160

# Straight or curly double quotes; single quotes are skipped because apostrophes clash.
_QUOTE = re.compile(r'["“„]([^"“”„]+)["”]')
# Words keep inner apostrophes; dashes and other punctuation split words, so dash style never matters.
_WORD = re.compile(r"\w+(?:['’]\w+)*")
# 2,000 / 3.5 / 45% / 2027; \d also matches non-Latin digits such as Devanagari.
_NUMBER = re.compile(r"(?<![\w.])\d[\d,]*(?:\.\d+)?%?")
_SENTENCE_END = re.compile(r"[.!?।](?:\s|$)|\n")


@dataclass(frozen=True, slots=True)
class QuoteResult:
    quote: str
    status: str  # verified | altered | not_found
    source: str | None
    passage: str | None
    similarity: float
    context_before: str = ""
    context_after: str = ""


@dataclass(frozen=True, slots=True)
class NumberResult:
    value: str
    sentence: str
    found: bool


def _words(text: str) -> tuple[list[str], list[tuple[int, int]]]:
    """Normalized words plus each word's span in the original text."""
    words, spans = [], []
    for match in _WORD.finditer(text):
        words.append(unicodedata.normalize("NFKC", match.group()).casefold().replace("’", "'"))
        spans.append(match.span())
    return words, spans


def _context(text: str, start: int, end: int) -> tuple[str, str]:
    before = " ".join(text[max(0, start - CONTEXT_CHARS) : start].split())
    after = " ".join(text[end : end + CONTEXT_CHARS].split())
    return before, after


def _number_key(raw: str) -> str:
    digits = "".join(str(unicodedata.digit(c)) if c.isdigit() else c for c in raw.rstrip("%").replace(",", ""))
    return digits.rstrip("0").rstrip(".") if "." in digits else digits


def check_numbers(answer: str, sources: list[tuple[str, str]]) -> list[NumberResult]:
    """Every distinct number in the answer, and whether any source contains it."""
    known = {_number_key(m.group()) for _, text in sources for m in _NUMBER.finditer(text)}
    results: list[NumberResult] = []
    seen: set[str] = set()
    for match in _NUMBER.finditer(answer):
        key = _number_key(match.group())
        if key in seen:
            continue
        seen.add(key)
        ends = [m.end() for m in _SENTENCE_END.finditer(answer, 0, match.start())]
        start = ends[-1] if ends else 0
        stop = _SENTENCE_END.search(answer, match.end())
        sentence = " ".join(answer[start : stop.end() if stop else len(answer)].split())[:240]
        results.append(NumberResult(match.group().rstrip(","), sentence, key in known))
        if len(results) == MAX_NUMBERS:
            break
    return results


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
                a, b = spans[start][0], spans[start + len(quote_words) - 1][1]
                found = QuoteResult(quote, "verified", name, text[a:b], 1.0, *_context(text, a, b))
                break
        if found is None:
            best: tuple[float, str, str, int, int] | None = None
            for name, text, words, spans, matcher in prepared:
                ratio, start, end = _best_close(quote_words, matcher, words)
                if end > start and (best is None or ratio > best[0]):
                    best = (ratio, name, text, spans[start][0], spans[end - 1][1])
            if best and best[0] >= ALTERED_THRESHOLD:
                ratio, name, text, a, b = best
                found = QuoteResult(quote, "altered", name, text[a:b], round(ratio, 3), *_context(text, a, b))
            else:
                found = QuoteResult(quote, "not_found", None, None, round(best[0], 3) if best else 0.0)
        results.append(found)
    return results
