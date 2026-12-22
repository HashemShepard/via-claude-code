import * as z from 'zod/v4'

const Run = z.object({
  env: z.record(z.string(), z.string()),
  files: z.record(z.string(), z.string()).optional(),
  cwd: z.string().optional(),
  argv: z.array(z.string()).min(1),
})
export type RemoteRun = z.infer<typeof Run>

const json = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

export const runOf = (word: string): RemoteRun | undefined => Run.safeParse(json(Buffer.from(word, 'base64').toString('utf8'))).data
