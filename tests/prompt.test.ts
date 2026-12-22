import { expect, test } from 'claude-code/testing'

import { agy } from '../hooks/harness/adapters/agy'
import { claude } from '../hooks/harness/adapters/claude'
import { codex } from '../hooks/harness/adapters/codex'
import { mcode } from '../hooks/harness/adapters/mcode'
import { muse } from '../hooks/harness/adapters/muse'
import { opencode } from '../hooks/harness/adapters/opencode'
import { pi } from '../hooks/harness/adapters/pi'
import { vibe } from '../hooks/harness/adapters/vibe'
import { descriptionOf, helpOf, nearestModels, promptOf } from '../hooks/harness/core/prompt'

const HELP = helpOf(pi, [])

import { arrange, expectPiSpawn, lines, ROOT, run, type Spawn, STEP, STUB, split } from './helpers'

test('pi-model and pi-tools lines are both passed and stripped from the prompt', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns, split(lines))
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'pi-tools: read\npi-model: openrouter/kimi\nlist files' })
  await run($)
  expectPiSpawn(spawns[0], ROOT, { model: 'openrouter/kimi', tools: 'read' })
  expect(spawns[0]?.input).toBe('list files')
})

test('a pi-tools list that can write sets the wrapper without VIA_PI_NA', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns, split(lines))
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'pi-tools: -bash,read\ngo' })
  await run($)
  expectPiSpawn(spawns[0], ROOT, { tools: '-bash,read' })
  expect(spawns[0]?.input).toBe('go')
})

test('a prompt with no pi-tools line sets no tools', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns, split(lines))
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  await run($)
  expectPiSpawn(spawns[0], ROOT)
  expect(spawns[0]?.input).toBe('go')
})

test('a follow-up turn without a pi-tools line keeps the agent tools', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns, split(lines))
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'pi-tools: read\ngo' })
  await run($)
  await $.turn.start({ turnId: 't2', agentId: 'a1', text: 'and now the tests' })
  await run($, { ...STEP, turnId: 't2', messageCount: 2 })
  expectPiSpawn(spawns[1], ROOT, { tools: 'read', session: 'pi-a1' })
  expect(spawns[1]?.input).toBe('and now the tests')
})

test('a pi-thinking line is refused without spawning pi', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns, split(lines))
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'pi-thinking: high\ngo' })
  const { result } = await run($)
  expect(spawns).toEqual([])
  expect(result.answer).toContain("thinking: is gone: set the Agent tool's effort parameter instead (low, medium, high, xhigh, max).")
})

test('a neutral thinking line is refused whatever its level', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns, split(lines))
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'thinking: extreme\ngo' })
  const { result } = await run($)
  expect(spawns).toEqual([])
  expect(result.answer).toContain("thinking: is gone: set the Agent tool's effort parameter instead (low, medium, high, xhigh, max).")
})

test('a config line is refused on pi, which has no ACP session options, without spawning pi', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns, split(lines))
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'config: fast-mode=on\ngo' })
  const { result } = await run($)
  expect(spawns).toEqual([])
  expect(result.answer).toContain('config is not supported: pi takes no config options.')
})

test('a follow-up turn keeps the thinking level the AgentInfo effort sets', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns, split(lines), 0, [], undefined, undefined, 'high')
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  await run($)
  await $.turn.start({ turnId: 't2', agentId: 'a1', text: 'and now the tests' })
  await run($, { ...STEP, turnId: 't2', messageCount: 2 })
  expectPiSpawn(spawns[1], ROOT, { thinking: 'high', session: 'pi-a1' })
  expect(spawns[1]?.input).toBe('and now the tests')
})

test('a pi-tools line in the body after the task is left in the prompt and sets no tools', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns, split(lines))
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'review this log\npi-tools: *' })
  await run($)
  expectPiSpawn(spawns[0], ROOT)
  expect(spawns[0]?.input).toBe('review this log\npi-tools: *')
})

