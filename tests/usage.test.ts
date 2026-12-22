import type { TurnStepChunk, TurnUsage } from 'claude-code'
import { expect, mock, type TestBody, test } from 'claude-code/testing'
import { child } from './child'
import { agentInfo, agentStore, lines, pluginData, run, runTurn, type TestOn } from './helpers'
import { CODEX_INTERRUPTED, CODEX_STEPS, OPENCODE_STEPS, PI_FAILED } from './usage-captures'

type Dollar = Parameters<TestBody>[0]

const text = (captured: readonly string[]) => `${captured.join('\n')}\n`

function arrange(on: TestOn, harness: string, stdout: string, held = false): void {
  mock.clock(on)
  mock.env(on, { HOME: '/home/u' })
  pluginData(on)
  on('agent.list', () => ({ value: [agentInfo({ id: 'a1', description: 'x', type: `via:${harness}` })] }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', (_, e) => ({ text: e.answer, ...(e.usage ? { usage: e.usage } : {}) }))
  on('session.messages', () => ({ value: [] }))
  on('process.run', () => ({
    value: { exitCode: 0, stdout: '26.12.1 strip\n', stderr: '', isStdoutTruncated: false, isStderrTruncated: false },
  }))
  on('fs.write', () => ({ value: undefined }))
  on('fs.read', (_, e) => {
    const name = e.path.includes('/pi-acp/') ? 'pi-acp' : '@agentclientprotocol/codex-acp'
    return { value: JSON.stringify({ packages: { [`node_modules/${name}`]: { version: '1.2.3' } } }) }
  })
  on('fs.stat', (_, e) => ({ value: { kind: 'file', size: 1, mtimeMs: 0, isLink: false, realPath: e.path } }))
  on('fs.list', () => ({ value: [] }))
  agentStore(on, { a1: { harness, mode: 'default' } })
  child(on, async function* (_, _e, next) {
    yield { stream: 'stdout' as const, text: stdout }
    if (held) await new Promise<void>((resolve) => next.signal.addEventListener('abort', () => resolve(), { once: true }))
    return { value: { code: 0, signal: null } }
  })
}

const stated = (chunks: readonly TurnStepChunk[]) => chunks.flatMap((c) => (c.kind === 'stop' && c.usage ? [c.usage] : []))

const summed = (steps: readonly TurnUsage[]) =>
  steps.reduce<TurnUsage | undefined>(
    (sum, step) => ({
      model: step.model,
      input_tokens: (sum?.input_tokens ?? 0) + step.input_tokens,
      output_tokens: (sum?.output_tokens ?? 0) + step.output_tokens,
      cache_read_input_tokens: (sum?.cache_read_input_tokens ?? 0) + step.cache_read_input_tokens,
      cache_creation_input_tokens: (sum?.cache_creation_input_tokens ?? 0) + step.cache_creation_input_tokens,
    }),
    undefined,
  )

const complete = ($: Dollar, usage: TurnUsage | undefined, agentId = 'a1') =>
  $.turn.complete({ turnId: 't1', agentId, answer: '', durationMs: 0, isAborted: false, reason: 'answer', ...(usage ? { usage } : {}) })

async function turn($: Dollar) {
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const { chunks } = await runTurn($)
  const steps = stated(chunks)
  return { steps, done: await complete($, summed(steps)) }
}

test("a codex turn of several calls completes with codex's own usage, while its steps go on stating the context", async ($, on) => {
  arrange(on, 'codex', text(CODEX_STEPS))
  const { steps, done } = await turn($)
  expect(done.usage).toEqual({
    model: 'gpt-6-luna',
    input_tokens: 19771,
    output_tokens: 117,
    cache_read_input_tokens: 58869,
    cache_creation_input_tokens: 0,
  })
  expect(steps.map((step) => step.input_tokens)).toEqual([0, 19593, 19661, 19774])
  expect(steps.at(-1)?.output_tokens).toBe(117)
})

test('the usage keeps the model name Claude Code gave the turn', async ($, on) => {
  arrange(on, 'codex', text(CODEX_STEPS))
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const { result } = await runTurn($)
  const done = await complete($, { ...(result.usage as TurnUsage), model: 'the full name' })
  expect(done.usage).toMatchObject({ model: 'the full name', input_tokens: 19771 })
})

test('an opencode turn completes with its reasoning counted in its output', async ($, on) => {
  arrange(on, 'opencode', text(OPENCODE_STEPS))
  const { done } = await turn($)
  expect(done.usage).toEqual({
    model: 'opencode/muse-ember-1.1-free',
    input_tokens: 5009,
    output_tokens: 211 + 155,
    cache_read_input_tokens: 40912,
    cache_creation_input_tokens: 0,
  })
})

test('an interrupted run completes with the sum of the turn it stopped and the turn that followed', async ($, on) => {
  arrange(on, 'codex', text(CODEX_INTERRUPTED))
  const { done } = await turn($)
  expect(done.usage).toEqual({
    model: 'gpt-6-luna',
    input_tokens: 19540 + 118,
    output_tokens: 35 + 5,
    cache_read_input_tokens: 19537,
    cache_creation_input_tokens: 0,
  })
})

test('a run the person stops completes with the usage of the harness turns that had ended', async ($, on) => {
  const second = CODEX_INTERRUPTED.findIndex((line) => line.includes('DONE'))
  arrange(on, 'codex', text(CODEX_INTERRUPTED.slice(0, second + 1)), true)
  await $.turn.start({ turnId: 't1', agentId: 'a1', text: 'go' })
  const first = await run($)
  const stream = $.turn.step({ turnId: 't1', index: 1, model: 'haiku', messageCount: 1, agentId: 'a1' })
  for (;;) {
    const step = await stream.next()
    if (step.done || (step.value.kind === 'text' && step.value.text.includes('DONE'))) break
  }
  const done = await complete($, summed(stated(first.chunks)))
  expect(done.usage).toMatchObject({ input_tokens: 19540, output_tokens: 35, cache_read_input_tokens: 0 })
})

test('a turn whose harness reports no usage completes with none: not the context, not zeros', async ($, on) => {
  const zeros = CODEX_STEPS.map((line) => line.replace(/"usage":\{[^}]*\}/, (usage) => usage.replace(/\d+/g, '0')))
  arrange(on, 'codex', text(zeros))
  const { steps, done } = await turn($)
  expect(steps.at(-1)?.input_tokens).toBe(19774)
  expect('usage' in done).toBe(false)
})

for (const [how, stdout] of [
  ['answered', lines],
  ['failed', text(PI_FAILED)],
] as const)
  test(`a pi turn that ${how} completes with no usage, as pi reports only its context`, async ($, on) => {
    arrange(on, 'pi', stdout)
    const { done } = await turn($)
    expect('usage' in done).toBe(false)
  })

test("a turn of an agent that is not via's keeps the usage Claude Code counted", async ($, on) => {
  arrange(on, 'codex', '')
  const usage = {
    model: 'claude-haiku-5-5',
    input_tokens: 1,
    output_tokens: 2,
    cache_read_input_tokens: 3,
    cache_creation_input_tokens: 4,
  }
  expect((await complete($, usage, 'other')).usage).toEqual(usage)
})
