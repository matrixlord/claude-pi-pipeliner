import type { EngineInterface } from 'claude-code'

import type { PiDialog } from './records'

export async function askTrust($: EngineInterface, args: string, project: string) {
  const name = args.replace(/^\s*--debug\s+/, '').trim().split(/\s/)[0]
  const question = [
    `Trust this project for one run of ${name}?`,
    project,
    'pi can load project settings, install packages and run project code. This choice is not saved.',
  ].join('\n')

  try {
    return (await $.ui.ask(question, ['Trust and run', 'Cancel'])) === 'Trust and run'
  } catch {
    return false
  }
}

export async function isInPlace($: EngineInterface, project: string) {
  try {
    return (await $.fs.stat(project, { resolve: true })).realPath === project
  } catch {
    return false
  }
}

export async function answerDialog($: EngineInterface, dialog: PiDialog) {
  const { id, method, title, message, options } = dialog

  if (!['select', 'confirm', 'input', 'editor'].includes(method)) {
    return
  }

  const reply = { type: 'extension_ui_response', id }
  const question = [title, message].filter(Boolean).join('\n')

  try {
    if (method === 'confirm') {
      return { ...reply, confirmed: (await $.ui.ask(question, ['Yes', 'No'])) === 'Yes' }
    }

    return { ...reply, value: await $.ui.ask(question, options) }
  } catch {
    return { ...reply, cancelled: true }
  }
}
