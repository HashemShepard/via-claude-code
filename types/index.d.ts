declare module 'claude-code' {
  interface EngineInterface {
    viaSteps: { wait: (input: { agentId: string; turnId: string }) => Promise<void> }
    viaChildren: { wait: (input: { key: string }) => Promise<void> }
    viaQuestions: { away: (input: { id: number; ms: number }) => Promise<boolean> }
  }
}
