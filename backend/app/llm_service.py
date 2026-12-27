import json
import logging
import re
from collections import Counter

import httpx

logger = logging.getLogger(__name__)

from app.config import settings
from app.gemini_pool import GeminiKeyPool
from app.models import (
    ChatMessageInput,
    Citation,
    RetrievedSource,
    StudyChapter,
    StudyMode,
    StudyNotes,
    StudyTakeaway,
    TranscriptChunk,
    VideoMetadata,
)

_gemini_pool = GeminiKeyPool(
    keys=settings.gemini_key_list,
    cooldown_seconds=settings.gemini_key_cooldown_seconds,
)

STUDY_MODE_INSTRUCTIONS: dict[StudyMode, str] = {
    "concise": (
        "MODE: CONCISE ANSWER. Give a crisp, direct, scannable answer (tight bullets or short paragraph) "
        "that saves the learner's time while preserving exact facts and inline [MM:SS] citations."
    ),
    "deep": (
        "MODE: DEEP DIVE. Deliver an in-depth, comprehensive study breakdown covering: "
        "(1) Core thesis & context, (2) Detailed mechanisms, nuances, numbers, and examples from the video, "
        "(3) Practical implications / trade-offs / pros & cons, and (4) Bottom-line takeaway — citing exact [MM:SS] throughout."
    ),
    "plan": (
        "MODE: ACTION & STUDY PLAN. Transform the video's guidance into a concrete, numbered step-by-step "
        "roadmap a student can execute immediately (Phase 1 -> Phase 2 -> Phase 3), with exact actions, "
        "pitfalls to avoid, and clickable [MM:SS] timestamp links for each step."
    ),
    "quiz": (
        "MODE: ACTIVE RECALL QUIZ. Create 4-5 sharp self-check practice questions (MCQs or short-answer prompts) "
        "grounded strictly in the video. Show the questions clearly first, then an '**Answer Key**' section "
        "below with concise explanations and clickable [MM:SS] timestamps so the learner can test themselves."
    ),
    "eli5": (
        "MODE: SIMPLE EXPLANATION (ELI5). Explain the concept in crystal-clear beginner-friendly language "
        "using simple everyday analogies while staying strictly faithful to what the speaker says and citing [MM:SS]."
    ),
}


def get_gemini_pool() -> GeminiKeyPool:
    _gemini_pool.sync_keys(settings.gemini_key_list, settings.gemini_key_cooldown_seconds)
    return _gemini_pool
from app.rag_store import content_tokens
from app.youtube_utils import format_timestamp, parse_timestamp_to_seconds

TIMESTAMP_BADGE_RE = re.compile(r"\[(\d{1,2}:\d{2}(?::\d{2})?)\]")
SENTENCE_SPLIT_RE = re.compile(r"(?<=[.!?।])\s+")


def extract_citations(
    answer: str,
    sources: list[RetrievedSource],
    all_chunks: list[TranscriptChunk] | None = None,
) -> list[Citation]:
    seen: set[str] = set()
    citations: list[Citation] = []
    for match in TIMESTAMP_BADGE_RE.finditer(answer):
        label = match.group(1)
        secs = parse_timestamp_to_seconds(label)
        canonical = format_timestamp(secs)
        if canonical in seen:
            continue
        seen.add(canonical)

        excerpt = ""
        end_secs: float | None = None
        rel_score: float | None = None

        if sources:
            best_source = min(sources, key=lambda s: abs(s.start_seconds - secs))
            if abs(best_source.start_seconds - secs) <= 60:
                excerpt = best_source.text
                end_secs = best_source.end_seconds
                rel_score = best_source.score

        if not excerpt and all_chunks:
            best_chunk = min(all_chunks, key=lambda c: abs(c.start_seconds - secs))
            excerpt = best_chunk.text
            end_secs = best_chunk.end_seconds

        if len(excerpt) > 180:
            excerpt = excerpt[:180] + "..."

        citations.append(
            Citation(
                label=canonical,
                start_seconds=round(secs, 2),
                end_seconds=end_secs,
                excerpt=excerpt,
                relevance_score=rel_score,
            )
        )
    return citations


