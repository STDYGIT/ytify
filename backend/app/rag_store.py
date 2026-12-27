import hashlib
import json
import math
import re
import shutil
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import chromadb
from chromadb.api.types import Documents, EmbeddingFunction, Embeddings

from app.config import settings
from app.models import (
    IndexedVideoSummary,
    LanguageTrack,
    RetrievedSource,
    StudyNotes,
    TranscriptChunk,
    VideoMetadata,
)
from app.youtube_utils import format_timestamp

TOKEN_RE = re.compile(r"[\w\u0900-\u097F]+", re.UNICODE)

STOPWORDS = {
    "a", "an", "and", "are", "as", "at", "be", "but", "by", "did", "do", "does",
    "for", "from", "had", "has", "have", "he", "her", "his", "how", "i", "in",
    "is", "it", "its", "me", "my", "of", "on", "or", "our", "say", "said", "she",
    "so", "that", "the", "their", "them", "they", "this", "to", "was", "we", "were",
    "what", "when", "where", "which", "who", "why", "will", "with", "you", "your",
    "about", "into", "over", "tell", "video", "guest", "host", "speaker", "talk",
    # Common Hinglish/Hindi stopwords
    "hai", "hain", "ka", "ke", "ki", "ko", "mein", "me", "se", "ne", "par", "pe",
    "aur", "ya", "kya", "tha", "the", "thi", "bhi", "toh", "to", "ye", "yeh", "wo",
    "woh", "jo", "us", "un", "ek", "bahut", "hi", "na", "nahi", "kar", "kaha",
    "baare", "bare", "liye", "kaise", "kyun", "kahan",
}


def tokenize(text: str) -> list[str]:
    return [t.lower() for t in TOKEN_RE.findall(text) if len(t) > 1]


def content_tokens(text: str) -> list[str]:
    return [t for t in tokenize(text) if t not in STOPWORDS]


class LocalHashEmbeddingFunction(EmbeddingFunction[Documents]):
    """Zero-download deterministic dense vector embedding function (384-dim) for offline reliability."""

    def __init__(self, dims: int = 384) -> None:
        self.dims = dims

    @staticmethod
    def name() -> str:
        return "local_hash_embedding_v1"

    def get_config(self) -> dict[str, Any]:
        return {"dims": self.dims}

    @classmethod
    def build_from_config(cls, config: dict[str, Any]) -> "LocalHashEmbeddingFunction":
        return cls(dims=int(config.get("dims", 384)))

    def __call__(self, input: Documents) -> Embeddings:
        vectors: list[list[float]] = []
        for doc in input:
            vec = [0.0] * self.dims
            tokens = content_tokens(doc) or tokenize(doc)
            if not tokens:
                vectors.append(vec)
                continue
            # Unigrams + bigrams for better phrase matching across English & Hinglish
            features: list[tuple[str, float]] = [(t, 1.0) for t in tokens]
            features.extend((f"{tokens[i]}_{tokens[i + 1]}", 0.7) for i in range(len(tokens) - 1))
            # Character 3-grams for Devanagari / Hinglish spelling variations (e.g., fail/failure/feyl)
            for t in tokens:
                if len(t) >= 4:
                    for i in range(len(t) - 2):
                        features.append((f"#{t[i:i+3]}", 0.25))

            for feat, weight in features:
                digest = hashlib.blake2b(feat.encode("utf-8"), digest_size=8).digest()
                idx = int.from_bytes(digest[:4], "little") % self.dims
                sign = 1.0 if (digest[4] & 1) == 0 else -1.0
                vec[idx] += sign * weight

            norm = math.sqrt(sum(v * v for v in vec))
            if norm > 0:
                vec = [v / norm for v in vec]
            vectors.append(vec)
        return vectors


def _build_embedding_function() -> EmbeddingFunction[Documents]:
    """Use Chroma's default MiniLM ONNX embeddings if available locally; otherwise fall back cleanly."""
    try:
        from chromadb.utils.embedding_functions import DefaultEmbeddingFunction

        ef = DefaultEmbeddingFunction()
        # Probe quickly only if already cached on disk so first-run UX never hangs on download
        cache_dir = Path.home() / ".cache" / "chroma" / "onnx_models"
        if cache_dir.exists() and any(cache_dir.iterdir()):
            return ef
    except Exception:
        pass
    return LocalHashEmbeddingFunction(dims=384)


