import * as React from "react"
import { act, render, screen, waitFor, within } from "@testing-library/react"
import user from "@testing-library/user-event"
import { setupServer } from "msw/node"
import { http, HttpResponse } from "msw"
import { ContactUsLauncher, KEEP_INTERACTIVE } from "./ContactUsLauncher"
import { ThemeProvider } from "../../components/ThemeProvider/ThemeProvider"
import { setViewportWidth } from "../../test-utils/viewport"
import { TranslationProvider } from "../../contexts/TranslationContext"

jest.mock("../../components/AiChat/Markdown", () => ({
  __esModule: true,
  default: ({ children }: { children: string }) => <div>{children}</div>,
}))

jest.mock("better-react-mathjax", () => ({
  MathJaxContext: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}))

class MockResizeObserver {
  observe = jest.fn()
  unobserve = jest.fn()
  disconnect = jest.fn()
}

global.ResizeObserver = MockResizeObserver

const TEST_API = "http://localhost:4567/support"
const PAGE_URL = "https://learn.mit.edu/courses/18.01/week-3"
// Whatever this machine's zone is, so the exact bodies below hold anywhere.
const TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone
const REPLY = "Thanks, what's a good email?"

const server = setupServer(
  // AiChat uses streamProtocol "text", so a plain text body is a valid stream.
  http.post(TEST_API, () => HttpResponse.text(REPLY)),
)

beforeAll(() => server.listen())
afterEach(() => {
  server.resetHandlers()
  window.history.pushState({}, "", "/")
  // An open card is saved here, and the next test would open on it.
  sessionStorage.clear()
})
afterAll(() => server.close())

const SETTINGS = {
  chat: {
    apiUrl: TEST_API,
    requestBody: { page_url: PAGE_URL },
  },
}

const renderLauncher = (props = {}) =>
  render(<ContactUsLauncher settings={SETTINGS} {...props} />, {
    wrapper: ThemeProvider,
  })

const sendMessage = async (text: string) => {
  await user.click(
    screen.getByRole("textbox", { name: "Describe what you need" }),
  )
  await user.paste(text)
  await user.click(screen.getByRole("button", { name: "Send" }))
}

const openCard = async () => {
  await user.click(screen.getByRole("button", { name: "AskTIM Support" }))
  return screen.findByRole("dialog", { name: "AskTIM" })
}

const closeCard = () =>
  user.click(screen.getByRole("button", { name: "Close" }))

const MOBILE_WIDTH = 375

const hostElements: HTMLElement[] = []

const hostElement = (attributes: Record<string, string> = {}) => {
  const element = document.createElement("div")
  Object.entries(attributes).forEach(([name, value]) =>
    element.setAttribute(name, value),
  )
  document.body.appendChild(element)
  hostElements.push(element)
  return element
}

afterEach(() => {
  hostElements.splice(0).forEach((element) => element.remove())
  document.body.style.overflow = ""
})

// AiChat repeats every message in an aria-live region, so text queries match
// twice. The transcript is the copy the learner reads.
const transcript = (card: HTMLElement) =>
  card.querySelector('[data-chat-role="assistant"]')

// jsdom never applies media queries to getComputedStyle, so the only way to see
// what the breakpoint declares is to read Emotion's injected rule back.
const mobileStyle = (element: HTMLElement) => {
  const classes = Array.from(element.classList)
  for (const sheet of Array.from(document.styleSheets)) {
    for (const rule of Array.from(sheet.cssRules)) {
      const isCardBreakpoint =
        rule.cssText.includes("max-width:599.95px") &&
        classes.some((name) => rule.cssText.includes(name))
      if (isCardBreakpoint) {
        return (rule as CSSMediaRule).cssRules[0] as CSSStyleRule
      }
    }
  }
  return null
}

test("renders a labelled launcher button and no card until clicked", () => {
  renderLauncher()

  expect(
    screen.getByRole("button", { name: "AskTIM Support" }),
  ).toBeInTheDocument()
  expect(screen.queryByRole("dialog")).toBeNull()
})

test("the launcher button is icon-only, named by its label rather than visible text", () => {
  renderLauncher({ showLabel: false })

  const launcher = screen.getByRole("button", { name: "AskTIM Support" })
  expect(launcher).not.toHaveTextContent("AskTIM Support")
})

test("shows the label next to the icon by default", () => {
  renderLauncher()

  expect(
    screen.getByRole("button", { name: "AskTIM Support" }),
  ).toHaveTextContent("AskTIM Support")
})

test("opens the card when the launcher is clicked", async () => {
  renderLauncher()

  await openCard()

  expect(screen.getByRole("heading", { name: "Ask TIM" })).toBeInTheDocument()
})

test("brands the card as AskTIM rather than repeating the launcher label", async () => {
  // The pill outside says "AskTIM Support"; the bot answering inside is AskTIM.
  renderLauncher()

  const card = await openCard()

  expect(
    within(card)
      .getByRole("heading", { name: "Ask TIM" })
      .querySelector("strong"),
  ).toHaveTextContent("TIM")
  expect(card).not.toHaveTextContent("Contact us")
})

test("opens on a greeting that says what the card will do", async () => {
  // The greeting is the only thing that says what the card does.
  renderLauncher()

  const card = await openCard()

  expect(transcript(card)).toHaveTextContent(
    "Tell us what's on your mind: a question, a problem, or feedback. It all goes to our support team.",
  )
})

test("marks the card as an AI assistant", async () => {
  // The greeting says the message goes to support; the chip says the thing
  // answering is a model, which is why the disclaimer underneath applies.
  renderLauncher()

  const card = await openCard()

  expect(within(card).getByText("AI ASSISTANT")).toBeInTheDocument()
})

test("asks for a problem rather than a question", async () => {
  // "Ask a question" invites a question the support bot cannot answer. The
  // learner is describing something that went wrong.
  renderLauncher()

  const card = await openCard()

  expect(
    within(card).getByRole("textbox", { name: "Describe what you need" }),
  ).toBeInTheDocument()
})

test("opens into the conversation rather than an entry screen", async () => {
  // The entry screen has room for a heading and nothing else, so the greeting
  // has to be a message in the thread.
  renderLauncher()

  const card = await openCard()

  expect(within(card).queryByTestId("ai-chat-entry-screen")).toBeNull()
})

test("closes the card again", async () => {
  renderLauncher()

  await openCard()
  await user.click(screen.getByRole("button", { name: "Close" }))

  expect(screen.queryByRole("dialog")).toBeNull()
})

test("opens as a card anchored in the corner, not a full-height drawer", async () => {
  renderLauncher()

  const style = getComputedStyle(await openCard())

  expect(style.position).toBe("fixed")
  expect(style.bottom).toBe("24px")
  expect(style.right).toBe("24px")
  expect(style.width).toBe("560px")
  expect(style.height).toBe("720px")
  expect(style.maxHeight).toBe("calc(100vh - 2 * 24px - 72px)")
})

test("the full-screen mobile card sits above fixed host chrome", async () => {
  // Full screen, so the card's own header holds the only way out. At fab + 1
  // (1051) a host's fixed AppBar (zIndex.appBar, 1100) paints over the heading
  // and the Close button, and a phone has no Escape key to fall back on.
  renderLauncher()

  const style = mobileStyle(await openCard())?.style

  expect(style?.getPropertyValue("inset")).toBe("0")
  expect(style?.getPropertyValue("z-index")).toBe("1300")
})

test("announces the full-screen mobile card as a modal", async () => {
  setViewportWidth(MOBILE_WIDTH)
  renderLauncher()

  expect(await openCard()).toHaveAttribute("aria-modal", "true")
})

test("leaves the desktop card non-modal", async () => {
  renderLauncher()

  expect(await openCard()).not.toHaveAttribute("aria-modal", "true")
})

test("takes the page behind the mobile card out of the tab and reading order", async () => {
  setViewportWidth(MOBILE_WIDTH)
  const host = hostElement()
  renderLauncher()

  await openCard()

  expect(host).toHaveAttribute("inert")
})

test("gives the page back when the mobile card closes", async () => {
  setViewportWidth(MOBILE_WIDTH)
  const host = hostElement()
  renderLauncher()

  await openCard()
  await closeCard()

  expect(host).not.toHaveAttribute("inert")
})

test("takes the page behind out of order when mounted inside the host's tree", async () => {
  setViewportWidth(MOBILE_WIDTH)
  const appRoot = hostElement()
  const content = document.createElement("div")
  const mountPoint = document.createElement("div")
  appRoot.append(content, mountPoint)
  render(<ContactUsLauncher settings={SETTINGS} />, {
    wrapper: ThemeProvider,
    container: mountPoint,
  })

  await openCard()

  expect(content).toHaveAttribute("inert")
  expect(appRoot).not.toHaveAttribute("inert")
})

test("leaves the page reachable behind the desktop card", async () => {
  const host = hostElement()
  renderLauncher()

  await openCard()

  expect(host).not.toHaveAttribute("inert")
})

test("spares host elements marked as staying interactive", async () => {
  setViewportWidth(MOBILE_WIDTH)
  const host = hostElement({ [KEEP_INTERACTIVE]: "" })
  renderLauncher()

  await openCard()

  expect(host).not.toHaveAttribute("inert")
})

test("leaves inert the host set itself", async () => {
  setViewportWidth(MOBILE_WIDTH)
  const host = hostElement({ inert: "" })
  renderLauncher()

  await openCard()
  await closeCard()

  expect(host).toHaveAttribute("inert")
})

test("stops the page behind scrolling under the mobile card", async () => {
  setViewportWidth(MOBILE_WIDTH)
  renderLauncher()

  await openCard()

  expect(document.body.style.overflow).toBe("hidden")
})

