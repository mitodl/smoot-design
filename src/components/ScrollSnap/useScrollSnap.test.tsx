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

const setup = () => {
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
      contentElement: document.createElement("div"),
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

test("leaves a reader who scrolled up where they are", () => {
  const el = setup()

  el.scrollTop = 100
  fireEvent.scroll(el)
  setScrollHeight(el, 1400)
  grow()

  expect(el.scrollTop).toBe(100)
})