def _strip_json_fences(raw: str) -> str:
    text = raw.strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text, flags=re.IGNORECASE)
        text = re.sub(r"\s*```$", "", text)
    return text.strip()


def _extract_interactions_text(data: dict) -> str:
    texts: list[str] = []
    for step in data.get("steps", []):
        if step.get("type") == "model_output":
            for part in step.get("content", []):
                if isinstance(part, dict) and part.get("text"):
                    texts.append(part["text"])
    if texts:
        return "".join(texts).strip()
    # Fallback for older/alternate output shapes
    outputs = data.get("outputs", [])
    for out in outputs:
        if isinstance(out, dict) and out.get("text"):
            texts.append(out["text"])
    if texts:
        return "".join(texts).strip()
    raise ValueError("Gemini Interactions API returned no model_output text.")


async def _call_gemini(
    prompt: str,
    system_instruction: str,
    json_mode: bool = False,
    model: str | None = None,
    timeout_seconds: float = 45.0,
) -> tuple[str, str, int]:
    pool = get_gemini_pool()
    target_model = model or settings.gemini_model
    combined_input = f"{system_instruction}\n\n{prompt}" if system_instruction else prompt
    if json_mode:
        combined_input += "\n\nRespond with ONLY valid raw JSON (no markdown code fences or extra commentary)."

    data, key_slot = await pool.post_interaction(
        model=target_model,
        prompt_input=combined_input,
        timeout_seconds=timeout_seconds,
    )
    return _extract_interactions_text(data), target_model, key_slot


async def _call_openai(messages: list[dict], json_mode: bool = False) -> str:
    url = "https://api.openai.com/v1/chat/completions"
    body: dict = {
        "model": settings.openai_model,
        "messages": messages,
        "temperature": 0.3,
    }
    if json_mode:
        body["response_format"] = {"type": "json_object"}

    headers = {"Authorization": f"Bearer {settings.openai_api_key.strip()}"}
    async with httpx.AsyncClient(timeout=45.0) as client:
        resp = await client.post(url, headers=headers, json=body)
        resp.raise_for_status()
        data = resp.json()
        return data["choices"][0]["message"]["content"].strip()


def _extractive_answer(question: str, sources: list[RetrievedSource]) -> str:
    if not sources:
        return "I couldn't find relevant transcript segments for that question in this video. Try rephrasing or asking about a different topic covered in the video."

    q_tokens = set(content_tokens(question))
    bullets: list[str] = []

    for src in sources[:4]:
        sentences = [s.strip() for s in SENTENCE_SPLIT_RE.split(src.text) if len(s.strip()) > 12]
        if not sentences:
            snippet = src.text[:260].strip()
        else:
            # Pick the best matching sentence inside the chunk
            def sent_score(sent: str) -> tuple[int, int]:
                st = set(content_tokens(sent))
                overlap = len(q_tokens & st)
                partial = sum(1 for qt in q_tokens if len(qt) >= 4 and qt[:4] in sent.lower())
                return (overlap * 2 + partial, len(sent))

            sentences.sort(key=sent_score, reverse=True)
            snippet = sentences[0]
            if len(snippet) < 85 and len(sentences) > 1:
                snippet = f"{snippet} {sentences[1]}"
            if len(snippet) > 320:
                snippet = snippet[:317].rsplit(" ", 1)[0] + "..."
        bullets.append(f"- {snippet} [{src.timestamp_label}]")

    header = "Here are the most relevant moments from the transcript:"
    return f"{header}\n\n" + "\n".join(bullets) + (
        "\n\n*Tip: Add a `GEMINI_API_KEY` or `OPENAI_API_KEY` in `backend/.env` to switch from Local Extractive Mode to full AI synthesis.*"
    )


