from __future__ import annotations

import base64
import json
import logging
import re
from typing import Any, TypeVar

import httpx
from pydantic import BaseModel

from app.core.config import (
    APINEX_BASE_URL,
    APINEX_MODELS,
    PROVIDER_TIMEOUT_SECONDS,
    get_apinex_api_key,
    is_apinex_key_configured,
)

logger = logging.getLogger("meditrack.ai.apinex")

SchemaT = TypeVar("SchemaT", bound=BaseModel)

_CODE_FENCE_RE = re.compile(r"^```(?:json)?\s*|\s*```$", re.IGNORECASE)


class ApinexUnavailableError(RuntimeError):
    """Raised when all configured Apinex fallback models fail or key is absent."""

    def __init__(self, providers_tried: list[str] | None = None) -> None:
        self.error = "All configured Apinex AI models failed or are unavailable."
        self.providers_tried = list(providers_tried or ["apinex"])
        super().__init__(self.error)


def _strip_json_fences(raw_text: str) -> str:
    cleaned = raw_text.strip()
    cleaned = _CODE_FENCE_RE.sub("", cleaned).strip()
    if cleaned.startswith("{") and cleaned.endswith("}"):
        return cleaned
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start != -1 and end != -1 and end > start:
        return cleaned[start : end + 1]
    return cleaned


def _build_candidate_models(preferred_model: str | None) -> list[str]:
    if preferred_model and preferred_model.strip().lower() not in {"auto", ""}:
        chosen = preferred_model.strip()
        return [chosen, *[m for m in APINEX_MODELS if m != chosen]]
    return list(APINEX_MODELS)


def call_apinex_structured_with_fallback(
    *,
    prompt_text: str,
    system_instruction: str,
    schema_cls: type[SchemaT],
    preferred_model: str | None = None,
    image_bytes_list: list[bytes] | None = None,
    temperature: float = 0.0,
) -> tuple[SchemaT, str]:
    """
    Call Apinex OpenAI-compatible /chat/completions endpoint with automatic
    sequential fallback across APINEX_MODELS if any model fails.
    """
    if not is_apinex_key_configured():
        logger.warning("[apinex] failed: APINEX_API_KEY not configured")
        raise ApinexUnavailableError(["apinex:unconfigured"])

    api_key = get_apinex_api_key()
    endpoint = f"{APINEX_BASE_URL}/chat/completions"
    candidates = _build_candidate_models(preferred_model)
    providers_tried: list[str] = []

    schema_json = json.dumps(schema_cls.model_json_schema())
    sys_msg = (
        f"{system_instruction}\n\n"
        "Respond ONLY with a single valid JSON object matching this JSON schema "
        f"(no markdown, no prose):\n{schema_json}"
    )

    if image_bytes_list:
        user_content: Any = [{"type": "text", "text": prompt_text}]
        for img_bytes in image_bytes_list:
            b64 = base64.b64encode(img_bytes).decode("ascii")
            user_content.append(
                {
                    "type": "image_url",
                    "image_url": {"url": f"data:image/jpeg;base64,{b64}"},
                }
            )
    else:
        user_content = prompt_text

    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }

    with httpx.Client(timeout=min(PROVIDER_TIMEOUT_SECONDS, 25.0)) as client:
        for model_id in candidates:
            providers_tried.append(f"apinex:{model_id}")
            payload: dict[str, Any] = {
                "model": model_id,
                "messages": [
                    {"role": "system", "content": sys_msg},
                    {"role": "user", "content": user_content},
                ],
                "temperature": temperature,
            }
            try:
                resp = client.post(endpoint, headers=headers, json=payload)
                if resp.status_code >= 400:
                    logger.warning(
                        "[apinex] model=%s returned HTTP %s; trying fallback",
                        model_id,
                        resp.status_code,
                    )
                    continue
                data = resp.json()
                choices = data.get("choices") or []
                if not choices:
                    logger.warning("[apinex] model=%s returned empty choices", model_id)
                    continue
                content = (choices[0].get("message") or {}).get("content") or ""
                if isinstance(content, list):
                    content = "".join(
                        str(part.get("text", ""))
                        for part in content
                        if isinstance(part, dict)
                    )
                json_text = _strip_json_fences(str(content))
                parsed = schema_cls.model_validate_json(json_text)
                return parsed, f"apinex:{model_id}"
            except Exception as exc:
                logger.warning(
                    "[apinex] model=%s failed (%s); trying fallback",
                    model_id,
                    type(exc).__name__,
                )
                continue

    raise ApinexUnavailableError(providers_tried)
