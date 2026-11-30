// This was giving false positives
/* eslint-disable testing-library/await-async-utils */
import { render, screen, waitFor } from "@testing-library/react"
import user from "@testing-library/user-event"
import { AiChat } from "./AiChat"
import { replaceMathjax } from "./Markdown"
import { ThemeProvider } from "../ThemeProvider/ThemeProvider"
import * as React from "react"
import { AiChatProps } from "./types"
import { faker } from "@faker-js/faker/locale/en"
import { http, HttpResponse } from "msw"
import { setupServer } from "msw/node"

const counter = jest.fn() // use jest.fn as counter because it resets on each test
const API_URL = "http://localhost:4567/test"
const server = setupServer(
  http.post(API_URL, async () => {
    const count = counter.mock.calls.length
    counter()
    return HttpResponse.text(`AI Response ${count}`)
  }),
  http.post(
    "http://localhost:4567/ai/api/v0/chat_sessions/:threadId/messages/:checkpointPk/rate/",
    async () => {
      return HttpResponse.json({ message: "Feedback received" })
    },
  ),
  http.post(
    "http://localhost:4567/feedback/:threadId/:checkpointPk",
    async () => {
      return HttpResponse.json({ message: "Feedback received" })
    },
  ),
)
beforeAll(() => server.listen())
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

jest.mock("react-markdown", () => {
  return {
    __esModule: true,
    default: ({ children }: { children: string }) => <div>{children}</div>,
  }
})

const msg = {
  ai: (text: string) => `Assistant said: ${text}`,
  you: (text: string) => `You said: ${text}`,
}

