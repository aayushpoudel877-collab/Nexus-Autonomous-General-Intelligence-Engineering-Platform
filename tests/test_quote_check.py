import time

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