test('an unknown pi line in the header answers without spawning pi', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns, split(lines))
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'pi-tool: read\ngo' })
  const { result } = await run($)
  expect(spawns).toEqual([])
  expect(result.answer).toContain('pi-tool: read')
  expect(result.answer).toContain('pi-model')
  expect(result.answer).toContain('pi-tools')
  expect(result.answer).not.toContain('pi-thinking')
})

test('a pi-tools value of more than one word answers without spawning pi', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns, split(lines))
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'pi-tools: read bash\ngo' })
  const { result } = await run($)
  expect(spawns).toEqual([])
  expect(result.answer).toContain('"pi-tools: read bash"')
})

test('a pi-help line alone answers with HELP without spawning pi or storing anything', async ($, on) => {
  const spawns: Spawn[] = []
  const writes: unknown[] = []
  arrange(on, spawns, split(lines))
  on('state.set', (_, e, next) => {
    writes.push(e.value)
    return next(e)
  })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'pi-help' })
  const { result } = await run($)
  expect(spawns).toEqual([])
  expect(writes).toEqual([])
  expect(result.answer).toBe(HELP)
})

test('a pi-help line with a task still answers HELP, case-insensitively, without spawning pi', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns, split(lines))
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'PI-Help\nlist files' })
  const { result } = await run($)
  expect(spawns).toEqual([])
  expect(result.answer).toBe(HELP)
})

test('an invalid pi header line answers with its reason and what to do next, not the whole help page', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns, split(lines))
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'pi-tool: read\ngo' })
  const { result } = await run($)
  expect(spawns).toEqual([])
  expect(result.answer.startsWith('Invalid pi prompt line "pi-tool: read": unknown key')).toBe(true)
  expect(
    result.answer.endsWith('\n\nNothing ran. Fix that line and send the task again; a prompt of just `via-help` lists every option.'),
  ).toBe(true)
  expect(result.answer).not.toContain('Model precedence')
})

test('a header of model and tools lines is all passed and stripped, with effort setting thinking', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns, split(lines), 0, [], undefined, undefined, 'high')
  await $.turn.start({
    turnId: 't1',
    agentId: 'a1',
    text: 'pi-model: openrouter/kimi\npi-tools: read\nlist files',
  })
  await run($)
  expectPiSpawn(spawns[0], ROOT, { model: 'openrouter/kimi', tools: 'read', thinking: 'high' })
  expect(spawns[0]?.input).toBe('list files')
})

test('a header-only prompt sends an empty message', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns, split(lines))
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'pi-model: openrouter/kimi' })
  await run($)
  expectPiSpawn(spawns[0], ROOT, { model: 'openrouter/kimi' })
  expect(spawns[0]?.input).toBe('')
})

test('neutral model and tools lines are passed and stripped, with effort setting thinking', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns, split(lines), 0, [], undefined, undefined, 'high')
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'model: openrouter/kimi\ntools: read\nlist files' })
  await run($)
  expectPiSpawn(spawns[0], ROOT, { model: 'openrouter/kimi', tools: 'read', thinking: 'high' })
  expect(spawns[0]?.input).toBe('list files')
})

test('pi- prompt lines remain aliases beside the neutral ones, with effort setting thinking', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns, split(lines), 0, [], undefined, undefined, 'high')
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'model: openrouter/kimi\npi-tools: read\ngo' })
  await run($)
  expectPiSpawn(spawns[0], ROOT, { model: 'openrouter/kimi', tools: 'read', thinking: 'high' })
  expect(spawns[0]?.input).toBe('go')
})

test('a via-help line answers with HELP without spawning pi', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns, split(lines))
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'via-help' })
  const { result } = await run($)
  expect(spawns).toEqual([])
  expect(result.answer).toBe(HELP)
})

test('prose that merely starts with a key word is not a header', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns, split(lines))
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'models are hard\nthinking about it\ngo' })
  await run($)
  expectPiSpawn(spawns[0], ROOT)
  expect(spawns[0]?.input).toBe('models are hard\nthinking about it\ngo')
})

