# OpenCode Agent Instructions

## Repository Overview
This repository contains configuration and files for `get-shit-done` (`gsd`), an AI assistant framework.
The setup is distributed across editor-specific or tool-specific hidden folders:
- `.opencode/` - OpenCode workspace settings, agents, and commands
- `.kilo/` - Kilo workspace settings
- `.github/` - Copilot configuration and GitHub tools

## GSD Framework Context
- **Commands**: Implemented as markdown files in `.opencode/command/` (e.g. `gsd-do.md`). If adding a new feature or command, it usually belongs here.
- **Agents**: Custom subagents are defined in `.opencode/agents/` (e.g. `gsd-planner.md`).
- **File Manifest**: A `gsd-file-manifest.json` tracks installed files across directories. If you add or remove files manually, this manifest might get out of sync.

## Workflow Rules
- Treat requests like `gsd-...` or `/gsd-...` as command invocations that should execute the behavior defined in the matching `gsd-*` file.
- If a command instructs you to spawn a subagent, refer to the available custom agents in `.opencode/agents/`.
- Do not apply GSD workflows unless the user explicitly requests them.
- **Feedback Loop**: After completing a `gsd-*` command, always prompt the user via a text response or the `question` tool to offer the next step. Do not assume the user is finished until they explicitly say so.
