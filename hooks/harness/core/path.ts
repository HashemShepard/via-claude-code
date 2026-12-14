export const pathCandidates = (bin: string, path: string): string[] =>
  path
    .split(path.includes(';') ? ';' : ':')
    .filter(Boolean)
    .flatMap((dir) => [bin, `${bin}.exe`].map((name) => `${dir}/${name}`))
