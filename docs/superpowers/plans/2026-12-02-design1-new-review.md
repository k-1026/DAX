# Design1 latest-new review Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans for inline implementation and one branch review at the end.

**Goal:** Preserve the local design work on latest origin/new without local score recalculation or unrelated team regressions.
**Architecture:** Keep original _sc intact; transfer UI changes into codex/design1-new-review. Use the existing listing_score_detail RPC path from new.
**Tech Stack:** Next.js 16.4.6, React, TypeScript, existing Supabase RPCs.
**Spec:** User request in this chat: prepare latest-new design branch, separate local scoring, check build; no push/merge/deploy.

## Global Constraints
- No remote writes, DB migrations, secret commits, branch push, merge or deployment.
- Keep latest payment, notification, AI category and server action changes.
- Exclude local scoring engine, preview UI/tests, local OSM fallback and machine-specific build roots.
- Preserve original local files and a secret-free ZIP backup.

## Review Focus
- New formal score query remains after listing access checks.
- AI category flow and sentence-search-actions remain from latest new.
- No migrations or database privileges added or changed.
- Tutorial/search/map interactions still work after transfer.
- Build succeeds from isolated dependencies and normal config.

## Tasks
- [x] Back up 52 source changes without env files; fetch origin/new at 1a4b452.
- [x] Create managed worktree and codex/design1-new-review.
- [x] Baseline npm test (156) and npm run build pass.
- [x] Transfer UI and resolve shared-file differences using three-way comparison.
- [x] Remove local-only runtime paths; retain formal scoring detail and selected category.
- [x] Run tests/lint/TypeScript/build; UI smoke blocked by consent screen, documented for B.
- [x] Review complete diff, document B checks and create local review commit only.

## Rulings
- Original source is preserved rather than cleaned, because it is the user's working local demo.
- Local map fallback is excluded along with local scoring; configured Kakao remains authoritative.
- Official score detail introduced in new replaces the local preview instead of reverting that team work.
