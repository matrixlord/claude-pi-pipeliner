import type { EngineInterface } from 'claude-code'

import type { Run } from '../types'
import { answerDialog } from './dialog'
import { latest } from './latest'
import type { PiRecord } from './records'

const KEEP_ALIVE_MS = 10 * 60 * 1000

export async function runPipe(
  $: EngineInterface,
  args: string,
  show: (run: Run) => Promise<unknown>,
): Promise<string> {
  const run: Run = { id: crypto.randomUUID(), messages: [], info: '', widgets: {} }
  const draw = latest(() =>
    show({ ...run, messages: [...run.messages], widgets: { ...run.widgets } }),
  )

  // As in pi, an info replaces the info before it and everything else stays
  const keep = (message = '') => {
    run.messages.push(...[run.info, message].map(text => text.trim()).filter(Boolean))
    run.info = ''
  }

  const isInApp = (await $.env.get('CLAUDE_CODE_ENTRYPOINT'))?.startsWith('claude-desktop')
  let token

  try {
    token = (await $.process.open({ argv: ['pi', '--mode', 'rpc'] })).token
  } catch (error) {
    return `Error: pi did not start. Is it installed? https://pi.dev\n${(error as Error).message}`
  }

  // A failed write means pi stopped, which the read loop reports
  const send = (record: object) =>
    $.process.send({ token, text: `${JSON.stringify(record)}\n` }).catch(() => {})

  let isDone = false

  const finish = async (error?: string) => {
    isDone = true
    keep(error)
    await $.process.end({ token })
  }

  const receive = async (record: PiRecord) => {
    if (record.type === 'extension_error') {
      keep(`Error: ${record.error}`)
    } else if (record.type === 'response' && !record.success) {
      await finish(`Error: ${record.error}`)
    } else if (record.type === 'response' && record.id === 'commands') {
      if (record.data.commands.some(command => command.name === 'pipe')) {
        await send({ id: 'pipe', type: 'prompt', message: `/pipe ${args}` })
      } else {
        await finish(
          'Error: pi has no /pipe command. Is Pipeliner installed? https://github.com/matrixlord/pi-pipeliner',
        )
      }
    } else if (record.type === 'response' && record.id === 'pipe') {
      await finish()
    } else if (record.type === 'extension_ui_request') {
      if (record.method === 'notify') {
        if (record.notifyType === 'error') {
          keep(`Error: ${record.message}`)
        } else if (record.notifyType === 'warning') {
          keep(`Warning: ${record.message}`)
        } else {
          run.info = record.message
        }
      } else if (record.method === 'setWidget') {
        if (record.widgetLines) {
          run.widgets[record.widgetKey] = record.widgetLines
        } else {
          delete run.widgets[record.widgetKey]
        }
      } else {
        void answerDialog($, record).then(answer => answer && send(answer))
      }
    }
  }

  // The Claude app ends a session whose command runs about 16 minutes without a message, and what draw sends does not count.
  // An empty line counts and shows nothing in the app, but a terminal and VS Code would show it
  const keepAlive = isInApp ? $.clock.every(KEEP_ALIVE_MS, () => $.ui.log('')) : undefined

  try {
    await send({ id: 'commands', type: 'get_commands' })

    let unread = ''

    for (;;) {
      const piece = await $.process.read({ token })

      if ('exit' in piece) {
        if (!isDone) {
          keep(`Error: pi stopped (${piece.exit.signal ?? `exit code ${piece.exit.code}`})`)
        }

        return run.messages.join('\n\n')
      }

      if (!('text' in piece)) {
        continue
      }

      if (piece.stream === 'stderr') {
        keep(piece.text)
      } else {
        const lines = (unread + piece.text).split('\n')
        unread = lines.pop() ?? ''

        for (const line of lines) {
          await receive(JSON.parse(line) as PiRecord)
        }
      }

      void draw()
    }
  } finally {
    keepAlive?.cancel()
    // Esc or Stop ends the read above, and pi and its steps with it
    await $.process.close({ token }).catch(() => {})
    await draw()
  }
}