test("restores the host's own overflow when the mobile card closes", async () => {
  setViewportWidth(MOBILE_WIDTH)
  document.body.style.overflow = "auto"
  renderLauncher()

  await openCard()
  await closeCard()

  expect(document.body.style.overflow).toBe("auto")
})

test("returns focus to the launcher when the full-screen card closes", async () => {
  // The launcher is itself one of the siblings the sweep inerts, so focus can
  // only land back on it because React runs every cleanup before any effect.
  setViewportWidth(MOBILE_WIDTH)
  renderLauncher()

  await openCard()
  await closeCard()

  expect(screen.getByRole("button", { name: "AskTIM Support" })).toHaveFocus()
})

test("applies the modal semantics when the viewport shrinks past the breakpoint", async () => {
  const host = hostElement()
  renderLauncher()
  const card = await openCard()

  await act(async () => {
    setViewportWidth(MOBILE_WIDTH)
  })

  expect(card).toHaveAttribute("aria-modal", "true")
  expect(host).toHaveAttribute("inert")
  expect(document.body.style.overflow).toBe("hidden")
})

test("drops the modal semantics when the viewport grows past the breakpoint", async () => {
  setViewportWidth(MOBILE_WIDTH)
  const host = hostElement()
  renderLauncher()
  const card = await openCard()

  await act(async () => {
    setViewportWidth(1024)
  })

  expect(card).not.toHaveAttribute("aria-modal", "true")
  expect(host).not.toHaveAttribute("inert")
  expect(document.body.style.overflow).toBe("")
})

test("scrolls the card body once the conversation outgrows the card", async () => {
  renderLauncher()

  await openCard()

  // AiDrawer hands this element to AiChat as its scrollElement, which switches
  // the chat's own messages container to overflow:visible. The card is a fixed
  // 720px with overflow:hidden, so unless this element scrolls, anything past
  // the fold is clipped with no scrollbar and no way to reach it.
  expect(getComputedStyle(screen.getByRole("region")).overflowY).toBe("auto")
})

test("hides the launcher while the card covers it", async () => {
  renderLauncher()

  const launcher = screen.getByRole("button", { name: "AskTIM Support" })
  await openCard()

  expect(getComputedStyle(launcher).visibility).toBe("hidden")
})

test("Escape closes the card", async () => {
  renderLauncher()

  await openCard()
  await user.keyboard("{Escape}")

  expect(screen.queryByRole("dialog")).toBeNull()
})

test("a click outside leaves an empty card open", async () => {
  // A click on the host page is often its own navigation (a tab, the course
  // outline), and the card stays until the learner closes it.
  renderLauncher()

  await openCard()
  await user.click(document.body)

  expect(screen.getByRole("dialog")).toBeInTheDocument()
})

test("a click outside leaves the card open once the learner has typed something", async () => {
  // Losing a half-written description to a stray click is the same loss as
  // losing a sent one: the learner clicks the page to copy an error code and
  // comes back to a blank card, because the text lives in unmounted state.
  renderLauncher()

  await openCard()
  await user.click(
    screen.getByRole("textbox", { name: "Describe what you need" }),
  )
  await user.paste("my video will not play when I")
  await user.click(document.body)

  expect(screen.getByRole("dialog")).toBeInTheDocument()
})

test("lets a keyboard user tab out to the page without losing the draft", async () => {
  // The same reach for an error code the click-away guard protects, done by
  // keyboard. AiDrawer's slot variant traps Tab by default, which suits a
  // drawer that fills the page and not a card floating over a usable one: the
  // only way across would be Escape, which closes and takes the draft with it.
  renderLauncher()

  const card = await openCard()
  const hostButton = document.createElement("button")
  document.body.appendChild(hostButton)
  await user.click(
    screen.getByRole("textbox", { name: "Describe what you need" }),
  )
  await user.paste("my video stops at 3:41")

  const tabbable = Array.from(
    card.querySelectorAll<HTMLElement>("a[href], button, input, textarea"),
  ).filter((el) => el.tabIndex >= 0 && !(el as HTMLButtonElement).disabled)
  // Blurring the chat textarea updates MUI state, so this needs act.
  await act(async () => {
    tabbable[tabbable.length - 1].focus()
  })
  await user.tab()

  expect(card.contains(document.activeElement)).toBe(false)
  expect(screen.getByRole("dialog")).toBeInTheDocument()
  hostButton.remove()
})

test("Escape is ignored while focus sits outside the card", async () => {
  // After a send the card deliberately survives an outside click, so the
  // learner can use the page underneath. Escape aimed at a host dropdown or
  // autofill must not take the transcript with it. AiDrawer gates its own slot
  // Escape on focus too, though it has no body fallback.
  const hostField = document.createElement("input")
  document.body.appendChild(hostField)
  renderLauncher()

  await openCard()
  await sendMessage("my video will not play")
  // Focus now sits in the chat textarea, so blurring it updates MUI state.
  await act(async () => {
    hostField.focus()
  })
  await user.keyboard("{Escape}")

  expect(screen.getByRole("dialog")).toBeInTheDocument()
  hostField.remove()
})

test("defaults the page URL to the current page when the host sends none", async () => {
  // The ticket has to record where the learner was without asking them. A host
  // that only configures apiUrl would otherwise file every ticket with no page.
  const mockFetch = jest.spyOn(window, "fetch")
  render(<ContactUsLauncher settings={{ chat: { apiUrl: TEST_API } }} />, {
    wrapper: ThemeProvider,
  })

  await openCard()
  await sendMessage("my video will not play")

  expect(mockFetch).toHaveBeenCalledWith(
    TEST_API,
    expect.objectContaining({
      body: JSON.stringify({
        page_url: window.location.href,
        time_zone: TIME_ZONE,
        message: "my video will not play",
        clear_history: true,
        send_label: "Send request",
        cancel_label: "Cancel",
      }),
    }),
  )
})

describe("the browser's time zone", () => {
  afterEach(() => jest.restoreAllMocks())

  const reportTimeZone = (timeZone: string | undefined) => {
    const real = Intl.DateTimeFormat().resolvedOptions()
    jest
      .spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions")
      .mockReturnValue({
        ...real,
        timeZone,
      } as Intl.ResolvedDateTimeFormatOptions)
  }

  test("sends the browser's time zone, read at send time", async () => {
    const mockFetch = jest.spyOn(window, "fetch")
    renderLauncher()

    await openCard()
    // Set after the card opens, or this also passes when the zone is read at mount.
    reportTimeZone("Asia/Kolkata")
    await sendMessage("my video will not play")

    expect(mockFetch).toHaveBeenCalledWith(
      TEST_API,
      expect.objectContaining({
        body: JSON.stringify({
          page_url: PAGE_URL,
          time_zone: "Asia/Kolkata",
          message: "my video will not play",
          clear_history: true,
          send_label: "Send request",
          cancel_label: "Cancel",
        }),
      }),
    )
  })

  test("leaves the time zone out when the browser reports none", async () => {
    const mockFetch = jest.spyOn(window, "fetch")
    // Not undefined: JSON.stringify would drop that key even without the guard.
    reportTimeZone("")
    renderLauncher()

    await openCard()
    await sendMessage("my video will not play")

    const calls = mockFetch.mock.calls
    const body = JSON.parse(String(calls[calls.length - 1][1]?.body))
    expect(body).not.toHaveProperty("time_zone")
    expect(body.message).toBe("my video will not play")
  })
})

test("reads the page URL at send time, not at mount", async () => {
  // A host that routes client-side changes the URL under a card init() renders
  // only once. The move has to happen while the card is already open, or this
  // also passes against an implementation that captures the URL at open time.
  const mockFetch = jest.spyOn(window, "fetch")
  render(<ContactUsLauncher settings={{ chat: { apiUrl: TEST_API } }} />, {
    wrapper: ThemeProvider,
  })

  await openCard()
  window.history.pushState({}, "", "/courses/18.01/week-9")
  await sendMessage("my video will not play")

  expect(mockFetch).toHaveBeenCalledWith(
    TEST_API,
    expect.objectContaining({
      body: JSON.stringify({
        page_url: window.location.href,
        time_zone: TIME_ZONE,
        message: "my video will not play",
        clear_history: true,
        send_label: "Send request",
        cancel_label: "Cancel",
      }),
    }),
  )
})

test("Escape spares a draft when it was not aimed at the card", async () => {
  // The same loss the click-away guard prevents: the learner clicks the page to
  // read an error code off it, which leaves focus on body, and Escape aimed at
  // nothing in particular would take the description with it.
  renderLauncher()

  await openCard()
  await user.click(
    screen.getByRole("textbox", { name: "Describe what you need" }),
  )
  await user.paste("my video stops at 3:41, error VID-421")
  await user.click(document.body)
  await user.keyboard("{Escape}")

  expect(screen.getByRole("dialog")).toBeInTheDocument()
})

