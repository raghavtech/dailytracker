# Second Brain — how it works

The Second Brain turns everything a person saves in DailyTracker into a living, per-user
"brain": thoughts are neurons, links are synapses, attention spreads like activation,
memories fade and strengthen, the brain sleeps and dreams up new ideas, and you can talk
to it — out loud, with a face.

This document explains the major components, how they work, and the technology behind
each. Everything lives in two places:

- Backend: `backend/src/main/java/com/dailytracker/brain/` (Spring Boot 3.2, Java 17, SQLite)
- Frontend: `frontend/src/app/features/brain/` (Angular 17)

---

## At a glance

| Layer | What it does | Technology |
|---|---|---|
| Ingestion | Mirrors notes, memories, bookmarks, goals, to-dos and contacts into thoughts | JPA entity listeners, Spring transactional events, single-thread executor |
| Encoding | Turns text into meaning vectors | all-MiniLM-L6-v2 (quantized ONNX, 384-d) via LangChain4j — on-device |
| Linking | Connects thoughts by meaning, tags, people, co-activation | In-memory cosine search, SQLite |
| Consciousness | What's "on your mind" right now | Spreading activation, Hebbian learning, forgetting curve |
| Sleep | Nightly consolidation, regions, layout, brief | Spherical k-means, PCA (power iteration), Spring `@Scheduled` |
| Dreams | New ideas from partially overlapping memories | Candidate scoring + Claude or Ollama structured output |
| Generation | Naming, narrating, answering, organizing | Claude API (`anthropic-java` 2.62, `claude-opus-5`) or Ollama — opt-in per user |
| Self-knowledge | Facts about the user, date, due items | `SelfService` context block |
| Brain dump | Speech → reviewed items and facts | Web Speech API + model/heuristic organizer |
| Conversation | Hands-free spoken Q&A | Server-sent events, Web Speech API |
| Voice | Natural speech | Kokoro-82M (ONNX, `kokoro-onnx`) in a local Python process |
| Face | Lip-synced 3D person | TalkingHead 1.7 on three.js 0.180; Avaturn/AvatarSDK GLB models |
| Visualization | Anatomical 3D brain, neuron graphs | three.js (custom shaders, bloom), fsaverage5 cortex, force-graph |

---

## System overview

```mermaid
flowchart LR
  subgraph Sources["DailyTracker sections"]
    N[Notes] --- M[Memories] --- B[Bookmarks] --- G[Goals] --- T[To-dos] --- C[Contacts]
  end
  Sources -- "JPA @PostPersist/@PostUpdate/@PostRemove" --> L[BrainSourceListener]
  L -- "after commit" --> I[BrainIngestService<br/>brain thread]
  I --> E[EmbeddingService<br/>MiniLM ONNX]
  I --> K[BrainLinker / BrainGraph]
  K --> DB[(SQLite<br/>brain_* tables)]
  A[ActivationEngine] <--> DB
  S[SleepService<br/>nightly 03:30] --> DB
  S --> D[DreamService]
  D --> LLM{{LlmService<br/>Claude or Ollama}}
  S --> LLM
  API[BrainController<br/>REST + SSE] --> DB
  API --> A
  API --> LLM
  API --> V[SpeechService<br/>Kokoro Python]
  API --> AV[AvatarService]
  UI[Angular Brain page] <--> API
  UI --> SC[BrainScene<br/>three.js]
  UI --> TG[ThoughtGraph<br/>force-graph]
  UI --> F[AvatarFace<br/>TalkingHead]
```

### Life of a thought

