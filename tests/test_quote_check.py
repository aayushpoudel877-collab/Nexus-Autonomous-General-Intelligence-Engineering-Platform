import time

import pytest
from fastapi.testclient import TestClient

from services.api.app.main import app
from services.rag.quote_check import check_quotes, extract_quotes

SOURCE = (
    "The council voted on Tuesday to close the old bridge.\n"
    "Engineers said the steel supports had corroded beyond safe repair, "
    "and a replacement crossing will open in spring 2027."
)


def statuses(answer, sources=(("Council minutes", SOURCE),)):
    return [r.status for r in check_quotes(answer, list(sources))]


def test_extracts_straight_and_curly_quotes_of_four_or_more_words():
    answer = 'He said "too short" and "this one is long enough" and “so is this curly one”.'
    assert extract_quotes(answer) == ["this one is long enough", "so is this curly one"]


def test_exact_quote_is_verified_ignoring_case_spacing_and_dashes():
    [result] = check_quotes('They wrote "THE STEEL   supports had corroded beyond safe repair".', [("Council minutes", SOURCE)])
    assert result.status == "verified"
    assert result.source == "Council minutes"
    assert result.passage == "the steel supports had corroded beyond safe repair"
    assert statuses('"a replacement crossing — will open"') == ["verified"]


def test_quote_across_a_line_break_is_verified():
    assert statuses('"close the old bridge. Engineers said"') == ["verified"]


def test_changed_word_is_altered_and_shows_real_passage():
    [result] = check_quotes('"the steel supports had rusted beyond safe repair"', [("Council minutes", SOURCE)])
    assert result.status == "altered"
    assert result.passage == "the steel supports had corroded beyond safe repair"
    assert 0.8 <= result.similarity < 1


def test_invented_quote_is_not_found():
    assert statuses('"the mayor promised free bus rides for everyone"') == ["not_found"]


def test_long_quote_with_small_overlap_is_not_found():
    assert statuses('"the council voted to build a new stadium, a library and three schools next year"') == ["not_found"]


def test_picks_the_source_that_contains_the_quote():
    [result] = check_quotes('"will open in spring 2027"', [("Other", "Nothing related here at all."), ("Minutes", SOURCE)])
    assert (result.status, result.source) == ("verified", "Minutes")


def test_large_inputs_finish_quickly():
    filler = " ".join(f"word{i % 997}" for i in range(16_000))
    sources = [(f"S{i}", filler) for i in range(9)] + [("Minutes", SOURCE)]
    answer = " ".join(f'"the steel supports had rusted beyond repair number {i}"' for i in range(50))
    start = time.perf_counter()
    check_quotes(answer, sources)
    assert time.perf_counter() - start < 2


client = TestClient(app)


@pytest.fixture(autouse=True)
def fresh_rate_limit(monkeypatch):
    from services.api.app.routes import quote_check as route

    monkeypatch.setattr(route, "_hits", route.defaultdict(route.deque))


def test_route_is_public_and_counts_outcomes():
    answer = '"the steel supports had corroded beyond safe repair" "the steel supports had rusted beyond safe repair" "the mayor promised free bus rides"'
    response = client.post("/api/v1/quote-check", json={"answer": answer, "sources": [{"name": "Minutes", "text": SOURCE}]})
    assert response.status_code == 200
    assert response.json()["counts"] == {"verified": 1, "altered": 1, "not_found": 1}


def test_route_rejects_missing_or_oversized_input():
    assert client.post("/api/v1/quote-check", json={"answer": '"a b c d"', "sources": []}).status_code == 422
    big = {"answer": "x" * 20_001, "sources": [{"name": "A", "text": "a"}]}
    assert client.post("/api/v1/quote-check", json=big).status_code == 422
    many = {"answer": "x", "sources": [{"name": "A", "text": "a"}] * 11}
    assert client.post("/api/v1/quote-check", json=many).status_code == 422


def test_found_quote_shows_surrounding_context():
    [result] = check_quotes('"a replacement crossing will open"', [("Minutes", SOURCE)])
    assert result.context_before.endswith("beyond safe repair, and")
    assert result.context_after.startswith("in spring 2027.")


