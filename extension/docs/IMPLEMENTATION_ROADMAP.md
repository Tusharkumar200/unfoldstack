# Implementation roadmap

Status on 2026-12-29: version 1.0.0 is built and packaged. It is not published.

## Phases

| Phase | Delivered | Status |
| --- | --- | --- |
| 1 Foundation | pnpm workspace, strict TypeScript, lint, tests, extension and page shells, typed messages | Done |
| 2 Scanner | Exclusions, secret masking, cache, JavaScript, TypeScript, Prisma, SQL, technology detection | Done |
| 3 Architecture engine | Validated model, endpoints, guards, entities, workflows, evidence and confidence | Done |
| 4 AI providers | Seven provider types, keys in SecretStorage, preview before sending, cancel | Built; no live service tried |
| 5 Core intelligence | Impact, drift, review rules, questions and explanations | Done; the AI parts share phase 4's limit |
| 6 Onboarding | Start-here report, reading order, document drafts | Done |
| 7 Visual studio | Twelve diagram types, six visual styles, symbols, editing with undo, search, source links | Done |
| 8 Exports | PNG, SVG, PDF, PPTX, GIF, Mermaid, Markdown, JSON | Done; slides of the example project checked in PowerPoint |
| 9 Claude Skill | Skill, references, templates, example, JSON checker | Built; not run inside Claude |
| 10 Hardening | Security review, packaging, notices, documentation | Done; publishing waits for the owner |
| 11 Draw | Boards made by hand, from text, or from an AI description; step-by-step player; exports | Done; no live AI service tried |

## Known issues

- NestJS global prefixes (`setGlobalPrefix`) and app-wide guards are not read.
- Dense diagrams have text of about 4 to 5 points on PowerPoint slides.
- Only the first workspace folder is analyzed.
- Only Windows has been tested.
- The first start after an install or update can be slower while antivirus software checks the new files. The AI bundle and libraries are read in the background to shorten this.
- A first scan of 3,000 files took about 16 seconds on the development computer; a cached scan took about 1 second.

## Before publishing

1. Create a Marketplace publisher and replace `unfoldstack` in `apps/vscode-extension/package.json`. The name is a placeholder.
2. Confirm the MIT license and the copyright holder in `LICENSE`.
3. Add a security contact to `docs/SECURITY.md` and a repository URL to the extension manifest.
4. Try each AI provider you intend to advertise with a real key: test the connection, ask one question, cancel one request.
5. Export a deck from a large project and look at every slide in PowerPoint.
6. Run the checks below on macOS and Linux.
7. Install the skill in Claude and use it on a real project.

## Later

- NestJS global prefix and app-wide guards
- Several workspace folders
- Python, then Java and PHP
- PowerPoint export split by module

## Resume work

From the repository root, with Node 22 or newer:

```sh
npx -y pnpm@12.31.0 install
npx -y pnpm@12.31.0 typecheck
npx -y pnpm@12.31.0 lint
npx -y pnpm@12.31.0 test
npx -y pnpm@12.31.0 run package
npx -y pnpm@12.31.0 test:ui
npx -y pnpm@12.31.0 test:vscode
```

`test:ui` needs Chrome and `test:vscode` needs VS Code. Run those two on their own, because a busy computer can make them time out. Then read [DECISIONS.md](DECISIONS.md) for the reasons behind the design.