1. **Save.** You create or edit a note. Hibernate fires `@PostPersist`/`@PostUpdate` on the entity; `BrainSourceListener` publishes a `BrainSourceEvent` snapshot.
2. **Encode.** After the transaction commits, `BrainIngestService` runs on the single brain thread: builds title + text + tags, embeds it (384-d unit vector), and saves a `Thought` in the **hippocampus** (no region yet).
3. **Link.** `BrainLinker` finds its nearest neighbours by meaning, shared tags and mentioned contacts, and creates or merges `Synapse` rows.
4. **Activate.** Editing counts as thinking about it: activation 1.0 spreads through the graph; recently co-active thoughts get a Hebbian link.
5. **Sleep.** At 03:30 (or *Sleep now*) links decay and prune, thoughts are re-clustered into regions, every thought gets a stable 3D position, and the hippocampus empties.
6. **Dream.** The brain fuses partially-overlapping memories into insights, which you can keep, dismiss, or turn into a to-do, goal or note.
7. **Fade or strengthen.** Each recall makes a memory stronger and more stable; untouched important memories surface under *Fading*.

---

## 1. Data model

All brain tables are created by Hibernate (`ddl-auto=update`) in the app's SQLite database.

| Table | Entity | Purpose |
|---|---|---|
| `brain_thoughts` | `Thought` | A neuron: source type/id, title, text (≤8000), tags, embedding (BLOB, 384×float32), region, strength, stability, recall count, last recall, salience, x/y/z position |
| `brain_synapses` | `Synapse` | One undirected link per pair (`from_id < to_id`): type, weight 0–1, fire count, last fired, human-readable reason |
| `brain_regions` | `Region` | Topic cluster: label, keywords, colour, slot (anchor in the brain), size, centroid vector |
| `brain_insights` | `Insight` | A dream's metadata: parent thoughts, why it's non-obvious, first step, score, novelty, status (NEW/KEPT/DISMISSED/ACTED), model used |
| `brain_events` | `BrainEvent` | Stream of consciousness: ENCODED, ACTIVATED, LINKED, DREAMT, CONSOLIDATED, FADING, FORGOTTEN (last 400 kept) |
| `brain_settings` | `BrainSettings` | Per user: provider (NONE/CLAUDE/OLLAMA), optional Claude key, Ollama model, theme sentence, morning brief, last sleep, saved activation map |
| `brain_self_facts` | `SelfFact` | What the brain knows about its owner: category, first-person statement, source (LEARNED/MANUAL), embedding |
| `brain_custom_avatars` | `CustomAvatar` | A user's uploaded face: name, stored GLB file, body type, voice, rig preset |

**Synapse types**, lowest to highest priority when two apply to the same pair: `SEMANTIC` (similar meaning) → `HEBBIAN` (thought about together) → `ENTITY` (shared tag or mentioned person) → `DERIVED` (dreamt from) → `EXPLICIT` (linked by you). Only SEMANTIC and HEBBIAN links decay.

---

## 2. Ingestion and encoding

**What it does:** keeps the brain in sync with the six source sections without any extra work from the user.

**How it works**
- The six entities (`Note`, `MemoryItem`, `Article`, `Goal`, `Todo`, `Contact`) implement `BrainSource` (`brainTitle`, `brainText`, `brainTags`, `brainSalience`) and carry `@EntityListeners(BrainSourceListener.class)`.
- `BrainIngestService.onSourceChanged` is a `@TransactionalEventListener` + `@Async("brainExecutor")`, so embedding never slows a save.
- Unchanged content is detected by a SHA-256 content hash (written only after linking completes, so a retried ingest re-links).
- A user's brain is **backfilled** the first time they open the Brain page, then consolidated with one sleep.
- `brainExecutor` is a **single thread** with an unbounded queue: changes apply in order and SQLite never sees two brain writers. A task decorator retries up to 4 times when SQLite reports "database is locked" (request threads still write too).

**Technology**
- Embeddings: `langchain4j-embeddings-all-minilm-l6-v2-q` 1.20 — the quantized all-MiniLM-L6-v2 sentence model running in ONNX Runtime inside the JVM; the model ships in the jar. Vectors are normalized so dot product = cosine.
- `BrainIndex`: per-user in-memory map of vectors; brute-force cosine search (milliseconds for tens of thousands of thoughts — no vector database).

