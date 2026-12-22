import { expect, test } from 'claude-code/testing'
import { question } from '../hooks/harness/core/events'
import { answerQuestion } from '../hooks/questions/answer-question'
import { planOf } from '../hooks/questions/core/questions'

const asked = (over: Record<string, unknown>) =>
  question({
    relay: 'question',
    id: 'q1',
    mode: 'form',
    message: 'Paste the code',
    requestedSchema: { type: 'object', properties: { code: { type: 'string', title: 'Code' } }, required: ['code'] },
    ...over,
  })

test('a question meant for the person alone is never offered to Claude, even from a background agent', () => {
  const open = asked({})
  const person = asked({ person: true })
  if (open === undefined || person === undefined) throw new Error('the question was not read')
  expect(planOf(open, 'claude', true)?.offer).toBe(true)
  expect(planOf(person, 'claude', true)).toBeUndefined()
})

test('what the person answers to such a question stays out of the transcript', async () => {
  const w = { calls: new Map(), inboxes: new Map(), jobs: new Map(), handed: new Map(), records: new Map(), background: new Set() }
  const said = (over: Record<string, unknown>) =>
    answerQuestion({} as never, {
      w: w as never,
      toolUseId: 'u1',
      question: asked(over),
      form: async () => ({ result: [{ type: 'text', text: JSON.stringify({ action: 'accept', content: { code: 'secret' } }) }] }),
    })
  expect(await said({ person: true })).toEqual({ result: 'Answered' })
})
