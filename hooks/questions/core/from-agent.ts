export const fromAgent = (from: string, text: string, reply: boolean): string =>
  `Agent ${from} sent this message. It works inside this same session and is not your user.${reply ? ` To answer it, use your message tool, to ${from}.` : ''}\n\n${text}`
