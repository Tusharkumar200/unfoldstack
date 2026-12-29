# UnfoldStack

**Your architecture, unfolded.** See how a codebase fits together, what a change can affect, and where it has drifted from its design.

![Version](https://img.shields.io/badge/version-1.0.0-8b7cf6) ![VS Code](https://img.shields.io/badge/VS%20Code-1.100%2B-007acc) ![License](https://img.shields.io/badge/license-MIT-green)

UnfoldStack parses your source on your own computer and draws the architecture it finds. Every component links back to the file and line it came from, and anything inferred is drawn differently from anything proven. No account, no server, no telemetry. AI is optional and uses your own key.

![The flow moving through the system overview of a sample shop project](https://raw.githubusercontent.com/Tusharkumar200/unfoldstack/main/extension/docs/images/system-flow.gif)

## Get started

1. Open a JavaScript or TypeScript project folder.
2. Run **UnfoldStack: Analyze Project** from the Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`), or use the UnfoldStack icon in the Activity Bar.
3. Open **Architecture** and select any component to see its evidence and open its source.
4. Choose a visual style from the toolbar, and double-click any text to rename it.

## Features

| Feature | What you get |
| --- | --- |
| **Project scan** | Files, imports, calls, endpoints, middleware, entities, technologies and outside services |
| **Twelve diagram types** | System overview, modules, file structure, C4 context, containers and components, request sequence, authentication flow, API flow, entities, data flow, deployment |
| **Change impact** | What your Git changes can affect, with a path and confidence for each effect |
| **Architecture drift** | Compare the code with an approved baseline, and find docs that point at missing files or endpoints |
| **Review** | Eight built-in rules, plus your own in `.unfoldstack/rules.json` |
| **Project tour** | A guided walk through the codebase for new developers |
| **Draw** | Make your own diagrams from shapes or text, then play them step by step |
| **Export** | PNG, SVG, PDF, editable PowerPoint, GIF, Mermaid, Markdown, JSON |

## Screenshots

### Request flow

One request, step by step, from the page to the database and outside services.

![Animated sequence diagram of a POST request](https://raw.githubusercontent.com/Tusharkumar200/unfoldstack/main/extension/docs/images/request-flow.gif)

### System overview

The whole project on one page.

![System overview diagram](https://raw.githubusercontent.com/Tusharkumar200/unfoldstack/main/extension/docs/images/system-overview.png)

### Component details

Select a component to see its evidence, open its source, or change how it looks.

![Component details with source link and dependencies](https://raw.githubusercontent.com/Tusharkumar200/unfoldstack/main/extension/docs/images/component-details.png)

### Project overview

Counts, findings, and technologies found in the code.

![Project overview with counts, findings and technologies](https://raw.githubusercontent.com/Tusharkumar200/unfoldstack/main/extension/docs/images/project-overview.png)

### Draw your own

![Drawing board with a hand-made diagram](https://raw.githubusercontent.com/Tusharkumar200/unfoldstack/main/extension/docs/images/drawing-board.png)

## Make it yours

- **Six visual styles:** Bright icons, Cloud tiles, Night 3D, Colour cards, Bold blocks, and Blueprint.
- **Edit the drawing:** change names, descriptions, symbols and colours; move or hide components; add your own and connect them. Everything can be undone.
- **Exports match the screen,** including your edits. PowerPoint slides use shapes you can keep editing.

Edits change only the drawing. The analysis and your code stay as they are.

## Draw from scratch

Open **Draw** to make your own diagram. No analysis or AI is needed. Pick shapes and connect them, or choose **Write as text** and the diagram draws itself:

```
Customer -> Web app: Places an order
Shop:
  Web app [React]: Shows the shop
  API [Node.js]
Web app -> API: Sends the order [JSON]
API -> Database: Saves it
```

**Tidy up** arranges everything, and **Play** draws the diagram step by step while you explain it. Drawings are saved in VS Code's storage for the workspace, not in your project.

## Commands

All commands start with **UnfoldStack:**.

| Command | What it does |
| --- | --- |
| Open Workspace | Open the main panel |
| Analyze Project | Scan the folder |
| Generate Architecture / ER Diagram / Sequence Diagram | Open that diagram |
| Draw a Diagram | Start a drawing of your own |
| Analyze Change Impact | Show what your Git changes can affect |
| Detect Architecture Drift | Compare with the approved baseline |
| Review Architecture | Run the rules |
| Start Project Onboarding | Guided tour |
| Design a New System | Design from an idea (needs AI) |
| Export Documentation | Save documents and diagrams |
| Configure AI Provider | Choose a provider and add a key |

## Settings

| Setting | Default | Meaning |
| --- | --- | --- |
| `unfoldstack.exclude` | Build output, dependencies, secret files | Files never read or sent, in `.gitignore` syntax |
| `unfoldstack.outputDirectory` | `.unfoldstack` | Where documents are saved |
| `unfoldstack.ai.provider` | `anthropic` | AI provider |
| `unfoldstack.ai.model` | empty | Model name |
| `unfoldstack.ai.baseUrl` | empty | Address for custom or self-hosted providers |

## AI (optional)

Everything above works without AI, except designing a new system. With your own key, UnfoldStack can also describe components, explain changes, review the architecture in more depth, and correct your drawings with **Fix with AI**.

**Supported:** Anthropic Claude, OpenAI, Google Gemini, Groq, OpenRouter, Ollama, and OpenAI-compatible endpoints.

Run **UnfoldStack: Configure AI Provider** to set it up.

## Privacy and security

- Your code is parsed, never run, and scanning uploads nothing. There is no telemetry.
- Before an AI request, you see the destination and the exact text. Nothing is sent until you approve it.
- API keys are kept in your operating system's keychain by VS Code, never in settings or files.
- `.env` files, private keys, `.git`, and `node_modules` are always excluded, and likely secrets are masked. Masking uses patterns and can miss unusual formats, so read the preview.
- Git features stay off in untrusted workspaces.

## Requirements

- VS Code 1.100 or later
- A local folder (virtual workspaces are not supported)
- Git, for change impact and baselines

## Known limits

- Analysis covers JavaScript, TypeScript, Prisma, and SQL. Express, Next.js, Mongoose, and constructor injection are understood; other frameworks appear as files and imports.
- Calls made through reflection, string names, or generated code are not found.
- Impact is a prediction based on dependencies, not proof.
- With several folders open, only the first is analyzed.
- Tested on Windows only. AI providers have not yet been tested against the live services.

## Support

- [Report a bug or request a feature](https://github.com/Tusharkumar200/unfoldstack/issues)
- [Source code](https://github.com/Tusharkumar200/unfoldstack)
- [Contributing guide](https://github.com/Tusharkumar200/unfoldstack/blob/main/CONTRIBUTING.md)

## License

[MIT](https://github.com/Tusharkumar200/unfoldstack/blob/main/LICENSE)
