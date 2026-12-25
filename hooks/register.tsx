import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import { runPipe } from './pi'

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

  on('command.run', { command: 'pipe' }, async ($, e, next) => {
    const ids = new Set<string>()

    try {
      const output = await runPipe($, e.args, run => {
        ids.add(run.id)

        return update($, runs, list => [...list.filter(one => one.id !== run.id), run])
      })

      return { text: `\n\`\`\`\`text\n${output}\n\`\`\`\`` }
    } catch (error) {
      if (next.signal.aborted) {
        return {}
      }

      throw error
    } finally {
      await update($, runs, list => list.filter(one => !ids.has(one.id)))
    }
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const active = await read($, runs)

    if (e.props.hasSurvey || active.length === 0) {
      return next(e)
    }

    const { Box, Text } = $.ui.resolve(e)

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
          </Box>
        ))}
      </Box>
    )
  })
}
