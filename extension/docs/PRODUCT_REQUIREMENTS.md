# Product requirements

## Purpose

Developers lose time rebuilding a mental picture of a system: when they join, before a risky change, and when the documents no longer match the code. UnfoldStack builds that picture from the source, keeps it tied to evidence, and shows when it goes out of date.

## Users

| User | Need |
| --- | --- |
| New team member | Understand a codebase without a personal walkthrough |
| Developer making a change | See what it can affect before review |
| Tech lead | Keep structure and documents in line with intent |
| Someone starting a system | Turn an idea into a first design they can question |

## Principles

1. Every claim is labelled: found in code, inferred, or recommended.
2. Evidence is one click away.
3. Useful without AI. AI adds explanation, never facts presented as found.
4. Local first. Nothing leaves the computer without a preview and an explicit approval.
5. No invented numbers. The page shows only what was counted.

## Requirements and status

| # | Requirement | Status |
| --- | --- | --- |
| 1 | VS Code extension with a React workspace | Done |
| 2 | Real scanning and technology detection | Done for JavaScript, TypeScript, Prisma, SQL |
| 3 | Structured, validated architecture model | Done |
| 4 | AI providers with secure key storage | Built for seven provider types; tested against local servers only |
| 5 | At least three diagram types | Done: twelve, plus an impact view |
| 6 | Source navigation from a diagram | Done |
| 7 | Change impact report | Done |
| 8 | Drift report | Done |
| 9 | Architecture review with editable rules | Done |
| 10 | Onboarding report | Done |
| 11 | Exports | Done: PNG, SVG, PDF, PPTX, GIF, Mermaid, Markdown, JSON |
| 12 | Design a system from an idea | Built; needs an AI provider, not tested with a live one |
| 13 | Independent Claude Skill | Built; its checker is tested, the skill has not been run inside Claude |
| 14 | Python, Java, and PHP source | Planned |

## Not goals

A hosted service, accounts, real-time collaboration, general code search, automatic code changes, and automatic edits to a project's documents.