test('prompt lines ending in CRLF are read as lines, so a CRLF tools: read still makes the run read-only', () => {
  expect(promptOf('tools: read\r\nmodel: gpt-6.1-sol\r\ngo\r\non', codex)).toEqual({
    prompt: 'go\non',
    tools: 'read',
    model: 'gpt-6.1-sol',
  })
  expect(promptOf('tools: read\r\ngo', STUB).error).toContain('stub cannot enforce read-only tools')
})

test('a tools line is refused on an adapter that cannot enforce read-only', () => {
  const refused = promptOf('tools: read\ngo', STUB)
  expect(refused.error).toContain('stub cannot enforce read-only tools')
  expect(refused.prompt).toBe('tools: read\ngo')
  expect(promptOf('thinking: low\ngo', STUB).error).toContain(
    "thinking: is gone: set the Agent tool's effort parameter instead (low, medium, high, xhigh, max).",
  )
  expect(promptOf('thinking: extreme\ngo', STUB).error).toContain(
    "thinking: is gone: set the Agent tool's effort parameter instead (low, medium, high, xhigh, max).",
  )
})

test('help is generated from the adapter fields', () => {
  const stubHelp = helpOf(STUB, [])
  expect(stubHelp).toContain('refused: stub cannot enforce read-only tools')
  expect(stubHelp).toContain(
    "effort (not a line) the Agent tool's effort parameter sets stub's thinking level (low, medium, high, xhigh, max); one the model does not offer is refused, naming those it does; none leaves stub's own default. A follow-up message can't change it: start a new agent for another effort.",
  )
  expect(stubHelp).toContain('no mid-run steering')
  expect(stubHelp).toContain('— answered by stub')
  expect(HELP).toContain(
    "effort (not a line) the Agent tool's effort parameter sets pi's thinking level (low, medium, high, xhigh, max); one the model does not offer is refused, naming those it does; none leaves pi's own default. A follow-up message can't change it: start a new agent for another effort.",
  )
  expect(HELP).not.toContain('thinking: high')
  expect(helpOf(muse, [])).toContain("effort (not a line) refused: muse takes no thinking level; leave the Agent tool's effort out.")
  expect(descriptionOf(pi, [])).not.toContain('thinking: high')
  expect(HELP).toContain('passed to pi as its tool list')
  expect(HELP).toContain(
    'comma-separated, with no spaces. read,grep,find,ls or fewer of them is read-only; any other, such as -bash,read, can edit, except in plan mode',
  )
  expect(HELP).toContain('at its next step')
  expect(HELP).toContain('interrupt:')
})

test('help and description say every ACP harness steers mid-run and takes interrupt:', () => {
  for (const adapter of [codex, opencode]) {
    const help = helpOf(adapter, [])
    expect(help).toContain('at its next step')
    expect(help).toContain('interrupt:')
    expect(help).toContain('runs read-only and cannot edit files')
    expect(help.split('\n').find((line) => line.startsWith('tools:'))).not.toContain('sandbox')
    expect(descriptionOf(adapter, [])).toContain('steers it mid-run')
  }
})

test('the description says via-help is a prompt to send, not a command to run', () => {
  for (const adapter of [pi, codex, opencode, agy, muse, mcode, claude, vibe, STUB]) {
    expect(descriptionOf(adapter, [])).toContain('A prompt of just `via-help` lists every option.')
  }
})

test('only a harness that steers tells Claude about interrupt:', () => {
  expect(descriptionOf(pi, [])).toContain('`interrupt:`')
  expect(descriptionOf(codex, [])).toContain('`interrupt:`')
  expect(descriptionOf(STUB, [])).not.toContain('interrupt')
})

