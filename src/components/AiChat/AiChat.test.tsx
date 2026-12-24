// This was giving false positives
/* eslint-disable testing-library/await-async-utils */
import { render, screen, waitFor } from "@testing-library/react"
import user from "@testing-library/user-event"
import { AiChat } from "./AiChat"
import {
  replaceMathjax,
  fenceDisplayMath,
  remarkRepairDisplayMath,
} from "./Markdown"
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

  test("starts the input with initialInput, and sends it like typed text", async () => {
    setup({ initialInput: "my video stops at 3:41" })

    const input = screen.getByRole("textbox", { name: "Type a message..." })
    expect(input).toHaveValue("my video stops at 3:41")
    await user.click(screen.getByRole("button", { name: "Send" }))

    const messages = await whenCount(getMessages, 3)
    expect(messages[1]).toHaveTextContent("my video stops at 3:41")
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

  test("reads the metadata on initial assistant messages too", () => {
    // A host restoring a transcript passes earlier replies back in as initial
    // messages; a hidden error must stay hidden.
    setup({
      initialMessages: [
        {
          role: "assistant",
          content:
            '<!-- {"error":{"message":"An error occurred, please try again"},"checkpoint_pk":123,"thread_id":"t"} -->',
        },
      ],
    })

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Sorry, an error occurred. Please try again.",
    )
  })

  test("offers feedback on a restored reply that carries a checkpoint", () => {
    setup({
      initialMessages: [
        {
          role: "assistant",
          content:
            'Restored reply <!-- {"checkpoint_pk":123,"thread_id":"t"} -->',
        },
      ],
    })

    expect(
      screen.getByRole("button", { name: "Good response" }),
    ).toBeInTheDocument()
  })

  test("offers no feedback on a plain initial greeting", () => {
    setup()

    expect(
      screen.queryByRole("button", { name: "Good response" }),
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

// The real remark-math parser is mocked in jest, so these build its output by
// hand. A display math node's value is the text between its fence lines,
// without blockquote or list prefixes; a block with no closing fence of its
// own runs to the end of its container, so its value does too.
type MdNode = Parameters<typeof fenceDisplayMath>[1]
const mathNode = (value: string, start: number, end: number): MdNode => ({
  type: "math",
  value,
  position: { start: { offset: start }, end: { offset: end } },
})
const root = (...children: MdNode[]): MdNode => ({ type: "root", children })
// fenceDisplayMath on a node that runs to the end of the source by default.
const fence = (source: string, value: string, start = 0, end = source.length) =>
  fenceDisplayMath(source, mathNode(value, start, end))

// A block remark-math misreads, the node it gives for it, and the repair.
const BROKEN = "Intro:\n\n$$a = b,\nc = d$$\n\nAfter."
const BROKEN_NODE = mathNode("c = d$$\n\nAfter.", 8, BROKEN.length)
const FIXED = "Intro:\n\n$$\na = b,\nc = d\n$$\n\nAfter."

test("fenceDisplayMath moves both $$ of a multi-line block onto their own lines", () => {
  expect(fenceDisplayMath(BROKEN, BROKEN_NODE)).toEqual({
    source: FIXED,
    math: "a = b,\nc = d",
    end: [26, 26],
  })
  // Only the opening line needs moving; the closing fence is left as is.
  expect(fence("$$a = b,\nc = d\n$$\n\nAfter.", "c = d", 0, 17)?.source).toBe(
    "$$\na = b,\nc = d\n$$\n\nAfter.",
  )
  // Only the closing needs moving.
  expect(
    fence("$$\na = b,\nc = d$$\n\nAfter.", "a = b,\nc = d$$\n\nAfter.")?.source,
  ).toBe("$$\na = b,\nc = d\n$$\n\nAfter.")
})

test("fenceDisplayMath moves text after the closing $$ to its own line", () => {
  const source = "$$\na = b,\nc = d$$ where d is new.\n\nAfter."
  expect(fence(source, source.slice(3))).toEqual({
    source: "$$\na = b,\nc = d\n$$\nwhere d is new.\n\nAfter.",
    math: "a = b,\nc = d",
    end: [18, 18],
  })
})

test("fenceDisplayMath skips an escaped \\$\\$ when looking for the closing", () => {
  const source = "$$\na = \\$\\$5,\nc = d$$\n\nAfter."
  expect(fence(source, source.slice(3))?.source).toBe(
    "$$\na = \\$\\$5,\nc = d\n$$\n\nAfter.",
  )
})

test("fenceDisplayMath leaves a well-formed block alone", () => {
  expect(fence("$$\na = b\n$$\n\nAfter.", "a = b", 0, 11)).toBeNull()
})

test("fenceDisplayMath ignores a $$ in a TeX comment", () => {
  // The comment's $$ is not where this well-formed block ends.
  const source = "$$\nx = 1 % $$ ignore this\ny = 2\n$$\n\nAfter."
  expect(
    fence(
      source,
      "x = 1 % $$ ignore this\ny = 2",
      0,
      source.indexOf("\n\nAfter."),
    ),
  ).toBeNull()
  // \% is a percent sign, not a comment, so the closing after it counts.
  const escaped = "$$\nx = 50\\% of y$$\nAfter."
  expect(fence(escaped, escaped.slice(3))?.source).toBe(
    "$$\nx = 50\\% of y\n$$\nAfter.",
  )
  // An unescaped % hides a closing on the same line: the block is left as is.
  const hidden = "$$\nx = 50% of y$$\nAfter."
  expect(fence(hidden, hidden.slice(3))).toBeNull()
})

test("fenceDisplayMath ignores a $$ inside \\verb", () => {
  // The verbatim $$ is not where this well-formed block ends.
  const source = "$$\nf(x) = \\verb|$$| + 1\n$$\n\nAfter."
  expect(
    fence(source, "f(x) = \\verb|$$| + 1", 0, source.indexOf("\n\nAfter.")),
  ).toBeNull()
  // As in MathJax, there is no \verb*: here * is the delimiter.
  const starred = "$$\na = \\verb*|x|$$*\n$$\n\nAfter."
  expect(
    fence(starred, "a = \\verb*|x|$$*", 0, starred.indexOf("\n\nAfter.")),
  ).toBeNull()
  // The closing after a \verb span is still found, including one with spaces
  // before its delimiter, which MathJax skips.
  const broken = "$$\na = \\verb*!$$!*,\nb$$\n\nAfter."
  expect(fence(broken, broken.slice(3))?.source).toBe(
    "$$\na = \\verb*!$$!*,\nb\n$$\n\nAfter.",
  )
  const spaced = "$$\na = \\verb \t|$$|,\nb$$\n\nAfter."
  expect(fence(spaced, spaced.slice(3))?.source).toBe(
    "$$\na = \\verb \t|$$|,\nb\n$$\n\nAfter.",
  )
  // An emoji delimiter is one character, not two.
  const emoji = "$$\na = \\verb😀x😁$$😀,\nb$$\n\nAfter."
  expect(fence(emoji, emoji.slice(3))?.source).toBe(
    "$$\na = \\verb😀x😁$$😀,\nb\n$$\n\nAfter.",
  )
  // A span of up to 200 characters is skipped.
  const span200 = `$$\na = \\verb|${"x".repeat(198)}$$|,\nb$$\n\nAfter.`
  expect(fence(span200, span200.slice(3))?.source).toBe(
    `$$\na = \\verb|${"x".repeat(198)}$$|,\nb\n$$\n\nAfter.`,
  )
})

test("fenceDisplayMath leaves a block alone when a \\verb span's end is unclear", () => {
  // Each of these \verb spans could hold a $$, so a block holding one is left
  // as remark-math parsed it: longer than 200 characters, not closed on its
  // line, or with a newline before the delimiter.
  for (const verb of [
    `\\verb|${"x".repeat(199)}$$|`,
    "\\verb|x$$",
    "\\verb\n|$$|",
    "\\verb\r\n|$$|",
  ]) {
    const wellFormed = `$$\na = ${verb}\n$$\n\nAfter.`
    expect(
      fence(
        wellFormed,
        wellFormed.slice(3, wellFormed.indexOf("\n$$\n\nAfter.")),
        0,
        wellFormed.indexOf("\n\nAfter."),
      ),
    ).toBeNull()
    const broken = `$$\na = ${verb},\nb$$\n\nAfter.`
    expect(fence(broken, broken.slice(3))).toBeNull()
  }
  // The same holds for a \verb on the opening line.
  const opening = "$$a = \\verb|\n$$|\n$$\n\nAfter."
  expect(fence(opening, "$$|", 0, opening.indexOf("\n\nAfter."))).toBeNull()
})

test("fenceDisplayMath repeats blockquote and list prefixes on added lines", () => {
  expect(fence("> $$a = b,\n> c = d$$\n\nAfter.", "c = d$$", 2, 20)).toEqual({
    source: "> $$\n> a = b,\n> c = d\n> $$\n\nAfter.",
    math: "a = b,\nc = d",
    end: [26, 26],
  })
  expect(fence("- $$a = b,\n  c = d$$\n- next", "c = d$$", 2, 21)?.source).toBe(
    "- $$\n  a = b,\n  c = d\n  $$\n- next",
  )
  expect(fence(">- $$a\n>   b$$", "b$$", 3)?.source).toBe(
    ">- $$\n>   a\n>   b\n>   $$",
  )
})

test("fenceDisplayMath keeps a > before the closing as math", () => {
  expect(fence("$$a\n>$$\nAfter.", ">$$\nAfter.")).toEqual({
    source: "$$\na\n>\n$$\nAfter.",
    math: "a\n>",
    end: [9, 9],
  })
})

test("fenceDisplayMath skips three-dollar openings and keeps a $$$ closing whole", () => {
  expect(fence("$$$a\nb$$$\n\nAfter.", "b$$$\n\nAfter.")).toBeNull()
  expect(fence("$$a\nb$$$\n\nAfter.", "b$$$\n\nAfter.")?.source).toBe(
    "$$\na\nb\n$$$\n\nAfter.",
  )
})

test("fenceDisplayMath handles CRLF, missing positions and unclosed blocks", () => {
  expect(
    fence("$$a = b,\r\nc = d$$\r\n\r\nAfter.", "c = d$$\r\n\r\nAfter."),
  ).toEqual({
    source: "$$\na = b,\r\nc = d\n$$\r\n\r\nAfter.",
    math: "a = b,\nc = d",
    end: [19, 19],
  })
  expect(
    fenceDisplayMath(BROKEN, { type: "math", value: "c = d$$" }),
  ).toBeNull()
  // No closing yet (for example mid-stream): only the opening line moves.
  expect(fence("$$a = b,\nc = d", "c = d")).toEqual({
    source: "$$\na = b,\nc = d",
    math: "a = b,\nc = d",
    end: [15, 15],
  })
})

test("fenceDisplayMath leaves an opening line that is still arriving", () => {
  // A one-line $$x$$ looks like an opening line until its closing $$ comes.
  expect(fence("Intro:\n\n$$\\frac{1}{d", "", 8)).toBeNull()
  // Once a line follows it, the opening line is known to be complete.
  expect(fence("Intro:\n\n$$a = b,\n", "", 8)?.source).toBe(
    "Intro:\n\n$$\na = b,\n",
  )
})

test("fenceDisplayMath keeps spaces on the opening line", () => {
  expect(fence("$$\\text{a  \nb}$$\nAfter.", "b}$$\nAfter.")?.source).toBe(
    "$$\n\\text{a  \nb}\n$$\nAfter.",
  )
})

// Runs the plugin's transformer with `parse` standing in for the processor's.
const runRepair = (source: string, tree: MdNode, parse: jest.Mock) => {
  const file = { value: source }
  const result = remarkRepairDisplayMath.call({ parse })(tree, file)
  return { result, file }
}

test("remarkRepairDisplayMath returns the re-parsed tree and corrected source", () => {
  const repaired = root(mathNode("a = b,\nc = d", 8, 26), {
    type: "paragraph",
  })
  const parse = jest.fn().mockReturnValueOnce(repaired)

  const { result, file } = runRepair(BROKEN, root(BROKEN_NODE), parse)

  expect(parse).toHaveBeenCalledTimes(1)
  expect(parse).toHaveBeenCalledWith(FIXED)
  expect(result).toBe(repaired)
  expect(file.value).toBe(FIXED)
})

test("remarkRepairDisplayMath repairs a later block the re-parse reveals", () => {
  // The first block swallows the second until it is repaired.
  const source = "$$a\nb$$\n\nMid.\n\n$$c\nd$$\n\nEnd."
  const once = "$$\na\nb\n$$\n\nMid.\n\n$$c\nd$$\n\nEnd."
  const twice = "$$\na\nb\n$$\n\nMid.\n\n$$\nc\nd\n$$\n\nEnd."
  const afterFirst = root(
    mathNode("a\nb", 0, 9),
    mathNode("d$$\n\nEnd.", 17, 30),
  )
  const afterSecond = root(mathNode("a\nb", 0, 9), mathNode("c\nd", 17, 26))
  const parse = jest
    .fn()
    .mockReturnValueOnce(afterFirst)
    .mockReturnValueOnce(afterSecond)

  const { result, file } = runRepair(
    source,
    root(mathNode("b$$\n\nMid.\n\n$$c\nd$$\n\nEnd.", 0, 28)),
    parse,
  )

  expect(parse.mock.calls).toEqual([[once], [twice]])
  expect(result).toBe(afterSecond)
  expect(file.value).toBe(twice)
})

test.each([
  ["the first line is still not part of the math", mathNode("c = d", 8, 26)],
  [
    "the block does not end at its closing fence",
    mathNode("a = b,\nc = d", 8, 32),
  ],
])("remarkRepairDisplayMath discards a repair when %s", (_reason, node) => {
  const tree = root(BROKEN_NODE)
  const parse = jest.fn().mockReturnValueOnce(root(node))

  const { result, file } = runRepair(BROKEN, tree, parse)

  expect(parse).toHaveBeenCalledTimes(1)
  expect(result).toBe(tree)
  expect(file.value).toBe(BROKEN)
})

// 25 blocks with math on the opening line, and a stand-in for the parser on
// that one shape: a block is repaired once its opening line is empty.
const MANY_BROKEN = Array(25).fill("$$a\nb\n$$").join("\n\n")
const parseBlocks = (text: string) => {
  let offset = 0
  return root(
    ...text.split("\n\n").map((block) => {
      const node = mathNode(
        block.startsWith("$$\n") ? "a\nb" : "b",
        offset,
        offset + block.length,
      )
      offset += block.length + 2
      return node
    }),
  )
}

test("remarkRepairDisplayMath stops after 20 attempts", () => {
  const tree = parseBlocks(MANY_BROKEN)
  // Every re-parse comes back unrepaired, so no attempt takes.
  const parse = jest.fn().mockReturnValue(tree)

  const { result, file } = runRepair(MANY_BROKEN, tree, parse)

  expect(parse).toHaveBeenCalledTimes(20)
  expect(result).toBe(tree)
  expect(file.value).toBe(MANY_BROKEN)
})

test("remarkRepairDisplayMath repairs the first 20 blocks and leaves the rest", () => {
  const parse = jest.fn(parseBlocks)

  const { file } = runRepair(MANY_BROKEN, parseBlocks(MANY_BROKEN), parse)

  expect(parse).toHaveBeenCalledTimes(20)
  expect(file.value).toBe(
    [...Array(20).fill("$$\na\nb\n$$"), ...Array(5).fill("$$a\nb\n$$")].join(
      "\n\n",
    ),
  )
})

test("remarkRepairDisplayMath stops once it has re-parsed 200,000 characters", () => {
  // Two broken blocks in a long message: the second repair would take the
  // total past the limit, so only the first is made.
  const filler = "x".repeat(120_000)
  const source = `$$a\nb$$\n\n${filler}\n\n$$c\nd$$`
  const once = `$$\na\nb\n$$\n\n${filler}\n\n$$c\nd$$`
  const afterFirst = root(
    mathNode("a\nb", 0, 9),
    mathNode("d$$", once.indexOf("$$c"), once.length),
  )
  const parse = jest.fn().mockReturnValue(afterFirst)

  const { result, file } = runRepair(
    source,
    root(mathNode(source.slice(4), 0, source.length)),
    parse,
  )

  expect(parse).toHaveBeenCalledTimes(1)
  expect(result).toBe(afterFirst)
  expect(file.value).toBe(once)
})

test("remarkRepairDisplayMath does not parse again when nothing needs repair", () => {
  const source = "$$\na\n$$\n\nInline $$x$$ math."
  const tree = root(mathNode("a", 0, 7), {
    type: "paragraph",
    children: [{ type: "inlineMath", value: "x" }],
  })
  const parse = jest.fn()

  const { result, file } = runRepair(source, tree, parse)

  expect(parse).not.toHaveBeenCalled()
  expect(result).toBe(tree)
  expect(file.value).toBe(source)
})
