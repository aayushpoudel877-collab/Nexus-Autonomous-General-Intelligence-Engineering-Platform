"""Public quote checker: no sign-in, nothing stored."""
from dataclasses import asdict

from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict, Field

from services.rag.quote_check import check_quotes

router = APIRouter(tags=["quote-check"])


class QuoteSource(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=120)
    text: str = Field(min_length=1, max_length=100_000)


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


class QuoteCheckResponse(BaseModel):
    results: list[QuoteResultRead]
    counts: dict[str, int]


@router.post("/quote-check", response_model=QuoteCheckResponse)
def quote_check(payload: QuoteCheckRequest) -> QuoteCheckResponse:
    # Sync def: FastAPI runs it in a thread pool, so matching large sources never blocks the event loop.
    results = check_quotes(payload.answer, [(s.name, s.text) for s in payload.sources])
    counts = {status: sum(r.status == status for r in results) for status in ("verified", "altered", "not_found")}
    return QuoteCheckResponse(results=[QuoteResultRead(**asdict(r)) for r in results], counts=counts)
