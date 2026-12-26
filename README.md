# ArchVision AI

From codebase to complete system design. ArchVision reads a project's source, draws the architecture it finds, and links every component back to the file and line that proves it.

It comes in two independent parts:

- **A VS Code extension** with an interactive architecture workspace
- **A Claude Skill** that does the same kind of analysis in Claude Code or Claude.ai, without the extension

Everything runs on your computer. There is no account, server, or telemetry. AI is optional and uses your own key.

## What it does

| Area | Details |
| --- | --- |
| Project scan | Files, imports, calls, endpoints with full paths, middleware, entities, technologies, outside services, environment variable names |
| Diagrams | System overview, modules, file structure, C4 context, containers and components, request sequence, authentication flow, API flow, entities, data flow, deployment |
| Visual styles | Six: Bright icons, Cloud tiles, Night 3D, Colour cards, Bold blocks, Blueprint. Exports use the style you see |
| Editing | Rename anything by double-clicking it, change symbols and colours, move, hide, add and connect components, undo and redo |
| Exploring | Search, zoom, filter by layer, highlight relationships, animate the flow, open source from any component |
| Change impact | Follows dependencies outward from your Git changes, with a path and confidence for each effect |
| Drift | Compares the code with an approved baseline, and finds docs that point at missing files or endpoints |
| Review | Eight built-in rules, plus your own in `.archvision/rules.json` |
| Project tour | A guided walk through the codebase for new developers |
| AI (optional) | Descriptions, change explanations, deeper review, and design of new systems |
| Exports | PNG, SVG, PDF, editable PowerPoint, animated GIF for sequences, Mermaid, Markdown, JSON |

Solid lines were found in code, dashed lines are inferred, and dotted lines are recommendations. Components you add yourself have a dotted outline, and your edits change only the drawing, never the analysis or your code. AI output is never shown as found in code.

## Requirements

- VS Code 1.100 or later
- Git, for change impact and baselines tied to a commit (optional)
- To build from source: Node.js 22 or later, and pnpm 12 (`npm install -g pnpm`, or put `npx -y pnpm@12.31.0` in place of `pnpm`)

## Install

The extension is not on the Marketplace yet. Build the package, then install it:

```sh
pnpm install
pnpm run package
code --install-extension archvision-ai.vsix
```

Open a project folder and run **ArchVision: Analyze Project** from the Command Palette. To try it on something small, open `examples/mern-application`, which has a few deliberate flaws to find.

## Development

```sh
pnpm install
pnpm build          # the page, then the extension
code --extensionDevelopmentPath=<path to this repository>/apps/vscode-extension examples/mern-application
```

After a change, run `pnpm build` and then **Developer: Reload Window** in that window.

| Command | What it checks |
| --- | --- |
| `pnpm typecheck` | Types, in every package |
| `pnpm lint` | ESLint |
| `pnpm test` | Unit and integration tests |
| `pnpm test:ui` | The built page in Chrome, against the real analysis engine (needs `pnpm build`) |
| `pnpm test:vscode` | The extension in a real VS Code window with a temporary profile (needs `pnpm build`) |

```
apps/vscode-extension     Extension host, worker, and packaging
apps/webview              React page
packages/shared           Data model, message contracts, secret masking
packages/project-scanner  File discovery and parsing
packages/architecture-engine  Graph, impact, drift, review, tour, documents
packages/ai-engine        AI providers, prompts, reply validation
packages/visual-engine    Views, layout, Mermaid, drawing
packages/export-engine    PNG, SVG, PDF, PowerPoint, GIF
claude-skill              The Claude Skill
examples                  Small projects used by the tests
```

Built with TypeScript, React, React Flow, ELK, GSAP, Tailwind CSS, Zod, Vite, esbuild, and Vitest. [docs/TECH_STACK.md](docs/TECH_STACK.md) has the reasons.

## Set up an AI provider

Run **ArchVision: Configure AI Provider**, choose a provider and model, save, and select **Add key**. VS Code asks for the key in its own window and stores it in your operating system's keychain.

| Provider | Key | Notes |
| --- | --- | --- |
| Anthropic Claude | Yes | Default model `claude-opus-5-6`. That model requires 30-day data retention; organizations with zero data retention can enter `claude-opus-5-5` |
| OpenAI, Google Gemini, Groq, OpenRouter | Yes | Choose a model with **Load models** |
| Ollama | No | Runs on your computer |
| OpenAI-compatible endpoint | If your server needs one | `https://`, or `http://` on this computer only |

