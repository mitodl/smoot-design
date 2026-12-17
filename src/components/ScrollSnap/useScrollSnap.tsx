import { useEffect } from "react"

/**
 * Returns the distance between visible content and the bottom of the element.
 */
const distanceFromBottom = (el: HTMLElement) => {
  return el.scrollHeight - el.clientHeight - el.scrollTop
}

/**
 * Scrolls to the bottom of the element.
 */
const scrollToBottom = (el: HTMLElement) => {
  el.scrollTop = el.scrollHeight
}

const useScrollSnap = ({
  scrollElement,
  contentElement,
  threshold = 2,
}: {
  scrollElement: HTMLElement | null
  contentElement?: HTMLElement | null
  threshold?: number
}) => {
  useEffect(() => {
    if (!scrollElement) return
    // Measured on scroll, not on growth: a reply that arrives whole can be
    // taller than the threshold, so measuring after it lands never snaps.
    let atBottom = distanceFromBottom(scrollElement) < threshold
    // A scroll event can fire after the content grew but before onGrow runs,
    // so it is measured against the height onGrow last saw.
    let seenHeight = scrollElement.scrollHeight
    const onScroll = () => {
      // While hidden, the scroll element shows another panel's content.
      if (contentElement?.closest("[hidden]")) return
      const height = Math.min(scrollElement.scrollHeight, seenHeight)
      atBottom =
        height - scrollElement.clientHeight - scrollElement.scrollTop <
        threshold
    }
    const onGrow = () => {
      // A hidden panel (AiDrawer's kept-mounted chat tab) shares the scroll
      // element with the visible tab, which owns its position.
      if (atBottom && !contentElement?.closest("[hidden]")) {
        scrollToBottom(scrollElement)
      }
      seenHeight = scrollElement.scrollHeight
    }
    onGrow()
    scrollElement.addEventListener("scroll", onScroll)
    const resizeObserver = new ResizeObserver(onGrow)

    if (contentElement) {
      resizeObserver.observe(contentElement)
    }
    return () => {
      scrollElement.removeEventListener("scroll", onScroll)
      resizeObserver.disconnect()
    }
  }, [scrollElement, contentElement, threshold])
}

export { useScrollSnap }
