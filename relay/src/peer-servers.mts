import type * as v2 from '@agentclientprotocol/sdk/experimental/v2/unstable'
import type * as v1 from '@agentclientprotocol/sdk/unstable'

export type PeerEndpoint = { readonly url: string; readonly token: string }

const httpServer = ({ url, token }: PeerEndpoint) => ({
  type: 'http' as const,
  name: 'via',
  url,
  headers: [{ name: 'Authorization', value: `Bearer ${token}` }],
})
export const mcpV1 = (endpoint: PeerEndpoint | undefined, init: v1.InitializeResponse): v1.McpServer[] =>
  endpoint !== undefined && init.agentCapabilities?.mcpCapabilities?.http === true ? [httpServer(endpoint)] : []
export const mcpV2 = (endpoint: PeerEndpoint | undefined, init: v2.InitializeResponse): v2.McpServer[] =>
  endpoint !== undefined && init.capabilities?.session?.mcp?.http != null ? [httpServer(endpoint)] : []
