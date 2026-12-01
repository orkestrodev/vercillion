"""LiteLLM pre-call hook for fail-closed Presidio PII redaction."""

import os
from typing import Any

import httpx

try:
    from litellm.integrations.custom_logger import CustomLogger as _BaseLogger
except ImportError:  # pragma: no cover - litellm optional in local unit tests
    _BaseLogger = object


class PresidioUnavailableError(RuntimeError):
    """Raised when Presidio Analyzer or Anonymizer cannot be reached (fail-closed)."""


class RedactionHook(_BaseLogger):
    """Intercepts prompts before egress and redacts PII via Presidio."""

    def __init__(
        self,
        analyzer_url: str | None = None,
        anonymizer_url: str | None = None,
        timeout_seconds: float = 5.0,
    ) -> None:
        self.analyzer_url = (
            analyzer_url or os.getenv("PRESIDIO_ANALYZER_URL", "http://presidio-analyzer:3000")
        ).rstrip("/")
        self.anonymizer_url = (
            anonymizer_url or os.getenv("PRESIDIO_ANONYMIZER_URL", "http://presidio-anonymizer:3000")
        ).rstrip("/")
        self.timeout_seconds = timeout_seconds

    async def redact_text(self, text: str, client: httpx.AsyncClient) -> tuple[str, list[dict[str, Any]]]:
        """Analyze and anonymize a single text string. Fails closed on any error."""
        if not text:
            return text, []

        try:
            analyze_resp = await client.post(
                f"{self.analyzer_url}/analyze",
                json={"text": text, "language": "en"},
                timeout=self.timeout_seconds,
            )
            analyze_resp.raise_for_status()
            findings = analyze_resp.json()
        except Exception as exc:
            raise PresidioUnavailableError(f"Presidio Analyzer failed: {exc}") from exc

        if not findings:
            return text, []

        try:
            anon_resp = await client.post(
                f"{self.anonymizer_url}/anonymize",
                json={"text": text, "analyzer_results": findings},
                timeout=self.timeout_seconds,
            )
            anon_resp.raise_for_status()
            anonymized_text = anon_resp.json().get("text", text)
        except Exception as exc:
            raise PresidioUnavailableError(f"Presidio Anonymizer failed: {exc}") from exc

        entities_meta = [
            {
                "entity_type": f.get("entity_type"),
                "start": f.get("start"),
                "end": f.get("end"),
                "score": f.get("score"),
            }
            for f in findings
        ]
        return anonymized_text, entities_meta

    async def async_pre_call_hook(
        self,
        user_api_key_dict: Any,
        cache: Any,
        data: dict[str, Any],
        call_type: str,
    ) -> dict[str, Any]:
        """LiteLLM pre-call hook entrypoint."""
        messages = data.get("messages", [])
        if not messages:
            return data

        all_redacted_entities: list[dict[str, Any]] = []
        metadata = data.setdefault("metadata", {})
        try:
            async with httpx.AsyncClient() as client:
                for msg in messages:
                    content = msg.get("content")
                    if isinstance(content, str):
                        redacted, entities = await self.redact_text(content, client)
                        msg["content"] = redacted
                        all_redacted_entities.extend(entities)
                    elif isinstance(content, list):
                        for part in content:
                            if isinstance(part, dict) and part.get("type") == "text" and isinstance(part.get("text"), str):
                                redacted, entities = await self.redact_text(part["text"], client)
                                part["text"] = redacted
                                all_redacted_entities.extend(entities)
        except PresidioUnavailableError:
            metadata["gateway_status"] = "BLOCKED_PII"
            raise

        metadata["pii_entities_redacted"] = all_redacted_entities
        return data


redaction_hook = RedactionHook()
