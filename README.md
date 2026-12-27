# YTify — YouTube RAG Study & Podcast Assistant

A full-stack AI study assistant built with **Next.js 16 (TypeScript, Tailwind CSS v4)** and **Python FastAPI + ChromaDB + Gemini Interactions API**. Search YouTube with live autocomplete, paste any video or playlist URL, extract English and Hindi/Hinglish transcripts, generate timestamped study notes, and ask questions across 5 study modes with clickable `[MM:SS]` citations that jump the embedded YouTube player straight to the cited second.

## Highlights

- **YouTube Search, Autocomplete & Playlists**: Live YouTube-style autocomplete (`GET /api/suggest`), YouTube Data API v3 search/playlists/metadata, and automatic oEmbed fallback for direct URLs.
- **Cross-Lingual Transcript & RAG Pipeline**: Uses `youtube-transcript-api` (manual & auto-generated **English, Hindi, and Hinglish** captions) with 45-second overlapping chunking stored in a persistent local **ChromaDB** vector store. Passes full timestamped transcripts to Gemini for videos up to 45k chars and merges AI-note timestamp anchors for longer podcasts so cross-lingual queries (`English ↔ Hindi/Devanagari`) never miss a moment.
- **Resilient 5-Key Gemini Pool**: Round-robin rotation across up to 5 Gemini API keys (`GEMINI_API_KEY`..`GEMINI_API_KEY_5`) with automatic cooldown and failover on `429`/quota/`401`/`5xx`/timeouts, plus safe health telemetry at `/api/health`.
- **5 Versatile Study Modes**: **Concise**, **Deep Dive**, **Action Plan**, **Quiz Me**, and **ELI5** — with inline clickable `[MM:SS]` badges, collapsible ChromaDB source scores, persistent chat history (`localStorage`), Copy, and Markdown export.
- **Cloud-Ready Demo Seed**: Bundles 3 pre-indexed showcase videos (`backend/demo_seed/`) that automatically hydrate into ChromaDB on startup, ensuring instant live demos on ephemeral free-tier hosting even when YouTube rate-limits cloud IPs.

## Quick Start (Local)

### 1. Backend (FastAPI + ChromaDB)

```bash
cd backend
cp .env.example .env   # add GEMINI_API_KEY (up to _5) and YOUTUBE_API_KEY
uv venv .venv --python 3.12
uv pip install --python .venv/bin/python -r requirements.txt
.venv/bin/uvicorn app.main:app --reload --port 8000
```

### 2. Frontend (Next.js)

```bash
cd frontend
cp .env.local.example .env.local
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) (or run `./start.sh` to start both together).

## Deploying for Your Resume (Free Tier)

### Step 1: Push to GitHub

> If `frontend/.git` exists from `create-next-app`, remove it first (`rm -rf frontend/.git`) so `frontend/` commits cleanly as a normal folder instead of a submodule. Never commit `backend/.env` (already in `.gitignore`).

```bash
git init
git add .
git commit -m "Initial commit: PodStudy YouTube RAG Study Assistant"
git branch -M main
git remote add origin https://github.com/<your-username>/<your-repo>.git
git push -u origin main
```

### Step 2: Deploy Backend on Fly.io (Docker)

The backend includes [`backend/Dockerfile`](backend/Dockerfile) and [`backend/fly.toml`](backend/fly.toml) (configured for region `sin`, `auto_stop_machines = "stop"`, and `/api/health` checks).

```bash
cd backend
fly auth login          # sign in once
fly apps create podstudy-api   # or change `app = "..."` in fly.toml if taken
fly secrets set \
  YOUTUBE_API_KEY="your-youtube-key" \
  GEMINI_API_KEY="your-gemini-key" \
  CORS_ORIGINS="https://<your-vercel-app>.vercel.app"
fly deploy --ha=false
```

Copy your deployed backend URL (e.g., `https://podstudy-api.fly.dev`).

> **Tip:** To enable fallback keys later, pass `GEMINI_API_KEY_2=...` up to `_5` via `fly secrets set`.
> **Note on cloud IPs:** The 3 bundled videos in `backend/demo_seed/` hydrate into ChromaDB automatically on startup so recruiters always get an instant working demo.

### Step 3: Deploy Frontend on Netlify

[`netlify.toml`](netlify.toml) is already configured (`base = "frontend"`, `@netlify/plugin-nextjs`).

1. Go to [app.netlify.com](https://app.netlify.com) → **Add new site → Import an existing project** → select the `ytify` GitHub repo.
2. Add **1 Environment Variable**:
   - `NEXT_PUBLIC_API_URL` = `https://podstudy-api.fly.dev`
3. Deploy! (Backend CORS already allows `*.netlify.app`.)

## Resume Bullet Points (Ready to Copy)

- Built **YTify**, a full-stack YouTube RAG study assistant (**Next.js, TypeScript, Tailwind CSS, FastAPI, ChromaDB, Gemini API**) featuring live YouTube autocomplete, cross-lingual **English/Hindi/Hinglish** transcript indexing, and clickable `[MM:SS]` player citations.
- Engineered a **5-key Gemini API failover pool** with round-robin balancing and automatic `429`/error cooldowns plus hybrid vector + lexical ChromaDB retrieval across 45-second overlapping transcript windows (**~4–7s** query latency).
- Implemented **5 study modes** (*Concise, Deep Dive, Action Plan, Quiz Me, ELI5*), auto-generated chaptered notes with Markdown export, persistent per-video chat threads, and Dockerized startup seed hydration for zero-downtime cloud demos.

## Running Tests

```bash
cd backend && .venv/bin/pytest -v
npm --prefix frontend run lint && npm --prefix frontend run build
```
