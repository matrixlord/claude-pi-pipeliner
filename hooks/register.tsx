import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { Run } from '../types'
import { holdSession, holdUpdate } from './hold'
import { runPipe, stopPipe } from './pi'
import { report } from './report'

const runs = atom({ plugin: 'pi-pipeliner', key: 'runs' } as const, [])

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await update($, runs, () => [])
    await $.command.register({
      name: 'pipe',
      description: 'Run a Pipeliner pipeline in pi',
      argumentHint: '[--debug] <pipeline-name> [your text]',
      immediate: true,
    })

    return next(e)
  })

  on('command.run', { command: 'pipe' }, async ($, e) => {
    const attempt = async (isHeld: boolean, trusted?: string) => {
      const ids = new Set<string>()
      let releaseSession = () => {}
      let releaseUpdate = () => {}

      const show = (one: Run) => {
        ids.add(one.id)

        return update($, runs, list =>
          list.some(other => other.id === one.id)
            ? list.map(other => (other.id === one.id ? one : other))
            : [...list, one],
        )
      }

      const hold = (pid: number) => {
        releaseSession = holdSession($, pid, e.args)
        releaseUpdate = holdUpdate($, pid, e.args)
      }

      try {
        const result = await runPipe($, e.args, show, {
          trusted,
          onStart: isHeld ? hold : undefined,
        })

        if (result.isRefused) {
          releaseSession()
        }

        return result
      } catch (error) {
        return { text: `Error: ${(error as Error).message}` }
      } finally {
        releaseUpdate()
        await update($, runs, list => list.filter(one => !ids.has(one.id)))
      }
    }

    const run = async (isHeld: boolean) => {
      const { text, approved } = await attempt(isHeld)

      return approved ? (await attempt(isHeld, approved)).text : text
    }

    // Nobody is there under claude -p, which exits when the command returns
    if ((await $.process.hookEnv()).CLAUDE_CODE_SESSION_ATTENDED === '0') {
      return { text: `\n\`\`\`\`text\n${await run(false)}\n\`\`\`\`` }
    }

    void run(true)
      .then(text => report($, e.args, text))
      .catch(error => $.ui.log(String(error), { to: 'debug' }))

    return { text: 'Started' }
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const active = await read($, runs)

    if (e.props.hasSurvey || active.length === 0) {
      return next(e)
    }

    const { Box, Button, Text } = $.ui.resolve(e)

    return (
      <Box flexDirection="column">
        {active.map(run => (
          <Box flexDirection="column">
            {run.messages.map(message => (
              <Text>{message}</Text>
            ))}
            {run.info !== '' && <Text dimColor>{run.info}</Text>}
            {Object.values(run.widgets).map(lines => (
              <Text>{lines.join('\n')}</Text>
            ))}
            <Button
              key={`stop-${run.id}`}
              label="Stop"
              onPress={() => stopPipe($, run)}
            />
          </Box>
        ))}
      </Box>
    )
  })
}
