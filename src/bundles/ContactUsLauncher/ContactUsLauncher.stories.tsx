import type { Meta, StoryObj } from "@storybook/nextjs"
import { http, HttpResponse, delay } from "msw"
import { ContactUsLauncher } from "./ContactUsLauncher"

// A learn-ai support agent URL, so the launcher also fetches the admin text.
const SUPPORT_API = "http://localhost:4567/http/support_agent/"
const COPY_API = "http://localhost:4567/api/v0/support_widget_text/"
const PAGE_URL = "https://learn.mit.edu/courses/18.01/week-3"

const ASK_FOR_EMAIL =
  "Sorry that happened. What email address should the support team reply to?"
const ASK_PROBLEM =
  "What's going on? Tell me what you need help with and I'll pass it on to " +
  "the MIT Open Learning support team."
const TICKET_FILED =
  "Thanks - I've passed that on to the MIT Open Learning support team. Your " +
  "reference number is STUB-4F2A91, and they'll follow up at {email}."
const CANCELLED =
  "No problem - I haven't sent anything, and I've put aside what you'd written " +
  "so far. Tell me about it again whenever you're ready and we'll start fresh."

const review = (
  description: string,
  email: string,
  labels = { send: "Send request", cancel: "Cancel" },
) =>
  [
    "> Here's what I'll send:",
    ">",
    `> **Your message:** ${description}`,
    ">",
    `> **Where you were:** ${PAGE_URL}`,
    ">",
    `> **Reply to:** ${email}`,
    "",
    "Is anything missing? You can add it below before sending. When it looks " +
      `right, press ${labels.send}, or press ${labels.cancel} to drop it.`,
  ].join("\n")

type Intake = {
  email: string
  description: string[]
  awaitingSend: boolean
  // False in Answers first until a press; the intake-only stories start true.
  escalated: boolean
}

const freshIntake = (escalated = true): Intake => ({
  email: "",
  description: [],
  awaitingSend: false,
  escalated,
})

let intake = freshIntake()

const ANSWER =
  "Your certificate is issued once the course ends and your grade is final, " +
  "usually within a few days of the end date.\n\nIf that doesn't match what " +
  "you're seeing, I can pass this to our support team."

/**
 * Stands in for learn-ai's support bot: answers until a turn carries
 * `escalate` (unless it starts escalated), then runs intake with that turn's
 * message blanked, as learn-ai does. Intake asks for an address, shows the
 * ticket for review, then files it on the turn after. The review step is in
 * learn-ai's code rather than its model, so a mock that files the moment an
 * address arrives would demo a flow the backend no longer has. Like learn-ai,
 * it reads the `cancel` flag and names the labels the widget sends.
 */
const supportHandler = (startEscalated: boolean) =>
  http.post(SUPPORT_API, async ({ request }) => {
    const {
      message,
      clear_history: clearHistory,
      escalate,
      confirm,
      cancel,
      send_label: sendLabel,
      cancel_label: cancelLabel,
    } = (await request.json()) as {
      message: string
      clear_history: boolean
      escalate?: boolean
      confirm?: boolean
      cancel?: boolean
      send_label?: string
      cancel_label?: string
    }
    // Each card session starts a new thread, so the mock forgets with it.
    if (clearHistory) {
      intake = freshIntake(startEscalated)
    }
    await delay(400)

    if (escalate) {
      intake.escalated = true
      return HttpResponse.text(ASK_FOR_EMAIL)
    }
    if (!intake.escalated) {
      intake.description.push(message)
      return HttpResponse.text(ANSWER)
    }

    if (intake.awaitingSend && (cancel || /^cancel$/i.test(message.trim()))) {
      intake = freshIntake(startEscalated)
      return HttpResponse.text(CANCELLED)
    }
    // Anything else on the review is an addition, shown back rather than sent.
    if (intake.awaitingSend && (confirm || /^(send|yes)\b/i.test(message))) {
      const reply = TICKET_FILED.replace("{email}", intake.email)
      intake = freshIntake(startEscalated)
      return HttpResponse.text(reply)
    }

    const address = message.match(/\S+@\S+\.\S+/)?.[0]
    if (address) {
      intake.email = address
    } else {
      intake.description.push(message)
    }
    if (!intake.email) {
      return HttpResponse.text(ASK_FOR_EMAIL)
    }
    // A press on the greeting escalates before the learner has said anything.
    if (intake.description.length === 0) {
      return HttpResponse.text(ASK_PROBLEM)
    }

    intake.awaitingSend = true
    // learn-ai's flag for the Send request and Cancel buttons.
    return HttpResponse.text(
      `${review(intake.description.join("\n\n"), intake.email, {
        send: sendLabel || "Send request",
        cancel: cancelLabel || "Cancel",
      })}\n\n<!-- {"awaiting_send": true} -->`,
    )
  })

