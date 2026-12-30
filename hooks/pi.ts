import type { EngineInterface } from 'claude-code'

import type { Run } from '../types'
import { answerDialog, askTrust, isInPlace } from './dialog'
import { latest } from './latest'
import type { PiRecord } from './records'

const stopped = new Set<string>()

const REFUSAL =
  /^Pipelines run only in trusted projects\. To trust (.+), start pi there, run \/trust and restart pi\.$/

export function stopPipe($: EngineInterface, run: Run) {
  stopped.add(run.id)

  return $.process.close({ token: run.token })
}

export async function runPipe(
  $: EngineInterface,
  args: string,
  show: (run: Run) => Promise<unknown>,
  { trusted, onStart }: { trusted?: string; onStart?: (pid: number) => void } = {},
): Promise<{ text: string; isRefused?: boolean; approved?: string }> {
  let child

  try {
    child = await $.process.open(
      trusted
        ? { argv: ['pi', '--mode', 'rpc', '--approve'], cwd: trusted }
        : { argv: ['pi', '--mode', 'rpc'] },
    )
  } catch (error) {
    return {
      text: `Error: pi did not start. Is it installed? https://pi.dev\n${(error as Error).message}`,
    }
  }

  const { token, pid } = child
  const run: Run = { id: crypto.randomUUID(), token, messages: [], info: '', widgets: {} }
  const draw = latest(() =>
    show({ ...run, messages: [...run.messages], widgets: { ...run.widgets } }),
  )

  // As in pi, an info replaces the info before it and everything else stays
  const keep = (message = '') => {
    run.messages.push(...[run.info, message].map(text => text.trim()).filter(Boolean))
    run.info = ''
  }

  // A failed write means pi stopped, which the read loop reports
  const send = (record: object) =>
    $.process.send({ token, text: `${JSON.stringify(record)}\n` }).catch(() => {})

  let isDone = false
  let isRefused = false
  let approved: string | undefined

  const finish = async (error?: string) => {
    isDone = true
    keep(error)
    await $.process.end({ token })
  }

  // pi stays open meanwhile, which keeps the session as during a pipeline
  const decide = async (project: string, refusal: string) => {
    if (!(await askTrust($, args, project))) {
      await finish(`Error: ${refusal}`)
    } else if (!(await isInPlace($, project))) {
      await finish('Error: The project folder changed. Run the command again in the correct folder.')
    } else {
      approved = project
      await $.process.end({ token })
    }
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
      if (!isRefused) {
        await finish()
      }
    } else if (record.type === 'extension_ui_request') {
      if (record.method === 'notify') {
        if (record.notifyType === 'error') {
          const project = trusted ? undefined : REFUSAL.exec(record.message)?.[1]

          if (project) {
            isRefused = true
            void decide(project, record.message).catch(() => {})
          } else {
            keep(`Error: ${record.message}`)
          }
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

  try {
    if (pid) {
      onStart?.(pid)
    }

    void draw()
    await send({ id: 'commands', type: 'get_commands' })

    let unread = ''

    for (;;) {
      // Stop closes the token, which ends the read
      const piece = await $.process.read({ token }).catch((error: Error) => ({ error }))

      if ('error' in piece) {
        const isStopped = stopped.delete(run.id)

        if (!isDone) {
          keep(isStopped ? 'Stopped' : `Error: ${piece.error.message}`)
        }

        return { text: run.messages.join('\n\n'), isRefused }
      }

      if ('exit' in piece) {
        if (!isDone && !approved) {
          keep(`Error: pi stopped (${piece.exit.signal ?? `exit code ${piece.exit.code}`})`)
        }

        return { text: run.messages.join('\n\n'), isRefused, approved }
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
    await $.process.close({ token }).catch(() => {})
    await draw()
  }
}
