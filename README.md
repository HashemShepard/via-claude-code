<img src=".claude-plugin/icon.png" alt="via's icon: a hermit crab peeking out of its shell" width="96">

# via

Codex, Gemini, OpenCode, pi and more as Claude Code subagents, on your own logins.

- **Pain:** you work in Claude Code but pay for other models too. Claude running `codex` from Bash shows you nothing, and swapping Claude's model loses Claude as the lead.
- **Fix:** Claude plans and delegates; the other harness does the work as a real subagent. You see its steps, steer it, answer its questions and follow up.
- **Why care:** each task goes to the harness, model and effort that fits it. The work costs no Claude tokens, and only the answer lands in Claude's context.
- **How:** via drives each CLI over [ACP](https://agentclientprotocol.com) and shows its steps as a subagent's. It stores no credentials.

![A via:codex agent in Claude Code, its steps folded into lines such as "Ran 4 commands"](https://github.com/user-attachments/assets/e36113c3-b375-4f0d-99ae-5851e73105e9)

## Set up

```
claude plugin install via --marketplace SeanLF/via-claude-code
```

Needs Node 22.18+ and npm, and one harness below, signed in. Restart Claude Code after adding a harness.

## Use

"Have codex review src/api."

| Input | Effect |
| --- | --- |
| `model: <model>` line | The harness's model |
| The Agent tool's `effort` | Its thinking level |
| `tools: read` line | Read-only, in any mode |
| `config: <option>=<value>` line | One of its model options |
| `host: <machine>[:<folder>]` line | Runs it on that machine over ssh, in that folder |
| `fork: <agent>` line | Starts from a copy of what that agent knows (Codex, Claude, OpenCode, agy, omp) |
| `via-help` as the prompt | Its options and models |

Lines go at the top of the prompt and hold for follow-ups. `host:` needs an ssh login by key or agent, and node and the harness on that machine's PATH; the agent stays there. Ask Claude to check a machine first: that also adds agents for harnesses only it has, from your next session. Message a running agent to steer it; start with `interrupt:` to stop its current step. Ask Claude to list, open or forget your via agents. Ask how much of each plan is left: Codex, Claude and agy report it. In Claude Code and Codex, each session via starts is named `via: <task>`.

## Harnesses

| Agent type | Runs | `tools: read` | Plan mode |
| --- | --- | --- | --- |
| `via:codex` | [Codex](https://github.com/openai/codex) | yes | yes |
| `via:agy` | [Antigravity CLI](https://github.com/google-antigravity/antigravity-cli) | refused | yes |
| `via:opencode` | [OpenCode](https://opencode.ai) | yes | yes |
| `via:pi` | [pi](https://pi.dev) | reading tools | read-only |
| `via:omp` | [oh-my-pi](https://github.com/can1357/oh-my-pi) | yes | read-only |
| `via:mcode` | MiniMax Code CLI | refused | refused |
| `via:vibe` | Mistral Vibe CLI | refused | refused |
| `via:muse` | Muse CLI | yes | read-only |
| `via:claude` | A second Claude Code session | refused | yes |
| `via:perch` | Perch CLI | refused | yes |

## Permissions

A harness runs its own tools as you, in its nearest match to your Claude Code mode. Bypass means no sandbox and no prompts. Its permission questions show in Claude Code's dialog; don't-ask denies them.

- In a repository you didn't write, use `tools: read`: its `.codex`, `.opencode` or `.omp` config can otherwise run code. Don't use omp there at all: it can run a project's code as it starts (`bunfig.toml`, `.env`, MCP servers), in a read-only run too.
- Perch writes a `.perch/` folder (rules, `PERCH.md`, `mcp.json`) into the work folder and doesn't add it to `.gitignore`. It cannot ask for approval headless: default and accept-edits modes run it in `auto_review`, which stops a run that needs approval and applies nothing; bypass and auto modes run it in `take_the_wheel`. A `tools: read` line is refused, since even a `plan` run writes that folder; plan mode runs it in `plan`. A prompt over 60,000 characters is more than `perch run` takes.
- Approving an omp `task` call approves all its subagent does: omp doesn't ask again.
- Rewind doesn't undo a harness's edits. Use git.
- pi, omp and OpenCode are third-party clients; a subscription login there follows that provider's rules.

## Settings

| Setting | Default | Effect |
| --- | --- | --- |
| `timeoutMinutes` | 30 | Stops a longer run, keeping its output |
| `defaultModel` | | pi's model when the prompt names none |
| `codexAcp` | `pinned` | `latest` installs the newest Codex adapter each session |
| `raiseContextWindow` | off | Lets a via agent pass 1M tokens of context |
| `peerMessages` | off | Gives each harness a `message` tool to reach the lead, a teammate or another session, and an `agents` tool that lists them |

## How it's built

```mermaid
flowchart LR
  cc[Claude Code] <-- plugin API --> client["Client<br><code>hooks/</code>"]
  client --> core["Core<br><code>hooks/*/core/</code><br>pure, no Claude Code types"]
  client <-- JSON lines --> relay["Relay<br><code>relay/</code><br>standalone ACP client"]
  relay <-- ACP --> harness[Codex, OpenCode, pi, ...]
```

- A new harness is one adapter file in `hooks/harness/adapters/`. `via:claude` needed no relay change.
- Another lead, such as via for Codex, would replace only the client layer.

Details in [CONTRIBUTING.md](CONTRIBUTING.md).

## Credit

Inspired by [pi-agent-for-claude](https://github.com/FazalAAli/pi-agent-for-claude) by Fazal Ali; [claudexor](https://github.com/razzant/claudexor)'s Antigravity adapter was prior art for `via:agy`. The relay bundles the [ACP TypeScript SDK](https://github.com/agentclientprotocol/typescript-sdk) (Apache-2.0) and zod (MIT); see `relay/THIRD_PARTY_LICENSES`. MIT licence.