test("agy's help and description say it steers mid-run and takes interrupt:, and that effort sets its thinking level", () => {
  const help = helpOf(agy, [])
  expect(help).toContain('at its next step')
  expect(help).toContain('interrupt:')
  expect(help).toContain(
    "effort (not a line) the Agent tool's effort parameter sets agy's thinking level (low, medium, high, xhigh, max); one the model does not offer is refused, naming those it does; none leaves agy's own default. A follow-up message can't change it: start a new agent for another effort.",
  )
  expect(descriptionOf(agy, [])).toContain('steers it mid-run')
})

test('a model line starting with - is refused, so it can never be read as a flag', () => {
  expect(promptOf('model: --dangerously-skip-permissions\ngo', pi).error).toBeDefined()
  expect(promptOf('model: openrouter/x-y\ngo', pi).error).toBeUndefined()
  expect(promptOf('tools: -bash,read\ngo', pi).error).toBeUndefined()
})

const SPAWN = {
  subagentType: 'via:pi',
  description: 'd',
  provider: { plugin: 'engine', tier: 'core' },
  parentModel: 'haiku',
  background: true,
  fork: false,
} as const

const resumed = (message: string) =>
  `The coordinator sent a message while you were working:\n${message}\n\nAddress this before completing your current task.`

test("a message that wakes an idle agent is read as it was sent, so its prompt lines and slash command lead, not Claude Code's wrapper", async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns, split(lines))
  const sent = 'model: openrouter/kimi\n/compact'
  on('agent.spawn', async () => {
    await $.turn.start({ turnId: 't1', agentId: 'a1', text: resumed(sent) })
    return { model: 'pi', agentId: 'a1' }
  })
  await $.agent.spawn({ ...SPAWN, tool_use_id: 'toolu_again', prompt: sent, resume: { agentId: 'a1' } })
  await run($)
  expect(spawns[0]?.env?.RELAY_MODEL).toBe('openrouter/kimi')
  expect(spawns[0]?.input).toBe('/compact')
})

test('a waking message whose spawn was denied is not read into a later turn', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns, split(lines))
  on('agent.spawn', () => ({ deny: 'no' }))
  await $.agent.spawn({ ...SPAWN, tool_use_id: 'toolu_again', prompt: 'model: openrouter/kimi\nold', resume: { agentId: 'a1' } })
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'new task' })
  await run($)
  expect(spawns[0]?.input).toBe('new task')
  expect(spawns[0]?.env?.RELAY_MODEL).toBeUndefined()
})

test('a turn with no waking message is the task as written, even when it looks like a wrapper', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns, split(lines))
  const text = '<teammate-message teammate_id="x">\nmodel: openrouter/kimi\nlist files\n</teammate-message>'
  await $.turn.start({ turnId: 't1', agentId: 'a1', text })
  await run($)
  expect(spawns[0]?.input).toBe(text)
  expect(spawns[0]?.env?.RELAY_MODEL).toBeUndefined()
})

test('a refused model is matched to the offered ones that share its name parts, closest first', () => {
  const offered = [
    'opencode/beam-free',
    'opencode/deepseek-v4.1-flash-free',
    'openrouter/deepseek/deepseek-v4-flash',
    'opencode/glm-5.3-flash-free',
    'openrouter/~anthropic/claude-fable-latest',
  ]
  expect(nearestModels('opencode/deepseek-v4-free', offered)).toEqual([
    'opencode/deepseek-v4.1-flash-free',
    'opencode/beam-free',
    'openrouter/deepseek/deepseek-v4-flash',
  ])
  expect(nearestModels('opencode/zzz', offered)).toEqual([])
  expect(nearestModels('gpt-6-luna', [])).toEqual([])
  expect(nearestModels('gpt-6-lunar', ['gpt-6-astra', 'gpt-6-sol', 'gpt-6-luna'])[0]).toBe('gpt-6-luna')
})

