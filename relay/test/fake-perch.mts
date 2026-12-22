import { spawn } from 'node:child_process'
import { appendFileSync, fstatSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'

const [command, argument] = process.argv.slice(2)
const task = argument === '-' ? readFileSync(0, 'utf8') : argument

if (command === 'usage') {
  process.stdout.write('Perch Tokens\n- 5h         1% · used · resets in 2h\n')
  process.exit(3)
}

appendFileSync(
  String(process.env.FAKE_LOG),
  `${JSON.stringify({ argv: process.argv.slice(2), attribution: process.env.PERCH_GIT_ATTRIBUTION, cwd: process.cwd(), stdin: fstatSync(0).isFile() ? 'file' : 'pipe' })}\n`,
)

const say = (code: number, result: Record<string, unknown>) => {
  process.stdout.write(JSON.stringify(result))
  process.exit(code)
}

if (task === 'hang') {
  const grandchild = spawn(process.execPath, ['-e', "require('node:net').createServer().listen(0)"], { stdio: 'inherit' })
  createServer().listen(0)
  writeFileSync(String(process.env.FAKE_PID), String(grandchild.pid))
} else if (task === 'approve') {
  say(2, { ok: false, status: 'approval_required', assistantText: '**Allow write?** Write `x`?' })
} else if (task === 'fail') {
  process.stderr.write('model not found: boom\n')
  process.exit(1)
} else if (task === 'garbage') {
  process.stdout.write('not json')
  process.exit(0)
} else {
  say(0, {
    ok: true,
    status: 'completed',
    assistantText: `reply to ${task}`,
    contextSnapshot: { turnApiUsage: { inputTokens: 12, outputTokens: 3, cacheReadInputTokens: 5, totalTokens: 15 } },
  })
}
