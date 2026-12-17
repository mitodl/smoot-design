import { fireEvent, renderHook } from "@testing-library/react"
import { useScrollSnap } from "./useScrollSnap"

let grow: () => void
class MockResizeObserver {
  constructor(callback: () => void) {
    grow = callback
  }
  observe() {}
  disconnect() {}
}
global.ResizeObserver =
  MockResizeObserver as unknown as typeof global.ResizeObserver

const setScrollHeight = (el: HTMLElement, value: number) =>
  Object.defineProperty(el, "scrollHeight", { value, configurable: true })

const setup = (content = document.createElement("div")) => {
  const el = document.createElement("div")
  let top = 500
  Object.defineProperty(el, "clientHeight", { value: 500 })
  // jsdom doesn't clamp scrollTop to the scrollable range; browsers do.
  Object.defineProperty(el, "scrollTop", {
    get: () => top,
    set: (value: number) => {
      top = Math.min(value, el.scrollHeight - el.clientHeight)
    },
  })
  setScrollHeight(el, 1000)
  renderHook(() =>
    useScrollSnap({
      scrollElement: el,
      contentElement: content,
      threshold: 200,
    }),
  )
  return el
}

test("follows content that grows past the threshold in one step", () => {
  // A scripted support reply or review card arrives whole, not streamed.
  const el = setup()

  setScrollHeight(el, 1400)
  grow()

  expect(el.scrollTop).toBe(900)
})

test("follows growth when a scroll event lands before the resize callback", () => {
  // Sending scrolls to the old bottom, then the message is appended in the
  // same frame, so the scroll event already sees the taller content.
  const el = setup()

  setScrollHeight(el, 1400)
  fireEvent.scroll(el)
  grow()

  expect(el.scrollTop).toBe(900)
})

test("stays put when a scroll up and growth land in the same frame", () => {
  const el = setup()

  el.scrollTop = 100
  setScrollHeight(el, 1400)
  fireEvent.scroll(el)
  grow()

  expect(el.scrollTop).toBe(100)
})

test("doesn't scroll while the content is in a hidden panel", () => {
  // AiDrawer keeps the chat mounted but hidden behind the Summary tab, which
  // shares the scroll element and starts at the top.
  const panel = document.createElement("div")
  const content = document.createElement("div")
  panel.appendChild(content)
  const el = setup(content)

  panel.hidden = true
  el.scrollTop = 0
  setScrollHeight(el, 1400)
  grow()

  expect(el.scrollTop).toBe(0)
})

test("ignores scrolls made while the content is in a hidden panel", () => {
  // Scrolling the Summary tab up must not count as the reader scrolling up
  // the hidden chat behind it.
  const panel = document.createElement("div")
  const content = document.createElement("div")
  panel.appendChild(content)
  const el = setup(content)

  panel.hidden = true
  el.scrollTop = 0
  fireEvent.scroll(el)
  panel.hidden = false
  setScrollHeight(el, 1400)
  grow()

  expect(el.scrollTop).toBe(900)
})

test("leaves a reader who scrolled up where they are", () => {
  const el = setup()

  el.scrollTop = 100
  fireEvent.scroll(el)
  setScrollHeight(el, 1400)
  grow()

  expect(el.scrollTop).toBe(100)
})
