import logging
import time
from dataclasses import dataclass
from typing import Any

import httpx

logger = logging.getLogger(__name__)


@dataclass
class KeySlotState:
    slot: int
    key: str
    cooldown_until: float = 0.0
    total_calls: int = 0
    total_errors: int = 0
    last_error_code: str | None = None

    @property
    def is_healthy(self) -> bool:
        return time.monotonic() >= self.cooldown_until

    @property
    def cooldown_remaining(self) -> int:
        return max(0, int(round(self.cooldown_until - time.monotonic())))


class GeminiKeyPool:
    """Manages up to 5 Gemini API keys with round-robin balancing, cooldowns, and automatic failover."""

    def __init__(self, keys: list[str], cooldown_seconds: int = 60) -> None:
        self._cooldown_seconds = max(5, int(cooldown_seconds))
        self._slots = [KeySlotState(slot=i + 1, key=k) for i, k in enumerate(keys[:5]) if k.strip()]
        self._cursor = 0

    def sync_keys(self, keys: list[str], cooldown_seconds: int = 60) -> None:
        """Refresh pool cleanly if config changes without losing healthy state on unchanged keys."""
        self._cooldown_seconds = max(5, int(cooldown_seconds))
        existing_map = {s.key: s for s in self._slots}
        new_slots: list[KeySlotState] = []
        for i, k in enumerate(keys[:5]):
            clean = k.strip()
            if not clean:
                continue
            prev = existing_map.get(clean)
            if prev:
                prev.slot = i + 1
                new_slots.append(prev)
            else:
                new_slots.append(KeySlotState(slot=i + 1, key=clean))
        self._slots = new_slots
        if self._slots:
            self._cursor %= len(self._slots)
        else:
            self._cursor = 0

    @property
    def total_keys(self) -> int:
        return len(self._slots)

    def status_summary(self) -> dict[str, Any]:
        healthy = sum(1 for s in self._slots if s.is_healthy)
        return {
            "total_keys": len(self._slots),
            "healthy_keys": healthy,
            "cooling_down_keys": len(self._slots) - healthy,
            "slots": [
                {
                    "slot": s.slot,
                    "status": "healthy" if s.is_healthy else "cooldown",
                    "cooldown_remaining_s": s.cooldown_remaining,
                    "calls": s.total_calls,
                    "errors": s.total_errors,
                    "last_error": s.last_error_code,
                }
                for s in self._slots
            ],
        }

    def _ordered_candidates(self) -> list[KeySlotState]:
        if not self._slots:
            return []
        n = len(self._slots)
        rotated = [self._slots[(self._cursor + i) % n] for i in range(n)]
        self._cursor = (self._cursor + 1) % n
        healthy = [s for s in rotated if s.is_healthy]
        cooling = sorted((s for s in rotated if not s.is_healthy), key=lambda s: s.cooldown_until)
        # Prefer healthy keys first; if every key is cooling down, still try the soonest-to-recover one
        return healthy if healthy else cooling[:1]

    async def post_interaction(
        self,
        model: str,
        prompt_input: str,
        timeout_seconds: float = 45.0,
    ) -> tuple[dict[str, Any], int]:
        """Call Gemini Interactions API with automatic key failover. Returns (json_payload, key_slot)."""
        candidates = self._ordered_candidates()
        if not candidates:
            raise RuntimeError("No Gemini API keys configured.")

        url = "https://generativelanguage.googleapis.com/v1beta/interactions"
        body = {"model": model, "input": prompt_input}
        last_exc: Exception | None = None

        async with httpx.AsyncClient(timeout=timeout_seconds) as client:
            for slot in candidates:
                slot.total_calls += 1
                headers = {
                    "Content-Type": "application/json",
                    "x-goog-api-key": slot.key,
                }
                try:
                    resp = await client.post(url, headers=headers, json=body)
                    if resp.status_code < 400:
                        slot.last_error_code = None
                        return resp.json(), slot.slot

                    code = f"HTTP_{resp.status_code}"
                    slot.total_errors += 1
                    slot.last_error_code = code

                    if resp.status_code == 400:
                        # Bad request payload won't succeed on another key
                        resp.raise_for_status()

                    if resp.status_code in (401, 403):
                        cooldown = max(self._cooldown_seconds, 300)
                    elif resp.status_code == 429:
                        cooldown = self._cooldown_seconds
                    else:
                        cooldown = min(self._cooldown_seconds, 20)

                    slot.cooldown_until = time.monotonic() + cooldown
                    logger.warning(
                        "Gemini key slot %d failed with %s; cooling down %ds and failing over.",
                        slot.slot,
                        code,
                        cooldown,
                    )
                    last_exc = httpx.HTTPStatusError(
                        f"Gemini API HTTP {resp.status_code} on key slot {slot.slot}",
                        request=resp.request,
                        response=resp,
                    )
                except httpx.HTTPStatusError as exc:
                    if exc.response.status_code == 400:
                        raise
                    last_exc = exc
                except (httpx.TimeoutException, httpx.TransportError) as exc:
                    slot.total_errors += 1
                    slot.last_error_code = exc.__class__.__name__
                    slot.cooldown_until = time.monotonic() + min(self._cooldown_seconds, 20)
                    logger.warning(
                        "Gemini key slot %d transient error (%s); trying next key.",
                        slot.slot,
                        exc.__class__.__name__,
                    )
                    last_exc = exc

        if last_exc:
            raise last_exc
        raise RuntimeError("All configured Gemini API keys failed.")
