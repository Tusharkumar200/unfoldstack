# Tech stack

| Choice | Used for | Why |
| --- | --- | --- |
| TypeScript 6.0.3 | Everything, and parsing JS and TS source | One parser covers the supported languages exactly. Pinned: version 7 drops the compiler API this relies on, and typescript-eslint requires below 6.1 |
| pnpm workspaces | Monorepo | Strict dependencies between packages |
| Zod 4 | Model, messages, AI replies | One definition gives types, validation, and JSON Schema |
| React 19, Vite, Tailwind CSS 4 | Webview | Tailwind reads VS Code's theme variables |
| React Flow 13 | Interactive canvas | Selection, dragging, keyboard access, viewport |
| ELK (elkjs) | Layout | Handles nested groups, orthogonal routing, and labels |
| GSAP | Request playback | One timeline that can be played and scrubbed |
| resvg (WebAssembly), IBM Plex Sans | PNG and GIF | Same result on every platform with no native binary |
| PDFKit, PptxGenJS, gifenc | PDF, PowerPoint, GIF | Pure JavaScript. PDF and PowerPoint stay vector |
| Anthropic, OpenAI, and Google SDKs | AI | Official clients. Groq, OpenRouter, Ollama, and custom endpoints use the OpenAI protocol |
| esbuild | Extension bundles | Three files: host, worker, AI |
| Vitest, Playwright Core, Mermaid with jsdom | Tests | Playwright drives an installed Chrome. Mermaid is a test dependency, used to prove generated text parses |

## Considered and left out

| Option | Reason |
| --- | --- |
| Tree-sitter | Not needed until Python, Java, or PHP are added. Planned for that |
| Sharp | Needs a binary per platform, which would split the package |
| Mermaid in the page | Large, and React Flow already draws the diagrams. Mermaid is exported as text |
| shadcn/ui | The page needs about ten small controls, written by hand in VS Code's style |
| A server, database, or Docker | Nothing needs them |
