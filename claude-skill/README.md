# UnfoldStack Skill

Maps a project's architecture in Claude Code or Claude.ai. It has no dependencies and does not need the VS Code extension.

## Install

Run these from this folder.

**Claude Code, for you:**

```sh
mkdir -p ~/.claude/skills && cp -r unfoldstack ~/.claude/skills/
```

```powershell
New-Item -ItemType Directory -Force "$HOME\.claude\skills" | Out-Null
Copy-Item -Recurse unfoldstack "$HOME\.claude\skills\"
```

**Claude Code, for a team:** copy `unfoldstack` to `.claude/skills/unfoldstack` in the project and commit it.

**Claude.ai:** zip the `unfoldstack` folder itself, so the zip contains that folder, and upload it as a custom Skill in Claude's settings. Custom Skills need code execution to be turned on, and availability depends on your plan.

## Use

Ask, for example, "Map the architecture of this project" or "What could this branch break?"

It reads any language Claude can, and includes pointers for NestJS, Django, FastAPI, Spring, Laravel, and Rails.

## License

MIT, see [LICENSE](LICENSE).