test("lets the host replace the greeting", async () => {
  // The prop type accepts initialMessages, so a translated host string has to
  // win over the English default rather than being silently dropped.
  renderLauncher({
    settings: {
      chat: {
        ...SETTINGS.chat,
        initialMessages: [
          { role: "assistant" as const, content: "¿En qué podemos ayudarte?" },
        ],
      },
    },
  })

  const card = await openCard()

  expect(transcript(card)).toHaveTextContent("¿En qué podemos ayudarte?")
  expect(transcript(card)).not.toHaveTextContent(/Tell us what's on your mind/)
})

test("offers the support team from the moment the card opens", async () => {
  // The path to a person is never hidden; the greeting anchors it before
  // the learner has typed anything.
  renderLauncher()

  const card = await openCard()

  expect(
    within(card).getByRole("button", { name: "Contact the support team" }),
  ).toBeInTheDocument()
})

test("a host-replaced greeting still anchors the offer", async () => {
  // Replacing the copy (a translated host string) must not cost the button.
  renderLauncher({
    settings: {
      chat: {
        ...SETTINGS.chat,
        initialMessages: [
          { role: "assistant" as const, content: "¿En qué podemos ayudarte?" },
        ],
      },
    },
  })

  const card = await openCard()

  expect(
    within(card).getByRole("button", { name: "Contact the support team" }),
  ).toBeInTheDocument()
})

test("a host can relabel the escalation button", async () => {
  renderLauncher({ escalateLabel: "Contactar al equipo de soporte" })

  const card = await openCard()

  expect(
    within(card).getByRole("button", {
      name: "Contactar al equipo de soporte",
    }),
  ).toBeInTheDocument()
})

test("a click outside leaves the card open once a message has been sent", async () => {
  // Dismissing by accident would throw away a support request the learner has
  // already started; past that point only the close button and Escape close it.
  renderLauncher()

  await openCard()
  await sendMessage("my video will not play")
  await user.click(document.body)

  expect(screen.getByRole("dialog")).toBeInTheDocument()
})

test("closing with an unsent draft asks first", async () => {
  renderLauncher()

  await openCard()
  await user.click(
    screen.getByRole("textbox", { name: "Describe what you need" }),
  )
  await user.paste("my video will not play")
  await closeCard()

  expect(screen.getByRole("alertdialog")).toBeInTheDocument()
})

test("Escape aimed at the page leaves the confirmation and the host's focus alone", async () => {
  const hostField = document.createElement("input")
  hostElements.push(document.body.appendChild(hostField))
  renderLauncher()

  await openCard()
  await sendMessage("my video will not play")
  await closeCard()
  await act(async () => {
    hostField.focus()
  })
  await user.keyboard("{Escape}")

  expect(screen.getByRole("alertdialog")).toBeInTheDocument()
  expect(hostField).toHaveFocus()
})

test("closing after a message was sent but not filed asks first", async () => {
  renderLauncher()

  await openCard()
  await sendMessage("my video will not play")
  await closeCard()

  expect(
    screen.getByText("Your request hasn't been sent yet. Close anyway?"),
  ).toBeInTheDocument()
  expect(screen.getByRole("dialog", { name: "AskTIM" })).toBeInTheDocument()
})

test("Escape asks first too, and Escape again keeps the card", async () => {
  renderLauncher()

  await openCard()
  await sendMessage("my video will not play")
  await user.keyboard("{Escape}")
  expect(screen.getByRole("alertdialog")).toBeInTheDocument()

  await user.keyboard("{Escape}")
  expect(screen.queryByRole("alertdialog")).toBeNull()
  expect(screen.getByRole("dialog", { name: "AskTIM" })).toBeInTheDocument()
})

test("Keep chatting dismisses the question and Close anyway closes the card", async () => {
  renderLauncher()

  await openCard()
  await sendMessage("my video will not play")
  await closeCard()
  await user.click(screen.getByRole("button", { name: "Keep chatting" }))
  expect(screen.queryByRole("alertdialog")).toBeNull()

  await closeCard()
  await user.click(screen.getByRole("button", { name: "Close anyway" }))
  expect(screen.queryByRole("dialog")).toBeNull()
})

test("Keep chatting puts focus back where it was, and Tab stays in the question", async () => {
  renderLauncher()

  await openCard()
  await sendMessage("my video will not play")
  const close = screen.getByRole("button", { name: "Close" })
  await user.click(close)

  const keep = screen.getByRole("button", { name: "Keep chatting" })
  expect(keep).toHaveFocus()
  await user.tab()
  expect(screen.getByRole("button", { name: "Close anyway" })).toHaveFocus()
  await user.tab()
  expect(keep).toHaveFocus()

  await user.keyboard("{Enter}")
  expect(close).toHaveFocus()
})

test("closing while the Send reply is still streaming does not claim it was not sent", async () => {
  renderLauncher()

  await reachTheReview()
  server.use(
    http.post(TEST_API, async () => {
      await new Promise((resolve) => setTimeout(resolve, 200))
      return HttpResponse.text(FILED)
    }),
  )
  await user.click(screen.getByRole("button", { name: "Send request" }))
  await closeCard()

  expect(screen.queryByRole("alertdialog")).toBeNull()
  expect(screen.queryByRole("dialog")).toBeNull()
})

test("a new draft typed after filing still asks before closing", async () => {
  renderLauncher()

  await reachTheReview()
  server.use(http.post(TEST_API, () => HttpResponse.text(FILED)))
  await sendMessage("send")
  await screen.findAllByText(/Your reference number is 912/)
  await user.click(
    screen.getByRole("textbox", { name: "Describe what you need" }),
  )
  await user.paste("another problem")
  await closeCard()

  expect(screen.getByRole("alertdialog")).toBeInTheDocument()
})

test("a Send request that fails still asks before closing", async () => {
  renderLauncher()

  await reachTheReview()
  server.use(http.post(TEST_API, () => HttpResponse.error()))
  await user.click(screen.getByRole("button", { name: "Send request" }))
  await screen.findByText("An unexpected error has occurred.")
  await closeCard()

  expect(screen.getByRole("alertdialog")).toBeInTheDocument()
})

test("a filing reply that lands after the card closed leaves the next card alone", async () => {
  let releaseFiling = () => {}
  const filingHeld = new Promise<void>((resolve) => {
    releaseFiling = resolve
  })
  renderLauncher()

  await reachTheReview()
  server.use(
    http.post(TEST_API, async ({ request }) => {
      const body = (await request.json()) as { confirm?: boolean }
      if (!body.confirm) {
        return HttpResponse.text(REPLY)
      }
      await filingHeld
      return HttpResponse.text(FILED)
    }),
  )
  await user.click(screen.getByRole("button", { name: "Send request" }))
  await closeCard()
  await openCard()
  await sendMessage("another problem")
  await screen.findAllByText(REPLY)
  await act(async () => {
    releaseFiling()
    await new Promise((resolve) => setTimeout(resolve, 50))
  })
  await closeCard()

  expect(screen.getByRole("alertdialog")).toBeInTheDocument()
})

test("Keep chatting falls back to the text field when the old focus target is gone", async () => {
  renderLauncher()

  await openCard()
  await sendMessage("my video will not play")
  await user.keyboard("{Escape}")
  await user.click(screen.getByRole("button", { name: "Keep chatting" }))

  expect(
    screen.getByRole("textbox", { name: "Describe what you need" }),
  ).toHaveFocus()
})

test("closing an empty card does not ask", async () => {
  renderLauncher()

  await openCard()
  await user.keyboard("{Escape}")

  expect(screen.queryByRole("dialog")).toBeNull()
})

test("a click inside leaves the card open", async () => {
  renderLauncher()

  await openCard()
  await user.click(screen.getByRole("heading", { name: "Ask TIM" }))

  expect(screen.getByRole("dialog")).toBeInTheDocument()
})

test("returns focus to the launcher when the card closes", async () => {
  renderLauncher()

  await openCard()
  await user.click(screen.getByRole("button", { name: "Close" }))

  expect(screen.getByRole("button", { name: "AskTIM Support" })).toHaveFocus()
})

test.each([
  { showLabel: false, variant: "icon-only" },
  { showLabel: true, variant: "labelled" },
])(
  "a keyboard open leaves a visible focus ring on the $variant launcher's card",
  async ({ showLabel }) => {
    // Opening moves focus to the card's heading and hides the launcher. The
    // heading's outline is suppressed unless data-focus-ring is set, so without
    // this a keyboard user has no focus indicator anywhere (WCAG 2.4.7).
    renderLauncher({ showLabel })

    await user.tab()
    expect(screen.getByRole("button", { name: "AskTIM Support" })).toHaveFocus()
    await user.keyboard("{Enter}")

    const heading = within(await screen.findByRole("dialog")).getByRole(
      "heading",
      { level: 1 },
    )
    expect(heading).toHaveFocus()
    expect(heading).toHaveAttribute("data-focus-ring")
  },
)

test("a mouse open leaves no focus ring", async () => {
  // The ring is for keyboard users; a pointer open would just show an outline
  // nobody asked for.
  renderLauncher()

  const heading = within(await openCard()).getByRole("heading", { level: 1 })

  expect(heading).not.toHaveAttribute("data-focus-ring")
})

test("accepts a custom label", () => {
  renderLauncher({ label: "Get help" })

  expect(screen.getByRole("button", { name: "Get help" })).toBeInTheDocument()
})

test("the launcher is fixed-positioned so it floats over page content", () => {
  renderLauncher()

  const button = screen.getByRole("button", { name: "AskTIM Support" })
  expect(getComputedStyle(button).position).toBe("fixed")
})

test("posts the learn-ai request shape, not the raw messages array", async () => {
  // AiDrawer's transformBody defaults to identity, which would spread the
  // Vercel messages array into index keys and be rejected by learn-ai's
  // ChatRequestSerializer. The launcher must supply the transform itself.
  const mockFetch = jest.spyOn(window, "fetch")
  renderLauncher()

  await openCard()
  await sendMessage("my video will not play")

  expect(mockFetch).toHaveBeenCalledWith(
    TEST_API,
    expect.objectContaining({
      body: JSON.stringify({
        page_url: PAGE_URL,
        time_zone: TIME_ZONE,
        message: "my video will not play",
        clear_history: true,
        send_label: "Send request",
        cancel_label: "Cancel",
      }),
    }),
  )
})

test("only the first message of a session clears history", async () => {
  // The thread cookie outlives the drawer, so each session starts a fresh
  // thread; without this a learner returning later is read back a stale
  // ticket reference by the one-ticket-per-conversation guard.
  const mockFetch = jest.spyOn(window, "fetch")
  renderLauncher()

  await openCard()
  await sendMessage("my video will not play")
  // Also announced by the live region, hence findAll.
  await screen.findAllByText(REPLY)
  await sendMessage("it buffers forever")

  expect(mockFetch).toHaveBeenLastCalledWith(
    TEST_API,
    expect.objectContaining({
      body: JSON.stringify({
        page_url: PAGE_URL,
        time_zone: TIME_ZONE,
        message: "it buffers forever",
        clear_history: false,
        send_label: "Send request",
        cancel_label: "Cancel",
      }),
    }),
  )
})

test("a reopened card starts a fresh thread", async () => {
  // Closing and reopening is how a learner files a second request. Continuing
  // the first thread would put the new request behind the ticket already filed
  // against it, and the one-ticket-per-conversation guard would read back that
  // ticket's reference instead of filing another.
  const mockFetch = jest.spyOn(window, "fetch")
  renderLauncher()

  await openCard()
  await sendMessage("my video will not play")
  await screen.findAllByText(REPLY)
  await user.click(screen.getByRole("button", { name: "Close" }))
  await user.click(screen.getByRole("button", { name: "Close anyway" }))

  await openCard()
  await sendMessage("my certificate has not arrived")

  expect(mockFetch).toHaveBeenLastCalledWith(
    TEST_API,
    expect.objectContaining({
      body: JSON.stringify({
        page_url: PAGE_URL,
        time_zone: TIME_ZONE,
        message: "my certificate has not arrived",
        clear_history: true,
        send_label: "Send request",
        cancel_label: "Cancel",
      }),
    }),
  )
})

test("a press on the escalation offer marks that turn and sends its own words", async () => {
  // learn-ai blanks the message of an escalated turn, so the label is safe to send.
  const mockFetch = jest.spyOn(window, "fetch")
  renderLauncher()

  await openCard()
  await sendMessage("my video will not play")
  await screen.findAllByText(REPLY)
  await user.click(
    screen.getByRole("button", { name: "Contact the support team" }),
  )

  expect(mockFetch).toHaveBeenLastCalledWith(
    TEST_API,
    expect.objectContaining({
      body: JSON.stringify({
        page_url: PAGE_URL,
        time_zone: TIME_ZONE,
        message: "Contact the support team",
        clear_history: false,
        send_label: "Send request",
        cancel_label: "Cancel",
        escalate: true,
      }),
    }),
  )
})

test("the turn after a press is an ordinary one", async () => {
  // A mark that outlived the press would blank every later message.
  const mockFetch = jest.spyOn(window, "fetch")
  renderLauncher()

  await openCard()
  await sendMessage("my video will not play")
  await screen.findAllByText(REPLY)
  await user.click(
    screen.getByRole("button", { name: "Contact the support team" }),
  )
  await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(2))
  await sendMessage("me@example.com")

  expect(mockFetch).toHaveBeenLastCalledWith(
    TEST_API,
    expect.objectContaining({
      body: JSON.stringify({
        page_url: PAGE_URL,
        time_zone: TIME_ZONE,
        message: "me@example.com",
        clear_history: false,
        send_label: "Send request",
        cancel_label: "Cancel",
      }),
    }),
  )
})

