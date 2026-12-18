type McpServer = { readonly url: string; readonly headers: Readonly<Record<string, string>>; readonly exposure: 'direct' }
type PiExtensionApi = { readonly registerMcpServer: (name: string, config: McpServer) => void }

export default function viaPeer(pi: PiExtensionApi): void {
  const url = process.env.VIA_PEER_URL
  const token = process.env.VIA_PEER_TOKEN
  if (!url || !token) return
  pi.registerMcpServer('via', { url, headers: { Authorization: `Bearer ${token}` }, exposure: 'direct' })
}
