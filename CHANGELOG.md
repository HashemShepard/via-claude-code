# Changelog

## [0.16.0](https://github.com/SeanLF/via-claude-code/compare/via-v0.15.0...via-v0.16.0) (2026-12-22)


### Changes that you must make

* Update Claude Code to 2.1.354 or later. via 0.15.0 needed 2.1.351. ([11349ef](https://github.com/SeanLF/via-claude-code/commit/11349ef59065e859e282652c1dbea2b2801cda91))


### New

* **Another machine:** a `host: <machine>` line runs an agent's harness on that machine over ssh. You steer it, answer its questions and stop it as usual, and its files stay on that machine. Ask Claude to check a machine first: that also adds agents for harnesses that only it has. Tried with OpenCode, Codex, Claude Code and pi on Linux machines. The other harnesses are not tried yet, and neither is a Mac or Windows machine as the host. ([dea5ac8](https://github.com/SeanLF/via-claude-code/commit/dea5ac833a5616cee921e58c0dd2de89a35ea32d)) ([48ef9f8](https://github.com/SeanLF/via-claude-code/commit/48ef9f8d4ba31c80adda40d1dd4d83f4e7ef7fb7)) ([bd8a7e0](https://github.com/SeanLF/via-claude-code/commit/bd8a7e0e6e9bdc2ae4fae731c79a27a4166485b5)) ([e3f9f8a](https://github.com/SeanLF/via-claude-code/commit/e3f9f8abfeb0d4690311c11225e8c10e8160792e))
* **oh-my-pi:** a new agent, `via:omp`. Don't use it in a repository you don't trust: omp can run a project's code as it starts. ([0a22cf0](https://github.com/SeanLF/via-claude-code/commit/0a22cf0f34b0333a3ca2ac009a0671f9cc4bd054))
* **Fork:** a `fork: <agent>` line starts an agent from a copy of what another one already knows, so several can carry on from one reading of the code. It works with Codex, Claude, OpenCode, agy and omp. ([3da5496](https://github.com/SeanLF/via-claude-code/commit/3da54966d0c712defd9345fb9a92090332dce192))
* **Sign-in:** when Codex or Claude Code isn't signed in, via shows you the sign-in in Claude Code, then runs the task. This also works for a harness on another machine. ([02301b5](https://github.com/SeanLF/via-claude-code/commit/02301b55b88128c6c563b75b7ddf574d21f5e3a9)) ([831ce93](https://github.com/SeanLF/via-claude-code/commit/831ce93cf61b7b0e374326842038d77eb1775a34))
* **Messages between agents:** with the new `peerMessages` setting on, a harness can list and message the lead, a teammate or another session. It is off by default. ([f728fad](https://github.com/SeanLF/via-claude-code/commit/f728fadf74cd3f893715a7f1af70a7425b638c0f)) ([8be0102](https://github.com/SeanLF/via-claude-code/commit/8be0102f7ab67d06ae36e14bb255a2fc0c591f8a)) ([e933765](https://github.com/SeanLF/via-claude-code/commit/e9337651fdd1c99ac95a138c9312b20c0dc9f39b))
* **Forget a pi agent:** ask Claude to forget it, which also deletes its session. ([9013eec](https://github.com/SeanLF/via-claude-code/commit/9013eec3b32b65a14d47d57884620174ee65d3e8))


### Fixes

* An answer that an agent finished before it read your next message now comes back with the reply to that message. Before, only the last reply came back. Thanks to the pi user who reported it with a clear timeline. ([b6c76ea](https://github.com/SeanLF/via-claude-code/commit/b6c76ea9a10fee9ea2c31737b83b6bf24db86a63))
* A run now waits for the helpers that Codex started. Before, it could end and stop them mid-work. Thanks to goldmar, whose example led to this fix. ([9dadefe](https://github.com/SeanLF/via-claude-code/commit/9dadefede94e657d36ab022d351ba5181c91c851)) ([4d6de91](https://github.com/SeanLF/via-claude-code/commit/4d6de913f932095e39dce28aaa3bdaffa6d773ba))
* When you stop a run, or Claude Code is killed, the harness and what it started stop too. ([8f45470](https://github.com/SeanLF/via-claude-code/commit/8f45470f99a1144ca71d89f2552d83d1d03e4ffa)) ([881a337](https://github.com/SeanLF/via-claude-code/commit/881a337a1317355b62f51568e62edbdd1ef8d382)) ([e52d86f](https://github.com/SeanLF/via-claude-code/commit/e52d86fc9c5387b1f8163b52535b24ec8d66705f))
* An `interrupt:` now ends the command that Codex is running. ([4e4c0bc](https://github.com/SeanLF/via-claude-code/commit/4e4c0bcf055d30e88da226623545945279ebb2c1))
* When a harness dies or an install fails, via shows the harness's or npm's own words. ([cce7ab1](https://github.com/SeanLF/via-claude-code/commit/cce7ab1e8d5bdcc0a6b8efcd95471be3b2925f13)) ([ae42d06](https://github.com/SeanLF/via-claude-code/commit/ae42d063a0f8dcd4048b72368fbb5a8aa31ad4c0))
* A harness that isn't signed in names its own login command. ([60b1814](https://github.com/SeanLF/via-claude-code/commit/60b1814a20887ed2582a7e4575d70032f6f7a38f))
* A message to a harness's own subagent is refused at once, and via says whom to message instead. ([b13d0f6](https://github.com/SeanLF/via-claude-code/commit/b13d0f6caf8cf8fde0db22d9d32b3471f6249eed))
* A message you typed that never reached an agent is now reported where you typed it. ([f250c82](https://github.com/SeanLF/via-claude-code/commit/f250c82060f599fda244274395f9b5429deced62))
* Usage numbers show what the harness used in a turn, not the size of its context. ([efc9a9e](https://github.com/SeanLF/via-claude-code/commit/efc9a9ec704d4589c94637eceaf0d06302c3e626))
* Text that a Claude agent writes between tool calls now shows. ([b946900](https://github.com/SeanLF/via-claude-code/commit/b94690061426fc52a002747c1075bf0cb1792bfc))
* A Claude agent no longer registers itself with Remote Control. ([7dc96de](https://github.com/SeanLF/via-claude-code/commit/7dc96de97d4fa7705c9dd002a8a156caf59910a2))


### Known limits

* OpenCode follows its own permission settings. With its standard ones, it runs shell commands without asking, whatever your Claude Code mode.
* pi doesn't say when it reads a message, so a progress note can sometimes come back with an answer, or two answers can run together.

## [0.15.0](https://github.com/SeanLF/via-claude-code/compare/via-v0.14.0...via-v0.15.0) (2026-12-17)


### Changes that you must make

* Update Claude Code to 2.1.351 or later. via 0.14.0 needed 2.1.347. ([eb4a8e3](https://github.com/SeanLF/via-claude-code/commit/eb4a8e3d0204d057335f1b97cc3a16f972bef607))


### New

* **Mistral Vibe:** a new agent, `via:vibe`, does the work with Mistral's Vibe CLI on your Mistral sign-in. Install Vibe with `uv tool install mistral-vibe`, then run `vibe` once to sign in. Pick the model with a `model:` line: a model your Mistral plan does not include is refused, and the refusal names the ones it does. Vibe has no read-only mode, so via refuses `tools: read` and plan mode for it. In auto mode Vibe makes edits without asking and asks you before each command. ([f2092a9](https://github.com/SeanLF/via-claude-code/commit/f2092a9aead536f3a6a2e6bbf1abf3265379d7e7)) ([3642671](https://github.com/SeanLF/via-claude-code/commit/36426714c1a7cd5342fd48ae0ffbf06b1662045c))
* **Claude Code:** a new agent, `via:claude`, does the work in a second Claude Code session, with its own tools, settings and plugins. ([#94](https://github.com/SeanLF/via-claude-code/issues/94)) ([77581e9](https://github.com/SeanLF/via-claude-code/commit/77581e9cbb612bd76f266d97d4f33a2b0604f5de))
* **Usage:** ask Claude how much of each plan is left. Codex, Claude Code and Antigravity report it. The other harnesses say that they report nothing. ([b300b73](https://github.com/SeanLF/via-claude-code/commit/b300b73715c90752bcd24a1b4e2140103c236e68))
* **Session names:** each session that via starts is named `via: <task>` in its harness, so you can find via's sessions in the harness's own list. ([3492bad](https://github.com/SeanLF/via-claude-code/commit/3492bad2429b030da22b36303403e1cc3fd9bc01))


### Fixes

* A `model:` line for `via:vibe` holds for that run only. Before, Vibe saved it as your default model. An `effort` that differs from Vibe's current thinking level is still saved as Vibe's default for that model: Vibe has no way to set it for one run. ([852004b](https://github.com/SeanLF/via-claude-code/commit/852004b3125ca2a874337b892df15a943586ec48))
* via refuses to run a harness in a mode that the harness does not offer. Before, Vibe accepted such a mode and ran in its own default mode. ([852004b](https://github.com/SeanLF/via-claude-code/commit/852004b3125ca2a874337b892df15a943586ec48))
* A harness that takes up to 3 seconds to exit no longer makes via warn about a process left running. ([cd0828c](https://github.com/SeanLF/via-claude-code/commit/cd0828cd3c578af595be0bc26554e1b89b472f8d))
* A Codex permission question names the command that Codex wants to run (codex-acp 2.16.1). ([0c78f8b](https://github.com/SeanLF/via-claude-code/commit/0c78f8bf1c31220bf035d7aa60a4517cd67bb7e4))
* The README is a fifth of its old length. ([de37dc5](https://github.com/SeanLF/via-claude-code/commit/de37dc56083d588838803283bfc80f50d924ca29))

## [0.14.0](https://github.com/SeanLF/via-claude-code/compare/via-v0.13.0...via-v0.14.0) (2026-12-15)


### ⚠ BREAKING CHANGES

* **via:** a pi agent with no stored session starts a new one
* **via:** the agents list shows Claude Code's agents, not via's store
* **via:** a via agent is sized like any model Claude Code doesn't know (1M tokens, 200k with CLAUDE_CODE_DISABLE_1M_CONTEXT=1) unless raiseContextWindow is on.

### Features

* **via:** add MiniMax Code (mcode) harness adapter ([#142](https://github.com/SeanLF/via-claude-code/issues/142)) ([85ac6e4](https://github.com/SeanLF/via-claude-code/commit/85ac6e4031e93100c20268487033098b3ab6eeb5))
* **via:** steers, answers and stops reach a harness run at once over its stdin, not through a polled file ([a785d31](https://github.com/SeanLF/via-claude-code/commit/a785d31c965437209f10f645d19b34754f48fc4b)), refs [#141](https://github.com/SeanLF/via-claude-code/issues/141)
* **via:** the agents list shows Claude Code's agents, not via's store ([57d770c](https://github.com/SeanLF/via-claude-code/commit/57d770c6f70b339371c0e55f06576da9ef828e83)), refs [#118](https://github.com/SeanLF/via-claude-code/issues/118)


### Bug Fixes

* **relay:** a question the agent left open keeps the run going until it is answered ([edbb303](https://github.com/SeanLF/via-claude-code/commit/edbb3036f416bc6cb277942fdf08cea4113f4771)), refs [#130](https://github.com/SeanLF/via-claude-code/issues/130) [#131](https://github.com/SeanLF/via-claude-code/issues/131)
* **via:** a clock that can't be read fails the quiet wait, and its tests run at the step boundary ([cac6eea](https://github.com/SeanLF/via-claude-code/commit/cac6eeaa19d274b04a0297527b6ff5bb3f9af197))
* **via:** a denied hand-off cancels its question only for the call that was denied ([6f6ffe1](https://github.com/SeanLF/via-claude-code/commit/6f6ffe1c4b3a5c780b1ca1487c77876ec0b0ef3d)), refs [#73](https://github.com/SeanLF/via-claude-code/issues/73)
* **via:** a hand-off that comes back refused cancels its question at the agent's next step ([7d34f56](https://github.com/SeanLF/via-claude-code/commit/7d34f564dc0093f91d2f2682b6b5d04ee37ae32e)), refs [#73](https://github.com/SeanLF/via-claude-code/issues/73)
* **via:** a hand-off the person's rule denies cancels its question, so the harness doesn't wait ([9c0fe0e](https://github.com/SeanLF/via-claude-code/commit/9c0fe0e615de557963371d15072fae3e98fcc40b)), refs [#73](https://github.com/SeanLF/via-claude-code/issues/73)
* **via:** a harness silent for minutes keeps its agent alive with a wait call ([#133](https://github.com/SeanLF/via-claude-code/issues/133)) ([0dbf3d0](https://github.com/SeanLF/via-claude-code/commit/0dbf3d0d2f7a02532baffd5a975e80ae6a66f4ea))
* **via:** a harness that isn't signed in says so, instead of crashing the relay ([580d607](https://github.com/SeanLF/via-claude-code/commit/580d6073f8b6202d084db82dcf3e7401804c65e2))
* **via:** a harness's "always allow" reaches you, and your pick reaches the harness ([c156a5a](https://github.com/SeanLF/via-claude-code/commit/c156a5a83ae177bc92b91dbe9aa69287f40ec7b7))
* **via:** a lead reads via's inputs right the first time ([cbea096](https://github.com/SeanLF/via-claude-code/commit/cbea09612c693f8e274b7850a51c2f00dbcbf00b))
* **via:** a pi agent with no stored session starts a new one ([a780433](https://github.com/SeanLF/via-claude-code/commit/a7804337db281fae7a4db829763126bd45d0613c)), refs [#118](https://github.com/SeanLF/via-claude-code/issues/118)
* **via:** a reply to a withdrawn question is refused, not passed to the next ([4dbfd6f](https://github.com/SeanLF/via-claude-code/commit/4dbfd6f6b7fd9523d830eb32bb46c52644a301a2)), refs [#73](https://github.com/SeanLF/via-claude-code/issues/73)
* **via:** a resumed agent whose record is gone is refused with a reason, not restarted on defaults ([f2c45c7](https://github.com/SeanLF/via-claude-code/commit/f2c45c7124a54697e9fcf20ee7f2d03df33189aa)), refs [#140](https://github.com/SeanLF/via-claude-code/issues/140)
* **via:** a resumed Codex agent reopens on its chosen model, so Codex no longer warns that it switched ([4da6f7f](https://github.com/SeanLF/via-claude-code/commit/4da6f7f784f329d2f55b543b5d5e9a06288153c9))
* **via:** a session lets go of a tool call's state when the call ends ([160b7de](https://github.com/SeanLF/via-claude-code/commit/160b7dec6e3bb93cccd3b6520b7b9dd1e4ae6259)), refs [#145](https://github.com/SeanLF/via-claude-code/issues/145)
* **via:** a step the relay refuses on its own no longer ends a Codex turn ([#143](https://github.com/SeanLF/via-claude-code/issues/143)) ([cd55e5a](https://github.com/SeanLF/via-claude-code/commit/cd55e5a5fc2afeff2ac85cbb45609cfcfd29846a))
* **via:** a stop reaches the relay even when a steer is written at the same moment or before the relay listens ([b1a055d](https://github.com/SeanLF/via-claude-code/commit/b1a055d7e60cab7cca7ee8660e5c700ab25a759f)), refs [#139](https://github.com/SeanLF/via-claude-code/issues/139)
* **via:** Codex forget talks ACP v2, as Codex runs do ([db047a7](https://github.com/SeanLF/via-claude-code/commit/db047a78013fb3fa6aba405d7f06b59615f93486)), refs [#145](https://github.com/SeanLF/via-claude-code/issues/145)
* **via:** codex-acp 2.16.0 reopens a session on its saved model, so via no longer names it ([ec999e3](https://github.com/SeanLF/via-claude-code/commit/ec999e3d921f29762666431b3955c8e2256fd6ef))
* **via:** forget believes the relay only when it names the session and a known outcome ([5fca2fd](https://github.com/SeanLF/via-claude-code/commit/5fca2fdc30f67ddc03247a2e6c7f05364897392a)), refs [#145](https://github.com/SeanLF/via-claude-code/issues/145)
* **via:** on Windows a stopped run asks the relay to stop, so it closes the session and the tree ([2d39d57](https://github.com/SeanLF/via-claude-code/commit/2d39d5760436bed9478713101db832aeed152513))
* **via:** prompt lines ending in CRLF are read, so a CRLF tools: read still makes a run read-only ([2ed040f](https://github.com/SeanLF/via-claude-code/commit/2ed040faacaf06cc3ccecab8e1c57252410bfd52)), refs [#144](https://github.com/SeanLF/via-claude-code/issues/144)
* **via:** raise the context window for harness models only when asked ([1f71ad5](https://github.com/SeanLF/via-claude-code/commit/1f71ad547df25bbb604752f166c96b5e6acbac3d)), refs [#116](https://github.com/SeanLF/via-claude-code/issues/116)
* **via:** say when an interrupt cut off what the agent was saying ([313457c](https://github.com/SeanLF/via-claude-code/commit/313457c15e9ff36a0f9160a3df4619cb2aa59b79)), refs [#125](https://github.com/SeanLF/via-claude-code/issues/125)
* **via:** spawn Windows harnesses through cross-spawn and a shared PATH/PATHEXT lookup ([#137](https://github.com/SeanLF/via-claude-code/issues/137)) ([f667f75](https://github.com/SeanLF/via-claude-code/commit/f667f75debd4bb94cde462d76f4311bb6831ef6e))
* **via:** stop Windows process trees with taskkill ([#138](https://github.com/SeanLF/via-claude-code/issues/138)) ([fc0c73b](https://github.com/SeanLF/via-claude-code/commit/fc0c73b0dc03e01c64d3ad08a5bdc05d4d083e4e))

## [0.13.0](https://github.com/SeanLF/via-claude-code/compare/via-v0.12.0...via-v0.13.0) (2026-12-10)


### Changes that you must make

* Remove `thinking:` lines from your prompts, and lines such as `pi-thinking:`. via now refuses them. To set the thinking level, use the `effort` parameter of the Agent tool: `low`, `medium`, `high`, `xhigh` or `max`. If the model does not have that level, via stops before the run and shows the levels that the model has. pi's `off` and `minimal` levels are not available. Muse has no thinking levels, so via refuses an `effort` for Muse. ([#122](https://github.com/SeanLF/via-claude-code/issues/122))
* In a repository that you did not write, use `tools: read`. Plan mode no longer stops the repository's own `.codex` or `.opencode` config from loading. ([#123](https://github.com/SeanLF/via-claude-code/issues/123))
* pi now needs npm, as Codex does. via uses npm to install pi-acp. ([#11](https://github.com/SeanLF/via-claude-code/issues/11))


### New

* **Muse:** a new agent, `via:muse`, does the work with the Muse CLI. ([8d680de](https://github.com/SeanLF/via-claude-code/commit/8d680de407a783ad5a0e0de535f3d426ac8e881f))
* **pi:** pi now connects through pi-acp, the same as the other agents. via installs pi-acp for you. ([#11](https://github.com/SeanLF/via-claude-code/issues/11))


### Changes

* **Plan mode:** Codex, OpenCode and Antigravity now use their own plan mode. Before, via made them read-only, and it did not run Antigravity. pi and Muse have no plan mode, so they stay read-only. ([#123](https://github.com/SeanLF/via-claude-code/issues/123))
* **Auto mode:** Codex now uses its own auto review mode. A reviewer approves the actions that it thinks are safe, network access included, so Codex asks you less. ([#123](https://github.com/SeanLF/via-claude-code/issues/123))
* **OpenCode:** `tools: read` now runs in a project that has an `.opencode` folder. Before, via refused it. ([#123](https://github.com/SeanLF/via-claude-code/issues/123))


### Fixes

* A via agent can write files from its first step. Before, the first step was sometimes read-only. ([#123](https://github.com/SeanLF/via-claude-code/issues/123))
* A follow-up message uses your current permission mode from its first step. Before, its first step used the old mode, for example bypass after you changed to plan. ([#123](https://github.com/SeanLF/via-claude-code/issues/123))
* A continued turn does not repeat the original task. ([#123](https://github.com/SeanLF/via-claude-code/issues/123))
* A question from a running agent shows immediately. A second question in the same call also shows. ([#113](https://github.com/SeanLF/via-claude-code/issues/113))
* A pi dialog shows its message and all its choices. ([#110](https://github.com/SeanLF/via-claude-code/issues/110))
* A tool call that runs for more than 15 minutes continues in the next step. ([#78](https://github.com/SeanLF/via-claude-code/issues/78))
* When you interrupt an agent, via also stops the commands that it left running, if the agent allows this. ([#95](https://github.com/SeanLF/via-claude-code/issues/95))
* via warns you when an agent can leave processes that continue to run. ([#95](https://github.com/SeanLF/via-claude-code/issues/95), [#112](https://github.com/SeanLF/via-claude-code/issues/112))
* If via cannot read an agent's output, it tells you what failed and why. ([#95](https://github.com/SeanLF/via-claude-code/issues/95))
* If you forget an agent in one session, it stays forgotten in all sessions. ([#76](https://github.com/SeanLF/via-claude-code/issues/76))
* A config option that the agent does not have shows a warning. ([#68](https://github.com/SeanLF/via-claude-code/issues/68))
* Two sessions can install codex-acp at the same time. ([#79](https://github.com/SeanLF/via-claude-code/issues/79))
* The agent description tells you that `via-help` is a prompt to send, not a command. ([#86](https://github.com/SeanLF/via-claude-code/issues/86))


### Known problem

* **pi:** a model that is not in pi's built-in list can fail with "Model not found" when pi has just started. This is a pi problem, and it is not fixed: [earendil-works/pi#12995](https://github.com/earendil-works/pi/issues/12995). If it occurs, start the agent again.


## [0.12.0](https://github.com/SeanLF/via-claude-code/compare/via-v0.11.0...via-v0.12.0) (2026-11-30)


### ⚠ BREAKING CHANGES

* **via:** an install from the old marketplace, via@claude-code-subagent-harnesses, gets no more updates. Move it: claude plugin uninstall via@claude-code-subagent-harnesses, claude plugin marketplace remove claude-code-subagent-harnesses, then claude plugin install via --marketplace SeanLF/via-claude-code, and set via's settings in /config again. Agents started before the move can't be continued after it. ([f6251fb](https://github.com/SeanLF/via-claude-code/commit/f6251fb2f6f8d7db47052dec9ddb972558429ee5))
* **via:** via keeps its files (Codex's adapter, messages to running agents, VIA_TRACE traces) in its Claude Code plugin data folder, which uninstalling via deletes. It no longer reads ~/.claude/via, so Codex's adapter installs again on first use, and you can delete that folder. ([c9c6fe7](https://github.com/SeanLF/via-claude-code/commit/c9c6fe744968f14dd7e3ec51ed822f7dfc0369af))

### Features

* **via:** Claude has an agents tool for via's 50 most recent agents: list them, open one in its harness's own UI, or forget one. Forget deletes the harness's session for good, except Codex, which archives it; it refuses agy and pi agents. ([f4d2efb](https://github.com/SeanLF/via-claude-code/commit/f4d2efbf7629ff7bdcca545c5b70ff8949523258))
* **via:** each Claude Code permission mode means the same for every harness, never more than you gave Claude. In bypass mode agy now runs without its sandbox, so its commands can reach files like ~/.kube. In accept-edits and auto modes it uses agy's own modes of those names. Codex and OpenCode are unchanged. ([48c3601](https://github.com/SeanLF/via-claude-code/commit/48c36011311ab56282c491280f93e97478c4eb5c))


### Bug Fixes

* **via:** a main model Claude Code doesn't know, such as a gateway's claude-sonnet-latest, keeps its own context window. via's raised window used to reach it too, at a billion tokens, so it never auto-compacted. ([cf064a5](https://github.com/SeanLF/via-claude-code/commit/cf064a5d3a8537c82382c7a80861ca763b621eb2))
* **via:** a Codex adapter install that was cut off halfway is installed again, instead of being run as it is. ([c9c6fe7](https://github.com/SeanLF/via-claude-code/commit/c9c6fe744968f14dd7e3ec51ed822f7dfc0369af))
* **via:** a lost session is now also read from ACP's error code, not only from the error's wording, so a harness that refuses it with -32002 (agy does since 1.5.20) gets via's message, and your next message starts a new session. ([f551994](https://github.com/SeanLF/via-claude-code/commit/f5519940bad5fe8f95247d64c76575d71a8896c5))
* **via:** via asks Node whether it runs TypeScript, so Node 23.0 to 23.5, which can't, gets a clear message instead of a failed run. ([baa5382](https://github.com/SeanLF/via-claude-code/commit/baa5382b7491d0fb2c732f795963506df8ea6ca3))
* **via:** Codex's adapter, codex-acp, is 2.12.1, up from 2.10.0. ([cf064a5](https://github.com/SeanLF/via-claude-code/commit/cf064a5d3a8537c82382c7a80861ca763b621eb2))

## [0.11.0](https://github.com/SeanLF/claude-code-subagent-harnesses/compare/via-v0.10.0...via-v0.11.0) (2026-11-24)


### Features

* **via:** a harness's question is asked in Claude Code's question dialog, and can go to the main agent ([194febf](https://github.com/SeanLF/claude-code-subagent-harnesses/commit/194febf28b760e47f81369cdc8bc06f9ee6a281f))
* **via:** a new harness session is named after its via agent, where the agent can retitle one ([7b0509f](https://github.com/SeanLF/claude-code-subagent-harnesses/commit/7b0509fda40ed5c49faeaddecbf117b8b6a83b86))
* **via:** agy runs over ACP, through the relay Codex and OpenCode use ([babca6c](https://github.com/SeanLF/claude-code-subagent-harnesses/commit/babca6c216ccebc81165f96ac9c1c9ec74b7646c))
* **via:** VIA_TRACE writes a trace of each relay run; Biome holds tests to the Tests bar ([8e3d06c](https://github.com/SeanLF/claude-code-subagent-harnesses/commit/8e3d06c123a4040f55234abdf69ddbf35f990e7b))


### Bug Fixes

* deliver child completions during parent tools ([#27](https://github.com/SeanLF/claude-code-subagent-harnesses/issues/27)) ([47b0b1d](https://github.com/SeanLF/claude-code-subagent-harnesses/commit/47b0b1d37cd970d307c21f566ae16adc66aef5b3))
* **via:** a group of via steps is one counted line from its first call, so it no longer changes height ([f360498](https://github.com/SeanLF/claude-code-subagent-harnesses/commit/f360498ec54f13c6cea36cb1111934c5a9256fcd))
* **via:** a harness command longer than ten seconds is reported, not denied ([ba3f25d](https://github.com/SeanLF/claude-code-subagent-harnesses/commit/ba3f25d7ff0a4c10f9e0d86541600b47d361a99f))
* **via:** a long Codex question shows whole, not cut at its field's title ([7f36eee](https://github.com/SeanLF/claude-code-subagent-harnesses/commit/7f36eeef664e8b612ec6a375ea6bf3621d79a507))
* **via:** an image path in a prompt is checked and read through one open file ([0934cac](https://github.com/SeanLF/claude-code-subagent-harnesses/commit/0934cac55846d40df8d22363c153ca059e7ccd2b))
* **via:** an interrupt stops the commands of the step it cuts off ([#58](https://github.com/SeanLF/claude-code-subagent-harnesses/issues/58)) ([5838e5a](https://github.com/SeanLF/claude-code-subagent-harnesses/commit/5838e5ab1447bfae3d47d23368e1b43abe73d0f5))
* **via:** Codex runs on codex-acp 2.10.0; CI tests Codex 0.172.0 and OpenCode 2.4.1 ([4fc914b](https://github.com/SeanLF/claude-code-subagent-harnesses/commit/4fc914b634e1df2b3e34ee7b1cd70e42926b56e6))
* **via:** Codex runs on codex-acp 2.9.0, the relay on ACP SDK 2.9.1 ([4ae5300](https://github.com/SeanLF/claude-code-subagent-harnesses/commit/4ae5300be03a8a1632ea0f7117615d0d749279d9))

## [0.10.0](https://github.com/SeanLF/claude-code-subagent-harnesses/compare/via-v0.9.0...via-v0.10.0) (2026-11-17)


### Features

* **via:** a config line sets a harness's own session option, such as Codex's fast mode ([dc3e2aa](https://github.com/SeanLF/claude-code-subagent-harnesses/commit/dc3e2aa0f24e73165dba5d3f40024e700dfbad7e))
* **via:** a harness's questions reach you in Claude Code's own form ([4fad16c](https://github.com/SeanLF/claude-code-subagent-harnesses/commit/4fad16cf569a221fae3520c8d9e995e46bfdd151))
* **via:** Codex runs with full access in bypass mode, as Claude Code itself does ([c2c4466](https://github.com/SeanLF/claude-code-subagent-harnesses/commit/c2c446632585bf40df8367a4b1d51815b9102719))
* **via:** nested agents show thinking and plan updates, through the shared step writer ([#54](https://github.com/SeanLF/claude-code-subagent-harnesses/issues/54)) ([e0c5751](https://github.com/SeanLF/claude-code-subagent-harnesses/commit/e0c5751567f16f54e2a0f0ab10a2855df9f94601))


### Bug Fixes

* **via:** a Codex subagent's task is its nested agent's prompt; a follow-up while it works is a row in its view ([761c3e0](https://github.com/SeanLF/claude-code-subagent-harnesses/commit/761c3e09714d7ed479429cbd0a56842c4969c0c9))
* **via:** a config line sets only options that tune the model, refusing the rest ([c8144fd](https://github.com/SeanLF/claude-code-subagent-harnesses/commit/c8144fd9df435b1003e5d772a195738c8dee95ec))
* **via:** a harness's images, audio, resources and links reach Claude as Claude Code words them ([e4f36d4](https://github.com/SeanLF/claude-code-subagent-harnesses/commit/e4f36d440e47f02f08ca40ee5b0911e465237a13))
* **via:** a harness's warning follows its answer, apart from it, not inside it ([828d81d](https://github.com/SeanLF/claude-code-subagent-harnesses/commit/828d81de8b3bb0e3d724ab6dfe77369f0010d499))
* **via:** a message to a subagent is said once it is whole, and its images are saved ([3e6f348](https://github.com/SeanLF/claude-code-subagent-harnesses/commit/3e6f348bf8086673f939d2f90647dc8cb5144b6a))
* **via:** a refused config line on an agent with no model-tuning options says so ([6b6cad5](https://github.com/SeanLF/claude-code-subagent-harnesses/commit/6b6cad533eac3a2cc78b5cc35e1271803ee5018e))
* **via:** a refused model, mode or config option keeps the harness's reason ([db3de22](https://github.com/SeanLF/claude-code-subagent-harnesses/commit/db3de22347ed7115982ab440e4b17796bfd919ef))
* **via:** a refused or limit-stopped ACP run says so instead of signing ([#53](https://github.com/SeanLF/claude-code-subagent-harnesses/issues/53)) ([7625232](https://github.com/SeanLF/claude-code-subagent-harnesses/commit/7625232bc607668707df81b55a746641a9245db4))
* **via:** a run that ends or is stopped closes its ACP session, for an agent that can close one ([f4a2655](https://github.com/SeanLF/claude-code-subagent-harnesses/commit/f4a2655c094a02667a66e8f4771f63b48e968c79))
* **via:** agy's tool steps are calls to the step tool, with their output; the dead status line goes ([d243076](https://github.com/SeanLF/claude-code-subagent-harnesses/commit/d24307612c56b6bef407b4121c524d8e24ad4efa))
* **via:** an auto-mode agent hands back what via says before running it ([daa3e84](https://github.com/SeanLF/claude-code-subagent-harnesses/commit/daa3e848493cf4808551fbe93d9f4835eb2f323d))
* **via:** Codex and OpenCode take the thinking levels each model offers, not via's lists ([12b8927](https://github.com/SeanLF/claude-code-subagent-harnesses/commit/12b8927f408d04397c8ce4e0e294f02981e31e46))
* **via:** Codex runs on codex-acp 2.7.0, not its preview ([3978d2e](https://github.com/SeanLF/claude-code-subagent-harnesses/commit/3978d2e4aa7226ce0dd90eda611834e8e503c5ea))
* **via:** hooks describe the harness types they read; a check keeps those copies honest ([#55](https://github.com/SeanLF/claude-code-subagent-harnesses/issues/55)) ([809b869](https://github.com/SeanLF/claude-code-subagent-harnesses/commit/809b8697800c4c8fd3c5fc17b091d701acaa518f))

## [0.9.0](https://github.com/SeanLF/claude-code-subagent-harnesses/compare/via-v0.8.1...via-v0.9.0) (2026-11-11)


### Bug Fixes

* keep quiet nested agents in via ([#24](https://github.com/SeanLF/claude-code-subagent-harnesses/issues/24)) ([2ad040c](https://github.com/SeanLF/claude-code-subagent-harnesses/commit/2ad040cfe2a47184355a5ae890701dd86b39632c))
* **via:** a nested agent in a new process answers its saved report or the cut-off, never the model ([#46](https://github.com/SeanLF/claude-code-subagent-harnesses/issues/46)) ([26f00a7](https://github.com/SeanLF/claude-code-subagent-harnesses/commit/26f00a740fb99bf9bd0802fb37d2a184a81a278e))
* **via:** an answer said before the run's last call is said again at the end ([#48](https://github.com/SeanLF/claude-code-subagent-harnesses/issues/48)) ([3974216](https://github.com/SeanLF/claude-code-subagent-harnesses/commit/39742165ff8a974349c7921c708218b8a147eeec))


### Code Refactoring

* **via:** one stored record per agent, one replay path, one step writer ([#49](https://github.com/SeanLF/claude-code-subagent-harnesses/issues/49)) ([d40e327](https://github.com/SeanLF/claude-code-subagent-harnesses/commit/d40e327836668f7800a6d563a9ef29407de68500))

## [0.8.1](https://github.com/SeanLF/claude-code-subagent-harnesses/compare/via-v0.8.0...via-v0.8.1) (2026-11-02)


### Bug Fixes

* **via:** a step's and a nested child's waits run as bounded engine nouns ([#41](https://github.com/SeanLF/claude-code-subagent-harnesses/issues/41)) ([c088c91](https://github.com/SeanLF/claude-code-subagent-harnesses/commit/c088c914619150573cf6794dd019fa85e368277a))

## [0.8.0](https://github.com/SeanLF/claude-code-subagent-harnesses/compare/via-v0.7.0...via-v0.8.0) (2026-10-28)


### Features

* a harness's own subagents show as agents nested under the via agent ([b612672](https://github.com/SeanLF/claude-code-subagent-harnesses/commit/b61267254ade8c88b00cb845272efeb0c03eca3e))


### Bug Fixes

* a message typed into a running via agent's view reaches its harness ([118f9e2](https://github.com/SeanLF/claude-code-subagent-harnesses/commit/118f9e261fe7f6977e4f94fed3502d47011f8d10))
* via agents survive a session sent to the background, and a refused model gets a did-you-mean ([a83205c](https://github.com/SeanLF/claude-code-subagent-harnesses/commit/a83205ce420810306541c2e20d6a35aa0d269bde))

## [0.7.0](https://github.com/SeanLF/claude-code-subagent-harnesses/compare/via-v0.6.0...via-v0.7.0) (2026-10-26)


### Features

* via agents run as the harness's model, show its compactions, and list the models it offers ([de199ef](https://github.com/SeanLF/claude-code-subagent-harnesses/commit/de199efbbd98980866159b3953c91707a0737efb))

## [0.6.0](https://github.com/SeanLF/claude-code-subagent-harnesses/compare/via-v0.5.1...via-v0.6.0) (2026-10-26)


### Features

* pi subagents show native tool rows, diffs and command output ([7e78f3c](https://github.com/SeanLF/claude-code-subagent-harnesses/commit/7e78f3c32965654720d0142b9cc298485b14c128))

## [0.5.1](https://github.com/SeanLF/claude-code-subagent-harnesses/compare/via-v0.5.0...via-v0.5.1) (2026-10-26)


### Bug Fixes

* Esc on a via agent stops its harness, not only the wait ([3ccfd8a](https://github.com/SeanLF/claude-code-subagent-harnesses/commit/3ccfd8a7e393cc2006191e2a22af352ef940f593)), closes [#9](https://github.com/SeanLF/claude-code-subagent-harnesses/issues/9)
* the relay declares no plan capability, so a Codex markdown plan shows as text ([f97a9b7](https://github.com/SeanLF/claude-code-subagent-harnesses/commit/f97a9b741d98d7620635b247763c0cdd741d4ce7)), closes [#13](https://github.com/SeanLF/claude-code-subagent-harnesses/issues/13)

## [0.5.0](https://github.com/SeanLF/claude-code-subagent-harnesses/compare/via-v0.4.1...via-v0.5.0) (2026-10-25)


### Features

* harness tool calls fold into one line, as Claude Code folds its own ([1bebbab](https://github.com/SeanLF/claude-code-subagent-harnesses/commit/1bebbab001b9258a6b866892c09c4282a3705677))

## [0.4.1](https://github.com/SeanLF/claude-code-subagent-harnesses/compare/via-v0.4.0...via-v0.4.1) (2026-10-25)


### Bug Fixes

* via agents work in team mode, and the ACP parser is typed against the SDK and skips malformed content ([2253f86](https://github.com/SeanLF/claude-code-subagent-harnesses/commit/2253f86dbe2e62be0f1f785f4ae9c91f7b6f0252))

## [0.4.0](https://github.com/SeanLF/claude-code-subagent-harnesses/compare/via-v0.3.0...via-v0.4.0) (2026-10-25)


### Features

* Codex and OpenCode subagents show native tool rows, Claude Code's own summary, command output, diffs and images ([c36a2e0](https://github.com/SeanLF/claude-code-subagent-harnesses/commit/c36a2e0ecc1c5fd58b2d5c22ddb2212890a39883))

## [0.3.0](https://github.com/SeanLF/claude-code-subagent-harnesses/compare/via-v0.2.1...via-v0.3.0) (2026-10-24)


### Features

* a message to a running Codex or OpenCode agent reaches it at its next step ([230327b](https://github.com/SeanLF/claude-code-subagent-harnesses/commit/230327b48dc7928bb2608898991269fc3113d5e3))

## [0.2.1](https://github.com/SeanLF/claude-code-subagent-harnesses/compare/via-v0.2.0...via-v0.2.1) (2026-10-24)


### Bug Fixes

* via-help, agent descriptions and SendMessage say Codex and OpenCode read a message after their current answer, not mid-run ([0a8282f](https://github.com/SeanLF/claude-code-subagent-harnesses/commit/0a8282f87b64d10a37ee959d83eb60a47c37fd7e))

## [0.2.0](https://github.com/SeanLF/claude-code-subagent-harnesses/compare/via-v0.1.0...via-v0.2.0) (2026-10-24)


### Features

* via runs Codex, Antigravity, OpenCode and pi as native Claude Code subagents ([7d5568d](https://github.com/SeanLF/claude-code-subagent-harnesses/commit/7d5568dfb394903fd13f9034f7c4ce278b64bbc1))