test("a press straight from the greeting starts the thread as an escalation", async () => {
  // First request of the thread: it must carry clear_history so learn-ai
  // mints a fresh thread, and escalate so the blanked label is never read
  // as the learner's words.
  const mockFetch = jest.spyOn(window, "fetch")
  renderLauncher()

  await openCard()
  await user.click(
    screen.getByRole("button", { name: "Contact the support team" }),
  )
  await screen.findAllByText(REPLY)

  expect(mockFetch).toHaveBeenLastCalledWith(
    TEST_API,
    expect.objectContaining({
      body: JSON.stringify({
        page_url: PAGE_URL,
        time_zone: TIME_ZONE,
        message: "Contact the support team",
        clear_history: true,
        send_label: "Send request",
        cancel_label: "Cancel",
        escalate: true,
      }),
    }),
  )
})

test("every retry of an escalated send keeps the mark", async () => {
  // transformBody clears the mark as it reads it, so it must run once per
  // send, not once per attempt.
  let attempts = 0
  const bodies: unknown[] = []
  server.use(
    http.post(TEST_API, async ({ request }) => {
      bodies.push(await request.json())
      attempts += 1
      return attempts < 3
        ? new HttpResponse(null, { status: 500 })
        : HttpResponse.text(REPLY)
    }),
  )
  renderLauncher()

  await openCard()
  await user.click(
    screen.getByRole("button", { name: "Contact the support team" }),
  )
  await screen.findAllByText(REPLY)

  expect(bodies).toHaveLength(3)
  bodies.forEach((body) =>
    expect(body).toMatchObject({
      message: "Contact the support team",
      escalate: true,
    }),
  )
})

test("a retry after a failed send continues the same thread", async () => {
  // learn-ai mints a thread either way when none exists yet (no cookie to read
  // back), so the retry doesn't need a fresh clear_history to get one. Sending
  // true here would risk the opposite case instead: a response that filed a
  // ticket server-side but dropped before the client saw it finish. A retry
  // that cleared history then would hide that ticket in an abandoned thread
  // and let the support bot file a second one for the same request.
  server.use(http.post(TEST_API, () => new HttpResponse(null, { status: 500 })))
  const mockFetch = jest.spyOn(window, "fetch")
  renderLauncher()

  await openCard()
  await sendMessage("my video will not play")
  await screen.findByText("An unexpected error has occurred.")

  server.use(http.post(TEST_API, () => HttpResponse.text(REPLY)))
  await sendMessage("my video will not play")

  expect(mockFetch).toHaveBeenLastCalledWith(
    TEST_API,
    expect.objectContaining({
      body: JSON.stringify({
        page_url: PAGE_URL,
        time_zone: TIME_ZONE,
        message: "my video will not play",
        clear_history: false,
        send_label: "Send request",
        cancel_label: "Cancel",
      }),
    }),
  )
})

// What learn-ai ends a reply with while the request waits on Send or Cancel.
const AWAITING_SEND = `Here's what I'll send to the support team:

<!-- {"checkpoint_pk": 1, "thread_id": "t", "awaiting_send": true} -->`

const reachTheReview = async () => {
  server.use(http.post(TEST_API, () => HttpResponse.text(AWAITING_SEND)))
  await openCard()
  await sendMessage("my video will not play")
  return screen.findByRole("button", { name: "Send request" })
}

test("offers Send request and Cancel when learn-ai is waiting on a send", async () => {
  renderLauncher()

  await reachTheReview()

  expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument()
  expect(
    screen.queryByRole("button", { name: "Contact the support team" }),
  ).not.toBeInTheDocument()
})

test("a Send request press sends confirm on that request only", async () => {
  const mockFetch = jest.spyOn(window, "fetch")
  renderLauncher()

  await user.click(await reachTheReview())

  expect(mockFetch).toHaveBeenLastCalledWith(
    TEST_API,
    expect.objectContaining({
      body: JSON.stringify({
        page_url: PAGE_URL,
        time_zone: TIME_ZONE,
        message: "Send request",
        clear_history: false,
        send_label: "Send request",
        cancel_label: "Cancel",
        confirm: true,
      }),
    }),
  )

  await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(2))
  await sendMessage("it also happens on week 4")

  expect(mockFetch).toHaveBeenLastCalledWith(
    TEST_API,
    expect.objectContaining({
      body: JSON.stringify({
        page_url: PAGE_URL,
        time_zone: TIME_ZONE,
        message: "it also happens on week 4",
        clear_history: false,
        send_label: "Send request",
        cancel_label: "Cancel",
      }),
    }),
  )
})

test("a Cancel press sends cancel and the word learn-ai cancels on, without confirm", async () => {
  const mockFetch = jest.spyOn(window, "fetch")
  renderLauncher()

  await reachTheReview()
  await user.click(screen.getByRole("button", { name: "Cancel" }))

  expect(mockFetch).toHaveBeenLastCalledWith(
    TEST_API,
    expect.objectContaining({
      body: JSON.stringify({
        page_url: PAGE_URL,
        time_zone: TIME_ZONE,
        message: "Cancel",
        clear_history: false,
        send_label: "Send request",
        cancel_label: "Cancel",
        cancel: true,
      }),
    }),
  )
})

test("offers neither Send request nor Cancel when the reply carries no flag", async () => {
  renderLauncher()

  await openCard()
  await sendMessage("my video will not play")
  await screen.findAllByText(REPLY)
  // The offer comes back once the reply has finished.
  await screen.findByRole("button", { name: "Contact the support team" })

  expect(
    screen.queryByRole("button", { name: "Send request" }),
  ).not.toBeInTheDocument()
  expect(
    screen.queryByRole("button", { name: "Cancel" }),
  ).not.toBeInTheDocument()
})

// What learn-ai ends a reply with once the thread has a ticket.
const FILED = `Sent. Your reference number is 912.

<!-- {"checkpoint_pk": 2, "thread_id": "t", "awaiting_send": false, "filed": true} -->`
// A reply on the new thread, which learn-ai marks as not filed.
const NEW_THREAD_REPLY = `${REPLY}

<!-- {"checkpoint_pk": 3, "thread_id": "u", "awaiting_send": false, "filed": false} -->`

