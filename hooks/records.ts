export type PiDialog = {
  type: 'extension_ui_request'
  id: string
  title: string
  message?: string
  options?: string[]
} & { method: 'select' | 'confirm' | 'input' | 'editor' }

export type PiRecord =
  | { type: 'response'; id: string; success: false; error: string }
  | { type: 'response'; id: 'commands'; success: true; data: { commands: { name: string }[] } }
  | { type: 'response'; id: 'pipe'; success: true }
  | { type: 'extension_error'; error: string }
  | { type: 'extension_ui_request'; method: 'notify'; message: string; notifyType?: string }
  | {
      type: 'extension_ui_request'
      method: 'setWidget'
      widgetKey: string
      widgetLines?: string[]
    }
  | PiDialog
