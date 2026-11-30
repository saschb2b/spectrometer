@AGENTS.md

## Claude Code specifics

- `.claude/settings.json` auto-formats edited files with Prettier (PostToolUse hook) and pre-allows the
  project's read-only/check commands.
- Project skills: `/verify-ui` (see a change working in the browser) and `/tune-detector` (iterate on
  detection quality with the trace tool).
- Use the `dev` launch configuration to preview; drive the app through `window.spectrometer`.
- The `spectrometer` MCP server (`.mcp.json`) reads the user's running app tab: sources, events,
  clips. See "Agent bridge" in AGENTS.md.
