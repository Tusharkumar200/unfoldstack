# System architecture

## Overview

```mermaid
flowchart LR
  subgraph vs["VS Code"]
    page["Webview page<br/>React"]
    host["Extension host<br/>Controller"]
    worker["Worker thread<br/>scan, layout, export"]
  end
  files[("Project files")]
  git["Git"]
  keys[("System keychain")]
  ai["AI provider"]
  page <-->|"validated messages"| host
  host <-->|"operations"| worker
  worker -->|"reads"| files
  host -->|"runs, trusted workspaces only"| git
  host --> keys
  host -.->|"after approval"| ai
```

- **Page** (`apps/webview`): shows state and sends requests. It has no file, key, or network access.
- **Controller** (`apps/vscode-extension/src/controller.ts`): validates each request and applies every policy: exclusions, path limits, confirmations, previews. It reaches VS Code only through the `Platform` interface, so tests run it without VS Code.
- **Worker** (`engine.ts`): all slow work. Cancelling an analysis ends the thread; `EngineClient` starts a new one and restores the models.
- **Library files** (`typescript.js`, `elk.js`, `exports.js`): kept apart from `engine.js` so a new install starts quickly. Exports load on first use.
- **AI bundle** (`ai.js`): provider SDKs in a separate file, loaded the first time AI is used.

## Packages

```mermaid
flowchart TD
  ext["vscode-extension"] --> arch["architecture-engine"] & ai["ai-engine"] & exp["export-engine"] & vis["visual-engine"] & scan["project-scanner"]
  web["webview"] --> vis
  arch --> scan
  exp --> vis
  scan & arch & vis & ai & web & exp --> shared["shared"]
```

`shared` depends on nothing internal. It holds the model (`model.ts`), diagrams (`diagram.ts`), message contracts (`protocol.ts`), and secret masking (`redact.ts`).

## From files to a diagram

1. **Discover** (`discover.ts`): list files, minus exclusions and `.gitignore`. Links are not followed. Files over 512 KB are skipped and reported.
2. **Parse** (`parse-source.ts`, `parse-schema.ts`): one syntax-only pass per file produces facts: imports, functions, calls, routes, entities. Facts are cached by size and modification time outside the project. `FACTS_VERSION` invalidates the cache.
3. **Link** (`linker.ts`, `resolve.ts`): resolve imports, path aliases, workspace packages, re-exports, and injected classes, so a call points at a function in a file.
4. **Build** (`build.ts`): create components and relationships, join router prefixes, apply middleware in order, and trace each endpoint into a workflow.
5. **View** (`views.ts`): select what one diagram shows. **Layout** (`layout.ts`): ELK places it, and the user's edits (`edits.ts`) are applied on top. `scene.ts` turns the result into shapes in the chosen style (`theme.ts`, `symbols.ts`). The page and every export draw those same shapes.
6. **Draw**: React Flow and an SVG sequence view on the page. For exports, `scene.ts` turns a diagram into simple shapes that every format draws, so files match each other.

## The model

`ArchitectureModel` holds components, relationships, workflows, technologies, environment variable names, and unknowns. Components and relationships carry a status (`detected`, `inferred`, `recommended`), a confidence, and evidence. Ids come from paths and names, so they stay the same between runs, and drift detection relies on that. A new-system design uses the same model with every item `recommended`, so diagrams and exports work for both.

## Analyses

- **Impact** (`impact.ts`): maps changed lines to functions, then walks dependents outward. Confidence is multiplied down at each step.
- **Drift** (`drift.ts`): compares two models by id, and checks file and endpoint mentions in Markdown.
- **Review** (`review.ts`): evaluates rules over the model. Rules of type `ai` run only in an approved AI review.

## An AI request

1. The page asks for a preview. The controller builds the prompt from the model and allowed files, masks secrets, and stores it under a one-time id.
2. The page shows the destination and exact text.
3. On approval the page sends back only the id. The controller checks that the provider, model, address, and key are unchanged, then sends the stored prompt.
4. The reply must match a schema. One correction is requested if it does not. References to components, files, or lines that were not sent are discarded.

## Where data is stored

| Data | Place |
| --- | --- |
| Cache and last analysis | VS Code's global storage, one folder per project |
| Diagram edits and the chosen style | VS Code's workspace state |
| API keys | VS Code SecretStorage |
| Baseline, rules, documents, exports | `.unfoldstack/` in the project, when the user asks |
