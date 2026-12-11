"""Public quote checker: no sign-in, nothing stored."""
import time
from collections import defaultdict, deque
from dataclasses import asdict

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, ConfigDict, Field

from services.rag.ingestion import DocumentExtractionError, MAX_UPLOAD_BYTES, extract_document
from services.rag.quote_check import check_numbers, check_quotes

router = APIRouter(tags=["quote-check"])

MAX_SOURCE_CHARS = 100_000
RATE_LIMIT = 30
RATE_WINDOW_SECONDS = 60
# shortcut: per-process memory, so each API worker counts separately; move to Redis if the API runs several workers.
_hits: dict[str, deque[float]] = defaultdict(deque)


def rate_limit(request: Request) -> None:
    now = time.monotonic()
    key = request.client.host if request.client else "unknown"
    hits = _hits[key]
    while hits and now - hits[0] > RATE_WINDOW_SECONDS:
        hits.popleft()
    if len(hits) >= RATE_LIMIT:
        raise HTTPException(status_code=429, detail="Too many checks in a minute. Wait a moment and try again.")
    hits.append(now)
    if len(_hits) > 10_000:  # forget idle visitors so the table cannot grow without bound
        for ip in [ip for ip, q in _hits.items() if not q or now - q[-1] > RATE_WINDOW_SECONDS]:
            del _hits[ip]


class QuoteSource(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=120)
    text: str = Field(min_length=1, max_length=MAX_SOURCE_CHARS)


class QuoteCheckRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    answer: str = Field(min_length=1, max_length=20_000)
    sources: list[QuoteSource] = Field(min_length=1, max_length=10)


class QuoteResultRead(BaseModel):
    quote: str
    status: str
    source: str | None
    passage: str | None
    similarity: float
    context_before: str
    context_after: str


class NumberResultRead(BaseModel):
    value: str
    sentence: str
    found: bool


class QuoteCheckResponse(BaseModel):
    results: list[QuoteResultRead]
    counts: dict[str, int]
    numbers: list[NumberResultRead]


class ExtractedSource(BaseModel):
    name: str
    text: str
    truncated: bool


@router.post("/quote-check", response_model=QuoteCheckResponse, dependencies=[Depends(rate_limit)])
def quote_check(payload: QuoteCheckRequest) -> QuoteCheckResponse:
    # Sync def: FastAPI runs it in a thread pool, so matching large sources never blocks the event loop.
    sources = [(s.name, s.text) for s in payload.sources]
    results = check_quotes(payload.answer, sources)
    counts = {status: sum(r.status == status for r in results) for status in ("verified", "altered", "not_found")}
    return QuoteCheckResponse(
        results=[QuoteResultRead(**asdict(r)) for r in results],
        counts=counts,
        numbers=[NumberResultRead(**asdict(n)) for n in check_numbers(payload.answer, sources)],
    )


@router.post("/quote-check/extract", response_model=ExtractedSource, dependencies=[Depends(rate_limit)])
async def extract_source(file: UploadFile = File(...)) -> ExtractedSource:
    """Read the text out of one uploaded file. The file is never stored."""
    data = await file.read(MAX_UPLOAD_BYTES + 1)
    await file.close()
    try:
        extracted = await run_in_threadpool(
            extract_document, data, filename=file.filename or "", content_type=file.content_type, max_bytes=MAX_UPLOAD_BYTES
        )
    except DocumentExtractionError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    text = extracted.text
    return ExtractedSource(
        name=extracted.filename[:120], text=text[:MAX_SOURCE_CHARS], truncated=len(text) > MAX_SOURCE_CHARS
    )
