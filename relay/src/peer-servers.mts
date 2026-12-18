import type * as v2 from '@agentclientprotocol/sdk/experimental/v2/unstable'
import * as v1 from '@agentclientprotocol/sdk/unstable'

export type PeerEndpoint = { readonly url: string; readonly token: string }
export type PeerServer = { readonly endpoint: PeerEndpoint; readonly handler: v1.McpRequestHandler }
type Connection = Parameters<v1.McpOverAcpProvider['registerServer']>[0]

export const peerProvider = new v1.McpOverAcpProvider()

const httpServer = ({ url, token }: PeerEndpoint) => ({
  type: 'http' as const,
  name: 'via',
  url,
  headers: [{ name: 'Authorization', value: `Bearer ${token}` }],
})
const overAcp = (connection: Connection, peer: PeerServer) =>
  peerProvider.registerServer(connection, { name: 'via', handler: peer.handler }).declaration

const declared = (peer: PeerServer | undefined, connection: Connection, offers: { acp: boolean; http: boolean }) => {
  if (peer === undefined) return []
  if (offers.acp) return [overAcp(connection, peer)]
  return offers.http ? [httpServer(peer.endpoint)] : []
}

export const mcpV1 = (peer: PeerServer | undefined, init: v1.InitializeResponse, connection: Connection): v1.McpServer[] => {
  const offered = init.agentCapabilities?.mcpCapabilities
  return declared(peer, connection, { acp: offered?.acp === true, http: offered?.http === true })
}
export const mcpV2 = (peer: PeerServer | undefined, init: v2.InitializeResponse, connection: Connection): v2.McpServer[] => {
  const offered = init.capabilities?.session?.mcp
  return declared(peer, connection, { acp: offered?.acp != null, http: offered?.http != null })
}
