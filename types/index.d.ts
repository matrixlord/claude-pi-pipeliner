export type Run = {
  id: string
  token: string & { readonly __token: readonly ['process', 'child'] }
  messages: string[]
  info: string
  widgets: Record<string, string[]>
}

declare module 'claude-code' {
  interface PluginState {
    'pi-pipeliner': { runs: Run[] }
  }
}
