import type { EngineInterface } from 'claude-code'

import type { PiDialog } from './records'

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
