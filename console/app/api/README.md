# Console API Routes (`console/app/api`)

## Overview
Server-side Next.js App Router API endpoints backing the Executive FinOps Console.

## Subdirectories & Boundaries
- `approvals`: [./approvals/README.md](./approvals/README.md) - JWT-protected human-in-the-loop workflow approval signaling (`POST /api/approvals`).
- `summary`: [./summary/README.md](./summary/README.md) - Deterministic FinOps metrics read from PostgreSQL (`GET /api/summary`).
- `voice`: [./voice/README.md](./voice/README.md) - Server-side Groq voice-command intent parser (`POST /api/voice`).