**Key numbers**
| | |
|---|---|
| Embedding size | 384 dimensions |
| Semantic link | top 8 neighbours with cosine ≥ 0.38; weight = clamp((sim − 0.3) / 0.5, 0.15, 1) |
| Tag link | weight 0.4 + 0.12 per extra shared tag (max 0.75); tags used by >12 thoughts ignored |
| Person link | contact's full name appears in the text → weight 0.65 |
| New thought | strength 0.2 + 0.5·salience, stability 2 + 6·salience days |
| Salience | pinned memory 0.7 · active goal 0.65 · high to-do 0.6 · favourite bookmark 0.55 · contact 0.45 · note 0.35 · done to-do 0.2 |

**Files:** `BrainSource`, `BrainSourceListener`, `BrainIngestService`, `EmbeddingService`, `BrainIndex`, `BrainLinker`, `BrainGraph`, `Vectors`, `config/AsyncConfig`.

---

## 3. Consciousness (activation)

**What it does:** models what's on your mind right now — the working memory shown in the Consciousness card and the glowing neurons.

**How it works — spreading activation** (`ActivationEngine`)
- Touching a thought (opening, editing, asking about it) sets its activation to 1.0.
- Energy spreads to neighbours for **3 hops**: `add = energy × weight × 0.5 / √degree` (the degree term stops hubs dominating).
- Activation decays with a **6-hour half-life**, computed lazily.
- **Working memory** = the 7 most active thoughts above 0.12.
- The activation map lives in memory and is saved to `brain_settings` every 3 minutes and on shutdown.

**Hebbian learning** — "thoughts that fire together wire together": when you touch a thought, it's linked to up to 5 thoughts you touched in the last 30 minutes (new HEBBIAN link 0.3, existing link `w += 0.1·(1 − w)`).

**Ambient context** — once a day, to-dos due within 3 days (0.55), active goals (0.4) and pinned memories (0.35) enter consciousness on their own.

**Theme sentence** (`ConsciousnessService`) — when a model is enabled, one sentence narrating the thread connecting the top thoughts, regenerated when the top 3 change (at most every 10 minutes). Otherwise a rule-based sentence from region names.

---

## 4. Memory strength and the forgetting curve

- **Retrievability** `R = e^(−days since last recall / stability)` (Ebbinghaus).
- Each **recall** (at most every 30 minutes) adds `0.12·(1 − strength)`; stability ×1.8 if at least a day has passed since the last recall (the spacing effect), ×1.1 otherwise, capped at 365 days.
- A thought is **fading** when strength ≥ 0.4 and R < 0.3. Opening it counts as a recall.

---

## 5. Sleep (nightly consolidation)

**What it does:** the brain's maintenance cycle — `SleepService`, cron `0 30 3 * * *` (configurable), or *Sleep now*.

**Steps**
1. **Synaptic decay:** HEBBIAN links, and SEMANTIC links between two fading memories, lose 5% weight unless fired in the last 24 h; links under 0.12 are pruned.
2. **Regions:** spherical k-means over all embeddings, k = round(√(n / 2.5)) clamped to 2–12, deterministic k-means++ seeding, up to 40 iterations.
3. **Stable identity:** each new cluster is matched to yesterday's region when centroids are ≥ 0.7 similar, keeping its id, colour, name and place.
4. **Placement:** new regions take one of 12 anchor "slots" (frontal, parietal, temporal, occipital, prefrontal, motor, per hemisphere), chosen so similar regions sit closer and all regions spread out.
5. **Naming:** distinctive keywords by TF-IDF; with a model enabled, one short call per region for a 1–3 word label (per-region calls because small local models mix up cluster indices).
6. **Layout:** each thought is placed around its region's anchor along the cluster's three principal directions (PCA by power iteration), so layouts are deterministic and stable night to night.
7. **Dreams** (below), **fading** events, a **morning brief** (model), and event trimming.

---

## 6. Dreams

**What it does:** generates genuinely new ideas by fusing two of your memories that *partially* overlap — near-duplicates produce nothing new, unrelated pairs produce nonsense.