test("the message after a filed ticket starts a new thread", async () => {
  // learn-ai files one ticket per thread, so a new request on the old one
  // would only read back the old reference.
  const mockFetch = jest.spyOn(window, "fetch")
  renderLauncher()

  await reachTheReview()
  server.use(http.post(TEST_API, () => HttpResponse.text(FILED)))
  await sendMessage("send")
  await screen.findAllByText(/Your reference number is 912/)
  server.use(http.post(TEST_API, () => HttpResponse.text(NEW_THREAD_REPLY)))
  await sendMessage("my certificate has not arrived")
  await screen.findAllByText(REPLY)
  await sendMessage("it was due last week")

  const bodies = mockFetch.mock.calls.map(([, init]) =>
    JSON.parse(String(init?.body)),
  )
  expect(bodies.map((body) => body.clear_history)).toEqual([
    true,
    false,
    true,
    false,
  ])
})

const FILED_WITH_EMAIL = FILED.replace(
  '"filed": true}',
  '"filed": true, "user_email": "typed@example.com"}',
)

test("the new thread after a filed ticket carries the reply-to address", async () => {
  // A learner with no session typed the address on the filed thread; the new
  // thread has no state of its own to read it from.
  const mockFetch = jest.spyOn(window, "fetch")
  renderLauncher()

  await reachTheReview()
  server.use(http.post(TEST_API, () => HttpResponse.text(FILED_WITH_EMAIL)))
  await sendMessage("send")
  await screen.findAllByText(/Your reference number is 912/)
  server.use(http.post(TEST_API, () => HttpResponse.text(NEW_THREAD_REPLY)))
  await sendMessage("my certificate has not arrived")
  await screen.findAllByText(REPLY)
  await sendMessage("it was due last week")

  const bodies = mockFetch.mock.calls.map(([, init]) =>
    JSON.parse(String(init?.body)),
  )
  expect(bodies.map((body) => body.user_email)).toEqual([
    undefined,
    undefined,
    "typed@example.com",
    "typed@example.com",
  ])
})

test("closing the card forgets the reply-to address", async () => {
  const mockFetch = jest.spyOn(window, "fetch")
  renderLauncher()

  await reachTheReview()
  server.use(http.post(TEST_API, () => HttpResponse.text(FILED_WITH_EMAIL)))
  await sendMessage("send")
  await screen.findAllByText(/Your reference number is 912/)
  server.use(http.post(TEST_API, () => HttpResponse.text(NEW_THREAD_REPLY)))
  await sendMessage("my certificate has not arrived")
  await screen.findAllByText(REPLY)
  await closeCard()
  await user.click(screen.getByRole("button", { name: "Close anyway" }))
  await openCard()
  await sendMessage("another problem")

  const calls = mockFetch.mock.calls
  const last = JSON.parse(String(calls[calls.length - 1][1]?.body))
  expect(last.clear_history).toBe(true)
  expect(last).not.toHaveProperty("user_email")
})

test("a transcript restored by chatId does not bring back the last visit's reply-to", async () => {
  const mockFetch = jest.spyOn(window, "fetch")
  renderLauncher({
    settings: { chat: { ...SETTINGS.chat, chatId: "restored" } },
  })

  await reachTheReview()
  server.use(http.post(TEST_API, () => HttpResponse.text(FILED_WITH_EMAIL)))
  await sendMessage("send")
  await screen.findAllByText(/Your reference number is 912/)
  await closeCard()
  await openCard()
  expect(screen.getAllByText(/Your reference number is 912/)).not.toHaveLength(
    0,
  )
  server.use(http.post(TEST_API, () => HttpResponse.text(NEW_THREAD_REPLY)))
  await sendMessage("another problem")
  await screen.findAllByText(REPLY)
  await sendMessage("it started yesterday")

  const bodies = mockFetch.mock.calls.map(([, init]) =>
    JSON.parse(String(init?.body)),
  )
  expect(bodies.slice(-2).map((body) => body.user_email)).toEqual([
    undefined,
    undefined,
  ])
})

test("closing after the ticket is filed does not ask", async () => {
  renderLauncher()

  await reachTheReview()
  server.use(http.post(TEST_API, () => HttpResponse.text(FILED)))
  await sendMessage("send")
  await screen.findAllByText(/Your reference number is 912/)
  await closeCard()

  expect(screen.queryByRole("dialog")).toBeNull()
})

test("a throttled send after a filed ticket still leaves the next one on a new thread", async () => {
  // learn-ai throttles before it makes a thread, and its throttle text has no
  // metadata, so it must not hide the filed reply before it.
  const mockFetch = jest.spyOn(window, "fetch")
  renderLauncher()

  await reachTheReview()
  server.use(http.post(TEST_API, () => HttpResponse.text(FILED)))
  await sendMessage("send")
  await screen.findAllByText(/Your reference number is 912/)
  server.use(
    http.post(TEST_API, () =>
      HttpResponse.text(
        "You have reached the maximum number of chat requests.",
      ),
    ),
  )
  await sendMessage("my certificate has not arrived")
  await screen.findAllByText(/maximum number of chat requests/)
  await sendMessage("my certificate has not arrived")

  const bodies = mockFetch.mock.calls.map(([, init]) =>
    JSON.parse(String(init?.body)),
  )
  expect(bodies.map((body) => body.clear_history)).toEqual([
    true,
    false,
    true,
    true,
  ])
})

