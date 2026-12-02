from __future__ import annotations

import json
from unittest.mock import MagicMock, patch

from fastapi.testclient import TestClient
from pydantic import BaseModel

from app.ai.apinex_client import call_apinex_structured_with_fallback
from app.core.config import APINEX_MODELS
from main import app


class _DummySchema(BaseModel):
    lab_name: str
    count: int


def test_apinex_automatic_fallback_on_model_failure(monkeypatch) -> None:
    monkeypatch.setenv("APINEX_API_KEY", "sk-test-apinex-key")

    fail_resp = MagicMock()
    fail_resp.status_code = 503

    ok_resp = MagicMock()
    ok_resp.status_code = 200
    ok_resp.json.return_value = {
        "choices": [
            {"message": {"content": json.dumps({"lab_name": "Apollo Diagnostics", "count": 4})}}
        ]
    }

    mock_client = MagicMock()
    mock_client.__enter__.return_value = mock_client
    mock_client.post.side_effect = [fail_resp, ok_resp]

    with patch("app.ai.apinex_client.httpx.Client", return_value=mock_client):
        parsed, provider_used = call_apinex_structured_with_fallback(
            prompt_text="extract",
            system_instruction="sys",
            schema_cls=_DummySchema,
            preferred_model="free/gemini-4-hydrogen",
        )

    assert parsed.lab_name == "Apollo Diagnostics"
    assert parsed.count == 4
    assert provider_used == f"apinex:{APINEX_MODELS[1]}"
    assert mock_client.post.call_count == 2


def test_list_ai_models_endpoint() -> None:
    client = TestClient(app)
    resp = client.get("/api/ai/models")
    assert resp.status_code == 200
    models = resp.json()["models"]
    ids = {m["id"] for m in models}
    assert "auto" in ids
    for model_id in APINEX_MODELS:
        assert model_id in ids
