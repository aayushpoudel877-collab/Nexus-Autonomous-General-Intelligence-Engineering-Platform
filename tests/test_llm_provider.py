import json

import httpx
import pytest

from services.api.app.services.llm import OpenAICompatibleProvider
from services.api.app.services.tutor import TutorContext
from services.rag.generation import (
    GenerationEvidence,
    GenerationRequest,
    TransientGenerationError,
    generate_grounded_answer,
)


def _provider(handler) -> OpenAICompatibleProvider:
    return OpenAICompatibleProvider(
        "http://ai.test/v1", "test-model", api_key="k", transport=httpx.MockTransport(handler)
    )


def _reply(content: str) -> httpx.Response:
    return httpx.Response(200, json={
        "model": "test-model",
        "choices": [{"message": {"role": "assistant", "content": content}}],
        "usage": {"prompt_tokens": 50, "completion_tokens": 20},
    })


@pytest.mark.asyncio
async def test_grounded_answer_uses_json_mode_and_returns_citations():
    seen = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["url"] = str(request.url)
        seen["auth"] = request.headers.get("authorization")
        seen["body"] = json.loads(request.content)
        return _reply(json.dumps({"answer": "Paris.", "citations": ["e1"], "abstained": False}))

    answer = await generate_grounded_answer(
        _provider(handler),
        GenerationRequest("Capital of France?", (GenerationEvidence("e1", "Paris is the capital."),)),
    )
    assert answer.answer == "Paris." and answer.citations == ("e1",) and not answer.abstained
    assert seen["url"] == "http://ai.test/v1/chat/completions"
    assert seen["auth"] == "Bearer k"
    assert seen["body"]["response_format"] == {"type": "json_object"}


@pytest.mark.asyncio
async def test_busy_provider_is_retried_then_reported_as_transient():
    calls = []

    def busy(request: httpx.Request) -> httpx.Response:
        calls.append(1)
        return httpx.Response(503, headers={"Retry-After": "0"})

    with pytest.raises(TransientGenerationError):
        await _provider(busy).generate(system_prompt="s", user_prompt="u", max_output_tokens=10)
    assert len(calls) == OpenAICompatibleProvider.MAX_ATTEMPTS


@pytest.mark.asyncio
async def test_busy_then_ok_succeeds():
    replies = iter([httpx.Response(429, headers={"Retry-After": "0"}), _reply("hi")])
    result = await _provider(lambda request: next(replies)).generate(
        system_prompt="s", user_prompt="u", max_output_tokens=10
    )
    assert result.output == "hi"


@pytest.mark.asyncio
async def test_tutor_uses_model_reply_and_falls_back_when_unreachable():
    ok = await _provider(lambda request: _reply("A derivative measures change.")).respond(
        "What is a derivative?", TutorContext(course_title="Calculus")
    )
    assert ok.content == "A derivative measures change." and ok.provider == "openai_compatible"

    def down(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("refused", request=request)

    fallback = await _provider(down).respond("What is a derivative?", TutorContext())
    assert fallback.provider == "local"


@pytest.mark.asyncio
async def test_tutor_sends_conversation_history_before_new_question():
    seen = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["messages"] = json.loads(request.content)["messages"]
        return _reply("For example, a speedometer.")

    history = (("user", "What is a derivative?"), ("assistant", "A rate of change."))
    await _provider(handler).respond("Give an example of it.", TutorContext(history=history))
    roles = [m["role"] for m in seen["messages"]]
    assert roles == ["system", "user", "assistant", "user"]
    assert seen["messages"][1]["content"] == "What is a derivative?"
    assert seen["messages"][-1]["content"].endswith("Give an example of it.")
