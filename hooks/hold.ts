import type { EngineInterface } from 'claude-code'

// In Claude Code's sandbox, kill may not signal pi and says so while pi runs
const waitFor = (pid: number) =>
  `while said=$(kill -0 ${pid} 2>&1) || [[ $said == *'not permitted'* ]]; do sleep 3; done`

async function stopTask($: EngineInterface, id: string) {
  return (await $.tool.call({ tool: 'TaskStop', task_id: id })).deny
}

// The Claude app pauses a hidden idle session after 30 minutes, and pi with it, but not while a background task runs.
// The task ends just after pi, and Claude then reads the report, unless stopped before
export function holdSession($: EngineInterface, pid: number, args: string) {
  const log = (reason: unknown) => $.ui.log(`No background task: ${reason}`, { to: 'debug' })

  const task = $.tool
    .call({
      tool: 'Bash',
      command: `${waitFor(pid)}; sleep 3; echo 'pi ended. The note from pi-pipeliner in this conversation holds its report'`,
      description: `Pipeline: ${args}`,
      run_in_background: true,
    })
    .then(({ deny, result }) => {
      if (deny) {
        log(deny)
      }

      return (result as { backgroundTaskId?: string } | undefined)?.backgroundTaskId
    })
    .catch(log)

  const stop = async () => {
    const id = await task
    const deny = id && (await stopTask($, id))

    if (deny) {
      log(deny)
    }
  }

  return () => void stop().catch(log)
}

const RENEW_MS = 25 * 60 * 1000

// The app updates and restarts itself while only background shells run, because they survive that. pi does not.
// A Monitor does not either, so the app waits for it. It ends after 30 minutes and wakes Claude, unless stopped before.
// The last sleep leaves time to stop it when pi ends
export function holdUpdate($: EngineInterface, pid: number, args: string) {
  const log = (reason: unknown) => $.ui.log(`No update hold: ${reason}`, { to: 'debug' })
  let isDone = false
  let current: string | undefined

  const stop = async (id?: string) => {
    if (id) {
      const deny = await stopTask($, id)

      if (deny) {
        log(deny)
      }
    }
  }

  const renew = async () => {
    const { deny, result } = await $.tool.call({
      tool: 'Monitor',
      command: `${waitFor(pid)}; sleep 60`,
      description: `Pipeline: ${args}`,
      timeout_ms: 30 * 60 * 1000,
    })

    if (deny) {
      return log(deny)
    }

    const last = current
    current = (result as { taskId: string }).taskId
    await stop(isDone ? current : last)
  }

  void renew().catch(log)
  const timer = $.clock.every(RENEW_MS, () => void renew().catch(log))

  return () => {
    isDone = true
    timer.cancel()
    void stop(current).catch(log)
  }
}
