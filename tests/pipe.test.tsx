import { describe, expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { ChildPiece, On, RenderSurface } from 'claude-code'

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

type Question = { question: string; options: readonly { label: string }[] }
type Reply = object[] | { exit: number }
type Piece = ChildPiece | { fails: string }

function fakePi(
  on: On,
  replies: Record<string, Reply> | 'missing',
  {
    surfaces = [],
    attended = '1',
    approved,
    cannotEnd = false,
  }: {
    surfaces?: RenderSurface[]
    attended?: string
    approved?: Reply
    cannotEnd?: boolean
  } = {},
) {
  const opened: Record<string, unknown>[] = []
  const sent: Record<string, unknown>[] = []
  const children = new Map<string, { pieces: Piece[]; wake: () => void }>()
  const push = (token: string, piece: Piece) => {
    const child = children.get(token)!
    child.pieces.push(piece)
    child.wake()
  }
  const line = (record: object) =>
    ({ stream: 'stdout', text: `${JSON.stringify(record)}\n` }) as ChildPiece
  const say = (record: object, index = 0) => push([...children.keys()][index]!, line(record))
  const exit = (code: number) =>
    push([...children.keys()][0]!, { exit: { code, signal: null } } as ChildPiece)
  const fail = (reason: string) => push([...children.keys()][0]!, { fails: reason })

  on('session.surfaces', () => ({ value: surfaces }))
  on('process.hookEnv', () => ({ value: { CLAUDE_CODE_SESSION_ATTENDED: attended } }))
  on('command.register', () => ({ value: { command: 'pipe' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('process.open', (_, e) => {
    opened.push({ argv: e.argv, cwd: e.cwd })

    return replies === 'missing' ? { deny: 'ENOENT' } : { value: { pid: 6 + opened.length } }
  })
  on('process.send', (_, e) => {
    const record = JSON.parse(e.text)
    sent.push(record)

    if (!children.has(e.token)) {
      children.set(e.token, { pieces: [], wake: () => {} })
    }

    const isApproved = (opened[children.size - 1]?.argv as string[]).includes('--approve')
    const reply =
      (isApproved && record.type === 'prompt' && approved) ||
      (replies !== 'missing' && replies[record.type]) ||
      []

    if (Array.isArray(reply)) {
      reply.forEach(one => push(e.token, line(one)))
    } else {
      push(e.token, { exit: { code: reply.exit, signal: null } } as ChildPiece)
    }

    return { value: undefined }
  })
  on('process.end', (_, e) => {
    if (cannotEnd) {
      return { deny: 'EPIPE' }
    }

    push(e.token, { exit: { code: 0, signal: null } } as ChildPiece)

    return { value: undefined }
  })
  on('process.close', (_, e) => {
    push(e.token, { fails: 'aborted' })

    return { value: undefined }
  })
  on('process.read', async (_, e) => {
    const child = children.get(e.token)!

    while (child.pieces.length === 0) {
      await new Promise<void>(resolve => {
        child.wake = resolve
      })
    }

    const piece = child.pieces.shift()!

    return 'fails' in piece ? { deny: piece.fails } : { value: piece }
  })

  return { sent, opened, say, exit, fail }
}

function fakeSession(
  on: On,
  {
    monitorStart,
    denied,
    missing,
    answer,
    answered,
    ...folder
  }: {
    monitorStart?: Promise<void>
    denied?: string
    missing?: string
    answer?: string
    answered?: Promise<void>
    place?: string
  } = {},
) {
  const logs: string[] = []
  const notes: string[] = []
  const tasks: Record<string, unknown>[] = []
  const questions: Question[] = []
  const clock = mock.clock(on)

  on('ui.log', (_, e) => {
    logs.push(e.text)

    return { value: undefined }
  })
  on('session.append', (_, e, next) => {
    notes.push(JSON.stringify(e.message))

    return next(e)
  })
  on('tool.call', async (_, e) => {
    if (e.tool === 'AskUserQuestion') {
      const question = e.questions[0]!
      questions.push(question)
      await answered

      return answer === undefined
        ? { deny: 'dismissed' }
        : { result: { questions: e.questions, answers: { [question.question]: answer } }, text: '' }
    }

    const taskId = `t${tasks.push(e)}`

    if (e.tool === 'Monitor') {
      await monitorStart
    }

    if (e.tool === missing) {
      throw new Error(`No such tool: ${missing}`)
    }

    return e.tool === denied ? { deny: 'refused' } : { result: { taskId, backgroundTaskId: taskId }, text: '' }
  })
  on('fs.stat', (_, e) => {
    const realPath = 'place' in folder ? folder.place : e.path
    const stat = { kind: 'dir', size: 0, mtimeMs: 0, isLink: realPath !== e.path } as const

    return realPath
      ? { value: e.resolve ? { ...stat, realPath } : stat }
      : { deny: 'ENOENT' }
  })

  return { logs, notes, tasks, questions, clock }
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

const stops = (tasks: Record<string, unknown>[]) =>
  tasks.filter(task => task.tool === 'TaskStop').map(task => task.task_id)

async function settle() {
  for (let turn = 0; turn < 2000; turn += 1) {
    await Promise.resolve()
  }
}

async function until(isTrue: () => boolean | Promise<boolean>) {
  for (let turn = 0; turn < 2000 && !(await isTrue()); turn += 1) {
    await Promise.resolve()
  }
  expect(await isTrue()).toBe(true)
}

describe('/pipe', () => {
  test('returns at once, shows what pi sends and reports at the end', async ($, on) => {
    const pi = fakePi(on, {
      get_commands: [commands('pipe')],
      prompt: [widget(['⠋  Running']), notify('w', 'warning'), notify('Step 1'), notify('Step 2')],
    })
    const { logs, notes, tasks } = fakeSession(on)
    await $.session.start(start)
    expect((await pipe($, '--debug a "b" $c')).text).toBe('Started')
    await until(() => pi.sent.length === 2 && tasks.length === 2)
    expect(pi.sent[1]?.message).toBe('/pipe --debug a "b" $c')
    expect(tasks[0]).toMatchObject({ tool: 'Bash', run_in_background: true })
    expect(tasks[0]?.command).toMatch(/kill -0 7 /)

    for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
      const ui = await $.ui.mount({ ...BAND, surface })
      await until(async () => !!(await ui.find({ type: 'Text', text: 'Step 2' })))
      expect(await ui.find({ type: 'Text', text: 'Step 1' })).toBeUndefined()
      expect(await ui.find({ type: 'Text', text: 'Warning: w' })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /Running/ })).toBeDefined()
      await ui.unmount()
    }

    expect(logs).toEqual([])
    pi.say(widget())
    pi.say(notify('Report\n  line'))
    pi.say(done)
    await until(() => notes.length === 1)
    expect(logs).toEqual(['Warning: w\n\nReport\n  line'])
    expect(notes[0]).toMatch(/Report of \/pipe --debug a .*Report\\n  line/)

    const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
    expect(await ui.find({ type: 'Text', text: /Report|Running/ })).toBeUndefined()
    expect(await ui.find({ type: 'Button' })).toBeUndefined()
    await ui.unmount()
  })

  test('keeps the app from restarting until the pipeline ends', async ($, on) => {
    const pi = fakePi(on, { get_commands: [commands('pipe')] })
    const { notes, tasks, clock } = fakeSession(on)
    await $.session.start(start)
    await pipe($, 'a')
    await until(() => tasks.length === 2)
    expect(tasks[1]).toMatchObject({ tool: 'Monitor', timeout_ms: 1800000 })
    expect(tasks[1]?.command).toMatch(/kill -0 7 .*sleep 60$/)

    await clock.advance(29 * 60 * 1000)
    await until(() => tasks.length === 4)
    expect(tasks[2]).toMatchObject({ tool: 'Monitor' })
    expect(tasks[3]).toMatchObject({ tool: 'TaskStop', task_id: 't2' })

    await clock.advance(25 * 60 * 1000)
    await until(() => tasks.length === 6)
    expect(tasks[5]).toMatchObject({ tool: 'TaskStop', task_id: 't3' })

    pi.say(notify('done'))
    pi.say(done)
    await until(() => notes.length === 1 && tasks.length === 7)
    expect(tasks[6]).toMatchObject({ tool: 'TaskStop', task_id: 't5' })

    await clock.advance(60 * 60 * 1000)
    expect(tasks.length).toBe(7)
  })

  for (const [denied, count] of [
    ['Monitor', 2],
    ['TaskStop', 3],
  ] as const) {
    test(`logs why ${denied} was denied`, async ($, on) => {
      const pi = fakePi(on, { get_commands: [commands('pipe')] })
      const { logs, notes, tasks } = fakeSession(on, { denied })
      await $.session.start(start)
      await pipe($, 'a')
      await until(() => pi.sent.length === 2 && tasks.length === 2)
      pi.say(notify('done'))
      pi.say(done)
      await until(() => notes.length === 1 && logs.length === 2)
      expect([...logs].sort()).toEqual(['No update hold: refused', 'done'])
      expect(tasks.length).toBe(count)
    })
  }

  test('stops a Monitor that starts after the pipeline ended', async ($, on) => {
    let startMonitor = () => {}
    fakePi(on, { get_commands: [commands('pipe')], prompt: [notify('done'), done] })
    const { notes, tasks } = fakeSession(on, {
      monitorStart: new Promise(resolve => {
        startMonitor = resolve
      }),
    })
    await $.session.start(start)
    await pipe($, 'a')
    await until(() => notes.length === 1)
    expect(tasks.length).toBe(2)

    startMonitor()
    await until(() => tasks.length === 3)
    expect(tasks[2]).toMatchObject({ tool: 'TaskStop', task_id: 't2' })
  })

  test('Stop ends the pipeline', async ($, on) => {
    const pi = fakePi(on, {
      get_commands: [commands('pipe')],
      prompt: [notify('w', 'warning')],
    })
    const { logs, notes } = fakeSession(on)
    await $.session.start(start)
    await pipe($, 'a')
    await until(() => pi.sent.length === 2)

    const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
    await until(async () => !!(await ui.find({ type: 'Text', text: 'Warning: w' })))
    const button = await ui.find({ type: 'Button', text: 'Stop' })
    await ui.press({ key: button!.key! })
    await until(() => notes.length === 1)
    expect(logs).toEqual(['Warning: w\n\nStopped'])
    expect(await ui.find({ type: 'Button' })).toBeUndefined()
    await ui.unmount()
  })

  test('Stop works before pi answers', async ($, on) => {
    fakePi(on, {})
    const { logs, notes } = fakeSession(on)
    await $.session.start(start)
    await pipe($, 'a')

    const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
    await until(async () => !!(await ui.find({ type: 'Button', text: 'Stop' })))
    await ui.press({ key: (await ui.find({ type: 'Button', text: 'Stop' }))!.key! })
    await until(() => notes.length === 1)
    expect(logs).toEqual(['Stopped'])
    await ui.unmount()
  })

  test('Stop leaves another pipeline running', async ($, on) => {
    const pi = fakePi(on, { get_commands: [commands('pipe')] })
    const { logs, notes } = fakeSession(on)
    await $.session.start(start)
    await pipe($, 'a')
    await until(() => pi.sent.length === 2)
    await pipe($, 'b')
    await until(() => pi.sent.length === 4)
    pi.say(notify('first'), 0)
    pi.say(notify('second'), 1)

    const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
    await until(async () => !!(await ui.find({ type: 'Text', text: 'second' })))
    await until(async () => !!(await ui.find({ type: 'Text', text: 'first' })))
    pi.say(notify('first again'), 0)
    await until(async () => !!(await ui.find({ type: 'Text', text: 'first again' })))
    const button = await ui.find({ type: 'Button', text: 'Stop' })
    await ui.press({ key: button!.key! })
    await until(() => notes.length === 1)
    expect(logs).toEqual(['first again\n\nStopped'])
    expect(await ui.find({ type: 'Text', text: 'second' })).toBeDefined()

    pi.say(done, 1)
    await until(() => notes.length === 2)
    expect(logs[1]).toBe('second')
    await ui.unmount()
  })

  test('reports a broken connection to pi as an error', async ($, on) => {
    const pi = fakePi(on, { get_commands: [commands('pipe')] })
    const { logs, notes } = fakeSession(on)
    await $.session.start(start)
    await pipe($, 'a')
    await until(() => pi.sent.length === 2)
    pi.fail('EIO')
    await until(() => notes.length === 1)
    expect(logs.join('')).toMatch(/^Error: .*EIO/)
  })

  test('shows no empty report', async ($, on) => {
    const pi = fakePi(on, { get_commands: [commands('pipe')], prompt: [done] })
    const { logs, notes } = fakeSession(on)
    await $.session.start(start)
    await pipe($, 'a')
    await until(() => pi.sent.length === 2)

    const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
    await until(async () => !(await ui.find({ type: 'Button' })))
    await ui.unmount()
    expect([...logs, ...notes]).toEqual([])
  })

  test('splits a report the app would drop', async ($, on) => {
    const text = `${'x'.repeat(1500)}\n  ${'y'.repeat(1500)}\n${'z'.repeat(3000)}`
    fakePi(on, { get_commands: [commands('pipe')], prompt: [notify(text), done] })
    const { logs, notes } = fakeSession(on)
    await $.session.start(start)
    await pipe($, 'a')
    await until(() => notes.length === 1)
    expect(logs).toEqual([
      'x'.repeat(1500),
      `  ${'y'.repeat(1500)}`,
      'z'.repeat(2000),
      'z'.repeat(1000),
    ])
  })

  test('reports line by line in a terminal', async ($, on) => {
    fakePi(on, { get_commands: [commands('pipe')], prompt: [notify('a\n\n  b'), done] }, { surfaces: ['terminal'] })
    const { logs, notes } = fakeSession(on)
    await $.session.start(start)
    await pipe($, 'a')
    await until(() => notes.length === 1)
    expect(logs).toEqual(['a', '  b'])
  })

  test('claude -p gets the report as the answer', async ($, on) => {
    fakePi(on, { get_commands: [commands('pipe')], prompt: [notify('Report'), done] }, { attended: '0' })
    const { logs, notes, tasks } = fakeSession(on)
    await $.session.start(start)
    expect((await pipe($, 'a')).text).toBe('\n````text\nReport\n````')
    expect([...logs, ...notes, ...tasks]).toEqual([])
  })

  const refusal =
    'Pipelines run only in trusted projects. To trust /my, start pi there, run /trust and restart pi.'
  const untrusted = {
    get_commands: [commands('pipe')],
    prompt: [widget(['Another extension']), notify(refusal, 'error'), done],
  }
  const answers = { answer: 'Trust and run' }

  test('runs an untrusted project once after the person trusts it', async ($, on) => {
    const pi = fakePi(on, untrusted, { approved: [notify('Report'), done] })
    const { logs, notes, tasks, questions } = fakeSession(on, answers)
    const states: string[] = []
    on('state.set', (_, e, next) => {
      states.push(JSON.stringify(e))

      return next(e)
    })
    await $.session.start(start)
    await pipe($, ' --debug a "b"')
    await until(() => notes.length === 1 && tasks.length === 7)
    expect(questions.length).toBe(1)
    expect(questions[0]?.question).toBe(
      'Trust this project for one run of a?\n/my\npi can load project settings, install packages and run project code. This choice is not saved.',
    )
    expect(questions[0]?.options.map(option => option.label)).toEqual(['Trust and run', 'Cancel'])
    expect(pi.opened[0]?.argv).toEqual(['pi', '--mode', 'rpc'])
    expect(pi.opened.slice(1)).toEqual([{ argv: ['pi', '--mode', 'rpc', '--approve'], cwd: '/my' }])
    expect(pi.sent[3]?.message).toBe('/pipe  --debug a "b"')
    expect(logs).toEqual(['Report'])
    expect(states.join()).toMatch(/Report/)
    expect(states.join()).not.toMatch(/Error/)
    expect(tasks.filter(task => task.tool === 'Bash').map(task => task.command)).toEqual([
      expect.stringMatching(/kill -0 7 /),
      expect.stringMatching(/kill -0 8 /),
    ])
    expect(stops(tasks).sort()).toEqual(['t1', 't2', `t${tasks.findLastIndex(task => task.tool === 'Monitor') + 1}`])
  })

  for (const answer of ['Cancel', 'something else', undefined]) {
    test(`does not run an untrusted project after ${answer ?? 'a dismissed question'}`, async ($, on) => {
      const pi = fakePi(on, untrusted)
      const { logs, notes, tasks, questions } = fakeSession(on, { answer })
      await $.session.start(start)
      await pipe($, ' a')
      await until(() => notes.length === 1 && tasks.length === 4)
      expect(questions[0]?.question).toMatch(/ run of a\?/)
      expect(logs).toEqual([`Error: ${refusal}`])
      expect([questions.length, pi.opened.length]).toEqual([1, 1])
      expect(stops(tasks).sort()).toEqual(['t1', 't2'])
    })
  }

  test('does not run an untrusted project under claude -p', async ($, on) => {
    const pi = fakePi(on, untrusted, { attended: '0' })
    const { tasks } = fakeSession(on)
    await $.session.start(start)
    expect((await pipe($, 'a')).text).toBe(`\n\`\`\`\`text\nError: ${refusal}\n\`\`\`\``)
    expect([pi.opened.length, tasks.length]).toEqual([1, 0])
  })

  for (const [what, place] of [
    ['moved', undefined],
    ['replaced by a link', '/other'],
  ]) {
    test(`does not run a project folder that was ${what}`, async ($, on) => {
      const pi = fakePi(on, untrusted)
      const { logs, notes } = fakeSession(on, { ...answers, place })
      await $.session.start(start)
      await pipe($, 'a')
      await until(() => notes.length === 1)
      expect(logs.join('')).toBe(
        'Error: The project folder changed. Run the command again in the correct folder.',
      )
      expect(pi.opened.length).toBe(1)
    })
  }

  test('asks for trust only once', async ($, on) => {
    const pi = fakePi(on, untrusted)
    const { logs, notes, questions } = fakeSession(on, answers)
    await $.session.start(start)
    await pipe($, 'a')
    await until(() => notes.length === 1)
    expect(logs).toEqual([`Error: ${refusal}`])
    expect([questions.length, pi.opened.length]).toEqual([1, 2])
  })

  for (const [what, message, type, line] of [
    ['a longer error', `x ${refusal}`, 'error', `Error: x ${refusal}`],
    ['an error with more behind it', `${refusal} x`, 'error', `Error: ${refusal} x`],
    ['an info', refusal, 'info', refusal],
  ] as const) {
    test(`does not ask for trust because of ${what}`, async ($, on) => {
      const pi = fakePi(on, {
        get_commands: [commands('pipe')],
        prompt: [notify(message, type), done],
      })
      const { logs, notes, questions } = fakeSession(on, answers)
      await $.session.start(start)
      await pipe($, 'a')
      await until(() => notes.length === 1)
      expect(logs).toEqual([line])
      expect([questions.length, pi.opened.length]).toEqual([0, 1])
    })
  }

  test('Stop ends the run while the question is open', async ($, on) => {
    let sayAnswer = () => {}
    const pi = fakePi(on, untrusted)
    const { logs, notes, tasks, questions } = fakeSession(on, {
      ...answers,
      answered: new Promise(resolve => {
        sayAnswer = resolve
      }),
    })
    await $.session.start(start)
    await pipe($, 'a')
    await until(() => questions.length === 1)
    const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
    await until(async () => !!(await ui.find({ type: 'Button', text: 'Stop' })))
    await ui.press({ key: (await ui.find({ type: 'Button', text: 'Stop' }))!.key! })
    await until(() => notes.length === 1)
    sayAnswer()
    await settle()
    expect(logs).toEqual(['Stopped'])
    expect([notes.length, pi.opened.length]).toEqual([1, 1])
    expect(stops(tasks).sort()).toEqual(['t1', 't2'])
    await ui.unmount()
  })

  test('reports that pi stopped while the question is open', async ($, on) => {
    const pi = fakePi(on, untrusted)
    const { logs, notes, questions } = fakeSession(on, { answered: new Promise(() => {}) })
    await $.session.start(start)
    await pipe($, 'a')
    await until(() => questions.length === 1)
    pi.exit(3)
    await until(() => notes.length === 1)
    expect(logs).toEqual(['Error: pi stopped (exit code 3)'])
    expect(pi.opened.length).toBe(1)
  })

  test('Stop wins while pi ends after the person trusts the project', async ($, on) => {
    const pi = fakePi(on, untrusted, { cannotEnd: true })
    const { logs, notes, questions } = fakeSession(on, answers)
    await $.session.start(start)
    await pipe($, 'a')
    await until(() => questions.length === 1)
    await settle()
    const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
    await ui.press({ key: (await ui.find({ type: 'Button', text: 'Stop' }))!.key! })
    await until(() => notes.length === 1)
    expect(logs).toEqual(['Stopped'])
    expect(pi.opened.length).toBe(1)
    await ui.unmount()
  })

  for (const [tool, how, stopped] of [
    ['Bash', 'denied', ['t2']],
    ['Bash', 'missing', ['t2']],
    ['TaskStop', 'denied', ['t1', 't2']],
    ['TaskStop', 'missing', ['t1', 't2']],
  ] as const) {
    test(`logs that ${tool} was ${how} for the background task`, async ($, on) => {
      fakePi(on, untrusted)
      const { logs, notes, tasks } = fakeSession(on, { [how]: tool })
      await $.session.start(start)
      await pipe($, 'a')
      await until(() => notes.length === 1)
      await settle()
      expect(logs.filter(line => line.startsWith('No background task: ')).length).toBe(1)
      expect(stops(tasks).sort()).toEqual(stopped)
    })
  }

  test('logs that Bash is missing in a trusted project', async ($, on) => {
    fakePi(on, { get_commands: [commands('pipe')], prompt: [notify('Report'), done] })
    const { logs, notes } = fakeSession(on, { missing: 'Bash' })
    await $.session.start(start)
    await pipe($, 'a')
    await until(() => notes.length === 1)
    await settle()
    expect(logs.filter(line => line.startsWith('No background task: ')).length).toBe(1)
  })

  test('reports a failure of the plugin', async ($, on) => {
    fakePi(on, { get_commands: [commands('pipe')], prompt: [done] }, { cannotEnd: true })
    const { logs, notes } = fakeSession(on)
    await $.session.start(start)
    await pipe($, 'a')
    await until(() => notes.length === 1)
    expect(logs.join('')).toMatch(/^Error: .*EPIPE/)
  })

  const failures: [string, Parameters<typeof fakePi>[1], RegExp, number][] = [
    [
      'the errors of pi',
      { get_commands: [commands('pipe')], prompt: [notify('Parse failed: x', 'error'), done] },
      /^Error: Parse failed: x$/,
      2,
    ],
    ['that pi has no /pipe', { get_commands: [commands('other')] }, /pi has no \/pipe command/, 1],
    ['that pi is missing', 'missing', /pi did not start/, 0],
    [
      'that pi stopped early',
      { get_commands: [commands('pipe')], prompt: { exit: 3 } },
      /^Error: pi stopped \(exit code 3\)$/,
      2,
    ],
  ]

  for (const [what, replies, line, count] of failures) {
    test(`reports ${what}`, async ($, on) => {
      const pi = fakePi(on, replies)
      const { logs, notes } = fakeSession(on)
      await $.session.start(start)
      await pipe($, 'a')
      await until(() => notes.length === 1)
      expect(logs.join('\n')).toMatch(line)
      expect(pi.sent.length).toBe(count)
    })
  }
})
