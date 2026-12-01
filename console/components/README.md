# Console UI Components (`console/components`)

## Overview
Client-side React components rendering the executive FinOps utilization table, human-in-the-loop ERP/CRM approval controls, and voice-command intent parser.

## Interface
- `[SovereignFinOpsDashboard.tsx:SovereignFinOpsDashboard]` Client component (`'use client'`) rendering cost-center metrics, Approve/Reject workflow actions, and voice transcript parsing.

## Invariants
- `[SovereignFinOpsDashboard.tsx:handleDecision]` Attaches `Authorization: Bearer <token>` only when `bearerToken.trim()` is non-empty and checks `res.ok` before parsing summary JSON.
- `[SovereignFinOpsDashboard.tsx:handleVoiceParse]` Skips `/api/voice` calls when `voiceTranscript.trim()` is empty.

## Side Effects
- `[SovereignFinOpsDashboard.tsx:SovereignFinOpsDashboard]` Calls `GET /api/summary` on mount, `POST /api/approvals` on decision clicks, and `POST /api/voice` on voice-command submission.

## Verification
- Run: `npm --prefix console run build`