**Candidate scoring** (`DreamService`) over the 1,200 strongest thoughts:

```
score = sweetSpot(cosine, centre 0.33 ± 0.2)
      × √(max(0.15, strengthA) × max(0.15, strengthB))
      × 0.45 if same region
      × (1 + 0.4 × (activationA + activationB))
      × 0.6 if already linked
      × 0.6 per contact, 0.85 per to-do
      × 1.15 if either is fading
      × 1.25 if they share a neighbour but aren't linked (open triad)
```

The best pairs (each thought used once per night) go to the model with a system prompt asking for one fusion that depends on both memories, returned as structured output: `title`, `idea`, `whyNonObvious`, `firstStep`, `score` (1–5).

**Filters:** nightly keeps score ≥ 3 (on-demand *Dream from here* ≥ 2); rejects ideas ≥ 0.86 similar to any existing thought or ≥ 0.78 to an earlier dream. Rejected pairs aren't retried that session.

**Result:** an `INSIGHT` thought with DERIVED links to both parents. Feedback: **Keep** (strengthens it and its parents), **Dismiss** (forgets it; the pair is never dreamt again), **→ To-do / Goal / Note** (creates the item and links it to the dream).

---

## 7. Generation layer (Claude or Ollama)

`LlmService` is the only place models are called. Each user chooses in ⚙ settings:

| Provider | How | Used for |
|---|---|---|
| **Off** | Nothing leaves the server; rule-based fallbacks everywhere | — |
| **Claude** | Official `anthropic-java` SDK 2.62, model `claude-opus-5` (`DT_CLAUDE_MODEL`). Typed structured output via `outputConfig(Class)`; answers streamed with `createStreaming`; server-side refusal fallbacks enabled (`fallbacks: "default"`) | Dreams, region names, themes, briefs, answers, organizing brain dumps |
| **Ollama** | HTTP `POST /api/chat` with a JSON schema generated from the Java record (`format`), NDJSON streaming for answers | Same, fully local |

Keys: a personal Claude key (stored in `brain_settings`, never returned by the API) or the server's `ANTHROPIC_API_KEY`.

---

## 8. Self-knowledge and brain dumps

**Self-knowledge** (`SelfService`, the *You* tab)
- Facts in 9 categories: identity, place, work, family & people, health, likes & habits, routine, values, other.
- A new fact replaces an existing one in the same category when they're ≥ 0.8 similar (so "I live in Austin" updates "I live in Pasadena").
- Every conversation gets a **context block**: current date and time in the browser's timezone, the account name, all facts, open to-dos due within 7 days, and active goals.

**Brain dump** (`BrainDumpService`, 🎙 Brain dump)
1. The browser transcribes speech live (Web Speech API, continuous mode, auto-restarts across pauses).
2. *Organize*: the model splits the ramble into items (THOUGHT, TODO with due days, NOTE, MEMORY, GOAL) plus self-facts. Rule-based safety nets merge in regex-found facts, infer categories from wording, and drop items that merely restate a fact (≥ 0.72 similar). With no model, a heuristic splits unpunctuated speech on clause cues and strips filler.
3. The user reviews and edits everything; *Save* creates real to-dos, notes, memories and goals (which then flow into the brain), quick thoughts, and facts.

---

## 9. Conversation

- **Endpoints:** `POST /api/brain/ask` (complete answer) and `POST /api/brain/ask/stream` — server-sent events over POST: `sources` (closest thoughts) → `delta` chunks → `done` / `error`. Streams run on a separate `chatExecutor` so slow models never block brain work.
- **Grounding:** top 8 thoughts by meaning (cosine ≥ 0.25) + the self context block + the last 4 exchanges.
- **Frontend:** `BrainService.askStream` reads the stream with `fetch` + `ReadableStream`; `SentenceStream` releases each complete sentence to the voice immediately, so speech starts before the answer is finished.
- **Hands-free loop:** tap 🎙 → listen (single utterance) → answer aloud → listen again 400 ms after speech ends. Ends on a short goodbye phrase ("bye", "that's all"), *End*, or two silent listening turns (~15 s). Tapping 🎙 while it speaks interrupts.
- **Without a model:** date/time, "who am I", and "closest thoughts" answers.

