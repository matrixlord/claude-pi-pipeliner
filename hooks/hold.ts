import type { EngineInterface } from 'claude-code'

// In Claude Code's sandbox, kill may not signal pi and says so while pi runs
const waitFor = (pid: number) =>
  `while said=$(kill -0 ${pid} 2>&1) || [[ $said == *'not permitted'* ]]; do sleep 3; done`

// The Claude app pauses a hidden idle session after 30 minutes, and pi with it, but not while a background task runs.
// The task ends just after pi, and Claude then reads the report
export function holdSession($: EngineInterface, pid: number, args: string) {
  const log = (reason: unknown) => $.ui.log(`No background task: ${reason}`, { to: 'debug' })

  void $.tool
    .call({
      tool: 'Bash',
      command: `${waitFor(pid)}; sleep 3; echo 'pi ended. The note from pi-pipeliner in this conversation holds its report'`,
      description: `Pipeline: ${args}`,
      run_in_background: true,
    })
    .then(({ deny }) => deny && log(deny), log)
}
