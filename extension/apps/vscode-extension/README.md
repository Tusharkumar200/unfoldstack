# UnfoldStack

**Your architecture, unfolded.**

See how a codebase fits together, what a change can affect, and where it has drifted from its design.

UnfoldStack parses your source on your own computer and draws the architecture it finds. Every component links back to the file and line it came from, and anything inferred is drawn differently from anything proven.

## Get started

1. Open a JavaScript or TypeScript project folder.
2. Run **UnfoldStack: Analyze Project** from the Command Palette, or use the UnfoldStack icon in the Activity Bar.
3. Open **Architecture** and select any component to see its evidence and open its source.
4. Choose a visual style from the toolbar, and double-click any text to rename it.

## Make it yours

- **Six visual styles:** Bright icons, Cloud tiles, Night 3D, Colour cards, Bold blocks, and Blueprint.
- **Edit the drawing:** change names, descriptions, symbols, and colours; move or hide components; add your own and drag between them to connect. Everything can be undone.
- **Exports match the screen,** including your edits. PowerPoint slides use shapes you can keep editing.

Edits change only the drawing. The analysis and your code stay as they are.

## Draw from scratch

Open **Draw** to make your own diagram. No analysis or AI is needed.

- Pick a shape and click the page, or double-click anywhere to type. Select a shape and use its plus buttons to add the next one, already connected.
- Or choose **Write as text**, and the diagram draws itself:

```
Customer -> Web app: Places an order
Shop:
  Web app [React]: Shows the shop
  API [Node.js]
Web app -> API: Sends the order [JSON]
API -> Database: Saves it
```

- **Fix with AI** corrects the wording, shape types and grouping of your drawing, then arranges it. You see the text before it is sent, nothing is removed, and Undo brings the old drawing back.
- **Tidy up** arranges everything. **Play** draws the diagram step by step while you explain it.

Drawings save themselves in VS Code's storage for this workspace, not in your project. Export the ones you want to share.

## What it does

| Without AI | With your own AI key |
| --- | --- |
| Twelve diagram types, including C4, entity, sequence, and data flow | Written descriptions of components |
| Change impact from your Git changes | An explanation of a change and what to check |
| Drift against an approved baseline | A deeper architecture review |
| Rule checks, with your own rules | Design of a new system from an idea |
| A guided project tour | |
| PNG, SVG, PDF, PowerPoint, GIF, Mermaid, Markdown, JSON | |

AI providers: Anthropic Claude, OpenAI, Google Gemini, Groq, OpenRouter, Ollama, and OpenAI-compatible endpoints.

## Privacy

- Your code is parsed, never run, and nothing is uploaded by scanning. There is no telemetry.
- Before an AI request, you see the destination and the exact text. Nothing is sent until you approve it.
- API keys are kept in your operating system's keychain by VS Code. They are never written to settings or files.
- `.env` files, private keys, `.git`, and `node_modules` are always excluded, and likely secrets are masked. Masking uses patterns and can miss unusual formats, so read the preview.

## Limits

Source analysis covers JavaScript, TypeScript, Prisma, and SQL. Express, Next.js, Mongoose, and common constructor injection are understood; other frameworks appear as files and imports. Calls made through reflection, string names, or generated code are not found.

## Settings

- `unfoldstack.exclude`: files never read or sent, in `.gitignore` syntax
- `unfoldstack.outputDirectory`: where documents are saved (default `.unfoldstack`)