async def generate_chat_answer(
    video: VideoMetadata,
    question: str,
    sources: list[RetrievedSource],
    history: list[ChatMessageInput],
    full_transcript_chunks: list[TranscriptChunk] | None = None,
    mode: StudyMode = "concise",
) -> tuple[str, list[Citation], str, str | None, int | None]:
    provider = settings.llm_provider

    if full_transcript_chunks and provider != "extractive":
        context_label = "Full Timestamped Transcript"
        context_blocks = "\n\n".join(
            f"[{format_timestamp(c.start_seconds)}] (start={c.start_seconds}s, end={c.end_seconds}s)\n{c.text}"
            for c in full_transcript_chunks
        )
    else:
        context_label = "Retrieved Transcript Segments"
        context_blocks = "\n\n".join(
            f"[{src.timestamp_label}] (start={src.start_seconds}s, end={src.end_seconds}s)\n{src.text}"
            for src in sources
        )

    mode_instruction = STUDY_MODE_INSTRUCTIONS.get(mode, STUDY_MODE_INSTRUCTIONS["concise"])
    system_prompt = (
        "You are an expert YouTube Study & Podcast Assistant. Answer the student's question thoughtfully "
        "in the same language the user asked in (default English).\n"
        "CROSS-LINGUAL READING: The transcript may be in English, Hindi (Devanagari), or Hinglish "
        "(including English words transliterated into Devanagari such as 'प्रीवियस पेपर्स' for 'previous papers' "
        "or 'सीएचएसएल' for 'CHSL'). Read it accurately across languages.\n"
        f"{mode_instruction}\n"
        "GROUNDING + HELPFUL FALLBACK:\n"
        "1. First, answer everything directly supported by the transcript and cite exact inline timestamps "
        "like [09:51] or [1:04:15] using ONLY timestamps that actually appear in the provided transcript.\n"
        "2. If the user's question is NOT directly covered in the transcript (or only briefly touched on), "
        "DO NOT refuse or leave them hanging! Briefly note in one short line: "
        "'*Not directly covered in the video — here is a helpful answer based on the video\\'s context and broader knowledge:*' "
        "and then give a genuinely insightful, accurate, practical answer tailored to the video's topic. "
        "Still cite any related [MM:SS] moment if one genuinely exists, and NEVER fabricate fake timestamps."
    )

    recent_history = history[-6:]
    history_text = "\n".join(f"{m.role.upper()}: {m.content}" for m in recent_history)

    user_prompt = (
        f"Video Title: {video.title}\n"
        f"Channel: {video.channel_title}\n\n"
        f"{context_label}:\n{context_blocks}\n\n"
        + (f"Recent Conversation:\n{history_text}\n\n" if history_text else "")
        + f"Student Question: {question}"
    )

    if provider == "gemini":
        try:
            target_model = (
                settings.resolved_gemini_deep_model
                if mode in ("deep", "plan", "quiz")
                else settings.gemini_model
            )
            answer, model_used, key_slot = await _call_gemini(
                user_prompt,
                system_prompt,
                json_mode=False,
                model=target_model,
                timeout_seconds=60.0 if mode in ("deep", "plan") else 45.0,
            )
            citations = extract_citations(answer, sources, full_transcript_chunks)
            return answer, citations, "gemini", model_used, key_slot
        except Exception as exc:
            logger.exception("Gemini chat failed for video %s: %s", video.video_id, exc)

    if provider == "openai":
        try:
            messages = [{"role": "system", "content": system_prompt}]
            for m in recent_history:
                messages.append({"role": m.role, "content": m.content})
            messages.append(
                {
                    "role": "user",
                    "content": (
                        f"Video Title: {video.title} ({video.channel_title})\n\n"
                        f"{context_label}:\n{context_blocks}\n\n"
                        f"Question: {question}"
                    ),
                }
            )
            answer = await _call_openai(messages, json_mode=False)
            citations = extract_citations(answer, sources, full_transcript_chunks)
            return answer, citations, "openai", settings.openai_model, None
        except Exception as exc:
            logger.exception("OpenAI chat failed for video %s: %s", video.video_id, exc)

    answer = _extractive_answer(question, sources)
    citations = extract_citations(answer, sources, full_transcript_chunks)
    return answer, citations, "extractive", None, None


