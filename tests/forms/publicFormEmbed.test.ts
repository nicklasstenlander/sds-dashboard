import { describe, expect, it, vi } from 'vitest'
import {
  PUBLIC_FORM_MESSAGE_SOURCE,
  isEmbeddedInIframe,
  measurePublicFormHeight,
  notifyPublicFormSubmitted,
  postPublicFormMessage,
} from '../../src/utils/publicFormEmbed'

describe('public form embed helpers', () => {
  it('detects iframe embedding', () => {
    const parent = {} as Window
    const embedded = { parent } as unknown as Window
    const standalone = { parent: null as unknown as Window } as Window
    standalone.parent = standalone

    expect(isEmbeddedInIframe(embedded)).toBe(true)
    expect(isEmbeddedInIframe(standalone)).toBe(false)
  })

  it('posts resize and scroll messages only when embedded', () => {
    const postMessage = vi.fn()
    const parent = { postMessage } as unknown as Window
    const embedded = {
      parent,
      scrollTo: vi.fn(),
    } as unknown as Window

    postPublicFormMessage({ type: 'resize', height: 840 }, embedded)
    expect(postMessage).toHaveBeenCalledWith(
      { source: PUBLIC_FORM_MESSAGE_SOURCE, type: 'resize', height: 840 },
      '*',
    )

    vi.stubGlobal('document', {
      querySelector: () => ({
        getBoundingClientRect: () => ({ height: 640 }),
      }),
      body: { scrollHeight: 640, offsetHeight: 640 },
    })
    notifyPublicFormSubmitted(embedded)
    expect(embedded.scrollTo).toHaveBeenCalledWith(0, 0)
    expect(postMessage).toHaveBeenCalledWith(
      { source: PUBLIC_FORM_MESSAGE_SOURCE, type: 'scroll-to-top' },
      '*',
    )
    vi.unstubAllGlobals()
  })

  it('measures the tallest document box', () => {
    const doc = {
      querySelector: () => ({
        getBoundingClientRect: () => ({ height: 1184.2 }),
      }),
      body: { scrollHeight: 2500, offsetHeight: 2500 },
    } as unknown as Document

    expect(measurePublicFormHeight(doc)).toBe(1185)
  })
})