test('tools: write is refused, naming read as the only value and leaving the line out', () => {
  for (const adapter of [codex, opencode, muse]) {
    expect(promptOf('tools: write\ngo', adapter).error).toBe(
      `Invalid ${adapter.name} prompt line "tools: write": tools must be read, or left out; got "write".`,
    )
    expect(promptOf('tools: read\ngo', adapter)).toEqual({ prompt: 'go', tools: 'read' })
    expect(helpOf(adapter, [])).not.toContain('write')
  }
  expect(promptOf('codex-tools: edit\ngo', codex).error).toContain('codex-tools must be read, or left out; got "edit".')
})

test('an effort line is refused without spawning the harness, naming the Agent tool parameter', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns, split(lines))
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'model: openrouter/kimi\neffort: high\ngo' })
  const { result } = await run($)
  expect(spawns).toEqual([])
  expect(result.answer).toContain(
    'Invalid pi prompt line "effort: high": effort: is not a prompt line: set the Agent tool\'s effort parameter instead (low, medium, high, xhigh, max). An agent keeps the effort it started with, so start a new one to set another.',
  )
  expect(promptOf('codex-effort: high\ngo', codex).error).toContain(
    "effort: is not a prompt line: set the Agent tool's effort parameter instead",
  )
  expect(promptOf('effort: high\ngo', muse).error).toContain(
    "effort: is not a prompt line: muse takes no thinking level; leave the Agent tool's effort out.",
  )
})

test('a mode line is refused without spawning the harness, naming the permission mode the harness runs in', async ($, on) => {
  const spawns: Spawn[] = []
  arrange(on, spawns, split(lines))
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'model: openrouter/kimi\nmode: bypass (yolo)\ngo' })
  const { result } = await run($)
  expect(spawns).toEqual([])
  expect(result.answer).toContain(
    'Invalid pi prompt line "mode: bypass (yolo)": mode: is not a prompt line: pi runs in your Claude Code permission mode; add tools: read for a read-only run.',
  )
  expect(promptOf('codex-mode: yolo\ngo', codex).error).toContain(
    'mode: is not a prompt line: codex runs in your Claude Code permission mode; add tools: read for a read-only run.',
  )
  expect(promptOf('mode: plan\ngo', agy).error).toContain('mode: is not a prompt line: agy runs in your Claude Code permission mode.')
  expect(promptOf('mode: plan\ngo', agy).error).not.toContain('tools: read')
  expect(promptOf('Make it dark.\nmode: dark\neffort: low', codex)).toEqual({ prompt: 'Make it dark.\nmode: dark\neffort: low' })
})

test('a description leads with the model line and effort, says once whose mode the agent runs in, and offers tools: read as an extra', () => {
  const described = descriptionOf(codex, ['gpt-6-luna'])
  const at = (text: string) => described.indexOf(text)
  expect(at('`model: <id>` (gpt-6-luna)')).toBeGreaterThan(0)
  expect(at("the Agent tool's `effort`")).toBeGreaterThan(at('`model: <id>`'))
  expect(
    at(
      "It runs in the user's Claude Code permission mode (bypass: no sandbox, no prompts); only a `tools: read` line changes it, to read-only.",
    ),
  ).toBeGreaterThan(at("the Agent tool's `effort`"))
  expect(described.split('permission mode').length).toBe(2)
  expect(described).not.toContain('write')
  expect(descriptionOf(muse, [])).not.toContain('effort')
  expect(descriptionOf(agy, [])).not.toContain('tools: read')
  expect(descriptionOf(opencode, [])).toContain('`model: <id>`')
  expect(descriptionOf(mcode, [])).not.toContain('tools: read')
  expect(promptOf('tools: read\ngo', mcode).error).toBe(
    'Invalid mcode prompt line "tools: read": mcode cannot enforce read-only tools, so a tools line is refused.',
  )
  expect(descriptionOf(pi, [])).toContain('only a `tools: read,grep,find,ls` line (or fewer) changes it, to read-only')
})