const getMessages = (): HTMLElement[] => {
  return Array.from(document.querySelectorAll(".MitAiChat--message"))
}
// Pinned between the transcript and the input, outside every message.
const expectPinnedAboveInput = (button: HTMLElement | null) => {
  const bottom = document.querySelector(".MitAiChat--bottomSection")
  expect(bottom).toContainElement(button)
  getMessages().forEach((m) => expect(m).not.toContainElement(button))
  const input = screen.getByRole("textbox")
  expect(
    button!.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy()
}
const getConversationStarters = (): HTMLElement[] => {
  return Array.from(
    document.querySelectorAll("button.MitAiChat--conversationStarter"),
  )
}
const whenCount = async <T,>(cb: () => T[], count: number) => {
  return await waitFor(() => {
    const result = cb()
    expect(result).toHaveLength(count)
    return result
  })
}

describe("AiChat", () => {
  beforeEach(() => {
    const MockObserverInstance = {
      observe: jest.fn(),
      unobserve: jest.fn(),
      disconnect: jest.fn(),
    }
    global.ResizeObserver = jest
      .fn()
      .mockImplementation(() => MockObserverInstance)

    document.cookie = ""
  })

  const setup = (props: Partial<AiChatProps> = {}) => {
    const initialMessages: AiChatProps["initialMessages"] = [
      { role: "assistant", content: faker.lorem.sentence() },
    ]
    const conversationStarters: AiChatProps["conversationStarters"] = [
      { content: faker.lorem.sentence() },
      { content: faker.lorem.sentence() },
    ]
    const onSubmit = jest.fn()
    const view = render(
      <AiChat
        data-testid="ai-chat"
        initialMessages={initialMessages}
        conversationStarters={conversationStarters}
        requestOpts={{ apiUrl: API_URL }}
        placeholder="Type a message..."
        entryScreenEnabled={false}
        onSubmit={onSubmit}
        {...props}
      />,
      { wrapper: ThemeProvider },
    )

    const rerender = (newProps: Partial<AiChatProps>) => {
      view.rerender(
        <AiChat
          data-testid="ai-chat"
          initialMessages={initialMessages}
          conversationStarters={conversationStarters}
          requestOpts={{ apiUrl: API_URL }}
          entryScreenEnabled={false}
          onSubmit={onSubmit}
          {...newProps}
        />,
      )
    }

    return { initialMessages, conversationStarters, rerender, onSubmit }
  }

  test("names the input after its placeholder when one is given", async () => {
    // Speech-input users say the label they can see, so a visible "Type a
    // message..." over an accessible name of "Ask a question" is unreachable
    // by voice (WCAG 2.5.3).
    setup({ placeholder: "Type a message..." })

    expect(
      screen.getByRole("textbox", { name: "Type a message..." }),
    ).toBeInTheDocument()
  })

  test("falls back to the default input name when no placeholder is given", async () => {
    setup({ placeholder: undefined })

    expect(
      screen.getByRole("textbox", { name: "Ask a question" }),
    ).toBeInTheDocument()
  })

  test("Clicking conversation starters and sending chats", async () => {
    const { initialMessages, conversationStarters, onSubmit } = setup()

    const scrollBy = jest.spyOn(HTMLElement.prototype, "scrollBy")

    const initialMessageEls = getMessages()
    expect(initialMessageEls.length).toBe(1)
    expect(initialMessageEls[0]).toHaveTextContent(initialMessages[0].content)

    const starterEls = getConversationStarters()
    expect(starterEls.length).toBe(2)
    expect(starterEls[0]).toHaveTextContent(conversationStarters[0].content)
    expect(starterEls[1]).toHaveTextContent(conversationStarters[1].content)

    const chosen = faker.helpers.arrayElement([0, 1])

    await user.click(starterEls[chosen])
    expect(scrollBy).toHaveBeenCalled()
    expect(onSubmit).toHaveBeenCalledWith(
      conversationStarters[chosen].content,
      { source: "conversation-starter" },
    )
    scrollBy.mockReset()

    const messageEls = await whenCount(getMessages, 3)

    expect(messageEls[0]).toHaveTextContent(initialMessages[0].content)
    expect(messageEls[1]).toHaveTextContent(
      conversationStarters[chosen].content,
    )
    expect(messageEls[2]).toHaveTextContent("AI Response 0")

    await user.click(screen.getByPlaceholderText("Type a message..."))
    await user.paste("User message")
    await user.click(screen.getByRole("button", { name: "Send" }))
    expect(scrollBy).toHaveBeenCalled()

    const afterSending = await whenCount(getMessages, 5)
    expect(afterSending[3]).toHaveTextContent("User message")
    expect(afterSending[4]).toHaveTextContent("AI Response 1")
    expect(onSubmit).toHaveBeenCalledWith("User message", { source: "input" })
  })

  test("Messages persist if chat has same chatId", async () => {
    const { rerender } = setup({ chatId: "test-123" })
    const starterEls = getConversationStarters()
    const chosen = faker.helpers.arrayElement([0, 1])

    await user.click(starterEls[chosen])
    await whenCount(getMessages, 3)

    // New chat ... starters should be shown
    rerender({ chatId: "test-345" })
    expect(getConversationStarters().length).toBeGreaterThan(0)
    await whenCount(getMessages, 1)

    // existing chat ... starters should not be shown, messages should be restored
    rerender({ chatId: "test-123" })
    expect(getConversationStarters().length).toBe(0)
    await whenCount(getMessages, 3)
  })

  test("transformBody is called before sending requests", async () => {
    const mockFetch = jest.spyOn(window, "fetch")
    const fakeBody = { message: faker.lorem.sentence() }
    const transformBody = jest.fn(() => fakeBody)
    const { initialMessages } = setup({
      requestOpts: { apiUrl: API_URL, transformBody },
    })

    await user.click(screen.getByPlaceholderText("Type a message..."))
    await user.paste("User message")
    await user.click(screen.getByRole("button", { name: "Send" }))

    expect(transformBody).toHaveBeenCalledWith(
      [
        expect.objectContaining(initialMessages[0]),
        expect.objectContaining({ content: "User message", role: "user" }),
      ],
      {},
    )
    expect(mockFetch).toHaveBeenCalledTimes(1)
    expect(mockFetch).toHaveBeenCalledWith(
      API_URL,
      expect.objectContaining({
        body: JSON.stringify(fakeBody),
      }),
    )
  })

  test("parseContent is called on the API-received message content", async () => {
    const fakeBody = { message: faker.lorem.sentence() }
    const transformBody = jest.fn(() => fakeBody)
    const { initialMessages, conversationStarters } = setup({
      requestOpts: { apiUrl: API_URL, transformBody },
      parseContent: jest.fn((content) => `Parsed: ${content}`),
    })

    await user.click(getConversationStarters()[0])

    await whenCount(getMessages, initialMessages.length + 2)

    await user.click(screen.getByPlaceholderText("Type a message..."))
    await user.paste("User message")
    await user.click(screen.getByRole("button", { name: "Send" }))

    await whenCount(getMessages, initialMessages.length + 4)

    const messagesTexts = getMessages().map((el) => el.textContent)

    expect(messagesTexts).toEqual([
      msg.ai(initialMessages[0].content),
      msg.you(conversationStarters[0].content),
      msg.ai("Parsed: AI Response 0"),
      msg.you("User message"),
      msg.ai("Parsed: AI Response 1"),
    ])
  })

  test("Passes extra attributes to root", () => {
    const fakeBody = { message: faker.lorem.sentence() }
    const transformBody = jest.fn(() => fakeBody)
    setup({
      requestOpts: { apiUrl: API_URL, transformBody },
      parseContent: jest.fn((content) => `Parsed: ${content}`),
    })
    expect(screen.getByTestId("ai-chat")).toBeInTheDocument()
  })

  test("If the API returns an error, an alert is shown", async () => {
    setup()
    server.use(
      http.post(API_URL, async () => {
        return new HttpResponse(null, { status: 500 })
      }),
    )

    await user.click(getConversationStarters()[0])

    const alert = await screen.findByRole("alert")
    expect(alert).toHaveTextContent("An unexpected error has occurred")
  })

  test("names the entry screen input after its placeholder when one is given", async () => {
    // The chat screen's input keeps this same accessible name once the entry
    // screen gives way to it (see "names the input after its placeholder"
    // above); without this, voice-input users would lose their match target
    // partway through the first exchange (WCAG 2.5.3).
    setup({
      entryScreenEnabled: true,
      initialMessages: [],
      conversationStarters: [],
    })

    expect(
      screen.getByRole("textbox", { name: "Type a message..." }),
    ).toBeInTheDocument()
  })

  test("shows the entry screen placeholder rather than only naming the input after it", async () => {
    // WCAG 2.5.3 is about the name matching text the user can see. Without the
    // attribute the field looks empty, so there is nothing for a voice-input
    // user to say and the name above is justified by text that isn't there.
    setup({
      entryScreenEnabled: true,
      initialMessages: [],
      conversationStarters: [],
    })

    expect(
      screen.getByRole("textbox", { name: "Type a message..." }),
    ).toHaveAttribute("placeholder", "Type a message...")
  })

  test("falls back to the default entry screen input name when no placeholder is given", async () => {
    setup({
      entryScreenEnabled: true,
      placeholder: undefined,
      initialMessages: [],
      conversationStarters: [],
    })

    expect(
      screen.getByRole("textbox", { name: "Ask a question" }),
    ).toBeInTheDocument()
  })

  test("Shows the entry screen if entryScreenEnabled is true", async () => {
    setup({
      entryScreenEnabled: true,
      entryScreenTitle: "Entry Screen Title",
    })
    await expect(screen.getByText("Entry Screen Title")).toBeInTheDocument()
  })

  test("User can submit a prompt from the entry screen", async () => {
    const { onSubmit } = setup({
      entryScreenEnabled: true,
      entryScreenTitle: "Entry Screen Title",
      initialMessages: [],
      conversationStarters: [],
    })

    await user.click(screen.getByRole("textbox"))
    await user.paste("User message")
    await user.click(screen.getByRole("button", { name: "Send" }))
    expect(onSubmit).toHaveBeenCalledWith("User message", { source: "input" })

    const messages = getMessages()
    expect(messages[0]).toHaveTextContent("User message")
  })

  test("User can click starter on the entry screen to submit a prompt", async () => {
    const { onSubmit } = setup({
      entryScreenEnabled: true,
      entryScreenTitle: "Entry Screen Title",
      initialMessages: [],
      conversationStarters: [{ content: "Starter 1" }],
    })

    await user.click(screen.getByRole("button", { name: "Starter 1" }))
    expect(onSubmit).toHaveBeenCalledWith("Starter 1", {
      source: "conversation-starter",
    })
    const messages = getMessages()
    expect(messages[0]).toHaveTextContent("Starter 1")
  })

  test("csrfCookieName and csrfHeaderName are used to set CSRF token if provided", async () => {
    const mockFetch = jest.spyOn(window, "fetch")
    const csrfCookieName = "my-csrf-cookie"
    const csrfHeaderName = "My-Csrf-Header"
    document.cookie = `${csrfCookieName}=test-csrf-token`
    setup({
      requestOpts: {
        apiUrl: API_URL,
        csrfCookieName,
        csrfHeaderName,
      },
    })

    await user.click(getConversationStarters()[0])

    expect(mockFetch).toHaveBeenCalledWith(
      API_URL,
      expect.objectContaining({
        headers: expect.objectContaining({
          [csrfHeaderName]: "test-csrf-token",
        }),
      }),
    )
  })

  test("User feedback calls the correct endpoint with data values from response comment", async () => {
    const mockFetch = jest.spyOn(window, "fetch")
    const { initialMessages } = setup({
      requestOpts: { apiUrl: API_URL },
    })

    server.use(
      http.post(API_URL, async () => {
        return HttpResponse.text(`Here is a response.

<!-- {"checkpoint_pk": 123, "thread_id": "f8a2b9c4e7d6f1a3b5c8e9d2f4a7b6c1"} -->`)
      }),
    )

    await user.click(getConversationStarters()[0])
    await whenCount(getMessages, initialMessages.length + 2)
    await user.click(screen.getByRole("button", { name: "Good response" }))

    expect(mockFetch).toHaveBeenCalledWith(
      "http://localhost:4567/ai/api/v0/chat_sessions/f8a2b9c4e7d6f1a3b5c8e9d2f4a7b6c1/messages/123/rate/",
      expect.objectContaining({
        body: JSON.stringify({ rating: "like" }),
      }),
    )
  })

  test("User feedback calls the correct endpoint when supplied", async () => {
    const mockFetch = jest.spyOn(window, "fetch")
    const { initialMessages } = setup({
      requestOpts: {
        apiUrl: API_URL,
        feedbackApiUrl:
          "http://localhost:4567/feedback/:threadId/:checkpointPk",
      },
    })

    server.use(
      http.post(API_URL, async () => {
        return HttpResponse.text(`Here is a response.

<!-- {"checkpoint_pk": 123, "thread_id": "f8a2b9c4e7d6f1a3b5c8e9d2f4a7b6c1"} -->`)
      }),
    )

    await user.click(getConversationStarters()[0])
    await whenCount(getMessages, initialMessages.length + 2)
    await user.click(screen.getByRole("button", { name: "Bad response" }))

    expect(mockFetch).toHaveBeenCalledWith(
      "http://localhost:4567/feedback/f8a2b9c4e7d6f1a3b5c8e9d2f4a7b6c1/123",
      expect.objectContaining({
        body: JSON.stringify({ rating: "dislike" }),
      }),
    )
  })

  test("Displays a generic alert for hidden response errors instead of feedback controls", async () => {
    setup()

    server.use(
      http.post(API_URL, async () => {
        return HttpResponse.text(
          '<!-- {"error":{"message":"An error occurred, please try again"},"checkpoint_pk":123,"thread_id":"f8a2b9c4e7d6f1a3b5c8e9d2f4a7b6c1"} -->',
        )
      }),
    )

    await user.click(getConversationStarters()[0])

    const alert = await screen.findByRole("alert")
    expect(alert).toHaveTextContent(
      "Sorry, an error occurred. Please try again.",
    )
    expect(
      screen.queryByRole("button", { name: "Good response" }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole("button", { name: "Bad response" }),
    ).not.toBeInTheDocument()
  })

  test("offers escalation once, above the input", async () => {
    // In the transcript it scrolls away under a long reply; above the input
    // it stays where the learner is already looking.
    setup({ escalation: { label: "Contact the support team" } })

    await user.click(getConversationStarters()[0])
    await whenCount(getMessages, 3)
    // The message renders before the request closes, and the offer waits for
    // the close, so finding it is a wait rather than a read.
    await screen.findByRole("button", { name: "Contact the support team" })

    const escalate = screen.getAllByRole("button", {
      name: "Contact the support team",
    })
    expect(escalate).toHaveLength(1)
    expectPinnedAboveInput(escalate[0])
  })

  test("calls back in time for the send the press causes", async () => {
    // The host marks the request from onEscalate and reads the mark back in
    // transformBody. A press that sends without calling back first marks the
    // turn after instead - a different message, and in Contact Us's case the
    // learner's own words.
    const marked: boolean[] = []
    let escalating = false
    const transformBody = jest.fn((messages: { content: string }[]) => {
      marked.push(escalating)
      escalating = false
      return { message: messages[messages.length - 1].content }
    })
    setup({
      escalation: { label: "Contact the support team" },
      onEscalate: () => {
        escalating = true
      },
      requestOpts: { apiUrl: API_URL, transformBody },
    })

    await user.click(getConversationStarters()[0])
    await whenCount(getMessages, 3)
    await user.click(
      await screen.findByRole("button", { name: "Contact the support team" }),
    )
    await whenCount(getMessages, 5)

    expect(marked).toEqual([false, true])
  })

  test("offers escalation from the greeting, before any reply", () => {
    // The offer is visible from the start: the learner can reach a person
    // without first sending the bot something it may not understand.
    setup({ escalation: { label: "Contact the support team" } })

    const escalate = screen.getByRole("button", {
      name: "Contact the support team",
    })
    expectPinnedAboveInput(escalate)
  })

  test("a chip keeps focus when its label changes", () => {
    // Text set in learn-ai's admin can land while the learner is on the chip.
    const { rerender } = setup({ escalation: { label: "Contact us" } })
    screen.getByRole("button", { name: "Contact us" }).focus()

    rerender({ escalation: { label: "Talk to a person" } })

    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Talk to a person" }),
    )
  })

  test("offers no escalation when there is nothing to anchor it under", () => {
    // No greeting and no reply yet: the offer renders under a message, so an
    // empty transcript has nowhere to put it.
    setup({
      escalation: { label: "Contact the support team" },
      initialMessages: [],
    })

    expect(
      screen.queryByRole("button", { name: "Contact the support team" }),
    ).not.toBeInTheDocument()
  })

  test("keeps the offer when the first send fails", async () => {
    // A failed first send leaves the learner's own message newest with no
    // reply ever arrived; the way to a person stays.
    server.use(
      http.post(API_URL, () => new HttpResponse(null, { status: 500 })),
    )
    setup({ escalation: { label: "Contact the support team" } })

    await user.click(getConversationStarters()[0])
    await screen.findByRole("alert")

    expectPinnedAboveInput(
      screen.queryByRole("button", { name: "Contact the support team" }),
    )
  })

  test("holds the escalation offer back until the reply has finished", async () => {
    // The first chunk makes the reply the newest message while the request is
    // still open. append() does not abort that one, so a press here would run
    // two turns at once on the same thread.
    let endStream: () => void = () => {}
    const streamEnded = new Promise<void>((resolve) => {
      endStream = resolve
    })
    server.use(
      http.post(API_URL, () => {
        const stream = new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode("Half an answer"))
            streamEnded.then(() => controller.close())
          },
        })
        return new HttpResponse(stream, {
          headers: { "Content-Type": "text/plain" },
        })
      }),
    )
    setup({ escalation: { label: "Contact the support team" } })

    await user.click(getConversationStarters()[0])
    await screen.findByText("Half an answer")

    expect(
      screen.queryByRole("button", { name: "Contact the support team" }),
    ).not.toBeInTheDocument()

    endStream()
    expect(
      await screen.findByRole("button", { name: "Contact the support team" }),
    ).toBeInTheDocument()
  })

  test("keeps the escalation offer when the reply itself is the error", async () => {
    // learn-ai sends headers before streaming, so a later failure arrives as
    // a 200 whose reply renders as an alert.
    server.use(
      http.post(API_URL, () =>
        HttpResponse.text(
          '<!-- {"error":{"message":"An error occurred, please try again"},"checkpoint_pk":123,"thread_id":"f8a2b9c4e7d6f1a3b5c8e9d2f4a7b6c1"} -->',
        ),
      ),
    )
    setup({ escalation: { label: "Contact the support team" } })

    await user.click(getConversationStarters()[0])
    await screen.findByRole("alert")

    expect(
      screen.getByRole("button", { name: "Contact the support team" }),
    ).toBeInTheDocument()
  })

  test("keeps the escalation offer when the send fails", async () => {
    // A failed send leaves the learner's own message newest.
    setup({ escalation: { label: "Contact the support team" } })

    await user.click(getConversationStarters()[0])
    const escalate = await screen.findByRole("button", {
      name: "Contact the support team",
    })

    server.use(
      http.post(API_URL, () => new HttpResponse(null, { status: 500 })),
    )
    await user.click(escalate)
    await screen.findByRole("alert")

    expect(
      screen.getByRole("button", { name: "Contact the support team" }),
    ).toBeInTheDocument()
  })

  test("scrolls the reply an escalation press causes into view", async () => {
    // The reader can be parked on the greeting with the newest message well
    // below it, and useScrollSnap only follows along within 200px of the
    // bottom, so otherwise the reply the press causes lands offscreen.
    setup({ escalation: { label: "Contact the support team" } })

    const scrollBy = jest.spyOn(HTMLElement.prototype, "scrollBy")
    await user.click(
      screen.getByRole("button", { name: "Contact the support team" }),
    )
    await whenCount(getMessages, 3)

    expect(scrollBy).toHaveBeenCalled()
  })

  test("moves focus to the composer when the offer is activated", async () => {
    // The press unmounts the chip it came from, so focus would fall to the
    // body and a keyboard learner would lose their place in the card
    // (WCAG 2.4.3). The bot asks for an email next, which is where they need
    // to be anyway.
    setup({ escalation: { label: "Contact the support team" } })

    screen.getByRole("button", { name: "Contact the support team" }).focus()
    await user.keyboard("{Enter}")
    await whenCount(getMessages, 3)

    expect(
      screen.getByRole("textbox", { name: "Type a message..." }),
    ).toHaveFocus()
  })

  const AWAITING_SEND = `Here's what I'll send.

<!-- {"checkpoint_pk": 1, "thread_id": "t", "awaiting_send": true} -->`
  const sendOrCancel: AiChatProps["messageActions"] = (message) =>
    message.data?.awaiting_send
      ? [{ label: "Send request" }, { label: "Cancel" }]
      : []

  test("shows message actions under the newest assistant message only", async () => {
    server.use(http.post(API_URL, () => HttpResponse.text(AWAITING_SEND)))
    setup({ messageActions: sendOrCancel })

    await user.click(getConversationStarters()[0])
    await user.click(
      await screen.findByRole("button", { name: "Send request" }),
    )
    const messages = await whenCount(getMessages, 5)
    await screen.findByRole("button", { name: "Send request" })

    const send = screen.getAllByRole("button", { name: "Send request" })
    expect(send).toHaveLength(1)
    expect(messages[4]).toContainElement(send[0])
    expect(messages[4]).toContainElement(
      screen.getByRole("button", { name: "Cancel" }),
    )
  })

  test("a focused action keeps focus when the actions are reordered", async () => {
    server.use(http.post(API_URL, () => HttpResponse.text(AWAITING_SEND)))
    const actions =
      (labels: string[]): AiChatProps["messageActions"] =>
      (message) =>
        message.data?.awaiting_send
          ? labels.map((label) => ({ id: label, label }))
          : []
    const { rerender } = setup({ messageActions: actions(["Send", "Stop"]) })

    await user.click(getConversationStarters()[0])
    ;(await screen.findByRole("button", { name: "Stop" })).focus()
    rerender({ messageActions: actions(["Stop", "Send"]) })

    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Stop" }),
    )
  })

  test("shows message actions on one row in place of the escalation chip", async () => {
    server.use(http.post(API_URL, () => HttpResponse.text(AWAITING_SEND)))
    setup({
      messageActions: sendOrCancel,
      escalation: { label: "Contact the support team" },
    })

    await user.click(getConversationStarters()[0])
    const row = (await screen.findByRole("button", { name: "Send request" }))
      .parentElement

    expect(row).toContainElement(screen.getByRole("button", { name: "Cancel" }))
    expect(row).toHaveStyle({ display: "flex" })
    expect(
      screen.queryByRole("button", { name: "Contact the support team" }),
    ).not.toBeInTheDocument()
  })

  test("shows no message actions when the reply does not ask for them", async () => {
    setup({
      messageActions: sendOrCancel,
      escalation: { label: "Contact the support team" },
    })

    await user.click(getConversationStarters()[0])
    await whenCount(getMessages, 3)
    // The escalation offer appears once the reply has finished.
    await screen.findByRole("button", { name: "Contact the support team" })

    expect(
      screen.queryByRole("button", { name: "Send request" }),
    ).not.toBeInTheDocument()
  })

  test("holds message actions back until the reply has finished", async () => {
    let endStream: () => void = () => {}
    const streamEnded = new Promise<void>((resolve) => {
      endStream = resolve
    })
    server.use(
      http.post(API_URL, () => {
        const stream = new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode(AWAITING_SEND))
            streamEnded.then(() => controller.close())
          },
        })
        return new HttpResponse(stream, {
          headers: { "Content-Type": "text/plain" },
        })
      }),
    )
    const messageActions = jest.fn(sendOrCancel)
    setup({ messageActions })

    await user.click(getConversationStarters()[0])
    await screen.findByText(/Here's what I'll send/)

    expect(
      screen.queryByRole("button", { name: "Send request" }),
    ).not.toBeInTheDocument()
    // The callback must not see the partial reply.
    expect(
      messageActions.mock.calls.filter(([m]) =>
        m.content.includes("Here's what I'll send"),
      ),
    ).toHaveLength(0)

    endStream()
    expect(
      await screen.findByRole("button", { name: "Send request" }),
    ).toBeInTheDocument()
  })

  test("calls an action back in time for the send its press causes", async () => {
    server.use(http.post(API_URL, () => HttpResponse.text(AWAITING_SEND)))
    const marked: [boolean, string][] = []
    let confirming = false
    const transformBody = jest.fn((messages: { content: string }[]) => {
      const message = messages[messages.length - 1].content
      marked.push([confirming, message])
      confirming = false
      return { message }
    })
    setup({
      messageActions: (message) =>
        message.data?.awaiting_send
          ? [
              {
                label: "Send request",
                onPress: () => {
                  confirming = true
                },
              },
            ]
          : [],
      requestOpts: { apiUrl: API_URL, transformBody },
    })

    await user.click(getConversationStarters()[0])
    await user.click(
      await screen.findByRole("button", { name: "Send request" }),
    )
    await whenCount(getMessages, 5)

    expect(marked[1]).toEqual([true, "Send request"])
    expect(marked[0][0]).toBe(false)
  })
})

test("replaceMathjax replaces unsupported MathJax syntax", () => {
  const input = `Hello \\(E=mc^2\\) and \\(a^2 + b^2 = c^2\\). Also

  \\[
  F = ma
  \\]

  and

  \\[ PV = NkT \\]

  Bye now.
  `

  const expectedOutput = `Hello $E=mc^2$ and $a^2 + b^2 = c^2$. Also

  $$
  F = ma
  $$

  and

  $$ PV = NkT $$

  Bye now.
  `
  expect(replaceMathjax(input)).toBe(expectedOutput)
})
