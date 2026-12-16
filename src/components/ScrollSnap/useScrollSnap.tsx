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
    const onScroll = () => {
      atBottom = distanceFromBottom(scrollElement) < threshold
    }
    const onGrow = () => {
      if (atBottom) scrollToBottom(scrollElement)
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