---

## 10. Voice

**Natural voice** (`SpeechService`)
- **Kokoro-82M** (Apache-2.0), run by `kokoro-onnx` 0.6.1 in a Python virtual environment installed by `backend/tts/setup.sh` into `backend/data/tts`.
- One long-lived process (`resources/tts/kokoro_server.py`) talks to Java over a JSON-lines stdin/stdout protocol, so the model loads once. Output is 24 kHz mono WAV; the last 60 clips are cached.
- 27 English voices (American/British, female/male); default *Heart*. Per-device voice and speed in ⚙ settings.
- Typical latency on an M3 Pro: ~0.7 s for a 3-second sentence.

**Fallback:** `Speaker` uses the browser's `speechSynthesis`, ranking premium/enhanced/natural voices first and excluding novelty voices.

**Listening:** the Web Speech API. Browsers only allow the microphone on `localhost` or HTTPS, and Chrome/Edge transcribe in their cloud.

---

## 11. Talking face (avatar)

- **TalkingHead** 1.7 (MIT, by met4citizen) renders a rigged 3D person on three.js 0.180 with blinking, breathing, head movement and eye contact.
- `AvatarFace` implements the same `VoiceOutput` interface as the voice: each sentence's Kokoro WAV is decoded into an `AudioBuffer` and passed to `speakAudio` with **approximate word timings** (silence-trimmed audio span shared out by word length, pauses after punctuation). TalkingHead's English lip-sync rules convert words to visemes; `speakMarker` signals the end of speech.
- Built-in faces **Ava** (Avaturn) and **Max** (Avatar SDK) are downloaded by `setup.sh` (free for non-commercial use).
- **Custom faces:** users upload a GLB (≤ 80 MB). `GlbInspector` reads only the GLB's JSON chunk and requires an `Armature` root, the humanoid bones TalkingHead poses (fingers, eyes and toes included), the 15 Oculus visemes and blink shapes, and no Draco compression — and explains exactly what's missing. Faces are private to the uploader.

---

## 12. Brain visualization

**Level 0 — the 3D brain** (`BrainScene`, `brain-anatomy.ts`)
- **Cortex:** FreeSurfer's *fsaverage5* average brain (pial surface + sulcal depth), redistributed by nilearn (BSD-3). `frontend/scripts/build-brain-mesh.py` bakes it into `assets/brain/cortex.bin`: 20,484 vertices, 40,960 triangles, 500 KB, MNI coordinates converted to the scene frame.
- **Cerebellum and brainstem:** procedural meshes placed in MNI millimetres (folia ridges, vermis groove, pons bulge).
- **Tissue shader:** translucent additive rendering — fresnel rim glow, brighter gyral crowns, fine lines where folds turn; fades as the camera zooms in (distance 0.9–2.3) so neurons take over.
- **Neuropil:** 18,000 faint cells sampled area-weighted through the grey matter.
- **Neurons:** each thought is seated in the grey matter of its region's lobe (`CortexIndex.surfaceToward`, a direction-binned lookup of the outer cortex). A shader-drawn sprite gives each a soma and 5–7 tapering, forking dendrites, plus 3D dendrite line segments. Unconsolidated thoughts line up along both hippocampi.
- **Axons:** synapses are quadratic Bézier fibres (14 segments) pulled toward the brain's core in proportion to length, like white-matter tracts; signals travel along them away from the more active neuron.
- **Consciousness orb:** golden beams curve to working-memory neurons.
- **Rendering:** three.js 0.180 with `EffectComposer` + `UnrealBloomPass`; `OrbitControls` with zoom-to-cursor.

**Levels 1–2 — region and thought graphs** (`ThoughtGraph`)
- `force-graph` 1.47 (canvas) with custom node drawing: neuron soma, branching dendrites, activation halo, labels; curved links coloured by synapse type with directional particles on active links.