FILLER_TERMS = {
    "like", "okay", "yeah", "right", "just", "know", "think", "want", "going", "actually",
    "really", "thing", "things", "something", "people", "everyone", "everybody", "somebody",
    "very", "much", "more", "most", "some", "many", "good", "well", "mean", "make", "makes",
    "even", "also", "then", "than", "here", "there", "that", "this", "these", "those", "because",
    "them", "they", "been", "being", "will", "would", "could", "should", "have", "having",
    "look", "looks", "come", "comes", "take", "gives", "need", "needs", "still", "only",
    "crores", "lakh", "lakhs", "matlab", "accha", "acha", "basically", "literally", "kind",
}


def _extractive_study_notes(video: VideoMetadata, chunks: list[TranscriptChunk]) -> StudyNotes:
    if not chunks:
        return StudyNotes(
            summary=f"Transcript indexed for {video.title}.",
            generated_by="extractive",
        )

    all_tokens = [
        t for t in content_tokens(" ".join(c.text for c in chunks))
        if len(t) >= 4 and t not in FILLER_TERMS
    ]
    freq = Counter(all_tokens)
    key_concepts = [word.title() for word, count in freq.most_common(10) if count >= 2][:6]

    target_takeaways = min(5, len(chunks))
    step = max(1, len(chunks) // target_takeaways)
    sampled_indices = list(range(0, len(chunks), step))[:target_takeaways]

    takeaways: list[StudyTakeaway] = []
    chapters: list[StudyChapter] = []

    for i, idx in enumerate(sampled_indices):
        chunk = chunks[idx]
        ts = format_timestamp(chunk.start_seconds)
        sentences = [
            s.strip()
            for s in SENTENCE_SPLIT_RE.split(chunk.text)
            if len(s.strip()) >= 40 and not s.strip().endswith("?")
        ]
        snippet = sentences[0] if sentences else chunk.text[:200].strip()
        if len(snippet) > 200:
            snippet = snippet[:197].rsplit(" ", 1)[0] + "..."

        local_terms = Counter(
            t for t in content_tokens(chunk.text)
            if len(t) >= 5 and t not in FILLER_TERMS
        )
        topic_words = [w.title() for w, _ in local_terms.most_common(2)]
        topic = " & ".join(topic_words) if topic_words else f"Part {i + 1}"

        takeaways.append(
            StudyTakeaway(
                title=topic,
                detail=snippet,
                timestamp_label=ts,
                start_seconds=chunk.start_seconds,
            )
        )
        chapters.append(
            StudyChapter(
                label=ts,
                start_seconds=chunk.start_seconds,
                topic=topic,
                summary=snippet[:140] + ("..." if len(snippet) > 140 else ""),
            )
        )

    total_mins = max(1, int(chunks[-1].end_seconds // 60))
    summary = (
        f"Indexed {len(chunks)} overlapping 45-second segments (~{total_mins} min) from "
        f"\"{video.title}\" by {video.channel_title}. Configure GEMINI_API_KEY for full AI chapter synthesis."
    )

    concept_prompts = [
        f"What does the speaker explain about {c.lower()}?" for c in key_concepts[:2]
    ]
    suggested = [
        "Summarize the core ideas of this video with timestamps.",
        *concept_prompts,
        "What practical advice or action items were shared?",
    ][:4]

    return StudyNotes(
        summary=summary,
        key_takeaways=takeaways,
        chapters=chapters,
        key_concepts=key_concepts,
        suggested_questions=suggested,
        generated_by="extractive",
    )


def _sample_chunks_for_notes(chunks: list[TranscriptChunk], max_chars: int = 24000) -> str:
    if not chunks:
        return ""
    lines = [f"[{format_timestamp(c.start_seconds)}] {c.text}" for c in chunks]
    full = "\n".join(lines)
    if len(full) <= max_chars:
        return full
    stride = max(2, len(lines) // 50)
    sampled = lines[::stride]
    if lines[-1] not in sampled:
        sampled.append(lines[-1])
    return "\n".join(sampled)[:max_chars]


async def generate_study_notes(video: VideoMetadata, chunks: list[TranscriptChunk]) -> StudyNotes:
    provider = settings.llm_provider
    if provider == "extractive" or not chunks:
        return _extractive_study_notes(video, chunks)

    transcript_sample = _sample_chunks_for_notes(chunks)
    system_prompt = (
        "You are a world-class study note editor whose #1 goal is turning a long YouTube video into notes "
        "so sharp, structured, and actionable that a learner gains 90% of the value in 60 seconds. "
        "The transcript may be in English, Hindi, or Hinglish; write crisp, polished notes in English.\n\n"
        "Return ONLY valid JSON with this exact schema:\n"
        "{\n"
        '  "summary": "2-3 punchy sentences covering the core thesis, strongest arguments, and bottom-line conclusion.",\n'
        '  "who_its_for": "1 short line describing who benefits most from this video (e.g., Beginners preparing for SSC CGL, aspiring founders).",\n'
        '  "key_takeaways": [{"title": "Memorable 4-8 word insight headline", "detail": "2 concrete, synthesized sentences explaining WHAT the insight is, WHY it matters, and any key numbers/examples from the video. Never paste raw transcript fragments.", "timestamp_label": "MM:SS", "start_seconds": 123}],\n'
        '  "action_items": ["Concrete step 1 the learner can actually do today", "Concrete step 2", "Concrete step 3", "Concrete step 4"],\n'
        '  "chapters": [{"label": "MM:SS", "start_seconds": 0, "topic": "Descriptive 4-8 word chapter title (e.g., Why Wealth Alone Fails to Bring Happiness)", "summary": "1 sharp sentence explaining what specific lesson or example this section teaches."}],\n'
        '  "key_concepts": ["Specific Concept 1", "Specific Concept 2"],\n'
        '  "suggested_questions": ["Deep video-specific question 1?", "Question 2?", "Question 3?", "Question 4?"]\n'
        "}\n\n"
        "RULES:\n"
        "- NEVER use generic word-pair titles like 'Money & Like' or 'More & Okay'.\n"
        "- NEVER paste raw incomplete quotes, filler, or rhetorical questions as summaries.\n"
        "- Write ALL fields cleanly in English (transliterate acronyms like 'सीएचएसएल' to 'CHSL').\n"
        "- Make action_items immediately practical and specific to the video's content.\n"
        "- Chapters must follow chronological order from start to end of the video.\n"
        "- Provide 5-6 key_takeaways, 3-5 action_items, 5-7 chapters, 5-8 key_concepts, and 4 video-specific suggested_questions.\n"
        "- Every timestamp_label and start_seconds must match an actual [MM:SS] timestamp present in the transcript."
    )
    user_prompt = f"Video: {video.title} by {video.channel_title}\n\nTimestamped Transcript:\n{transcript_sample}"

    raw_json = ""
    try:
        if provider == "gemini":
            raw_json, _m, _slot = await _call_gemini(user_prompt, system_prompt, json_mode=True)
        elif provider == "openai":
            raw_json = await _call_openai(
                [
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_prompt},
                ],
                json_mode=True,
            )
        parsed = json.loads(_strip_json_fences(raw_json))
        for item in parsed.get("key_takeaways", []):
            if "timestamp_label" in item and not item.get("start_seconds"):
                item["start_seconds"] = parse_timestamp_to_seconds(str(item["timestamp_label"]))
            if "start_seconds" in item:
                item["timestamp_label"] = format_timestamp(float(item["start_seconds"]))
        for ch in parsed.get("chapters", []):
            if "label" in ch and not ch.get("start_seconds"):
                ch["start_seconds"] = parse_timestamp_to_seconds(str(ch["label"]))
            if "start_seconds" in ch:
                ch["label"] = format_timestamp(float(ch["start_seconds"]))
        parsed["generated_by"] = provider
        return StudyNotes(**parsed)
    except Exception as exc:
        logger.exception("Study notes generation failed (%s) for video %s: %s", provider, video.video_id, exc)
        return _extractive_study_notes(video, chunks)
