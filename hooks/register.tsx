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
    const run = async (onStart?: (pid: number) => void) => {
      const ids = new Set<string>()

      const show = (one: Run) => {
        ids.add(one.id)

        return update($, runs, list =>
          list.some(other => other.id === one.id)
            ? list.map(other => (other.id === one.id ? one : other))
            : [...list, one],
        )
      }

      try {
        return await runPipe($, e.args, show, onStart)
      } catch (error) {
        return `Error: ${(error as Error).message}`
      } finally {
        await update($, runs, list => list.filter(one => !ids.has(one.id)))
      }
    }

    // Nobody is there under claude -p, which exits when the command returns
    if ((await $.process.hookEnv()).CLAUDE_CODE_SESSION_ATTENDED === '0') {
      return { text: `\n\`\`\`\`text\n${await run()}\n\`\`\`\`` }
    }

    let release = () => {}

    void run(pid => {
      holdSession($, pid, e.args)
      release = holdUpdate($, pid, e.args)
    })
      .finally(() => release())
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
