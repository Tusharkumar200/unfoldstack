# Contributing to UnfoldStack

Contributions are welcome: bug reports, fixes, support for more frameworks, new diagram styles, and documentation.

Please follow the [code of conduct](CODE_OF_CONDUCT.md). Setup, folder structure, and development commands are in the [README](README.md#development).

## Report a bug or suggest a feature

Open an issue at <https://github.com/Tusharkumar200/unfoldstack/issues> and include:

- what you did, what you expected, and what happened
- your operating system, VS Code version, and UnfoldStack version
- a small code sample that shows the problem, if the analysis was wrong

Never post API keys, private source code, or details of a security weakness in a public issue.

## Send a change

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

## Rules the project follows

- Never mark something as `detected` unless code proves it. Guesses are `inferred`.
- Never run code from the project being analyzed.
- Send nothing to an AI provider without showing it and getting approval.
- Validate every message between the page and the extension.
- Keep logic in `packages/`, so it can be tested without VS Code.
- No `any`, and no unhandled promises. ESLint enforces both.
- Say so in the pull request when you add a dependency, and why.

## Good places to start

- NestJS global prefixes and app-wide guards
- Support for several workspace folders
- Testing on macOS and Linux
- Python source analysis (larger; discuss it in an issue first)

Contributions are accepted under the [MIT License](LICENSE).