def test_numbers_flag_figures_missing_from_sources():
    from services.rag.quote_check import check_numbers

    answer = "Costs rose by 45% to 2,000 dollars. The bridge opens in 2027. It is 3.50 km long."
    source = "Costs rose by 40% to 2000 dollars. The crossing opens in spring 2027 and is 3.5 km long."
    numbers = {n.value: (n.found, n.sentence) for n in check_numbers(answer, [("S", source)])}
    assert numbers["45%"] == (False, "Costs rose by 45% to 2,000 dollars.")
    assert numbers["2,000"][0] and numbers["2027"][0] and numbers["3.50"][0]


def test_numbers_match_devanagari_digits():
    from services.rag.quote_check import check_numbers

    [number] = check_numbers("Population is २०२७ now.", [("S", "Population 2027")])
    assert number.found


def test_route_returns_numbers():
    body = {"answer": "It opens in 2028.", "sources": [{"name": "Minutes", "text": SOURCE}]}
    numbers = client.post("/api/v1/quote-check", json=body).json()["numbers"]
    assert numbers == [{"value": "2028", "sentence": "It opens in 2028.", "found": False}]


def test_extract_reads_text_file_and_cuts_long_text():
    short = client.post("/api/v1/quote-check/extract", files={"file": ("minutes.txt", SOURCE.encode(), "text/plain")})
    assert short.status_code == 200
    assert short.json() == {"name": "minutes.txt", "text": SOURCE, "truncated": False}
    long = client.post("/api/v1/quote-check/extract", files={"file": ("big.txt", b"a " * 60_000, "text/plain")})
    assert long.json()["truncated"] and len(long.json()["text"]) == 100_000


def test_extract_rejects_unsupported_file():
    response = client.post("/api/v1/quote-check/extract", files={"file": ("x.exe", b"MZ", "application/octet-stream")})
    assert response.status_code == 422


def test_rate_limit_blocks_after_30_requests():
    body = {"answer": "x", "sources": [{"name": "A", "text": "a"}]}
    codes = [client.post("/api/v1/quote-check", json=body).status_code for _ in range(31)]
    assert codes[:30] == [200] * 30 and codes[30] == 429


def _pdf_with_text(text: str) -> bytes:
    """A minimal one-page PDF whose page shows `text` in Helvetica."""
    stream = f"BT /F1 12 Tf 72 720 Td ({text}) Tj ET".encode()
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
        b"<< /Length %d >>\nstream\n" % len(stream) + stream + b"\nendstream",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    out, offsets = bytearray(b"%PDF-1.4\n"), []
    for number, body in enumerate(objects, start=1):
        offsets.append(len(out))
        out += b"%d 0 obj\n" % number + body + b"\nendobj\n"
    xref = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objects) + 1)
    out += b"".join(b"%010d 00000 n \n" % offset for offset in offsets)
    out += b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objects) + 1, xref)
    return bytes(out)


def _check_uploaded(filename: str, data: bytes, mime: str, quote: str) -> str:
    extracted = client.post("/api/v1/quote-check/extract", files={"file": (filename, data, mime)})
    assert extracted.status_code == 200, extracted.text
    source = extracted.json()
    body = {"answer": f'The ruling said "{quote}".', "sources": [{"name": source["name"], "text": source["text"]}]}
    return client.post("/api/v1/quote-check", json=body).json()["results"][0]["status"]


def test_quote_from_uploaded_pdf_is_verified():
    pdf = _pdf_with_text("The appeal is dismissed because the notice was filed late.")
    assert _check_uploaded("ruling.pdf", pdf, "application/pdf", "the notice was filed late") == "verified"


def test_quote_from_uploaded_word_file_is_verified():
    import io

    docx = pytest.importorskip("docx")
    document = docx.Document()
    document.add_paragraph("The appeal is dismissed because the notice was filed late.")
    buffer = io.BytesIO()
    document.save(buffer)
    mime = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    assert _check_uploaded("ruling.docx", buffer.getvalue(), mime, "the notice was filed too late") == "altered"
