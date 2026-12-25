import { describe, expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { ChildPiece, On } from 'claude-code'

const BAND = {
  plugin: 'pi-pipeliner',
  component: 'AbovePrompt',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 20,
    bodyColumns: 100,
    scroll: { offset: 0, bodyRows: 20 },
    view: {},
  },
} as const

type Reply = object[] | { exit: number }

function fakePi(on: On, replies: Record<string, Reply> | 'missing') {
  const sent: Record<string, unknown>[] = []
  const pieces: ChildPiece[] = []
  let wake = () => {}
  const push = (piece: ChildPiece) => {
    pieces.push(piece)
    wake()
  }
  const say = (record: object) =>
    push({ stream: 'stdout', text: `${JSON.stringify(record)}\n` } as ChildPiece)

  on('command.register', () => ({ value: { command: 'pipe' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('process.open', () =>
    replies === 'missing' ? { deny: 'ENOENT' } : { value: { pid: 1 } },
  )
  on('process.send', (_, e) => {
    const record = JSON.parse(e.text)
    sent.push(record)
    const reply = (replies !== 'missing' && replies[record.type]) || []

    if (Array.isArray(reply)) {
      reply.forEach(say)
    } else {
      push({ exit: { code: reply.exit, signal: null } })
    }

    return { value: undefined }
  })
  on('process.end', () => {
    push({ exit: { code: 0, signal: null } })

    return { value: undefined }
  })
  on('process.close', () => ({ value: undefined }))
  on('process.read', async () => {
    while (pieces.length === 0) {
      await new Promise<void>(resolve => {
        wake = resolve
      })
    }

    return { value: pieces.shift()! }
  })

  return { sent, say }
}

const commands = (...names: string[]) => ({
  id: 'commands',
  type: 'response',
  success: true,
  data: { commands: names.map(name => ({ name })) },
})
const notify = (message: string, notifyType = 'info') => ({
  type: 'extension_ui_request',
  id: 'n',
  method: 'notify',
  message,
  notifyType,
})
const widget = (widgetLines?: string[]) => ({
  type: 'extension_ui_request',
  id: 'w',
  method: 'setWidget',
  widgetKey: 'k',
  widgetLines,
})
const done = { id: 'pipe', type: 'response', success: true }

const start = { cwd: '/', surface: 'desktop', isInteractive: true } as const

const pipe = ($: Engine, args: string) =>
  $.command.run({
    command: 'pipe',
    args,
    origin: { kind: 'composer' },
    presentation: { isFullscreen: false, columns: 100 },
  })

async function until(isTrue: () => boolean | Promise<boolean>) {
  for (let turn = 0; turn < 500 && !(await isTrue()); turn += 1) {
    await Promise.resolve()
  }
  expect(await isTrue()).toBe(true)
}

const fenced = (text: string) => `\n\`\`\`\`text\n${text}\n\`\`\`\``

describe('/pipe', () => {
  test('sends the whole input to pi, shows what pi sends and returns the last info', async ($, on) => {
    const pi = fakePi(on, {
      get_commands: [commands('pipe')],
      prompt: [widget(['⠋  Running']), notify('w', 'warning'), notify('Step 1'), notify('Step 2')],
    })
    await $.session.start(start)
    const run = pipe($, '--debug a "b" $c')
    await until(() => pi.sent.length === 2)
    expect(pi.sent[1]?.message).toBe('/pipe --debug a "b" $c')

    for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
      const ui = await $.ui.mount({ ...BAND, surface })
      await until(async () => !!(await ui.find({ type: 'Text', text: 'Step 2' })))
      expect(await ui.find({ type: 'Text', text: 'Step 1' })).toBeUndefined()
      expect(await ui.find({ type: 'Text', text: 'Warning: w' })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /Running/ })).toBeDefined()
      await ui.unmount()
    }

    pi.say(widget())
    pi.say(notify('Report\n  line'))
    pi.say(done)
    expect((await run).text).toBe(fenced('Warning: w\n\nReport\n  line'))

    const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
    expect(await ui.find({ type: 'Text', text: /Report|Running/ })).toBeUndefined()
    await ui.unmount()
  })

  test('returns the errors of pi', async ($, on) => {
    fakePi(on, {
      get_commands: [commands('pipe')],
      prompt: [notify('Parse failed: x', 'error'), done],
    })
    await $.session.start(start)
    expect((await pipe($, 'a')).text).toBe(fenced('Error: Parse failed: x'))
  })

  test('says when pi has no /pipe, and prompts no model', async ($, on) => {
    const pi = fakePi(on, { get_commands: [commands('other')] })
    await $.session.start(start)
    expect((await pipe($, 'a')).text).toMatch(/pi has no \/pipe command/)
    expect(pi.sent.length).toBe(1)
  })

  test('says when pi is missing', async ($, on) => {
    fakePi(on, 'missing')
    await $.session.start(start)
    expect((await pipe($, 'a')).text).toMatch(/pi did not start/)
  })

  test('says when pi stops early', async ($, on) => {
    fakePi(on, { get_commands: [commands('pipe')], prompt: { exit: 3 } })
    await $.session.start(start)
    expect((await pipe($, 'a')).text).toBe(fenced('Error: pi stopped (exit code 3)'))
  })
})
