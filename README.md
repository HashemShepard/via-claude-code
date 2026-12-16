<img src=".claude-plugin/icon.png" alt="via's icon: a hermit crab peeking out of its shell" width="96">

# via

Keep Claude Code as the lead and send each piece of work to the harness, model and effort that fits it: Codex, Gemini (Antigravity), OpenCode, MiniMax Code, Muse or pi, as native Claude Code subagents on your own login, in your Claude Code permission mode. Only their answer comes back into Claude's context. You can follow up or steer them like any other subagent.

I wanted to keep Claude Code as my main tool but use my other subscriptions instead of paying for more Claude tokens. I was tired of Claude running `codex` from Bash with no way to see what it was doing. Everything else I found either swapped Claude's model or read another terminal's screen, which wastes tokens. ACP turned out to be the right way to talk to the other CLIs, so via makes them real Claude Code subagents.

![A via:codex agent in Claude Code, its steps folded into lines such as "Ran 4 commands"](https://github.com/user-attachments/assets/e36113c3-b375-4f0d-99ae-5851e73105e9)

A harness's steps fold into one line, such as "Ran 3 commands, 1 failed"; ctrl+o shows each step and its output.

## Set up

`/plugin install via --marketplace SeanLF/via-claude-code` in Claude Code, or from a shell:

```
claude plugin install via --marketplace SeanLF/via-claude-code
```

Installed it before 0.12.0, as `via@claude-code-subagent-harnesses`? That marketplace was renamed, so updates stop there. Move to the new one, then set your `via` settings in `/config` again:

```
claude plugin uninstall via@claude-code-subagent-harnesses
claude plugin marketplace remove claude-code-subagent-harnesses
claude plugin install via --marketplace SeanLF/via-claude-code
```

Since 0.12.0, `via` keeps its files (Codex's adapter, messages to running agents, `VIA_TRACE` traces) in its Claude Code plugin data folder, which uninstalling `via` deletes. Earlier versions used `~/.claude/via`, which `via` no longer reads: you can delete it.

Needs Node 22.18 or later (23.6 or later on Node 23) on PATH; Codex, pi and claude also need npm. Install at least one harness: [Codex](https://github.com/openai/codex), [Antigravity CLI](https://github.com/google-antigravity/antigravity-cli), [OpenCode](https://opencode.ai), the MiniMax Code CLI (`mcode`), the Muse CLI (`muse`) or [pi](https://pi.dev). Your agent can run the installs; signing in opens a browser, so that part is yours. Restart Claude Code afterwards, and again after adding another harness, so it sees what's on your PATH. Tested on macOS, CI also runs on Linux; Windows is untested.

## Who it's for

Claude Code users who want Claude to plan and lead while cheaper models do the work: on a ChatGPT or Google plan, OpenCode's free models, or any provider through pi. Also for a second model's review, without switching windows.

Codex, the Antigravity CLI (`agy`), the MiniMax Code CLI (`mcode`) and the Muse CLI (`muse`) are OpenAI's, Google's, MiniMax's and Meta's own tools, so you sign in to them directly. Google has [suspended accounts](https://discuss.ai.google.dev/t/paid-pro-subscriber-banned-instantly-for-testing-opencode-oauth/124403) whose Google login was used through third-party tools, though it later said it was lifting those bans. `via` stores no credentials, and no Claude subagent sits in between: the harness's work costs no Claude tokens; Claude only writes the task and reads the answer.

Not for you if:

- Claude Code isn't your main window: use a harness that switches models itself (OpenCode, pi, Cursor).
- You want Claude Code itself to run on another model: [claude-code-router](https://github.com/musistudio/claude-code-router).

Pairs with OpenAI's [codex-plugin-cc](https://github.com/openai/codex-plugin-cc) if you want its review commands, a review before Claude stops, or to move a session into Codex.

## What I've used it for

- Codex, to spend my ChatGPT plan too: a TypeScript migration one slice per agent, refactors, mutation testing.
- Free models for small tasks, on OpenCode's free tier or OpenRouter through pi.
- A review by a model that didn't write the code.
- The same fix on two models, to see which one is good enough.

> [!IMPORTANT]
> - Each harness runs its own tools as you, outside Claude Code's permissions. `via` passes your Claude Code mode to the harness's nearest mode, and the harness decides what that allows. The one thing `via` enforces itself is `tools: read` at the top of the prompt: Codex, OpenCode and pi then can't write, and agy and mcode, which have no read-only mode, won't run.
> - Without `tools: read`, plan mode included, a repository's own config can load and run code. Codex alone refuses an untrusted folder's `.codex` config, but codex-acp trusts any folder you haven't marked untrusted in Codex ([agentclientprotocol/codex-acp#870](https://github.com/agentclientprotocol/codex-acp/pull/870)), so through `via` an unmarked folder's config loads. OpenCode loads a repository's `.opencode` plugins and config on every run, with or without `via`. pi skips an untrusted project's `.pi` extensions either way. In a repository you didn't write, use `tools: read`: OpenCode then skips the repository's config, as OpenCode documents for `OPENCODE_DISABLE_PROJECT_CONFIG`, and Codex won't run in one that has its own `.codex` folder.
> - pi and OpenCode are third-party clients. A subscription login there is subject to that provider's rules for third-party clients.

## Use

Ask in plain language: "Have codex review src/api". The agent runs in your Claude Code permission mode (bypass: no sandbox, no permission prompts; see [Permissions](#permissions)); only a read-only `tools:` line changes it (`tools: read`, or for pi a list of reading tools); agy and mcode take none. Pick the model and, where the harness takes one, the effort; the rest is optional. Lines go at the top of the prompt and carry over to that agent's follow-ups.

| Input | Effect |
| --- | --- |
| `model: <model>` line | The harness's model |
| The Agent tool's `effort` | The harness's thinking level |
| `tools: read` line | Optional: read-only, whatever the permission mode, for the rest of that agent. `read` is the only value; without the line the harness can edit, except in plan mode. pi takes a tool list instead; agy and mcode take none |
| `config: <option>=<value>` line | Codex, OpenCode, mcode and claude: one of the harness's own options that tune its model, such as `fast-mode=on` or mcode's `contextWindow=1000000`; one per line, `fast-mode=` drops it. Never a mode or sandbox option, and none in a read-only run |
| `via-help` | Lists the harness's options instead of running it |

The Agent tool's `effort` parameter sets a via agent's thinking level: the level (`low`, `medium`, `high`, `xhigh`, `max`) is passed to the harness as it is, and no effort leaves the harness's own default. A level the model doesn't offer is refused before the prompt is sent, naming the levels it does, so the lead can pick one of those or leave `effort` out; via never swaps in another level. muse takes no thinking level, so an `effort` there is refused. A `thinking:` line is refused, with "thinking: is gone: set the Agent tool's effort parameter instead (low, medium, high, xhigh, max)." An `effort:` or a `mode:` line is refused too, as neither is a prompt line.

A message to a running Codex, OpenCode, agy, muse or pi agent reaches it at its next step (mcode queues it until the turn ends); `interrupt:` first stops the current step. Text it had streamed before the interrupt stays in its view, and the answer says it was interrupted. That holds for Claude's SendMessage; one you type into the agent's view waits in Claude Code until the current step ends, so it can't cut a long command short. A harness's own question for you (ACP elicitation, such as Codex's questions in its plan mode) shows in Claude Code's question dialog, whole; type under "Other" for your own text. An agent in the background adds "Let Claude answer": picking it, your `askUserQuestionTimeout` passing (`via` times it, from when the dialog opens), or a `claude -p` run sends the question to the main agent, whose SendMessage back is the answer rather than a steer, until the harness withdraws the question. A foreground agent can't: the main agent would hear only once its turn ends. A link to open, or a form the dialog can't show, uses Claude Code's form instead. A completed answer ends with the model the harness reports, or `model not reported` when it won't say.

### Your agents

Claude has one tool for this session's `via` agents: ask "which via agents do I have?", "open that codex run in a pane" or "forget that opencode agent".

- **list:** the agents Claude Code lists now, meaning the running ones and those that just ended: each one's harness, title, whether it's running, and the command that opens its session in the harness's own UI. An earlier agent drops off the list but still opens and forgets by its id, which Claude keeps from its Agent call.
- **open:** that command alone, run from the folder the agent worked in; Claude runs it, in a pane if it can. `codex resume <id>` works even while the agent runs. OpenCode (`opencode -s <id>`), agy (`agy --conversation <id>`), mcode (`mcode --session <id>`), muse (`muse resume <id>`) and pi (`pi --session <id>`) only between runs; OpenCode also only while its background service runs, since opening would start one (see OpenCode below).
- **forget:** deletes the harness session and `via`'s record, once you say yes in Claude Code's dialog, and never while it runs; the agent can't be resumed after. Codex deletes a forgotten session for good, archive included. agy, mcode, muse and pi offer `via` no way to delete a session, so their agents stay; pi's `/resume` picker deletes its own.

## Permissions

- **`tools: read`:** Codex runs in its read-only sandbox with MCP servers and plugins off; OpenCode and pi get reading tools only; muse runs with its writes and shell disabled at the host; agy and mcode have no read-only mode, so `via` refuses the run.
- **Plan mode:** each harness's own plan mode where it has one. Codex runs in its read-only sandbox and its plan mode; agy and OpenCode run in theirs, which plan and ask rather than write, though the harness decides. pi and muse have none and run as under `tools: read`; mcode is refused (see below).
- **Bypass mode:** Codex runs with full access, no sandbox, as Claude Code itself does in bypass: its commands reach any file and the network. agy runs without its sandbox too, so its commands reach credentials such as `~/.kube`; mcode runs in its full-access permission mode; muse drops its sandbox in bypass mode too.
- **Otherwise:** Codex works in its workspace sandbox and asks before going past it; OpenCode, pi, agy and muse use their own permission settings; mcode runs in its Ask permission mode, which edits the working folder, writes there with simple `echo`/`printf` redirects, and runs in-workspace shell scripts and known read-only commands without asking, and asks for other commands and paths outside. Codex also edits outside a Git repository.
- **Accept-edits and auto modes:** agy runs in its own `accept-edits` or `auto` mode, so it stops asking about edits, or about edits and safe commands. Under agy's `strict` setting, `auto` still asks as `strict` does. In auto mode Codex runs in its auto review mode, where a reviewer approves what it judges safe, network access included, as Claude's auto mode does. Otherwise Codex and OpenCode run as in default mode: Codex edits its workspace unasked already, and OpenCode has no such mode. muse likewise has no accept-edits mode and runs as in default there; in auto mode it asks only when an action requires it. mcode has no accept-edits mode over ACP and runs in Ask there; in auto mode it runs in Auto.
- A harness's question (Codex past its sandbox, OpenCode where its config says `ask`, agy under `request-review` or `strict`) shows in Claude Code's dialog with the harness's own options: a one-time allow, up to two "always allow" options, and a deny. The harness keeps an "always" approval as it does in its own UI, so it can outlive the run: Codex saves a rule for a command prefix. No answer, or `claude -p`, is a deny. Bypass mode approves; don't-ask mode denies. The mode is set when the agent starts; a follow-up to an agent that finished takes the current one. pi never asks.
- When a harness starts its own subagent, `via` approves that call without asking you.

## Harnesses

Each loads its own user config and instructions files (agy reads your global `AGENTS.md`). A harness writes files with its own tools, so Claude Code's rewind doesn't undo its edits: use git for those.

- `claude`: Claude Code itself as the worker: a second session on your own Claude Code login, with your settings and plugins, through [claude-agent-acp](https://github.com/agentclientprotocol/claude-agent-acp), which `via` installs on first use. It runs in the lead's permission mode, plan mode included; in don't-ask mode it runs in its default mode and what it asks is denied. `tools: read` is refused: Claude Code has no enforced read-only mode. `model:` takes an alias (`fable`, `opus`, `sonnet`, `haiku`) or a full model id, the Agent tool's `effort` sets its effort, and `config:` reaches its model options, `fast` and `ultracode`. `claude --resume <id>` opens its session between runs, and forget deletes it.
- `codex`: an interrupted command keeps running until the run ends. A subagent's task shows as its nested agent's prompt only with Codex's v1 subagent tools. Codex lets the model pick, and gpt-6-luna picks the v2 tools. These [send no task text](https://github.com/openai/codex/issues/61750), so the nested agent gets its title instead.
- `agy`: commands run in Antigravity's sandbox, away from credentials such as `~/.kube`, except in bypass mode; its own file edits, and commands that write outside the project, are not held back by it. A command that runs past 10 seconds goes to the background, and agy waits for it before it answers; if it ends its turn first, the answer names the command. The Agent tool's `effort` parameter sets its thought level.
- `opencode`: a read-only run replaces your own `OPENCODE_CONFIG_CONTENT`. An OpenCode background service that starts while a `via` OpenCode agent is working resumes the agent's turn as if it had died, so the turn runs twice ([anomalyco/opencode#51213](https://github.com/anomalyco/opencode/issues/51213)). Opening `opencode` starts one when none is running, and replaces one of another version, as after an upgrade. Start it (`opencode service start`, or `restart` after an upgrade) while no `via` agent is working.
- `mcode`: MiniMax Code over `mcode acp`, on your MiniMax login or API key. Claude's modes map onto its permission mode: Ask in default, accept-edits and don't-ask; Auto in auto; full access in bypass. Plan mode and `tools: read` are refused, because mcode offers no enforced read-only mode over ACP (approving its plan-exit prompt leaves plan mode, and Ask edits the working folder unasked). The Agent tool's `effort` sets its thinking effort, and `config:` reaches its model options such as `contextWindow=1000000`. Messages sent while it runs queue until the current turn ends unless prefixed with `interrupt:`. `mcode --session <id>` opens its session; it offers via no way to delete one. `mcode provider list --json` lists custom provider models; built-in MiniMax models (`minimax/<model>`) are set with a `model:` line.
- `muse`: Meta's Muse models over the Muse CLI's own ACP server, on your Muse login. Claude's modes map onto its mode selector: promptUnmatched in default and accept-edits, onRequest in auto, denyUnmatched in don't-ask and read-only, allowAll in bypass; bypass drops its sandbox, and a read-only run disables its writes and shell at the host. It offers no thinking or config options over ACP, so an `effort` and a `config:` line are refused; your saved muse settings apply instead. In a read-only run its MCP tools follow your muse rules under denyUnmatched, and a project `.mcp.json` — whose servers muse starts at session start in a trusted folder — refuses the read-only run. `muse exec --list-models` lists its models.
- `pi`: any model pi reaches by API key or `/login`. On a ChatGPT login it runs pi's own tools, not Codex's sandbox. `tools:` takes a pi tool list: one of only `read`, `grep`, `find`, `ls` is read-only and skips the project's `.pi` extensions, even in a project you trusted; any other, such as `-bash,read`, can edit, except in plan mode, and loads them.

## Settings

In `/config`, or `pluginConfigs` in `settings.json`:

- `timeoutMinutes` (default 30): a longer run is stopped; its partial output is kept. It's also the only limit on a harness that goes silent: a stretch with nothing to show reads as a wait call, so Claude Code's 10-minute stall check doesn't stop it, and a hung request runs until this limit. Stop the agent yourself if its wait calls don't end.
- `defaultModel`: pi's model when the prompt has no `model:` line.
- `codexAcp` (default `pinned`): `pinned` installs Codex's adapter from the lockfile `via` ships, hash-checked, no install scripts. `latest` installs the newest once per Claude Code session.
- `raiseContextWindow` (default off): Claude Code doesn't know a harness model's context size. It assumes 1M tokens (200k with `CLAUDE_CODE_DISABLE_1M_CONTEXT=1`) and stops a `via` agent there. On, while the main model is a Claude model, `via` raises `CLAUDE_CODE_MAX_CONTEXT_TOKENS` for the session, which also resizes every other model Claude Code doesn't know. It reads the main session's window and takes the value back if that window moved, as with a gateway's `claude-sonnet-latest`, or can't be read, and checks again after `/model` and before each of your turns. A value you set is left alone, unless it is exactly `1000000000`, the value `via` itself sets. Off, `via` only clears that value, left over from before the setting was off, at session start, after `/model` and before each of your turns.

## Develop

`mise install && pnpm install`, then `pnpm lint`, `pnpm test` and `pnpm validate`; see [CONTRIBUTING.md](CONTRIBUTING.md). Harness tool calls show in transcripts as calls to `via`'s `step` tool.

## Credit

Inspired by [pi-agent-for-claude](https://github.com/FazalAAli/pi-agent-for-claude) by Fazal Ali. [claudexor](https://github.com/razzant/claudexor)'s Antigravity adapter was prior art for `via:agy`. The relay bundles the [ACP TypeScript SDK](https://github.com/agentclientprotocol/typescript-sdk) (Apache-2.0) and zod (MIT); see `relay/THIRD_PARTY_LICENSES`. MIT licence.
