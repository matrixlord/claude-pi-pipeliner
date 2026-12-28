import type { EngineInterface } from 'claude-code'

// The app drops a line over 4096 characters, a terminal cuts one at 2000 and draws a line break as a stray character
const APP_LINE = /[^\n](?:[^]{0,1999}(?=\n|$)|[^]{0,1999})/gu
const TERMINAL_LINE = /.{1,2000}/gu

export async function report($: EngineInterface, args: string, text: string) {
  if (text === '') {
    return
  }

  const isInTerminal = (await $.session.surfaces()).includes('terminal')

  for (const line of text.match(isInTerminal ? TERMINAL_LINE : APP_LINE) ?? []) {
    $.ui.log(line)
  }

  await $.session.append({
    message: {
      type: 'user',
      content: [{ type: 'text', text: `Report of /pipe ${args}:\n${text}` }],
    },
  })
}