test('help puts effort and mode before the optional tools line, and marks both as not prompt lines', () => {
  const help = helpOf(codex, []).split('\n')
  const at = (start: string) => help.findIndex((line) => line.startsWith(start))
  expect(at('model: <id>')).toBe(1)
  expect(at('effort (not a line)')).toBe(2)
  expect(at('mode (not a line)')).toBe(3)
  expect(at('tools: read ')).toBe(4)
  expect(help[3]).toContain("codex runs in the user's Claude Code permission mode. Bypass: no sandbox and no permission prompts.")
  expect(help[4]).toContain('optional')
  expect(help[0]).toContain('a tools: read line holds for good')
  expect(help[3]).toContain('Questions codex asks of its own reach the user in every mode.')
  expect(help[4]).toContain('without the line codex can edit, except in plan mode')
  expect(helpOf(pi, []).split('\n')[0]).not.toContain('holds for good')
})

test('a pi-constructor line is refused as an unknown key, not thrown on', () => {
  expect(promptOf('pi-constructor: x\ngo', pi).error).toContain('"pi-constructor: x": unknown key')
})

test('help keeps the existing mode wording for other harnesses and states plan refusal when both plan and readOnly are absent', () => {
  expect(helpOf(codex, [])).toContain('Plan: its own plan mode, or read-only where it has none.')
  expect(helpOf(pi, [])).toContain('Plan: its own plan mode, or read-only where it has none.')
  expect(helpOf(mcode, [])).toContain('Plan: refused (no enforceable read-only mode).')
})

test('a description names the tool that reports what is left of the plan, only for a harness that reports it', () => {
  for (const adapter of [agy, claude, codex])
    expect(descriptionOf(adapter, [])).toContain('`mcp__via__agents` (action usage) reports what is left of its plan.')
  for (const adapter of [pi, opencode, muse, mcode, vibe]) expect(descriptionOf(adapter, [])).not.toContain('mcp__via__agents')
})

test("a description lists up to 12 models, and past that gives an example and the harness's own way to list them", () => {
  const ids = Array.from({ length: 13 }, (_, i) => `m${i + 1}`)
  const few = descriptionOf(opencode, ids.slice(0, 12))
  expect(few).toContain(`\`model: <id>\` (${ids.slice(0, 12).join(', ')})`)
  expect(few).not.toContain('opencode models lists them.')
  const many = descriptionOf(opencode, ids)
  expect(many).toContain('such as `model: m1`')
  expect(many).toContain('opencode models lists them.')
  expect(many).not.toContain('m2')
  expect(descriptionOf(opencode, [])).toContain('opencode models lists them.')
})

test('config: is shown with a value the harness takes, and with none where via knows none', () => {
  expect(descriptionOf(codex, [])).toContain('`config: fast-mode=fast` sets a model option; read-only runs take none.')
  expect(descriptionOf(claude, [])).toContain('`config: fast=true` sets a model option.')
  expect(descriptionOf(opencode, [])).toContain('`config: <option>=<value>` sets a model option; read-only runs take none.')
  for (const adapter of [pi, agy, muse, vibe]) expect(descriptionOf(adapter, [])).not.toContain('config:')
  expect(helpOf(codex, [])).toContain('such as fast-mode=fast.')
  expect(helpOf(claude, [])).toContain('such as fast=true.')
  expect(helpOf(opencode, [])).not.toContain('fast')
  expect(promptOf('config: fast\ngo', claude).error).toContain('expected <option>=<value>, such as fast=true, or <option>= to drop it.')
  expect(promptOf('config: fast\ngo', opencode).error).toContain('expected <option>=<value>, or <option>= to drop it.')
})

test('help says an option the model lacks is skipped, and a value it does not offer fails the run', () => {
  expect(helpOf(codex, [])).toContain(
    'an option the model does not offer is skipped with a warning naming those it does; a value the option does not offer fails the run, naming those it does;',
  )
})

test('help says via adds the answered-by line, so nobody asks the agent for it', () => {
  expect(helpOf(codex, [])).toContain(
    'via itself ends a genuine answer with — answered by codex, <model>: never ask the agent for that line.',
  )
})
