export const PUBLIC_FORM_MESSAGE_SOURCE = 'sds-public-form'
export const PUBLIC_FORM_CORE_ORIGIN = 'https://core.sollentunadansochscenskola.se'

export type PublicFormEmbedMessage =
  | { source: typeof PUBLIC_FORM_MESSAGE_SOURCE; type: 'resize'; height: number }
  | { source: typeof PUBLIC_FORM_MESSAGE_SOURCE; type: 'scroll-to-top' }

export function isEmbeddedInIframe(win: Window = window): boolean {
  try {
    return win.parent !== win
  } catch {
    return true
  }
}

export function measurePublicFormHeight(doc: Document = document): number {
  const shell = doc.querySelector('[data-public-form-shell]')
  if (shell && typeof shell.getBoundingClientRect === 'function') {
    return Math.ceil(shell.getBoundingClientRect().height)
  }

  const body = doc.body
  return Math.ceil(Math.max(body?.scrollHeight ?? 0, body?.offsetHeight ?? 0))
}

export function postPublicFormMessage(
  message: { type: 'resize'; height: number } | { type: 'scroll-to-top' },
  win: Window = window,
): void {
  if (!isEmbeddedInIframe(win)) return
  win.parent.postMessage({ source: PUBLIC_FORM_MESSAGE_SOURCE, ...message }, '*')
}

export function notifyPublicFormHeight(win: Window = window, doc: Document = document): void {
  postPublicFormMessage({ type: 'resize', height: measurePublicFormHeight(doc) }, win)
}

export function notifyPublicFormSubmitted(win: Window = window): void {
  win.scrollTo(0, 0)
  postPublicFormMessage({ type: 'scroll-to-top' }, win)
  notifyPublicFormHeight(win)
}
