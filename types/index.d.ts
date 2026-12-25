export type Run = {
  id: string
  messages: string[]
  info: string
  widgets: Record<string, string[]>
}

declare module 'claude-code' {
  interface PluginState {
    'pi-pipeliner': { runs: Run[] }
  }
}
