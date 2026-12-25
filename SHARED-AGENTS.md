## Shared agent instructions for Matterbridge plugins (v.1.0.3)

This repository supplies shared guidance through [AGENTS.md](./AGENTS.md) and [.agents/](./.agents/), the **single source of truth** for agent instructions, rules, and skills. Edit the shared guidance there; the instruction and skill wrappers under `.github/` and `.claude/` point back to it. Those folders also contain other configuration, workflows, and metadata; `.codex/` and `.antigravity/` contain tool-specific configuration. See [.agents/README.md](./.agents/README.md) for the full layout.

| File                                            | Notes                                                                                                                                                                                    |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AGENTS.md`                                     | Main project instructions — shared by every agent                                                                                                                                        |
| `.agents/README.md`                             | Layout and versioning of the shared instructions                                                                                                                                         |
| `.agents/rules/testing.instructions.md`         | Testing standards for unit tests                                                                                                                                                         |
| `.agents/rules/matterbridge.instructions.md`    | Create and register Matterbridge endpoints and use exported device classes                                                                                                               |
| `.agents/rules/plugin-frontend.instructions.md` | Serve plugin frontend SPAs and custom REST APIs, including Home Assistant Ingress paths                                                                                                  |
| `.agents/rules/chip-tests.instructions.md`      | Configure and run the CHIP conformance test harness                                                                                                                                      |
| `.agents/skills/chip-tool/SKILL.md`             | Pair, unpair and control Matterbridge with CHIP Tool — `$chip-tool` (Codex), `@chip-tool` (LM Studio Bionic), `/chip-tool` (Claude Code, Copilot, Gemini / Antigravity)                  |
| `.agents/skills/verify-agent-context/SKILL.md`  | Verify the agent loaded this context — `$verify-agent-context` (Codex), `@verify-agent-context` (LM Studio Bionic), `/verify-agent-context` (Claude Code, Copilot, Gemini / Antigravity) |

Shared rules and skills live in `.agents/`; the main instructions live in `AGENTS.md`, which also references `STYLEGUIDE.md`. Every agent — Codex, Claude Code, GitHub Copilot, Gemini / Antigravity and LM Studio Bionic — reads `AGENTS.md` natively: the template no longer supplies `CLAUDE.md`, `GEMINI.md` or `.github/copilot-instructions.md` pointer files. Loading depends on the client and its configuration; the table describes the repository setup.

| Tool                               | Instructions                                           | Rules                                                 | Skills                                              |
| ---------------------------------- | ------------------------------------------------------ | ----------------------------------------------------- | --------------------------------------------------- |
| Codex                              | `AGENTS.md` — read natively                            | `.agents/rules/` — linked from `AGENTS.md`, on demand | `.agents/skills/` — native, `$verify-agent-context` |
| Copilot (VS Code and coding agent) | `AGENTS.md` — read natively                            | stubs in `.github/instructions/` — `applyTo` globs    | stub in `.github/skills/` — `/verify-agent-context` |
| Claude Code                        | `AGENTS.md` — read natively                            | stubs in `.claude/rules/` — `paths` globs             | stub in `.claude/skills/` — `/verify-agent-context` |
| Gemini / Antigravity               | `AGENTS.md` — read natively                            | `.agents/rules/` — on demand                          | `.agents/skills/` — native, `/verify-agent-context` |
| LM Studio Bionic                   | `AGENTS.md` — read natively from the working directory | `.agents/rules/` — linked from `AGENTS.md`, on demand | `.agents/skills/` — native, `@verify-agent-context` |

Repository-local additions in `localAgents.md`, when present, are appended to `AGENTS.md` during upgrade. Every agent reads them from `AGENTS.md`. Files managed by mb-run are refreshed from its templates on upgrade.

The plugin guidance covers endpoints, frontend SPAs and REST APIs, and CHIP conformance tests. These rules are included even when the frontend or CHIP features are not enabled. The CHIP workflow itself is copied only when `automator.chip` is true.

### Copilot instructions

| File                                                                   | Notes                                                                                                                         |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `AGENTS.md`                                                            | Main project instructions — read natively, no pointer file needed                                                             |
| `.github/instructions/testing/testing.instructions.md`                 | Testing standards — scoped to the test patterns listed below                                                                  |
| `.github/instructions/matterbridge/matterbridge.instructions.md`       | Endpoint guide — scoped to `src/module.ts`                                                                                    |
| `.github/instructions/plugin-frontend/plugin-frontend.instructions.md` | Frontend guide — scoped to `apps/frontend/**` and `src/*.ts`                                                                  |
| `.github/instructions/chip-tests/chip-tests.instructions.md`           | CHIP harness guide — scoped to the CHIP files listed below                                                                    |
| `.github/agents/matterbridge-no-delegate.agent.md`                     | **Matterbridge No Delegate** custom agent — follows the shared instructions and executes tasks directly                       |
| `.github/agents/matterbridge-orchestrator.agent.md`                    | **Matterbridge Orchestrator** custom agent — collects independent answers from GPT-6.2 Sol, Claude Opus 5.5 and Gemini 4 Neon |
| `.github/skills/chip-tool/SKILL.md`                                    | Skill invocable as `/chip-tool`                                                                                               |
| `.github/skills/verify-agent-context/SKILL.md`                         | Skill invocable as `/verify-agent-context`                                                                                    |

The testing pointers for both Claude Code and Copilot cover `**/*.test.ts`, `**/*.spec.ts`, `**/test/**/*.ts`, `**/vitest/**/*.ts`, and `**/buntest/**/*.ts`.

### Claude instructions

| File                                                            | Notes                                                             |
| --------------------------------------------------------------- | ----------------------------------------------------------------- |
| `AGENTS.md`                                                     | Main project instructions — read natively, no pointer file needed |
| `.claude/settings.json`                                         | Claude permissions: allow, ask and deny rules                     |
| `.claude/rules/testing/testing.instructions.md`                 | Testing standards — scoped to the test patterns listed below      |
| `.claude/rules/matterbridge/matterbridge.instructions.md`       | Endpoint guide — scoped to `src/module.ts`                        |
| `.claude/rules/plugin-frontend/plugin-frontend.instructions.md` | Frontend guide — scoped to `apps/frontend/**` and `src/*.ts`      |
| `.claude/rules/chip-tests/chip-tests.instructions.md`           | CHIP harness guide — scoped to the CHIP files listed below        |
| `.claude/skills/chip-tool/SKILL.md`                             | Skill invocable as `/chip-tool`                                   |
| `.claude/skills/verify-agent-context/SKILL.md`                  | Skill invocable as `/verify-agent-context`                        |

The CHIP pointers for both Claude Code and Copilot cover `chipTests.json`, `chipTests.md`, `chipTests.log`, `chipTestsSummary.log`, `scripts/run-chip-test.mjs`, and `.github/workflows/chip-tests.yml`.

### Codex instructions

| File                         | Notes                                                             |
| ---------------------------- | ----------------------------------------------------------------- |
| `AGENTS.md`                  | Main project instructions — read natively, no pointer file needed |
| `.codex/config.toml`         | Codex project permissions, approvals, and profiles                |
| `.codex/rules/default.rules` | Codex command allow, prompt, and deny rules                       |

Codex discovers skills in `.agents/skills/`; the skill is invoked as `$verify-agent-context`. Rules in `.agents/rules/` are referenced by `AGENTS.md` and read when relevant; they are not automatically applied by glob. For plugins, this includes `matterbridge.instructions.md`, `plugin-frontend.instructions.md`, and `chip-tests.instructions.md` alongside `testing.instructions.md`.

### Gemini / Antigravity instructions

| File                         | Notes                                                                                                                       |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `AGENTS.md`                  | Main project instructions — read natively, no pointer file needed                                                           |
| `.antigravity/settings.json` | Sandboxing and permissions: allow, ask and deny rules. Gemini only settings (Antigravity reads only the global config.json) |

The shared testing, Matterbridge endpoint, plugin frontend, and CHIP harness rules under `.agents/rules/` apply on demand for the relevant tasks, and `.agents/skills/` is discovered automatically as `/verify-agent-context`.

### Bionic, LM Studio and Ollama chat permissions

Use the row for the client where you type the request. When Ollama or LM Studio supplies a model to a coding agent, that agent loads the project instructions and controls tool execution.

| Where you chat                        | Project context and command approvals                                                                                                                                                                                                  |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| LM Studio Bionic chat                 | Enable **Allow coding** and choose the repository root as the working directory. Bionic reads `AGENTS.md` there. Use Bionic’s session controls for command approval and its `@` picker for skills.                                     |
| LM Studio desktop chat                | Paste the relevant instructions from `AGENTS.md` into the chat. For a connected MCP tool, review its arguments and approve the call once or always allow that tool. Manage saved approvals in **App Settings → Tools & Integrations**. |
| Ollama desktop chat                   | Attach `AGENTS.md` when you want the model to use it. If your build exposes **Settings → Enable Agent Mode** or **Enable Tools Mode**, Ollama controls the tools available in that chat.                                               |
| Ollama terminal chat (`ollama run`)   | Supply the instructions as prompt input. Plain terminal chat has no repository skill picker or shell-command approval flow.                                                                                                            |
| Copilot Chat in VS Code               | Copilot reads `AGENTS.md` natively. The workspace settings in `.vscode/settings.json` configure the agent sandbox and terminal auto-approval.                                                                                          |
| Copilot CLI (`ollama launch copilot`) | Copilot CLI prompts for tool use according to its permission mode. It stores saved tool approvals by location in `~/.copilot/permissions-config.json` by default.                                                                      |
| Claude Code (`ollama launch claude`)  | Claude Code reads `AGENTS.md` natively and applies the project sandbox and permission rules in `.claude/settings.json`.                                                                                                                |
| Codex (`ollama launch codex`)         | In a trusted project, Codex reads `AGENTS.md` and loads project settings from `.codex/config.toml`. Command approval rules live in `.codex/rules/default.rules`.                                                                       |