describe("text edited in learn-ai's admin", () => {
  const SUPPORT_API = "http://localhost:4567/ai/http/support_agent/"
  const COPY_API = "http://localhost:4567/ai/api/v0/support_widget_text/"
  const SUPPORT_SETTINGS = {
    chat: { apiUrl: SUPPORT_API, requestBody: { page_url: PAGE_URL } },
  }

  afterEach(() => jest.restoreAllMocks())

  const serveCopy = (copy: Record<string, unknown>, reply = REPLY) => {
    let served = false
    server.use(
      http.get(COPY_API, () => {
        served = true
        return HttpResponse.json(copy)
      }),
      http.post(SUPPORT_API, () => HttpResponse.text(reply)),
    )
    return () => served
  }

  const renderWithCopy = (props = {}) =>
    render(<ContactUsLauncher settings={SUPPORT_SETTINGS} {...props} />, {
      wrapper: ThemeProvider,
    })

  // The launcher name changes once the copy lands, so wait for it before opening.
  const openWith = async (launcherName: string) => {
    await user.click(await screen.findByRole("button", { name: launcherName }))
    return screen.findByRole("dialog", { name: "AskTIM" })
  }

  test("names the launcher with the admin's label", async () => {
    serveCopy({ launcher_label: "Need help?" })
    renderWithCopy()

    expect(
      await screen.findByRole("button", { name: "Need help?" }),
    ).toBeInTheDocument()
  })

  test("opens on the admin's greeting, placeholder and badge", async () => {
    serveCopy({
      launcher_label: "Need help?",
      greeting: "Ask me about your account.",
      placeholder: "Tell us what happened",
      badge: "SUPPORT",
    })
    renderWithCopy()

    const card = await openWith("Need help?")

    expect(transcript(card)).toHaveTextContent("Ask me about your account.")
    expect(
      within(card).getByRole("textbox", { name: "Tell us what happened" }),
    ).toBeInTheDocument()
    expect(within(card).getByText("SUPPORT")).toBeInTheDocument()
  })

  test("keeps the built-in greeting when the admin's has an image", async () => {
    // learn-ai's admin refuses these, but a row written another way skips that.
    serveCopy({
      launcher_label: "Need help?",
      greeting: "Hi ![](https://example.com/pixel.png)",
    })
    renderWithCopy()

    const card = await openWith("Need help?")

    expect(within(card).queryByRole("img")).not.toBeInTheDocument()
    expect(transcript(card)).toHaveTextContent(/Tell us what's on your mind/)
  })

  test("a value the host passes wins over the admin's", async () => {
    const served = serveCopy({
      launcher_label: "Need help?",
      greeting: "From the admin.",
      placeholder: "Admin placeholder",
      badge: "ADMIN BADGE",
      escalate_label: "Admin escalate",
    })
    renderWithCopy({
      label: "Host label",
      escalateLabel: "Host escalate",
      settings: {
        badge: "HOST BADGE",
        chat: {
          ...SUPPORT_SETTINGS.chat,
          initialMessages: [{ role: "assistant", content: "From the host." }],
          placeholder: "Host placeholder",
        },
      },
    })
    await waitFor(() => expect(served()).toBe(true))

    const launcher = await screen.findByRole("button", { name: "Host label" })
    await user.click(launcher)
    const card = await screen.findByRole("dialog", { name: "AskTIM" })

    expect(transcript(card)).toHaveTextContent("From the host.")
    expect(
      within(card).getByRole("textbox", { name: "Host placeholder" }),
    ).toBeInTheDocument()
    expect(within(card).getByText("HOST BADGE")).toBeInTheDocument()
    expect(
      within(card).getByRole("button", { name: "Host escalate" }),
    ).toBeInTheDocument()
  })

  test.each([
    ["a server error", () => new HttpResponse(null, { status: 500 })],
    ["a page that isn't JSON", () => HttpResponse.text("<html>gateway</html>")],
    ["a value that isn't text", () => HttpResponse.json({ launcher_label: 5 })],
    [
      "a value of only spaces",
      () => HttpResponse.json({ launcher_label: "  " }),
    ],
  ])("keeps the built-in text after %s", async (_case, respond) => {
    let served = false
    server.use(
      http.get(COPY_API, () => {
        served = true
        return respond()
      }),
    )
    renderWithCopy()
    await waitFor(() => expect(served).toBe(true))

    const card = await openWith("AskTIM Support")

    expect(transcript(card)).toHaveTextContent(/Tell us what's on your mind/)
  })

  test("asks for no copy when the endpoint isn't learn-ai's support agent", async () => {
    const mockFetch = jest.spyOn(window, "fetch")
    renderLauncher()

    await openCard()

    expect(mockFetch).not.toHaveBeenCalled()
  })

  const holdCopy = (copy: Record<string, unknown>) => {
    let release = () => {}
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    server.use(
      http.get(COPY_API, async () => {
        await held
        return HttpResponse.json(copy)
      }),
      http.post(SUPPORT_API, () => HttpResponse.text(REPLY)),
    )
    return () => act(async () => release())
  }

  test("copy that lands while the card is open applies at once", async () => {
    const release = holdCopy({
      greeting: "From the admin.",
      placeholder: "Tell us what happened",
      badge: "SUPPORT",
    })
    renderWithCopy()

    const card = await openWith("AskTIM Support")
    await release()

    await waitFor(() =>
      expect(transcript(card)).toHaveTextContent("From the admin."),
    )
    expect(
      within(card).getByRole("textbox", { name: "Tell us what happened" }),
    ).toBeInTheDocument()
    expect(within(card).getByText("SUPPORT")).toBeInTheDocument()
  })

  test("the greeting stays once the learner has sent", async () => {
    const release = holdCopy({ greeting: "From the admin." })
    renderWithCopy()

    const card = await openWith("AskTIM Support")
    await sendMessage("my video will not play")
    await waitFor(() => expect(card).toHaveTextContent(REPLY))
    await release()

    expect(transcript(card)).toHaveTextContent(/Tell us what's on your mind/)
    expect(transcript(card)).not.toHaveTextContent("From the admin.")
  })

  const reachTheReviewWith = async (
    launcherName: string,
    sendName = "Send",
  ) => {
    await openWith(launcherName)
    await user.click(
      screen.getByRole("textbox", { name: "Describe what you need" }),
    )
    await user.paste("my video will not play")
    await user.click(screen.getByRole("button", { name: sendName }))
  }

  test("a renamed Send chip sends its label and the words learn-ai files on", async () => {
    serveCopy(
      { launcher_label: "Need help?", send_label: "Go ahead" },
      AWAITING_SEND,
    )
    const mockFetch = jest.spyOn(window, "fetch")
    renderWithCopy()

    await reachTheReviewWith("Need help?")
    await user.click(await screen.findByRole("button", { name: "Go ahead" }))

    expect(mockFetch).toHaveBeenLastCalledWith(
      SUPPORT_API,
      expect.objectContaining({
        body: JSON.stringify({
          page_url: PAGE_URL,
          time_zone: TIME_ZONE,
          message: "Send request",
          clear_history: false,
          send_label: "Go ahead",
          cancel_label: "Cancel",
          confirm: true,
        }),
      }),
    )
  })

  test("a renamed Cancel chip sends its label, cancel and the word learn-ai cancels on", async () => {
    serveCopy(
      { launcher_label: "Need help?", cancel_label: "Never mind" },
      AWAITING_SEND,
    )
    const mockFetch = jest.spyOn(window, "fetch")
    renderWithCopy()

    await reachTheReviewWith("Need help?")
    await user.click(await screen.findByRole("button", { name: "Never mind" }))

    expect(mockFetch).toHaveBeenLastCalledWith(
      SUPPORT_API,
      expect.objectContaining({
        body: JSON.stringify({
          page_url: PAGE_URL,
          time_zone: TIME_ZONE,
          message: "Cancel",
          clear_history: false,
          send_label: "Send request",
          cancel_label: "Never mind",
          cancel: true,
        }),
      }),
    )

    // A press that outlived its turn would cancel everything typed after it.
    server.use(http.post(SUPPORT_API, () => HttpResponse.text(REPLY)))
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Send" })).toBeEnabled(),
    )
    await user.click(
      screen.getByRole("textbox", { name: "Describe what you need" }),
    )
    await user.paste("it also happens on week 4")
    await user.click(screen.getByRole("button", { name: "Send" }))

    expect(mockFetch).toHaveBeenLastCalledWith(
      SUPPORT_API,
      expect.objectContaining({
        body: JSON.stringify({
          page_url: PAGE_URL,
          time_zone: TIME_ZONE,
          message: "it also happens on week 4",
          clear_history: false,
          send_label: "Send request",
          cancel_label: "Never mind",
        }),
      }),
    )
  })

  test("review chips keep the labels the bot was sent", async () => {
    // The bot's footer names the labels sent with the turn that drew it.
    const release = holdCopy({ send_label: "Go ahead" })
    server.use(http.post(SUPPORT_API, () => HttpResponse.text(AWAITING_SEND)))
    const mockFetch = jest.spyOn(window, "fetch")
    renderWithCopy()

    await reachTheReviewWith("AskTIM Support")
    await screen.findByRole("button", { name: "Send request" })
    await release()

    expect(
      screen.getByRole("button", { name: "Send request" }),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole("button", { name: "Go ahead" }),
    ).not.toBeInTheDocument()

    await user.click(screen.getByRole("button", { name: "Send request" }))
    expect(mockFetch).toHaveBeenLastCalledWith(
      SUPPORT_API,
      expect.objectContaining({
        body: JSON.stringify({
          page_url: PAGE_URL,
          time_zone: TIME_ZONE,
          message: "Send request",
          clear_history: false,
          send_label: "Go ahead",
          cancel_label: "Cancel",
          confirm: true,
        }),
      }),
    )
  })

  test("review chips keep their labels when the next send fails", async () => {
    // The review's footer still names the labels its own turn carried.
    const release = holdCopy({ send_label: "Go ahead" })
    server.use(http.post(SUPPORT_API, () => HttpResponse.text(AWAITING_SEND)))
    renderWithCopy()

    await reachTheReviewWith("AskTIM Support")
    await screen.findByRole("button", { name: "Send request" })
    await release()
    server.use(
      http.post(SUPPORT_API, () => new HttpResponse(null, { status: 500 })),
    )
    await sendMessage("it also happens on week 4")

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Send" })).toBeEnabled(),
    )
    expect(
      screen.getByRole("button", { name: "Send request" }),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole("button", { name: "Go ahead" }),
    ).not.toBeInTheDocument()
  })

  test("a chip label that is a web address is ignored", async () => {
    serveCopy(
      { launcher_label: "Need help?", send_label: "https://e.co" },
      AWAITING_SEND,
    )
    renderWithCopy()

    await reachTheReviewWith("Need help?")

    expect(
      await screen.findByRole("button", { name: "Send request" }),
    ).toBeInTheDocument()
  })

  test("a renamed escalation chip still sends the words learn-ai has always had", async () => {
    serveCopy({
      launcher_label: "Need help?",
      escalate_label: "Talk to a person",
    })
    const mockFetch = jest.spyOn(window, "fetch")
    renderWithCopy()

    await openWith("Need help?")
    await user.click(
      screen.getByRole("textbox", { name: "Describe what you need" }),
    )
    await user.paste("my video will not play")
    await user.click(screen.getByRole("button", { name: "Send" }))
    await user.click(
      await screen.findByRole("button", { name: "Talk to a person" }),
    )

    expect(mockFetch).toHaveBeenLastCalledWith(
      SUPPORT_API,
      expect.objectContaining({
        body: JSON.stringify({
          page_url: PAGE_URL,
          time_zone: TIME_ZONE,
          message: "Contact the support team",
          clear_history: false,
          send_label: "Send request",
          cancel_label: "Cancel",
          escalate: true,
        }),
      }),
    )
  })

  test('a chip label of "Send" is ignored, since the composer\'s button has that name', async () => {
    serveCopy(
      { launcher_label: "Need help?", send_label: "send" },
      AWAITING_SEND,
    )
    renderWithCopy()

    await reachTheReviewWith("Need help?")

    expect(
      await screen.findByRole("button", { name: "Send request" }),
    ).toBeInTheDocument()
    expect(screen.getAllByRole("button", { name: /^send$/i })).toHaveLength(1)
  })

  test("Send and Cancel labels that match fall back to the defaults", async () => {
    serveCopy(
      {
        launcher_label: "Need help?",
        send_label: "Stop",
        cancel_label: "stop",
      },
      AWAITING_SEND,
    )
    renderWithCopy()

    await reachTheReviewWith("Need help?")

    expect(
      await screen.findByRole("button", { name: "Send request" }),
    ).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument()
  })

  test("Send and Cancel labels that differ only in spacing fall back to the defaults", async () => {
    serveCopy(
      {
        launcher_label: "Need help?",
        send_label: "Stop  now",
        cancel_label: "stop now",
      },
      AWAITING_SEND,
    )
    renderWithCopy()

    await reachTheReviewWith("Need help?")

    expect(
      await screen.findByRole("button", { name: "Send request" }),
    ).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument()
  })

  test("a chip label matching the translated composer button is ignored", async () => {
    serveCopy(
      { launcher_label: "Need help?", send_label: "Envoyer" },
      AWAITING_SEND,
    )
    render(<ContactUsLauncher settings={SUPPORT_SETTINGS} />, {
      wrapper: ({ children }) => (
        <ThemeProvider>
          <TranslationProvider translations={{ "aiChat.send": "Envoyer" }}>
            {children}
          </TranslationProvider>
        </ThemeProvider>
      ),
    })

    await reachTheReviewWith("Need help?", "Envoyer")

    expect(
      await screen.findByRole("button", { name: "Send request" }),
    ).toBeInTheDocument()
    expect(screen.getAllByRole("button", { name: "Envoyer" })).toHaveLength(1)
  })

  test("a new apiUrl drops the previous endpoint's text", async () => {
    serveCopy({ launcher_label: "Need help?" })
    const { rerender } = renderWithCopy()
    await screen.findByRole("button", { name: "Need help?" })

    // Not a support agent URL, so no text is fetched for it.
    rerender(
      <ContactUsLauncher
        settings={{
          chat: { apiUrl: "http://localhost:4567/ai/http/other_agent/" },
        }}
      />,
    )

    expect(
      await screen.findByRole("button", { name: "AskTIM Support" }),
    ).toBeInTheDocument()
  })

  test.each([
    "![](https://example.com/p.png)",
    "[Help](https://example.com)",
    "# Talk to us",
    "1. Talk to us",
    "**Talk to us**",
  ])(
    "an escalation label with Markdown in it is ignored: %s",
    async (label) => {
      // A pressed chip's label becomes the learner's own message, which renders
      // as Markdown.
      serveCopy({ launcher_label: "Need help?", escalate_label: label })
      renderWithCopy()

      await openWith("Need help?")
      await sendMessage("my video will not play")

      expect(
        await screen.findByRole("button", { name: "Contact the support team" }),
      ).toBeInTheDocument()
    },
  )

  test("chip labels that land while the card is open apply at once", async () => {
    const release = holdCopy({ escalate_label: "Talk to a person" })
    renderWithCopy()

    await openWith("AskTIM Support")
    await release()
    await sendMessage("my video will not play")

    expect(
      await screen.findByRole("button", { name: "Talk to a person" }),
    ).toBeInTheDocument()
  })

  test("asks for the copy without the learner's cookies", async () => {
    const served = serveCopy({ launcher_label: "Need help?" })
    const mockFetch = jest.spyOn(window, "fetch")
    renderWithCopy()
    await waitFor(() => expect(served()).toBe(true))

    expect(mockFetch).toHaveBeenCalledWith(
      COPY_API,
      expect.objectContaining({ credentials: "omit" }),
    )
  })

  test("a host that leaves out chat still gets a launcher", () => {
    // init() callers are plain JavaScript, so the type can't promise chat is set.
    render(
      <ContactUsLauncher
        settings={
          {} as React.ComponentProps<typeof ContactUsLauncher>["settings"]
        }
      />,
      { wrapper: ThemeProvider },
    )

    expect(
      screen.getByRole("button", { name: "AskTIM Support" }),
    ).toBeInTheDocument()
  })

  test("names the escalation chip with the admin's label", async () => {
    serveCopy({
      launcher_label: "Need help?",
      escalate_label: "Talk to a person",
    })
    renderWithCopy()

    await openWith("Need help?")

    expect(
      await screen.findByRole("button", { name: "Talk to a person" }),
    ).toBeInTheDocument()
  })

  test("the admin can hide the escalation chip", async () => {
    serveCopy({ launcher_label: "Need help?", hide_escalate_button: true })
    renderWithCopy()

    await openWith("Need help?")
    expect(
      screen.queryByRole("button", { name: "Contact the support team" }),
    ).not.toBeInTheDocument()
    await sendMessage("my video will not play")
    await screen.findAllByText(/good email/)

    expect(
      screen.queryByRole("button", { name: "Contact the support team" }),
    ).not.toBeInTheDocument()
  })

  test("a host's escalateLabel doesn't bring back a chip the admin hid", async () => {
    serveCopy({ launcher_label: "Need help?", hide_escalate_button: true })
    renderWithCopy({ escalateLabel: "Host escalate" })

    await openWith("Need help?")

    expect(
      screen.queryByRole("button", { name: "Host escalate" }),
    ).not.toBeInTheDocument()
  })

  test("a hide flag that lands while the chip has focus moves focus to the composer", async () => {
    // Otherwise focus falls to <body> and a keyboard learner loses their place
    // in the card (WCAG 2.4.3).
    const release = holdCopy({ hide_escalate_button: true })
    renderWithCopy()

    await openWith("AskTIM Support")
    screen.getByRole("button", { name: "Contact the support team" }).focus()
    await release()

    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "Contact the support team" }),
      ).not.toBeInTheDocument(),
    )
    expect(
      screen.getByRole("textbox", { name: "Describe what you need" }),
    ).toHaveFocus()
  })

  test.each(["true", 1, false])(
    "keeps the escalation chip unless the hide flag is exactly true (%p)",
    async (hide) => {
      serveCopy({ launcher_label: "Need help?", hide_escalate_button: hide })
      renderWithCopy()

      await openWith("Need help?")

      expect(
        await screen.findByRole("button", { name: "Contact the support team" }),
      ).toBeInTheDocument()
    },
  )
})