Before any request, a dialog shows the destination, the model, the size, and the exact text. Nothing is sent until you approve it.

## Install the Claude Skill

The skill is the folder [claude-skill/archvision-architect](claude-skill/archvision-architect). It has no dependencies.

**Claude Code, for you:** copy the folder to `~/.claude/skills/archvision-architect`.

```sh
mkdir -p ~/.claude/skills && cp -r claude-skill/archvision-architect ~/.claude/skills/
```

```powershell
New-Item -ItemType Directory -Force "$HOME\.claude\skills" | Out-Null
Copy-Item -Recurse claude-skill\archvision-architect "$HOME\.claude\skills\"
```

**Claude Code, for a team:** copy it to `.claude/skills/archvision-architect` in the project and commit it.

**Claude.ai:** zip the `archvision-architect` folder itself, so the zip contains that folder, and upload it as a custom Skill in Claude's settings. Custom Skills need code execution to be turned on, and availability depends on your plan.

**From GitHub:** once this repository is published, others can clone it and copy the folder as above.

Then ask, for example, "Map the architecture of this project" or "What could this branch break?"

## Supported projects

JavaScript, TypeScript, JSX, and TSX source, with Prisma and SQL schemas. Express-style routers, Next.js (App Router and Pages Router), Mongoose, and constructor injection are understood in detail. Other JavaScript frameworks appear as files, imports, and calls.

The Claude Skill reads any language Claude can, and includes pointers for NestJS, Django, FastAPI, Spring, Laravel, and Rails.

## Security and privacy

- Source is parsed and never executed. Project configuration files are read as text.
- `.env*`, private keys, `.git`, and `node_modules` are always excluded. You can add more in `archvision.exclude`, and your root `.gitignore` applies too.
- Likely secrets are masked before text is stored or sent. This relies on patterns and can miss unusual formats, so read the preview.
- The page cannot read files, see keys, or reach the network. It can only ask the extension for a fixed list of validated operations.
- AI provider settings are user-level only, so a repository cannot redirect your code to another server.
- Git features stay off in untrusted workspaces.

[docs/SECURITY.md](docs/SECURITY.md) has the threat model.

## Limits

- Static analysis cannot see calls made through reflection, string names, generated code, or runtime configuration. Things it noticed but could not resolve are listed on the Overview.
- "No authentication middleware" means none was found on the route. A check inside the handler or in a proxy is not recognized.
- For NestJS, controllers and their guards are read, but a global prefix or an app-wide guard set at startup is not. Paths then lack the prefix, and routes can look unguarded.
- Impact is a prediction based on dependencies, not proof.
- A drawing shows at most 220 components and 300 links, and says how many it left out.
- Large diagrams have small text on PowerPoint slides. Export a single module for presentations.
- With several folders open, only the first is analyzed.
- AI providers have been tested against local stand-in servers, not yet against the live services.

## Roadmap

Planned and not available yet: Python, Java, and PHP source; several workspace folders; Marketplace listing. Status and next steps are in [docs/IMPLEMENTATION_ROADMAP.md](docs/IMPLEMENTATION_ROADMAP.md).

## Contributing

1. Read [docs/SYSTEM_ARCHITECTURE.md](docs/SYSTEM_ARCHITECTURE.md) and [docs/DECISIONS.md](docs/DECISIONS.md).
2. Add a test that fails without your change. Analyzer fixes usually belong in an example project plus a test in `packages/architecture-engine/test`.
3. Run `pnpm typecheck && pnpm lint && pnpm test`, and `pnpm test:ui` for page changes.
4. Never mark something as `detected` unless code proves it.

## Publish to the Marketplace

1. Create a publisher at <https://marketplace.visualstudio.com/manage> and set its id as `publisher` in `apps/vscode-extension/package.json`. The current value, `archvision`, is a placeholder.
2. Add a `repository` field to the same file, and remove `"private": true`.
3. Update `version` and `CHANGELOG.md`.
4. Run every check, then `pnpm run package`, and test it with `pnpm test:vscode <unpacked VSIX>/extension`.
5. Sign in with `npx vsce login <publisher>`, then run `npx vsce publish --packagePath ../../archvision-ai.vsix` from `apps/vscode-extension`. You can also upload the file on the publisher page.

## License

MIT, see [LICENSE](LICENSE). Bundled third-party software is listed in `dist/THIRD_PARTY_NOTICES.txt` inside the package.
