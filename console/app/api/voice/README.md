# Voice Intent API Route (`console/app/api/voice`)

## Overview
Server-side Next.js Route Handler that forwards executive voice transcripts to Groq (`llama-3.1-8b-instant`) to extract structured approval intent without exposing `GROQ_API_KEY` to clients.

## Interface
- `[route.ts:POST]` Handles `POST /api/voice` accepting `{ transcript?: string }` and returning `{ status: 'ok', data }`.

## Invariants
- `[route.ts:POST]` Requires `GROQ_API_KEY` (HTTP `500` if missing) and non-empty trimmed `transcript` (HTTP `400` if invalid); returns HTTP `502` on upstream Groq non-OK responses.

## Side Effects
- `[route.ts:POST]` Sends outbound HTTP `POST` to `https://api.groq.com/openai/v1/chat/completions` authenticated with `GROQ_API_KEY`.

## Verification
- Run: `npm --prefix console run build`