/** learn-ai's admin text; `{}` means every field is blank, so the built-in text shows. */
const copyHandler = (copy: Record<string, unknown> = {}) =>
  http.get(COPY_API, () => HttpResponse.json(copy))

const meta: Meta<typeof ContactUsLauncher> = {
  title: "smoot-design/AI/ContactUsLauncher",
  component: ContactUsLauncher,
  parameters: {
    msw: { handlers: [supportHandler(true), copyHandler()] },
  },
  args: {
    settings: {
      chat: {
        apiUrl: SUPPORT_API,
        requestBody: { page_url: PAGE_URL },
      },
    },
  },
  argTypes: {
    settings: {
      // JSON controls break form submission via keyboard. See
      // https://github.com/storybookjs/storybook/issues/31881
      control: false,
    },
  },
}

export default meta

type Story = StoryObj<typeof ContactUsLauncher>

/**
 * The launcher is `position: fixed`, so it sits in the bottom-right of the
 * canvas rather than in the flow of the story. Click it to open the card,
 * describe a problem, then give an address. The card shows what it will send
 * before anything is filed; reply "send" (or add more) to get the reference.
 *
 * Narrow the canvas below 600px and the card goes full screen. It becomes a
 * modal at that point: the page behind is made `inert` and stops scrolling,
 * since none of it is visible or reachable. Host elements carrying the
 * `KEEP_INTERACTIVE` attribute (`data-contact-us-keep-interactive`) are left
 * alone.
 */
export const Default: Story = {}

export const CustomLabel: Story = {
  name: "Custom label",
  args: { label: "Get help" },
}

/**
 * The label renders as visible text beside the icon, as a pill. The accessible
 * name is the same either way, so this only changes what a sighted user sees.
 */
export const ShowLabel: Story = {
  name: "Label shown",
  args: { showLabel: true },
}

/**
 * The support-team button sits above the input from the start. Ask
 * something ("when do I get my certificate?") or press it right away. A press
 * sends `escalate: true` on that one request (see the network panel); the next
 * turn is ordinary.
 */
export const AnswersFirst: Story = {
  name: "Answers first",
  parameters: {
    msw: { handlers: [supportHandler(false), copyHandler()] },
  },
}

/**
 * The support endpoint 500s, so the card shows its error alert. Sending again
 * still starts a fresh thread, since the failed send never opened one.
 */
export const RequestFails: Story = {
  name: "Request fails",
  parameters: {
    msw: {
      handlers: [
        http.post(SUPPORT_API, () => new HttpResponse(null, { status: 500 })),
        copyHandler(),
      ],
    },
  },
}

/**
 * Text set in learn-ai's admin: the launcher's name, badge, greeting,
 * placeholder and every chip come from it. The review's footer names the
 * renamed Send and Cancel, because the widget sends the labels it shows.
 */
export const AdminText: Story = {
  name: "Text from the admin",
  parameters: {
    msw: {
      handlers: [
        supportHandler(true),
        copyHandler({
          launcher_label: "Need help?",
          badge: "SUPPORT",
          greeting: "Hi! Tell us what went wrong and we'll pass it on.",
          placeholder: "Tell us what happened",
          escalate_label: "Talk to a person",
          send_label: "Submit it",
          cancel_label: "Not now",
        }),
      ],
    },
  },
}

/** The admin's "Hide escalate button" is on, so the chip never shows. */
export const HiddenEscalateButton: Story = {
  name: "Escalate button hidden by the admin",
  parameters: {
    msw: {
      handlers: [
        supportHandler(false),
        copyHandler({ hide_escalate_button: true }),
      ],
    },
  },
}