describe("after a page load", () => {
  // Moving between MFEs loads a new page: the launcher unmounts with the old
  // page and the footer mounts a fresh one on the next.
  const STORAGE_KEY = `contact-us-launcher:${TEST_API}`
  const THIRTY_ONE_MINUTES = 31 * 60 * 1000

  const asLearner = (username: string) => ({
    settings: {
      chat: {
        ...SETTINGS.chat,
        requestBody: { ...SETTINGS.chat.requestBody, user_username: username },
      },
    },
  })

  // Only a signed-in learner's card is saved, so these render as one.
  const renderLauncher = (props: Record<string, unknown> = {}) =>
    render(<ContactUsLauncher {...asLearner("learner1")} {...props} />, {
      wrapper: ThemeProvider,
    })

  const loadNextPage = (
    view: ReturnType<typeof render>,
    props: Record<string, unknown> = {},
  ) => {
    act(() => {
      window.dispatchEvent(new Event("pagehide"))
    })
    view.unmount()
    return renderLauncher(props)
  }

  test("a signed-out learner's card is not saved", async () => {
    // Every signed-out learner looks the same, so the next one in this tab
    // would get this one's conversation and email.
    const signedOut = { settings: SETTINGS }
    const view = renderLauncher(signedOut)

    await openCard()
    await sendMessage("my video will not play")
    await screen.findAllByText(REPLY)
    loadNextPage(view, signedOut)

    expect(screen.queryByRole("dialog")).toBeNull()
    expect(sessionStorage.getItem(STORAGE_KEY)).toBeNull()
  })

  const lastBody = (mockFetch: jest.SpyInstance) => {
    const calls = mockFetch.mock.calls
    return JSON.parse(String(calls[calls.length - 1][1]?.body))
  }

  afterEach(() => {
    jest.restoreAllMocks()
  })

  test("an open card is open again", async () => {
    const view = renderLauncher()

    await openCard()
    loadNextPage(view)

    expect(screen.getByRole("dialog", { name: "AskTIM" })).toBeInTheDocument()
  })

  test("a card the learner closed stays closed", async () => {
    const view = renderLauncher()

    await openCard()
    await closeCard()
    loadNextPage(view)

    expect(screen.queryByRole("dialog")).toBeNull()
  })

  test("a card the host took down comes back on the next page", async () => {
    // The footer unmounts the launcher on a course whose flag is off. That is
    // not the learner closing it.
    const view = renderLauncher()

    await openCard()
    view.unmount()
    renderLauncher()

    expect(screen.getByRole("dialog")).toBeInTheDocument()
  })

  test("the full-screen mobile card is open again", async () => {
    setViewportWidth(MOBILE_WIDTH)
    const view = renderLauncher()

    await openCard()
    loadNextPage(view)

    expect(screen.getByRole("dialog")).toHaveAttribute("aria-modal", "true")
  })

  test("the conversation comes back", async () => {
    const view = renderLauncher()

    await openCard()
    await sendMessage("my video will not play")
    await screen.findAllByText(REPLY)
    loadNextPage(view)

    const card = screen.getByRole("dialog")
    expect(
      within(card).getAllByText("my video will not play"),
    ).not.toHaveLength(0)
    expect(within(card).getAllByText(REPLY)).not.toHaveLength(0)
  })

  test("the first send continues the same thread", async () => {
    const mockFetch = jest.spyOn(window, "fetch")
    const view = renderLauncher()

    await openCard()
    await sendMessage("my video will not play")
    await screen.findAllByText(REPLY)
    loadNextPage(view)
    await sendMessage("it buffers forever")

    expect(lastBody(mockFetch)).toMatchObject({
      message: "it buffers forever",
      clear_history: false,
    })
  })

  test("a card with nothing sent still starts a new thread", async () => {
    // The thread cookie may name last visit's ticketed thread.
    const mockFetch = jest.spyOn(window, "fetch")
    const view = renderLauncher()

    await openCard()
    loadNextPage(view)
    await sendMessage("my certificate has not arrived")

    expect(lastBody(mockFetch)).toMatchObject({ clear_history: true })
  })

  test("after a filed ticket, the next request gets a new thread and the reply-to", async () => {
    const mockFetch = jest.spyOn(window, "fetch")
    const view = renderLauncher()

    await reachTheReview()
    server.use(http.post(TEST_API, () => HttpResponse.text(FILED_WITH_EMAIL)))
    await sendMessage("send")
    await screen.findAllByText(/Your reference number is 912/)
    loadNextPage(view)
    await sendMessage("my certificate has not arrived")

    expect(lastBody(mockFetch)).toMatchObject({
      clear_history: true,
      user_email: "typed@example.com",
    })
  })

  test("a card left at the review still offers Send request, and it confirms", async () => {
    const mockFetch = jest.spyOn(window, "fetch")
    const view = renderLauncher()

    await reachTheReview()
    loadNextPage(view)
    await user.click(
      await screen.findByRole("button", { name: "Send request" }),
    )

    expect(lastBody(mockFetch)).toMatchObject({
      message: "Send request",
      clear_history: false,
      confirm: true,
    })
  })

  test("the unsent draft comes back in the text field", async () => {
    const view = renderLauncher()

    await openCard()
    await user.click(
      screen.getByRole("textbox", { name: "Describe what you need" }),
    )
    await user.paste("my video stops at 3:41")
    loadNextPage(view)

    expect(
      screen.getByRole("textbox", { name: "Describe what you need" }),
    ).toHaveValue("my video stops at 3:41")
  })

  test("the draft comes back after the host takes the launcher down", async () => {
    // The footer unmounts it when a course's flag goes off: no pagehide.
    const view = renderLauncher()

    await openCard()
    await user.click(
      screen.getByRole("textbox", { name: "Describe what you need" }),
    )
    await user.paste("my video stops at 3:41")
    view.unmount()
    renderLauncher()

    expect(
      screen.getByRole("textbox", { name: "Describe what you need" }),
    ).toHaveValue("my video stops at 3:41")
  })

  const reopenWithFocusOn = async (field: HTMLElement) => {
    const view = renderLauncher()
    await openCard()
    act(() => {
      window.dispatchEvent(new Event("pagehide"))
    })
    view.unmount()
    // The footer mounts the launcher late, after the learner may be typing.
    field.focus()
    renderLauncher()
  }

  test("a restored desktop card leaves focus where the learner had it", async () => {
    const field = document.createElement("input")
    hostElements.push(document.body.appendChild(field))

    await reopenWithFocusOn(field)

    expect(screen.getByRole("dialog")).toBeInTheDocument()
    expect(field).toHaveFocus()
  })

  test("a restored full-screen card takes focus, since the page behind is inert", async () => {
    setViewportWidth(MOBILE_WIDTH)
    const field = document.createElement("input")
    hostElements.push(document.body.appendChild(field))

    await reopenWithFocusOn(field)

    expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(
      true,
    )
  })

  test("a reply that came back as an error still shows the error after a page load", async () => {
    server.use(
      http.post(TEST_API, () =>
        HttpResponse.text(
          '<!-- {"error":{"message":"An error occurred"},"checkpoint_pk":1,"thread_id":"t"} -->',
        ),
      ),
    )
    const view = renderLauncher()

    await openCard()
    await sendMessage("my video will not play")
    await screen.findByRole("alert")
    loadNextPage(view)

    expect(
      within(screen.getByRole("dialog")).getByRole("alert"),
    ).toHaveTextContent("Sorry, an error occurred. Please try again.")
  })

  test("a card restored after its reply never came shows no loading dots", async () => {
    server.use(http.post(TEST_API, () => HttpResponse.error()))
    const view = renderLauncher()

    await openCard()
    await sendMessage("my video will not play")
    loadNextPage(view)

    const card = screen.getByRole("dialog")
    expect(card.querySelector("ellipse")).toBeNull()
  })

  test("a review restored before the reply to an edit came offers no Send request", async () => {
    // learn-ai may have applied the edit, so the review on screen is stale.
    const view = renderLauncher()

    await reachTheReview()
    server.use(http.post(TEST_API, () => HttpResponse.error()))
    await sendMessage("it also happens on week 4")
    loadNextPage(view)

    expect(screen.queryByRole("button", { name: "Send request" })).toBeNull()
  })

  test("the review offers Send request again once a reply comes", async () => {
    const view = renderLauncher()

    await reachTheReview()
    server.use(http.post(TEST_API, () => HttpResponse.error()))
    await sendMessage("it also happens on week 4")
    loadNextPage(view)
    server.use(http.post(TEST_API, () => HttpResponse.text(AWAITING_SEND)))
    await sendMessage("it also happens on week 4")

    expect(
      await screen.findByRole("button", { name: "Send request" }),
    ).toBeInTheDocument()
  })

  test("a reply that lands after the host took the launcher down leaves a card closed since alone", async () => {
    let release = () => {}
    server.use(
      http.post(TEST_API, async () => {
        await new Promise<void>((resolve) => {
          release = resolve
        })
        return HttpResponse.text(REPLY)
      }),
    )
    const view = renderLauncher()

    await openCard()
    await sendMessage("my video will not play")
    view.unmount()
    renderLauncher()
    await closeCard()
    await user.click(screen.getByRole("button", { name: "Close anyway" }))
    await act(async () => {
      release()
      await new Promise((resolve) => setTimeout(resolve, 50))
    })

    expect(sessionStorage.getItem(STORAGE_KEY)).toBeNull()
  })

  test("a filed reply that lands after the host took the launcher down is kept", async () => {
    // No newer launcher has saved since, so the next request must know the
    // thread was filed and start a new one.
    const mockFetch = jest.spyOn(window, "fetch")
    const view = renderLauncher()

    await reachTheReview()
    let release = () => {}
    server.use(
      http.post(TEST_API, async () => {
        await new Promise<void>((resolve) => {
          release = resolve
        })
        return HttpResponse.text(FILED)
      }),
    )
    await user.click(screen.getByRole("button", { name: "Send request" }))
    view.unmount()
    await act(async () => {
      release()
      await new Promise((resolve) => setTimeout(resolve, 50))
    })
    server.use(http.post(TEST_API, () => HttpResponse.text(NEW_THREAD_REPLY)))
    renderLauncher()
    await sendMessage("my certificate has not arrived")

    expect(lastBody(mockFetch)).toMatchObject({ clear_history: true })
  })

  test("a page back from the browser's cache does not write over a newer card", async () => {
    // Page A stays in memory while page B files the ticket. Back shows A
    // again, and leaving A must not put back the unfiled card.
    const view = renderLauncher()

    await openCard()
    await sendMessage("my video will not play")
    await screen.findAllByText(REPLY)
    const fromPageB = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "{}")
    sessionStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        ...fromPageB,
        savedAt: fromPageB.savedAt + 1000,
        messages: [
          ...fromPageB.messages,
          { role: "assistant", content: FILED },
        ],
        filed: true,
      }),
    )
    loadNextPage(view)

    expect(
      within(screen.getByRole("dialog")).getAllByText(
        /Your reference number is 912/,
      ),
    ).not.toHaveLength(0)
  })

  test("a card saved for another learner does not come back, and is forgotten", async () => {
    // A shared computer: the transcript can hold the first learner's records.
    let view = renderLauncher(asLearner("alice"))

    await openCard()
    view = loadNextPage(view, asLearner("bob"))
    expect(screen.queryByRole("dialog")).toBeNull()
    loadNextPage(view, asLearner("alice"))

    expect(screen.queryByRole("dialog")).toBeNull()
  })

  test("a card open when another learner signs in closes, and is forgotten", async () => {
    // learn-frontend rechecks the user on window focus, so this can happen with
    // no page load.
    const view = renderLauncher()

    await openCard()
    await sendMessage("where is my certificate")
    await screen.findAllByText(REPLY)
    view.rerender(<ContactUsLauncher {...asLearner("learner2")} />)

    expect(screen.queryByRole("dialog")).toBeNull()
    expect(sessionStorage.getItem(STORAGE_KEY)).toBeNull()
    loadNextPage(view, asLearner("learner2"))
    expect(screen.queryByRole("dialog")).toBeNull()
  })

  test("a card open through a sign-out closes when another learner signs in", async () => {
    const view = renderLauncher()

    await openCard()
    view.rerender(<ContactUsLauncher settings={SETTINGS} />)
    view.rerender(<ContactUsLauncher {...asLearner("learner2")} />)

    expect(screen.queryByRole("dialog")).toBeNull()
    expect(sessionStorage.getItem(STORAGE_KEY)).toBeNull()
  })

  test("the next learner's first message starts a new thread", async () => {
    const mockFetch = jest.spyOn(window, "fetch")
    const view = renderLauncher()

    await openCard()
    await sendMessage("where is my certificate")
    await screen.findAllByText(REPLY)
    view.rerender(<ContactUsLauncher {...asLearner("learner2")} />)
    await openCard()
    await sendMessage("my video will not play")

    expect(lastBody(mockFetch)).toMatchObject({
      message: "my video will not play",
      clear_history: true,
      user_username: "learner2",
    })
  })

  test("a card opened before the learner was known stays open once they are", async () => {
    // learn-frontend shows the launcher as signed out when its user request
    // fails, and that request can succeed later.
    const view = renderLauncher({ settings: SETTINGS })

    await openCard()
    await sendMessage("my video will not play")
    await screen.findAllByText(REPLY)
    view.rerender(<ContactUsLauncher {...asLearner("learner1")} />)

    expect(screen.getByRole("dialog")).toBeInTheDocument()
  })

  test("a card last saved over 30 minutes ago does not come back", async () => {
    const view = renderLauncher()

    await openCard()
    const now = Date.now()
    jest.spyOn(Date, "now").mockReturnValue(now + THIRTY_ONE_MINUTES)
    view.unmount()
    renderLauncher()

    expect(screen.queryByRole("dialog")).toBeNull()
  })

  test("leaving a page counts as activity, so a long-open card still follows", async () => {
    // The limit runs from the last page the card was open on, not from the
    // moment it opened.
    const view = renderLauncher()

    await openCard()
    const now = Date.now()
    const clock = jest.spyOn(Date, "now")
    clock.mockReturnValue(now + 3 * 60 * 60 * 1000)
    loadNextPage(view)

    expect(screen.getByRole("dialog")).toBeInTheDocument()
  })

  test.each([
    ["unreadable JSON", "{not json"],
    [
      "an unknown version",
      JSON.stringify({
        v: 99,
        owner: "learner1",
        savedAt: Date.now(),
        messages: [],
      }),
    ],
  ])("a saved card with %s is ignored", (_, saved) => {
    sessionStorage.setItem(STORAGE_KEY, saved)

    renderLauncher()

    expect(screen.queryByRole("dialog")).toBeNull()
    expect(
      screen.getByRole("button", { name: "AskTIM Support" }),
    ).toBeInTheDocument()
  })

  test("the card still opens and sends when storage refuses writes", async () => {
    jest.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError")
    })
    renderLauncher()

    await openCard()
    await sendMessage("my video will not play")

    expect(await screen.findAllByText(REPLY)).not.toHaveLength(0)
  })

  test("the launcher still renders when storage cannot be read", () => {
    jest.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError")
    })

    renderLauncher()

    expect(
      screen.getByRole("button", { name: "AskTIM Support" }),
    ).toBeInTheDocument()
  })
})
