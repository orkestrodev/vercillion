# Console App Router (`console/app`)

## Overview
Next.js 15 App Router root layout, dashboard entry page, and server-side API route handlers.

## Interface
- `[layout.tsx:metadata]` Page title and description metadata.
- `[layout.tsx:RootLayout]` Root HTML layout wrapping all application pages.
- `[page.tsx:HomePage]` Root page rendering `<SovereignFinOpsDashboard />`.
- `api`: [./api/README.md](./api/README.md) - Server-side API route handlers (`/api/approvals`, `/api/summary`, `/api/voice`).

## Invariants
- `[layout.tsx:RootLayout]` Wraps all pages in `<html lang="en"><body>{children}</body></html>`.
- `[page.tsx:HomePage]` Delegates all interactive dashboard state and API calls to `SovereignFinOpsDashboard`.

## Side Effects
- None (client-side network calls occur inside `SovereignFinOpsDashboard` on mount/interaction).

## Verification
- Run: `npm --prefix console run build`
