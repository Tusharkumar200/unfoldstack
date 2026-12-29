<p align="center">
  <img width="1280" height="640" alt="social-preview" src="https://github.com/user-attachments/assets/dd232002-9649-4fc1-903a-c493c1d90580" />
</p>

<h1 align="center">UnfoldStack</h1>

<p align="center"><strong>Your architecture, unfolded.</strong></p>

UnfoldStack is a VS Code extension that reads a project's source, draws the architecture it finds, and links every component back to the file and line that proves it.

Everything runs on your computer. There is no account, server, or telemetry. AI is optional and uses your own key.

![The flow moving through the system overview of a sample shop project](extension/docs/images/system-flow.gif)

- [Screenshots](#screenshots)
- [What it does](#what-it-does)
- [Quick start](#quick-start)
- [Using the extension](#using-the-extension)
- [AI providers](#ai-providers)
- [Folder structure](#folder-structure)
- [How it works](#how-it-works)
- [Development](#development)
- [Contributing](#contributing)
- [Security and privacy](#security-and-privacy)
- [Limits](#limits)
- [Publishing](#publishing)

## Screenshots

These show the sample shop project in [extension/test-fixtures/mern-application](extension/test-fixtures/mern-application), in dark mode with the **Cloud tiles** style.

### Request flow

One request, step by step, from the page to the database and outside services.

![Animated sequence diagram of POST /api/orders](extension/docs/images/request-flow.gif)

### System overview

The whole project on one page. Select **Animate flow** to see it move, as at the top.

![System overview in dark mode with Cloud tiles icons](extension/docs/images/system-overview.png)

### Component details

Select a component to see its evidence, open its source, or change how it looks.

![Selected controller with its colour, symbol, source link and dependencies](extension/docs/images/component-details.png)

### Project overview

Counts, findings, and technologies found in the code.

![Project overview with module and endpoint counts, findings and technologies](extension/docs/images/project-overview.png)

### Draw your own

A hand-made diagram on the dark board.

![Drawing board with a status dashboard diagram](extension/docs/images/drawing-board.png)

## What it does

| Area | Details |
| --- | --- |
| Project scan | Files, imports, calls, endpoints with full paths, middleware, entities, technologies, outside services, environment variable names |
| Diagrams | System overview, modules, file structure, C4 context, containers and components, request sequence, authentication flow, API flow, entities, data flow, deployment |
| Visual styles | Bright icons, Cloud tiles, Night 3D, Colour cards, Bold blocks, Blueprint. Exports use the style you see |
| Editing | Rename by double-clicking, change symbols and colours, move, hide, add and connect components, undo and redo |
| Draw | Make your own diagram by hand, from text, or from an AI description, then play it step by step |
| Exploring | Search, zoom, filter by layer, highlight relationships, animate the flow, open source from any component |
| Change impact | Follows dependencies outward from your Git changes, with a path and confidence for each effect |
| Drift | Compares the code with an approved baseline, and finds docs that point at missing files or endpoints |
| Review | Eight built-in rules, plus your own in `.unfoldstack/rules.json` |
| Project tour | A guided walk through the codebase for new developers |
| AI (optional) | Descriptions, change explanations, deeper review, design of new systems, **Fix with AI** for drawings |
| Exports | PNG, SVG, PDF, editable PowerPoint, animated GIF for sequences, Mermaid, Markdown, JSON |

Solid lines were found in code, dashed lines are inferred, and dotted lines are recommendations. Components you add yourself have a dotted outline. Your edits change only the drawing, never the analysis or your code.

## Quick start

### Requirements

| Tool | Version | Needed for |
| --- | --- | --- |
| VS Code | 1.100 or later | Running the extension |
| Node.js | 22 or later | Building from source |
| pnpm | 12 | Building from source. Install with `npm install -g pnpm`, or write `npx -y pnpm@12.31.0` wherever this file says `pnpm` |
| Git | Any recent | Change impact and baselines |
| Google Chrome | Any recent | Only for `pnpm test:ui` |

### Build and install

The extension is not on the Marketplace yet.

```sh
git clone https://github.com/Tusharkumar200/unfoldstack.git
cd unfoldstack/extension
pnpm install
pnpm run package
code --install-extension unfoldstack.vsix
```

## Using the extension

1. Open a JavaScript or TypeScript project folder.
2. Run **UnfoldStack: Analyze Project** from the Command Palette, or select the UnfoldStack icon in the Activity Bar.
3. Open **Architecture** and select a component to see its evidence and open its source.

| Command (all start with **UnfoldStack:**) | What it does |
| --- | --- |
| Open Workspace | Open the main panel |
| Analyze Project | Scan the folder |
| Generate Architecture, Generate ER Diagram, Generate Sequence Diagram | Open that diagram |
| Draw a Diagram | Start a drawing of your own |
| Analyze Change Impact | Show what your Git changes can affect |
| Detect Architecture Drift | Compare with the approved baseline |
| Review Architecture | Run the rules |
| Start Project Onboarding | Guided tour |
| Design a New System | Design from an idea (needs AI) |
| Export Documentation | Save documents and diagrams |
| Configure AI Provider | Choose a provider and add a key |

| Setting | Default | Meaning |
| --- | --- | --- |
| `unfoldstack.exclude` | Build output, dependencies, secret files | Files never read or sent, in `.gitignore` syntax |
| `unfoldstack.outputDirectory` | `.unfoldstack` | Where documents are saved |
| `unfoldstack.ai.provider` | `anthropic` | AI provider |
| `unfoldstack.ai.model` | empty | Model name |
| `unfoldstack.ai.baseUrl` | empty | Address for custom or self-hosted providers |

## AI providers

Run **UnfoldStack: Configure AI Provider**, choose a provider and model, save, and select **Add key**. The key is stored in your operating system's keychain.

| Provider | Key | Notes |
| --- | --- | --- |
| Anthropic Claude | Yes | Default model `claude-opus-5-6`. It requires 30-day data retention; organizations with zero data retention can enter `claude-opus-5-5` |
| OpenAI, Google Gemini, Groq, OpenRouter | Yes | Choose a model with **Load models** |
| Ollama | No | Runs on your computer |
| OpenAI-compatible endpoint | If your server needs one | `https://`, or `http://` on this computer only |

Before any request, a dialog shows the destination, the model, the size, and the exact text. Nothing is sent until you approve it.

## Folder structure

```
unfoldstack/
├── README.md                 This file
├── LICENSE                   MIT
└── extension/                The whole VS Code extension. Run all commands here
    ├── apps/
    │   ├── vscode-extension/ Extension host
    │   │   ├── src/          Commands, controller, worker, Git, exports, AI loading
    │   │   ├── test/         Controller, AI, drawing, export tests
    │   │   ├── media/        Icons
    │   │   ├── README.md     Text for the extension's own page
    │   │   ├── CHANGELOG.md  Release notes
    │   │   └── package.json  Extension manifest: commands, settings, version
    │   └── webview/          The page inside the panel (React)
    │       └── src/          Screens, diagram canvas, drawing board, player
    ├── packages/
    │   ├── shared/               Data model, message contracts, secret masking
    │   ├── project-scanner/      Finds and parses files
    │   ├── architecture-engine/  Graph, impact, drift, review, tour, documents
    │   ├── ai-engine/            Providers, prompts, reply validation
    │   ├── visual-engine/        Views, layout, styles, Mermaid, drawing
    │   └── export-engine/        PNG, SVG, PDF, PowerPoint, GIF
    ├── docs/                 Design and security documents
    │   └── images/           Screenshots and GIFs used in this file
    ├── scripts/              Browser test, VS Code test, third-party notices
    ├── test-fixtures/        Three small sample projects that tests read
    ├── package.json          Workspace scripts
    ├── pnpm-workspace.yaml   Workspace layout
    └── tsconfig*.json, eslint.config.js, vitest.config.ts   Tool settings
```

`apps/` holds the two things that run. `packages/` holds the logic they use. `shared` depends on no other package here.

`dist/`, `node_modules/`, and `*.vsix` are generated and not committed.

The UnfoldStack Claude Skill is a separate product and is not part of this repository.

### Where to make a change

| You want to | Start in |
| --- | --- |
| Understand a new framework or code pattern | `packages/project-scanner/src/parse-source.ts`, then `packages/architecture-engine/src/linker.ts` and `build.ts` |
| Add or change a diagram type | `packages/visual-engine/src/views.ts` and `packages/shared/src/diagram.ts` |
| Change a visual style or symbol | `packages/visual-engine/src/theme.ts` and `symbols.ts` |
| Add a review rule | `packages/architecture-engine/src/review.ts` |
| Add an AI provider | `packages/ai-engine/src/providers.ts` and `catalog.ts`, then the provider list in the extension's `package.json` |
| Change an AI prompt or reply format | `packages/ai-engine/src/tasks.ts` |
| Change a screen or button | `apps/webview/src/` |
| Add a message between page and extension | `packages/shared/src/protocol.ts`, then `apps/vscode-extension/src/controller.ts` |
| Add a command or setting | `apps/vscode-extension/package.json` and `src/extension.ts` |
| Change an export format | `packages/export-engine/src/index.ts` |

## How it works

1. **Discover:** list the files, minus exclusions and `.gitignore`.
2. **Parse:** read each file's syntax to find imports, functions, calls, routes, and entities. Nothing is run.
3. **Link:** resolve imports and injected classes, so a call points at a function in a file.
4. **Build:** create components and relationships, each with a status, a confidence, and evidence.
5. **Draw:** lay out a view with ELK and turn it into shapes. The page and every export use the same shapes.

The page has no access to files, keys, or the network. It sends a fixed list of validated requests to the controller, and slow work runs in a worker thread.

Built with TypeScript, React, React Flow, ELK, GSAP, Tailwind CSS, Zod, Vite, esbuild, and Vitest.

| Document | Read it for |
| --- | --- |
| [System architecture](extension/docs/SYSTEM_ARCHITECTURE.md) | Processes, packages, data flow |
| [Decisions](extension/docs/DECISIONS.md) | Why it is built this way |
| [Security](extension/docs/SECURITY.md) | Threats and controls |
| [Tech stack](extension/docs/TECH_STACK.md) | Libraries and reasons |
| [Product requirements](extension/docs/PRODUCT_REQUIREMENTS.md) | Scope and status |
| [Roadmap](extension/docs/IMPLEMENTATION_ROADMAP.md) | Known issues and next steps |

## Development

Run these from the `extension` folder.

```sh
pnpm install
pnpm build
code --extensionDevelopmentPath=<full path to>/extension/apps/vscode-extension <path to a project>
```

After a change, run `pnpm build`, then **Developer: Reload Window** in the window that opened.

| Command | What it does |
| --- | --- |
| `pnpm build` | Builds the page, then the extension |
| `pnpm typecheck` | Checks types in every package |
| `pnpm lint` | Runs ESLint |
| `pnpm format` | Formats the code with Prettier |
| `pnpm format:check` | Checks formatting |
| `pnpm test` | Runs unit and integration tests |
| `pnpm test:ui` | Drives the built page in Chrome (needs `pnpm build`) |
| `pnpm test:vscode` | Tests in a real VS Code window with a temporary profile (needs `pnpm build`) |
| `pnpm run package` | Creates `unfoldstack.vsix` |

Tests for the page-facing packages (AI, drawing, export) are in `apps/vscode-extension/test`. Scanner, engine, and shared tests are inside their packages. Six tests for the Claude Skill are skipped when the skill folder is not present.

## Contributing

Contributions are welcome: bug reports, fixes, support for more frameworks, new diagram styles, and documentation.

### Report a bug or suggest a feature

Open an issue at <https://github.com/Tusharkumar200/unfoldstack/issues> and include:

- what you did, what you expected, and what happened
- your operating system, VS Code version, and UnfoldStack version
- a small code sample that shows the problem, if the analysis was wrong

Never post API keys, private source code, or details of a security weakness in a public issue.

### Send a change

For a large change, open an issue first so the approach can be agreed.

1. Fork the repository and clone your fork.
2. Create a branch from `main`: `git checkout -b fix/short-description`.
3. In `extension/`, run `pnpm install` and `pnpm test` to confirm the starting point works.
4. Make the change. Add a test that fails without it.
5. Run the checks:
   ```sh
   pnpm typecheck && pnpm lint && pnpm format:check && pnpm test
   ```
   For changes to the page, also run `pnpm build && pnpm test:ui`. For changes to commands or packaging, also run `pnpm test:vscode`.
6. Commit with a short prefix such as `feat:`, `fix:`, `docs:`, `test:`, or `refactor:`.
7. Push and open a pull request. Say what changed, why, and how you tested it. Add a screenshot for visual changes.

### Rules the project follows

- Never mark something as `detected` unless code proves it. Guesses are `inferred`.
- Never run code from the project being analyzed.
- Send nothing to an AI provider without showing it and getting approval.
- Validate every message between the page and the extension.
- Keep logic in `packages/`, so it can be tested without VS Code.
- No `any`, and no unhandled promises. ESLint enforces both.
- Say so in the pull request when you add a dependency, and why.

### Good places to start

- NestJS global prefixes and app-wide guards
- Support for several workspace folders
- Testing on macOS and Linux
- Python source analysis (larger; discuss it in an issue first)

Contributions are accepted under the [MIT License](LICENSE).

## Security and privacy

- Source is parsed and never executed.
- `.env*`, private keys, `.git`, and `node_modules` are always excluded.
- Likely secrets are masked before text is stored or sent. This relies on patterns and can miss unusual formats, so read the preview.
- API keys are kept in VS Code SecretStorage, never in settings or files.
- AI provider settings are user-level only, so a repository cannot redirect your code to another server.
- Git features stay off in untrusted workspaces.

See [Security](extension/docs/SECURITY.md) for the threat model.

## Limits

- Analysis covers JavaScript, TypeScript, JSX, TSX, Prisma, and SQL. Express-style routers, Next.js, Mongoose, and constructor injection are understood in detail. Other frameworks appear as files, imports, and calls.
- Calls made through reflection, string names, generated code, or runtime configuration are not seen.
- "No authentication middleware" means none was found on the route. A check inside the handler or a proxy is not recognized.
- For NestJS, a global prefix or app-wide guard set at startup is not read.
- Impact is a prediction based on dependencies, not proof.
- A drawing shows at most 220 components and 300 links, and says how many it left out.
- Large diagrams have small text on PowerPoint slides.
- With several folders open, only the first is analyzed.
- Only Windows has been tested.
- AI providers have been tested against local stand-in servers, not yet against the live services.

## Publishing

1. Create a publisher at <https://marketplace.visualstudio.com/manage> and set its id as `publisher` in `extension/apps/vscode-extension/package.json`. The current value, `unfoldstack`, is a placeholder.
2. Add a `repository` field with `https://github.com/Tusharkumar200/unfoldstack` to the same file, and remove `"private": true`.
3. Add a security contact to `extension/docs/SECURITY.md`.
4. Update `version` and `CHANGELOG.md`.
5. Run every check, then `pnpm run package`, and test it with `pnpm test:vscode <unpacked VSIX>/extension`.
6. Run `npx vsce login <publisher>`, then `npx vsce publish --packagePath ../../unfoldstack.vsix` from `apps/vscode-extension`.

## License

MIT, see [LICENSE](LICENSE). Bundled third-party software is listed in `dist/THIRD_PARTY_NOTICES.txt` inside the package.