class RAGStore:
    def __init__(self) -> None:
        self._client = chromadb.PersistentClient(path=str(settings.resolved_chroma_dir))
        self._ef = _build_embedding_function()
        # Separate collection per embedding space avoids dimension/metric mismatches
        ef_name = getattr(self._ef, "name", lambda: "default")()
        collection_name = "yt_transcripts_minilm" if "default" in ef_name.lower() else "yt_transcripts_v1"
        try:
            self._collection = self._client.get_or_create_collection(
                name=collection_name,
                embedding_function=self._ef,
                metadata={"hnsw:space": "cosine"},
            )
        except Exception:
            self._ef = LocalHashEmbeddingFunction(dims=384)
            self._collection = self._client.get_or_create_collection(
                name="yt_transcripts_hash_v1",
                embedding_function=self._ef,
                metadata={"hnsw:space": "cosine"},
            )
        self._cache_dir = settings.resolved_notes_dir

    @property
    def embedding_backend(self) -> str:
        return getattr(self._ef, "name", lambda: "default")()

    def _meta_path(self, video_id: str) -> Path:
        return self._cache_dir / f"{video_id}.json"

    def save_video_record(
        self,
        video: VideoMetadata,
        language: LanguageTrack,
        available_languages: list[LanguageTrack],
        chunks: list[TranscriptChunk],
        study_notes: StudyNotes,
        chunk_seconds: int,
        chunk_overlap_seconds: int,
    ) -> str:
        indexed_at = datetime.now(timezone.utc).isoformat()
        payload = {
            "video": video.model_dump(),
            "language": language.code,
            "language_name": language.name,
            "is_generated": language.is_generated,
            "available_languages": [t.model_dump() for t in available_languages],
            "chunks": [c.model_dump() for c in chunks],
            "study_notes": study_notes.model_dump(),
            "chunk_seconds": chunk_seconds,
            "chunk_overlap_seconds": chunk_overlap_seconds,
            "indexed_at": indexed_at,
        }
        self._meta_path(video.video_id).write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
        return indexed_at

    def load_video_record(self, video_id: str) -> dict[str, Any] | None:
        path = self._meta_path(video_id)
        if not path.exists():
            return None
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except Exception:
            return None

    def list_indexed_videos(self) -> list[IndexedVideoSummary]:
        summaries: list[IndexedVideoSummary] = []
        for path in sorted(self._cache_dir.glob("*.json"), key=lambda p: p.stat().st_mtime, reverse=True):
            try:
                data = json.loads(path.read_text(encoding="utf-8"))
                vid = data["video"]
                summaries.append(
                    IndexedVideoSummary(
                        video_id=vid["video_id"],
                        title=vid.get("title", vid["video_id"]),
                        channel_title=vid.get("channel_title", "Unknown Channel"),
                        thumbnail_url=vid.get("thumbnail_url", ""),
                        duration_seconds=vid.get("duration_seconds"),
                        language=data.get("language", "en"),
                        language_name=data.get("language_name", "English"),
                        is_generated=bool(data.get("is_generated", False)),
                        chunk_count=len(data.get("chunks", [])),
                        indexed_at=data.get("indexed_at", ""),
                    )
                )
            except Exception:
                continue
        return summaries

    def count_indexed_videos(self) -> int:
        return len(list(self._cache_dir.glob("*.json")))

    def hydrate_demo_seed(self, seed_dir: Path) -> int:
        """Copy bundled showcase videos into cache and index them in ChromaDB on fresh cloud deploys."""
        if not seed_dir.exists():
            return 0
        hydrated = 0
        for src in sorted(seed_dir.glob("*.json")):
            dest = self._cache_dir / src.name
            if not dest.exists():
                shutil.copy2(src, dest)
            try:
                data = json.loads(dest.read_text(encoding="utf-8"))
                vid = data["video"]["video_id"]
                existing = self._collection.get(where={"video_id": vid}, include=[])
                if not existing.get("ids"):
                    chunks = [TranscriptChunk(**c) for c in data.get("chunks", [])]
                    self.index_chunks(vid, chunks)
                    hydrated += 1
            except Exception:
                continue
        return hydrated

    def index_chunks(self, video_id: str, chunks: list[TranscriptChunk]) -> None:
        # Remove any existing chunks for this video so re-indexing or language switching is clean
        self.delete_video_chunks(video_id)
        if not chunks:
            return

        ids = [c.chunk_id for c in chunks]
        documents = [c.text for c in chunks]
        metadatas = [
            {
                "video_id": c.video_id,
                "start_seconds": float(c.start_seconds),
                "end_seconds": float(c.end_seconds),
                "chunk_index": int(c.chunk_index),
                "text": c.text,
                "language": c.language,
                "language_name": c.language_name,
                "is_generated": bool(c.is_generated),
                "timestamp_label": format_timestamp(c.start_seconds),
            }
            for c in chunks
        ]

        # Batch upserts for very long podcasts (3+ hours)
        batch_size = 100
        for i in range(0, len(ids), batch_size):
            self._collection.upsert(
                ids=ids[i : i + batch_size],
                documents=documents[i : i + batch_size],
                metadatas=metadatas[i : i + batch_size],
            )

    def delete_video_chunks(self, video_id: str) -> None:
        try:
            self._collection.delete(where={"video_id": video_id})
        except Exception:
            pass

    def delete_video(self, video_id: str) -> bool:
        self.delete_video_chunks(video_id)
        path = self._meta_path(video_id)
        if path.exists():
            path.unlink()
            return True
        return False

    def query_chunks(self, video_id: str, query: str, top_k: int = 6) -> list[RetrievedSource]:
        """Hybrid vector + lexical retrieval scoped to video_id."""
        total_for_video = self._collection.get(where={"video_id": video_id}, include=[])
        available_count = len(total_for_video.get("ids", []))
        if available_count == 0:
            return []

        n_results = min(max(top_k * 2, 10), available_count)
        results = self._collection.query(
            query_texts=[query],
            n_results=n_results,
            where={"video_id": video_id},
            include=["documents", "metadatas", "distances"],
        )

        ids = results.get("ids", [[]])[0]
        docs = results.get("documents", [[]])[0]
        metas = results.get("metadatas", [[]])[0]
        dists = results.get("distances", [[]])[0]

        q_tokens = set(content_tokens(query))
        q_lower = query.lower().strip()

        scored: list[RetrievedSource] = []
        for cid, doc, meta, dist in zip(ids, docs, metas, dists):
            text = doc or str(meta.get("text", ""))
            vec_sim = max(0.0, 1.0 - float(dist))

            # Lexical + exact phrase boost improves precision for names, Hinglish terms & keywords
            lex_boost = 0.0
            if q_tokens:
                d_tokens = set(content_tokens(text))
                overlap = len(q_tokens & d_tokens)
                lex_boost += 0.45 * (overlap / max(len(q_tokens), 1))
                # Substring match catches inflections (e.g., "fail" <-> "failure", "failed")
                partial = sum(1 for qt in q_tokens if len(qt) >= 4 and qt[:4] in text.lower())
                lex_boost += 0.15 * (partial / max(len(q_tokens), 1))
            if len(q_lower) >= 4 and q_lower in text.lower():
                lex_boost += 0.25

            combined = min(0.99, vec_sim * 0.65 + lex_boost)
            start_s = float(meta.get("start_seconds", 0.0))
            end_s = float(meta.get("end_seconds", start_s + 45.0))
            scored.append(
                RetrievedSource(
                    chunk_id=cid,
                    start_seconds=round(start_s, 2),
                    end_seconds=round(end_s, 2),
                    timestamp_label=str(meta.get("timestamp_label") or format_timestamp(start_s)),
                    text=text,
                    score=round(combined, 3),
                )
            )

        scored.sort(key=lambda s: s.score, reverse=True)
        return scored[:top_k]


_rag_store: RAGStore | None = None


def get_rag_store() -> RAGStore:
    global _rag_store
    if _rag_store is None:
        _rag_store = RAGStore()
    return _rag_store
