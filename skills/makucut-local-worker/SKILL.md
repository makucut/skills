---
name: makucut-local-worker
description: Configure, verify, and operate a Makucut Local Worker using shell-independent credentials, provider calibration, and zero-cost diagnostics. Use when the user asks about Local Worker setup, local models, provider keys, local generation, doctor/inventory/status, or differences between Local Worker and the Makucut Creator CLI.
---

# Makucut Local Worker

For setup, a targeted first frame and interrupted uploads, use the [product guide](https://makucut.com/guide#local-worker) or [中文使用指南](https://makucut.com/zh/guide#local-worker) on the active site. Checking a connection does not authorize a job.

Local Worker executes supported Makucut jobs on the user's machine. It claims jobs
from `https://makucut.com`, calls the configured local provider, and uploads the
result back to Makucut. Supported intermediate jobs include `asset_image`,
`shot_first_frame`, `shot_last_frame`, `voice`, `subtitles`, and `music`, subject
to the worker config and installed provider adapters.

Local Worker does not decide how a work is edited. Use `makucut-creator` for the
Creator CLI and Agent API operations such as creating works, editing units and
shots, uploading local media, and exporting a video pack.

## Credentials and non-secret config

Use two separate private files. Never put secrets in the repository, logs, chat,
service definitions, or work data.

- `~/.config/makucut/local-worker.json`: non-secret worker config, including
  `baseUrl`, `provider`, `allowedJobTypes`, `concurrency`, `pollMs`, and `logFile`.
- `~/.config/makucut/local-worker.env`: Worker Token and provider keys. Keep mode
  `0600`. The Worker reads this file itself; it does **not** run `.zshrc`, `.envrc`,
  or shell startup files.

Precedence: variables already present in the launch process override values in
`local-worker.env`. To make tests independent of an interactive shell, pass
`--credentials-file <path>` and set the required variables in that file or in the
launch process explicitly.

Required worker credential:

```dotenv
MAKUCUT_WORKER_TOKEN=mc_wrk_...
```

Provider credentials are provider-specific. Examples:

```dotenv
DASHSCOPE_API_KEY=...
TOKENHUB_API_KEY=...
ARK_API_KEY=...
OPENROUTER_API_KEY=...
```

A `mc_wrk_` Worker Token is not a Creator delegation token. A `mc_dlg_` token is
for `makucut-creator` and the Agent API, not for Local Worker authentication.

## Environment variables used by this build

The worker does not read all provider environment variables that a shell may define.
Known important names:

| Purpose | Variable |
| --- | --- |
| Worker API | `MAKUCUT_WORKER_TOKEN` |
| DashScope key | `DASHSCOPE_API_KEY` |
| DashScope endpoint used by Local Worker | `DASHSCOPE_ENDPOINT` |
| Token Plan credential alias in examples | `ANTHROPIC_AUTH_TOKEN` |
| DashScope image model | `DASHSCOPE_IMAGE_MODEL` |
| DashScope text model | `DASHSCOPE_TEXT_MODEL` or `DASHSCOPE_MODEL` |
| DashScope TTS model | `DASHSCOPE_TTS_MODEL` |
| DashScope ASR model | `DASHSCOPE_ASR_MODEL` |
| OpenRouter key | `OPENROUTER_API_KEY` |
| OpenRouter text model | `OPENROUTER_TEXT_MODEL` or `OPENROUTER_MODEL` |
| TokenHub key | `TOKENHUB_API_KEY` |
| Ark key | `ARK_API_KEY` |

A variable named `DASHSCOPE_BASE_URL` is not read by the worker. If the user sets
only that variable, the worker still uses its default. Map the intended endpoint
to `DASHSCOPE_ENDPOINT` explicitly. Then run `local-models` and a real
calibration call, because Local Worker routes different capabilities through
different transports.

Token Plan has two different API families. Check `https://platform.qianwenai.com/docs/llms.txt`
before choosing an endpoint:

- Text generation works through OpenAI-compatible `/chat/completions` and may
  also work through `/responses` under
  `https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1`.
- Image, video, TTS, and ASR use Token Plan native service endpoints. Image
  generation uses `POST https://token-plan.maas.qianwenaiapi.com/api/v1/services/aigc/multimodal-generation/generation`.
  The request body uses `model`, `input.messages[0].content[0].text`, and
  `parameters.size` such as `1024*1024`. Read the generated image URL from
  `output.choices[0].message.content[0].image` and download it immediately.
- TTS uses `POST https://token-plan.maas.qianwenaiapi.com/api/v1/services/audio/tts/SpeechSynthesizer`
  with `model`, `input.text`, `input.voice`, `input.format`, and
  `input.sample_rate`. The audio URL is in `output.audio.url`, with expiry in
  `output.audio.expires_at` and billable characters in `usage.characters`.
- ASR uses the native multimodal generation endpoint with
  `model=qwen-audio-3.0-asr-flash`,
  `input.messages[0].content[0].type=input_audio`, and
  `input_audio.data` as a Base64 data URI such as
  `data:audio/mpeg;base64,...`. Set `parameters.format` to the source format.
  Read recognized text from `output.text` and duration from `usage.duration`.
- Video submissions use `POST https://token-plan.maas.qianwenaiapi.com/api/v1/services/aigc/video-generation/video-synthesis`
  with `Authorization: Bearer ...` and `X-DashScope-Async: enable`. Poll
  `GET https://token-plan.maas.qianwenaiapi.com/api/v1/tasks/{task_id}`.
  HappyHorse defaults are `resolution=720P`, `ratio=16:9`, and `duration=5`.
  Never submit a video job without explicit approval of model, count, and cost.
- The public OpenAI-compatible image endpoint
  `https://maas.qianwenaiapi.com/compatible-mode/v1/images/generations` uses a
  different host and a lowercase `x` size such as `1024x1024`. A Token Plan key
  may return `401 invalid_api_key` on that public host while working on the
  token-plan host.

Do not use an OpenAI-compatible `/images/generations` failure on the token-plan
host to conclude that the image model is unavailable. The Token Plan native
endpoint must be checked first. A `400 url error, please check url` from
`/compatible-mode/v1/images/generations` on the token-plan host means the wrong
protocol family was used for this account.

## Adapter layers

Keep three concerns separate:

1. Provider adapter: a vendor protocol family such as DashScope, TokenHub, Ark,
   MiniMax, Cloudflare, or ComfyUI. This belongs in `@makucut/provider-adapters`.
2. Channel variant: a different endpoint family, authentication mode, model
   catalog, or response shape under the same vendor. Token Plan is a DashScope
   channel variant. Its text calls are OpenAI-compatible, while image, TTS, ASR,
   and video calls use native service endpoints. Detect or configure the channel
   inside the DashScope adapter, rather than adding a separate `tokenplan`
   provider unless the vendor contract is genuinely different.
3. Worker capability mapping: convert the unified provider result into a
   `LocalWorkerProvider` job type and validated `GeneratedProviderAsset`. This
   belongs in `packages/local-worker/src/providers`.

The current DashScope adapter already uses native endpoints for image
generation, TTS, and synchronous ASR. The main adapter gaps found in this
calibration are channel detection from the Token Plan endpoint, channel-specific
default models, a real provider calibration command, and surfacing video
capability to Local Worker when the protocol and job type are added.

Configuration fallback caveat: in the current build, setting `*_TEXT_MODEL` can
also affect the displayed/default voice model because the text value is used as
a fallback for voice when no `*_TTS_MODEL` is set. Set every capability model
explicitly during calibration.

## First-run sequence

From the Makucut repository root:

```bash
pnpm --filter @makucut/local-worker build
node packages/local-worker/dist/cli.js init
chmod 600 ~/.config/makucut/local-worker.env
```

Fill `local-worker.json` and `local-worker.env`, then verify:

```bash
node packages/local-worker/dist/cli.js doctor
node packages/local-worker/dist/cli.js inventory
node packages/local-worker/dist/cli.js inventory --upload
node packages/local-worker/dist/cli.js local-models
node packages/local-worker/dist/cli.js status
```

Expected:

- `doctor` confirms Node, config, Worker Token, membership, provider key presence,
  and temp dir.
- `inventory` reports provider presence and static capabilities with no secrets.
- `inventory --upload` stores a sanitized snapshot in Makucut for 15 minutes.
- `local-models` reports registered providers, capabilities, and effective models.
- `status` reads local worker JSONL events. It reports `available: false` until the
  worker has actually started at least once.

`doctor` and `inventory` do not validate provider key balance or live provider
authentication. A provider with `keyPresent: true` can still return HTTP 401.
Run a separate render or read-only calibration call before relying on a provider.

## Provider calibration

Calibrate before assigning a provider to production jobs.

1. Check account identity only with the documented account token. Never print the
   token.
2. Check provider key presence through `inventory` and `local-models`.
3. Verify the endpoint with a low-cost or read-only request:
   - DashScope-compatible endpoints: `GET /models` on the exact configured host.
   - Text: one small request through `/chat/completions`; also check `/responses`
     when the integration uses the response API.
   - Token Plan images: use the native multimodal generation endpoint, not
     `/compatible-mode/v1/images/generations`. Use `size: "1024*1024"` and do
     not print signed URLs.
   - TTS: synthesize one short sentence and download the returned audio URL.
   - ASR: send a short local audio file as a Base64 data URI to the native
     multimodal generation endpoint.
   - Video: review documentation and configuration only until the user approves
     a real generation.
   - Music: one short generation only if a music model exists and is approved.
4. Record endpoint, model, task, HTTP status, and error code. Do not record keys,
   signed URLs, cookies, or raw provider responses containing secrets.
5. Re-run `local-models` with the explicit environment overrides and confirm each
   capability shows `source: override` when it is not using a preset default.

For the response API, verify whether the endpoint supports:

```http
POST {DASHSCOPE_ENDPOINT}/responses
```

A valid text calibration request can use `model`, `input`, and
`text.format.type = "json_object"`. The current Local Worker text adapter uses
`/chat/completions`; both endpoints may be valid, but only the adapter's endpoint
proves Local Worker text compatibility.

When an endpoint returns `400 url error, please check url` or `401
invalid_api_key` from `/compatible-mode/v1/images/generations`, do not treat it
as a provider-key failure. Check whether the account uses Token Plan native
image endpoints, and report the host and endpoint family with status codes.

## Verified Token Plan capability matrix

Recorded from live calibration with the user's Token Plan key. Re-run checks
before relying on this matrix if the key, endpoint, or model configuration has
changed.

| Capability | Result | Request path | Model | Evidence |
| --- | --- | --- | --- | --- |
| Text | Pass | `/compatible-mode/v1/chat/completions` and `/responses` | `qwen3.8-flash` | HTTP 200 |
| Local Worker basic text | Pass | Local Worker adapter | `qwen3.8-flash` | `basic-text` returned `{"status":"ok"}` |
| Image | Pass | Native multimodal generation | `qwen-image-3.0-pro` | HTTP 200, one 1024x1024 image downloaded |
| TTS | Pass | Native `SpeechSynthesizer` | `qwen-audio-3.0-tts-plus` | HTTP 200, MP3 downloaded |
| ASR | Pass | Native multimodal generation | `qwen-audio-3.0-asr-flash` | HTTP 200, transcript matched source text |
| Video | Unverified | Native async video task API | Not submitted | Endpoint documented only; user approval required |

For a zero-cost smoke check of local image and audio files, inspect file type
and duration locally. Do not call a provider unless the user explicitly asks
for a live calibration.

## Running jobs

After calibration:

```bash
node packages/local-worker/dist/cli.js run --once
```

Use a bounded foreground run only with explicit approval for the selected models,
job count, and cost source. `run` claims real jobs. Do not leave it running only to
make `status` look healthy. Stop it with SIGINT or SIGTERM after verification.

Use `fake` provider or no live generation when testing only the claim/upload path.
Real provider generation requires the user to approve model, count, and cost.

## Known issues to report

- `doctor` may print a Worker Token ID. Treat that as a redaction issue.
- `inventory` and `doctor` do not verify provider key validity or balance.
- `DASHSCOPE_BASE_URL` is not a worker variable; use `DASHSCOPE_ENDPOINT`.
- A text model override can leak into the voice model display.
- `local-worker.env` stores raw dotenv values and does not expand shell commands.
