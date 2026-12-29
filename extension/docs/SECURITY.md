# Security

## What is protected

Your source code, secrets inside it, your API keys, and files outside the project.

## Threats and controls

| Threat | Control | Checked by |
| --- | --- | --- |
| A project runs code when opened | Source and configuration are parsed as text and never imported or executed | `scan.test.ts` |
| Repository Git settings run a program | Git runs with external diff, text conversion, and file monitor hooks off, and only in trusted workspaces | `controller.test.ts` |
| Code is sent without consent | Previews send nothing. Only the stored, previewed text can be sent, once, to the same destination | `controller-ai.test.ts`, `ui-check.mjs` |
| Excluded files reach a provider | Exclusions apply to scanning, Git diffs (both names of a rename), and source sent for review. Secret files cannot be un-excluded | `controller-ai.test.ts` |
| Secrets inside source are sent or stored | Pattern masking on evidence and all AI context | `redact.test.ts` |
| A repository redirects AI traffic | Provider, model, and address are user-level settings. Remote addresses must use HTTPS. SDK address and account environment variables are ignored | `ai.test.ts` |
| An API key leaks | SecretStorage only, entered in VS Code's own input. The page receives only whether a key exists | `controller.test.ts` |
| Hostile names or content in the page | React escapes text. The content security policy allows only the bundled script with a nonce, and no network. Mermaid and SVG output is escaped | `visual.test.ts` |
| A message asks for a file outside the project | A fixed method list with Zod validation. Paths are resolved, including links, and must stay inside | `controller.test.ts` |
| Instructions hidden in source steer the AI | Prompts mark project content as data. The model has no tools. Replies must match a schema, and references that were not sent are dropped | `ai.test.ts` |
| Work is overwritten | Exports ask before replacing. Replacing a baseline asks and keeps the old one | `controller.test.ts` |

## Remaining risks

- **Masking can miss secrets.** It recognizes common key formats, credentials in URLs, and assignments to names like `password`. Read the preview.
- **AI answers can be wrong** even when well formed. They are labelled as inferred or "From AI".
- **A provider keeps what you send** under its own policy.
- **Baselines and documents contain structure**: file names, endpoints, and short evidence lines. Treat `.unfoldstack/` like source code when sharing.
- **Dependencies** are pinned by the lockfile. Run `pnpm audit` before a release.

## Reporting a problem

A private contact must be added here before the project is published. Do not put secrets or exploit details in a public issue.