**Page** (`BrainComponent`): query-param navigation (`?region=`, `?thought=`) with a train-of-thought breadcrumb; events polled every 5 s, overview refreshed every 30 s while idle.

---

## REST API

All under `/api/brain`, session-authenticated and scoped to the current user.

| Method | Path | Purpose |
|---|---|---|
| GET | `/overview` | Stats, regions, thoughts (positions, activation), top 2,500 synapses, consciousness |
| GET | `/consciousness`, `/brief`, `/fading`, `/insights`, `/events?after=` | Mind panels and stream |
| GET | `/regions/{id}/graph`, `/thoughts/{id}`, `/thoughts/{id}/graph`, `/thoughts/search?q=` | Graph views and detail |
| POST | `/thoughts` · DELETE `/thoughts/{id}` | Capture or forget a quick thought / dream |
| POST | `/thoughts/{id}/activate`, `/thoughts/{id}/dream` | Recall; dream from a thought |
| POST · DELETE | `/synapses`, `/synapses/{id}` | Link or unlink |
| POST | `/insights/{id}/feedback` | KEEP · DISMISS · TODO · GOAL · NOTE |
| POST | `/sleep` | Consolidate now |
| POST | `/ask`, `/ask/stream` | Conversation (JSON or SSE) |
| POST | `/dump`, `/dump/commit` | Organize and save a brain dump |
| GET · POST · PUT · DELETE | `/self`, `/self/{id}` | Self-facts |
| GET · POST | `/voice`, `/voice/speak` | Voices; synthesize WAV |
| GET · POST · PUT · DELETE | `/avatars`, `/avatars/{id}`, `/avatars/{id}/model` | Faces and uploads |
| GET · PUT | `/settings` | Provider, key, Ollama model |

---

## Configuration and setup

| Property / env var | Default | Purpose |
|---|---|---|
| `ANTHROPIC_API_KEY` | — | Server-wide Claude key |
| `DT_CLAUDE_MODEL` | `claude-opus-5` | Claude model |
| `DT_OLLAMA_URL` / `DT_OLLAMA_MODEL` | `http://localhost:11434` / `llama3.2` | Ollama server and default model |
| `DT_BRAIN_SLEEP_CRON` | `0 30 3 * * *` | Nightly sleep |
| `DT_TTS_DIR` | `./data/tts` | Voice model, Python venv, avatars (set by `start.sh`) |
| `DT_DEMO_USER` | `false` | Create the demo account `iris` (fictional polymath) |

- **Voice and faces:** run `backend/tts/setup.sh` once (Python venv + Kokoro model ~340 MB + two avatars ~26 MB), then restart. Delete `backend/data/tts` to remove.
- **Rebuild the cortex asset:** `python3 frontend/scripts/build-brain-mesh.py <dir with fsaverage5 GIFTI files>`.
- **Frontend changes** need `mvn -Pprod clean package` and a restart to appear on port 8080.

---

## Where data goes

| Feature | Runs | Leaves the server? |
|---|---|---|
| Embeddings, linking, activation, sleep, layout | Backend | No |
| Dreams, names, themes, answers, brain-dump organizing | Claude **or** Ollama **or** off | Only with Claude (text of the thoughts involved) |
| Speech recognition | Browser | Chrome/Edge send audio to their cloud |
| Natural voice | Backend (Kokoro) | No |
| Avatar rendering | Browser | No |

---

## Known limits

- Microphone features need `localhost` or HTTPS.
- A small local model (e.g. Llama 3.2 3B) gives uneven dream quality and region names; Claude is noticeably better.
- Lip-sync timings are approximate (no phoneme timestamps from Kokoro ONNX).
- SQLite serializes writers; brain tasks retry on lock, request-thread writes can still occasionally fail.
- Built-in avatars are free for non-commercial use only.
- A personal Claude key is stored unencrypted in SQLite; prefer `ANTHROPIC_API_KEY` on the server.
