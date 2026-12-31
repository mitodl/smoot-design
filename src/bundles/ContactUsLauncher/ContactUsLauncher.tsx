import * as React from "react"
import { useState, useCallback, useEffect, useRef } from "react"
import styled from "@emotion/styled"
import { keyframes, useTheme } from "@emotion/react"
import useMediaQuery from "@mui/material/useMediaQuery"
import { RiSparkling2Line } from "@remixicon/react"
import { ActionButton } from "../../components/Button/ActionButton"
import { Button } from "../../components/Button/Button"
import { AiDrawer } from "../AiDrawer/AiDrawer"
import type { AiDrawerSettings } from "../AiDrawer/AiDrawer"
import { TrackingEventType } from "../AiDrawer/trackingEvents"
import type { TrackingEvent } from "../AiDrawer/trackingEvents"
import type { AiChatMessage } from "../../components/AiChat/types"
import { extractCommentsData } from "../../components/AiChat/utils"
import {
  useTranslation,
  TRANSLATION_KEYS,
} from "../../contexts/TranslationContext"

type ContactUsLauncherProps = {
  /** Drawer configuration, including the support agent's apiUrl. */
  settings: Omit<AiDrawerSettings, "title">
  /** The launcher button's accessible name, and its visible text when
   * showLabel is on. Wins over the label set in learn-ai's admin. */
  label?: string
  /** Shows the label as text next to the icon on screens wider than the sm
   * breakpoint. Set false for an icon-only button. */
  showLabel?: boolean
  /** Text of the button that hands the chat to the support team. Wins over
   * the label set in learn-ai's admin. */
  escalateLabel?: string
  className?: string
}

const CARD_INSET = "24px"

// AiDrawer renders its AskTIM wordmark and sparkle off this exact string.
const CARD_TITLE = "AskTIM"

const CARD_BADGE = "AI ASSISTANT"

/**
 * Opts a host element out of being inerted while the full-screen mobile card is
 * open, so a host that portals its own overlays can keep its portal root
 * reachable. Put it on the element itself: `inert` inherits, so marking a
 * descendant of an inerted element does nothing.
 */
const KEEP_INTERACTIVE = "data-contact-us-keep-interactive"

// "Ask a question" invites one the support bot cannot answer.
const INPUT_PLACEHOLDER = "Describe what you need"

// A press always sends this, whatever the chip shows. learn-ai blanks an
// escalated turn's message, so it never reaches the ticket.
const ESCALATE_LABEL = "Contact the support team"

// Not "Send": the composer's submit button already has that name. A press
// sends these words whatever the chip shows: learn-ai checks a Send press for a
// cancellation before it reads the confirm flag.
const SEND_LABEL = "Send request"
// Sent with the cancel flag. learn-ai before the flag existed cancels on this
// word instead.
const CANCEL_LABEL = "Cancel"

const COPY_KEYS = [
  "launcher_label",
  "escalate_label",
  "send_label",
  "cancel_label",
  "placeholder",
  "badge",
  "greeting",
] as const

type WidgetCopy = Partial<Record<(typeof COPY_KEYS)[number], string>> & {
  hide_escalate_button?: true
}

const SUPPORT_AGENT_PATH = /\/http\/support_agent\/$/

// Accessible names collapse runs of whitespace, so "Send  request" and "Send
// request" are the same button to a screen reader.
const normalizeLabel = (text: string) =>
  text.trim().replace(/\s+/g, " ").toLowerCase()
const sameText = (a: string, b: string) =>
  normalizeLabel(a) === normalizeLabel(b)

// A pressed chip's label becomes the learner's own message, which renders as
// Markdown, so only letters, numbers and plain punctuation are let through.
const PLAIN_LABEL = /^[\p{L}\p{N}][\p{L}\p{N} .,!?'’"()\-:;&/]*$/u
const NUMBERED_LIST_START = /^\d+[.)]/
// The greeting renders as Markdown on every learner's page, so an image in it
// would load from any host for every learner. Same rule as learn-ai's admin.
const MARKDOWN_IMAGE = /!\[/
// learn-ai puts the Send and Cancel labels in its replies, which render as
// Markdown and turn these into links. Same rule as learn-ai's admin.
const AUTOLINK = /:\/\/|www\./i

/**
 * The admin checks these too, but a row written another way skips that check.
 */
const withUsableCopy = (copy: WidgetCopy, composerSend: string): WidgetCopy => {
  const usable = { ...copy }
  for (const key of ["escalate_label", "send_label", "cancel_label"] as const) {
    const label = usable[key]
    if (
      label &&
      // The composer's submit button already has this name, translated or not.
      (sameText(label, composerSend) ||
        !PLAIN_LABEL.test(label) ||
        NUMBERED_LIST_START.test(label) ||
        AUTOLINK.test(label))
    ) {
      delete usable[key]
    }
  }
  if (usable.greeting && MARKDOWN_IMAGE.test(usable.greeting)) {
    delete usable.greeting
  }
  // Chips are keyed by their text, so Send and Cancel can't match.
  if (
    sameText(
      usable.send_label ?? SEND_LABEL,
      usable.cancel_label ?? CANCEL_LABEL,
    )
  ) {
    delete usable.send_label
    delete usable.cancel_label
  }
  return usable
}

/**
 * Text product set in learn-ai's admin, served next to the support agent. Any
 * failure leaves {} so the built-in text shows: the widget must never be worse
 * than it is without the admin.
 */
const NO_COPY: WidgetCopy = {}

const useWidgetCopy = (apiUrl: string | undefined): WidgetCopy => {
  // Kept with the URL it came from, so a changed apiUrl never shows the
  // previous endpoint's text.
  const [fetched, setFetched] = useState<{ url: string; copy: WidgetCopy }>()
  useEffect(() => {
    if (!apiUrl || !SUPPORT_AGENT_PATH.test(apiUrl)) {
      return
    }
    const controller = new AbortController()
    fetch(apiUrl.replace(SUPPORT_AGENT_PATH, "/api/v0/support_widget_text/"), {
      credentials: "omit",
      signal: controller.signal,
    })
      .then((response) => (response.ok ? response.json() : {}))
      .then((data: unknown) => {
        if (controller.signal.aborted || !data || typeof data !== "object") {
          return
        }
        const fields = data as Record<string, unknown>
        const strings: WidgetCopy = {}
        COPY_KEYS.forEach((key) => {
          const value = fields[key]
          if (typeof value === "string" && value.trim()) {
            strings[key] = value.trim()
          }
        })
        if (fields.hide_escalate_button === true) {
          strings.hide_escalate_button = true
        }
        setFetched({ url: apiUrl, copy: strings })
      })
      .catch(() => {})
    return () => controller.abort()
  }, [apiUrl])
  return fetched && fetched.url === apiUrl ? fetched.copy : NO_COPY
}

/**
 * An open card is kept in sessionStorage so it is still open on the next page:
 * the MFEs are separate apps on one host, and moving between them is a full page
 * load. Per tab, so a new tab still starts a new request (a tab the browser
 * duplicates copies it). Removed when the learner closes the card.
 */
type SavedCard = {
  v: 1
  // Another learner in the same tab must not see this one's transcript, which
  // can hold their records. Signed-out learners all look alike, so their
  // cards are not saved.
  owner: string
  savedAt: number
  messages: { role: "user" | "assistant"; content: string }[]
  openingStart?: number
  filed?: boolean
  historyCleared?: boolean
  sentLabels?: { send: string; cancel: string }
  draft?: string
}

// Runs from the last page the card was open on, so it only ends a card left
// behind for a long detour, never one still on screen.
const SAVED_CARD_TTL_MS = 30 * 60 * 1000

const savedCardKey = (apiUrl: string | undefined) =>
  `contact-us-launcher:${apiUrl ?? ""}`

// Storage can be blocked or full; the card must work without it.
const forgetSavedCard = (key: string) => {
  try {
    sessionStorage.removeItem(key)
  } catch {
    // Nothing saved to remove.
  }
}

const writeSavedCard = (key: string, card: SavedCard) => {
  try {
    sessionStorage.setItem(key, JSON.stringify(card))
  } catch {
    // The card works for this page; it just won't follow to the next.
  }
}

const readSavedAt = (key: string): unknown => {
  try {
    return JSON.parse(sessionStorage.getItem(key) ?? "null")?.savedAt
  } catch {
    return undefined
  }
}

const isSavedMessage = (message: unknown) => {
  const { role, content } = (message ?? {}) as Record<string, unknown>
  return (
    (role === "user" || role === "assistant") && typeof content === "string"
  )
}

const readSavedCard = (key: string, owner: string): SavedCard | null => {
  try {
    const raw = sessionStorage.getItem(key)
    if (raw === null) {
      return null
    }
    const saved = JSON.parse(raw)
    if (
      saved?.v === 1 &&
      saved.owner === owner &&
      typeof saved.savedAt === "number" &&
      Date.now() - saved.savedAt < SAVED_CARD_TTL_MS &&
      Array.isArray(saved.messages) &&
      saved.messages.every(isSavedMessage)
    ) {
      return saved
    }
  } catch {
    // Unreadable: forget it below.
  }
  forgetSavedCard(key)
  return null
}

const CONFIRM_CLOSE_TEXT = "Your request hasn't been sent yet. Close anyway?"

// Nothing else on the way in says what this card does.
const GREETING = [
  {
    role: "assistant" as const,
    content:
      "Tell us what's on your mind: a question, a problem, or feedback. " +
      "It all goes to our support team.",
  },
]

// First fixed-position component in the library. zIndex.fab (1050) keeps it
// under the MUI Drawer (1200) and Modal (1300) rather than over them. The
// exception is the full-screen mobile card, which is raised to modal level
// below the sm breakpoint (see PopoverCard).
//
// Labelled by default, per product direction on mitodl/hq#13712. Below sm the
// text is hidden and it falls back to a round icon, still named by aria-label.
const LAUNCHER_DIAMETER = "56px"

// The ring keeps the button visible on red and dark page sections. It lives in
// the shadow so the hover state below can restate it without a border shift.
const launcherShadow = (white: string) =>
  `0 0 0 2px ${white}, 0 6px 20px rgba(0, 0, 0, 0.16)`

// Shared between the icon-only circle and the labelled pill below: both float
// in the same corner and hide (rather than unmount, so focus can return to
// them on close) while the card covers them.
const launcherPositionStyles = (theme: {
  zIndex: { fab: number }
  custom: { colors: { white: string } }
}) => ({
  position: "fixed" as const,
  bottom: CARD_INSET,
  right: CARD_INSET,
  zIndex: theme.zIndex.fab,
  boxShadow: launcherShadow(theme.custom.colors.white),
  // Button's own hover style drops the shadow, and the ring with it.
  "&&:hover": {
    boxShadow: launcherShadow(theme.custom.colors.white),
  },
  "&[data-open]": {
    visibility: "hidden" as const,
  },
})

const LauncherIconButton = styled(ActionButton)(({ theme }) => ({
  ...launcherPositionStyles(theme),
  width: LAUNCHER_DIAMETER,
  height: LAUNCHER_DIAMETER,
}))

// edge="circular" on Button (unlike ActionButton) clips to a pill rather than
// a circle once there's text content driving the width.
const LauncherLabelButton = styled(Button)(({ theme }) => ({
  ...launcherPositionStyles(theme),
  height: LAUNCHER_DIAMETER,
  // Below sm the text is hidden, so fall back to the icon-only circle.
  [theme.breakpoints.down("sm")]: {
    width: LAUNCHER_DIAMETER,
    minWidth: 0,
    padding: 0,
    justifyContent: "center",
    "& > :first-of-type": { margin: 0 },
  },
}))

const LauncherText = styled.span(({ theme }) => ({
  [theme.breakpoints.down("sm")]: { display: "none" },
}))

const ConfirmBackdrop = styled.div(({ theme }) => ({
  position: "absolute",
  inset: 0,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: "24px",
  backgroundColor: "rgba(0, 0, 0, 0.4)",
  zIndex: 1,
  boxSizing: "border-box",
  "& > div": {
    backgroundColor: theme.custom.colors.white,
    borderRadius: "8px",
    padding: "24px",
    display: "flex",
    flexDirection: "column",
    gap: "16px",
    maxWidth: "320px",
  },
  "& p": { margin: 0 },
  "& .actions": { display: "flex", gap: "8px", justifyContent: "flex-end" },
}))

const cardEnter = keyframes({
  from: { opacity: 0, transform: "translateY(8px)" },
  to: { opacity: 1, transform: "translateY(0)" },
})

const PopoverCard = styled.div(({ theme }) => ({
  position: "fixed",
  bottom: CARD_INSET,
  right: CARD_INSET,
  width: "560px",
  height: "720px",
  // 72px keeps the card clear of a host's fixed header, such as mit-learn's.
  maxHeight: `calc(100vh - 2 * ${CARD_INSET} - 72px)`,
  display: "flex",
  flexDirection: "column",
  overflow: "hidden",
  boxSizing: "border-box",
  backgroundColor: theme.custom.colors.white,
  borderRadius: "8px",
  boxShadow: "0 0 35px rgba(0, 0, 0, 0.25)",
  zIndex: theme.zIndex.fab + 1,
  animation: `${cardEnter} 250ms ease-in-out`,
  "@media (prefers-reduced-motion: reduce)": {
    animation: "none",
  },
  [theme.breakpoints.down("sm")]: {
    inset: 0,
    width: "auto",
    height: "auto",
    maxHeight: "none",
    borderRadius: 0,
    // Covering the viewport makes the card's own header the only way out, so it
    // has to outrank a host's fixed AppBar (1100) that would otherwise paint
    // over the Close button. No Escape key on a phone to fall back on.
    zIndex: theme.zIndex.modal,
  },
}))

// AiDrawer's slot container is padded for a 900px drawer; 560px needs less.
const CardBody = styled(AiDrawer)({
  "&&": {
    flex: 1,
    minHeight: 0,
    overflowY: "auto",
    padding: "0 16px",
    // AiDrawer's sticky header has its own z-index; without this it paints
    // above the close confirmation's backdrop and stays undimmed.
    isolation: "isolate",
  },
})

const ContactUsLauncher: React.FC<ContactUsLauncherProps> = ({
  settings,
  label,
  showLabel = true,
  escalateLabel,
  className,
}) => {
  const { t } = useTranslation()
  const composerSend = t(TRANSLATION_KEYS.aiChat.send)
  const fetchedCopy = useWidgetCopy(settings.chat?.apiUrl)
  const copy = React.useMemo(
    () => withUsableCopy(fetchedCopy, composerSend),
    [fetchedCopy, composerSend],
  )
  const launcherLabel = label ?? copy.launcher_label ?? "AskTIM Support"
  const [open, setOpen] = useState(false)
  const [openedViaKeyboard, setOpenedViaKeyboard] = useState(false)
  const [confirmingClose, setConfirmingClose] = useState(false)
  const confirmTextId = React.useId()

  const theme = useTheme()
  const fullScreen = useMediaQuery(theme.breakpoints.down("sm"), {
    noSsr: true,
  })

  const cardRef = useRef<HTMLDivElement>(null)
  const launcherRef = useRef<HTMLButtonElement>(null)
  const wasOpen = useRef(false)
  const conversationStarted = useRef(false)
  // Set once a reply reports the ticket was filed; cleared by the next send.
  const filed = useRef(false)
  // True from the Send press until its reply ends: the ticket may be filed by
  // then even though the reply hasn't said so yet.
  const filing = useRef(false)
  const focusBeforeConfirm = useRef<HTMLElement | null>(null)
  const confirmRef = useRef<HTMLDivElement>(null)
  const cardSession = useRef(0)
  const historyCleared = useRef(false)
  // A ref so transformBody sees the press without waiting for a re-render.
  // Cleared on read: learn-ai blanks every escalated turn's message.
  const escalating = useRef(false)
  // Same, for Send: a stored press would approve every later turn.
  const confirming = useRef(false)
  // Where this opening's messages start. A host chatId restores the last
  // visit's transcript, and its reply-to must not carry into a new request.
  const openingStart = useRef(0)
  const cancelling = useRef(false)
  // Refs so transformBody, kept stable, reads the labels on screen at send.
  const shownLabels = useRef({ send: SEND_LABEL, cancel: CANCEL_LABEL })
  shownLabels.current = {
    send: copy.send_label ?? SEND_LABEL,
    cancel: copy.cancel_label ?? CANCEL_LABEL,
  }
  // The labels carried by the last request that got a reply. learn-ai's
  // review footer names these, so the review's chips show them even if newer
  // copy has landed since, or a later send failed.
  const pendingLabels = useRef({ send: SEND_LABEL, cancel: CANCEL_LABEL })
  const [sentLabels, setSentLabels] = useState<{
    send: string
    cancel: string
  }>()

  const storageKey = savedCardKey(settings.chat?.apiUrl)
  const requester = settings.chat?.requestBody
  const owner = String(requester?.user_username ?? requester?.user_email ?? "")
  // Kept whole so each write only has to name the fields it changes.
  const savedCard = useRef<SavedCard | null>(null)
  // A reply can finish after the host unmounted this launcher. It is still
  // saved unless something has changed the saved card since: a newer launcher
  // saved over it, or the learner closed it there.
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const saveCard = useCallback(
    (changes: Partial<SavedCard>) => {
      if (
        !owner ||
        (!mounted.current &&
          readSavedAt(storageKey) !== savedCard.current?.savedAt)
      ) {
        return
      }
      savedCard.current = {
        messages: [],
        ...savedCard.current,
        ...changes,
        v: 1,
        owner,
        savedAt: Date.now(),
      }
      writeSavedCard(storageKey, savedCard.current)
    },
    [storageKey, owner],
  )
  // Its transcript and draft seed the card it reopens, and only that one.
  const [restoredCard, setRestoredCard] = useState<SavedCard | null>(null)
  // The last send's reply never reached the saved card. learn-ai may have
  // applied that turn, so the review on screen may be stale until a reply.
  const [unanswered, setUnanswered] = useState(false)
  const restoreChecked = useRef(false)
  // After mount rather than in the first render: a server render can't read
  // storage, so the markup it sent is a closed card.
  useEffect(() => {
    if (restoreChecked.current) {
      return
    }
    restoreChecked.current = true
    const saved = readSavedCard(storageKey, owner)
    if (!saved) {
      return
    }
    savedCard.current = saved
    conversationStarted.current = saved.messages.some((m) => m.role === "user")
    historyCleared.current = saved.historyCleared ?? false
    filed.current = saved.filed ?? false
    openingStart.current = saved.openingStart ?? 0
    setSentLabels(saved.sentLabels)
    setRestoredCard(saved)
    setUnanswered(saved.messages[saved.messages.length - 1]?.role === "user")
    setOpen(true)
  }, [storageKey, owner])

  // A host can learn that someone else signed in without a page load, and the
  // open card is still the last learner's. Losing the requester alone doesn't
  // close it, so a card opened before the learner was known survives sign-in.
  const cardOwner = useRef(owner)
  useEffect(() => {
    if (!owner) {
      return
    }
    if (cardOwner.current && cardOwner.current !== owner) {
      setOpen(false)
    }
    cardOwner.current = owner
  }, [owner])

  // Opening hides the launcher and moves focus to the card's heading, whose
  // outline AiDrawer suppresses unless openedViaKeyboard is set, so a keyboard
  // open needs the ring back (WCAG 2.4.7). Enter and Space fire a click with
  // detail 0; a pointer click reports 1 or more.
  const onLauncherClick = useCallback(
    (event: React.MouseEvent<HTMLButtonElement>) => {
      setOpenedViaKeyboard(event.detail === 0)
      setOpen(true)
      savedCard.current = null
      saveCard({})
    },
    [saveCard],
  )

  /**
   * learn-ai's ChatRequestSerializer takes a single `message`, so the Vercel
   * messages array has to be collapsed before it is sent. clear_history starts a
   * new thread for the first send of a card session: the thread cookie outlives
   * the card, and the support bot files one ticket per thread, so a returning
   * learner would otherwise be read back the reference from their last visit.
   * Closing and reopening the card is how a learner starts another request on
   * purpose (see the reset below). Within one open card, later sends continue
   * that thread until a reply says it was filed.
   *
   * The flag flips here, before the request goes out, rather than once a reply
   * comes back: learn-ai sets the thread cookie as soon as it answers, even if
   * the stream is then cut off before the client sees it finish, so a retry
   * that cleared history again could abandon a thread that already got a
   * ticket filed and have the support bot file a second one.
   *
   * The cost is the mirror case, which this deliberately accepts: if a learner
   * already has a live thread cookie and the very first send dies before
   * reaching learn-ai, the clear_history it carried never ran, and the retry
   * sends false against the thread that cookie still names. One boolean cannot
   * tell that apart from "learn-ai answered and the stream dropped", since
   * neither reaches the client. Filing one ticket against a stale thread beats
   * filing two against a live one, so the flag favours the latter.
   */
  const hostPageUrl = settings.chat?.requestBody?.page_url

  const transformBody = useCallback(
    (messages: AiChatMessage[]) => {
      conversationStarted.current = true
      // Skips replies with no metadata: learn-ai's throttle text has none and
      // never reached a thread.
      const replyData = messages
        .map((m, index) => ({
          index,
          data: m.role === "assistant" ? extractCommentsData(m.content) : null,
        }))
        .filter(({ data }) => data && Object.keys(data).length > 0)
        .reverse()
      const lastData = replyData[0]?.data
      // A filed thread files nothing more, so the next request needs its own.
      // Safe to repeat on a retry: nothing files on a thread's first turn.
      const clearHistory = !historyCleared.current || Boolean(lastData?.filed)
      if (!historyCleared.current) {
        openingStart.current = messages.length - 1
      }
      // The address a filed thread used. A new thread starts with empty state,
      // so without this a learner with no session is asked for it again.
      const replyToEmail = replyData.find(
        ({ index, data }) => index >= openingStart.current && data?.user_email,
      )?.data?.user_email
      filed.current = false
      historyCleared.current = true
      const labels = shownLabels.current
      pendingLabels.current = labels
      const escalate = escalating.current
      escalating.current = false
      const confirm = confirming.current
      confirming.current = false
      const cancel = cancelling.current
      cancelling.current = false
      // learn-ai decides on these words, so a chip press sends them whatever
      // label the admin gave the chip.
      let message = messages[messages.length - 1].content
      if (confirm) {
        message = SEND_LABEL
      } else if (cancel) {
        message = CANCEL_LABEL
      } else if (escalate) {
        message = ESCALATE_LABEL
      }
      filing.current = confirm
      saveCard({
        messages: messages.flatMap(({ role, content }) =>
          role === "user" || role === "assistant" ? [{ role, content }] : [],
        ),
        openingStart: openingStart.current,
        filed: false,
        historyCleared: true,
        draft: undefined,
      })
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
      return {
        // Read at send, not at mount: a host that routes client-side changes the
        // URL under a card that init() only ever renders once.
        page_url: hostPageUrl ?? window.location.href,
        ...(timeZone && { time_zone: timeZone }),
        message,
        clear_history: clearHistory,
        // learn-ai prefers a signed-in session and the thread's own address.
        ...(replyToEmail && { user_email: replyToEmail }),
        // learn-ai names these in the replies that mention the buttons.
        send_label: labels.send,
        cancel_label: labels.cancel,
        // Omitted when false so ordinary turns are unchanged on the wire.
        ...(escalate && { escalate: true }),
        ...(confirm && { confirm: true }),
        ...(cancel && { cancel: true }),
      }
    },
    [hostPageUrl, saveCard],
  )

  // The entry screen has room for a heading and nothing else, so the greeting
  // is a message in the thread instead. useChat shows a changed initialMessages
  // only until the first send, so a greeting that arrives late shows up before
  // the learner writes and never rewrites a conversation. It is a default, so a host that sets
  // its own (a translated greeting) still wins.
  const cardSettings = React.useMemo(
    () => ({
      badge: copy.badge ?? CARD_BADGE,
      ...settings,
      title: CARD_TITLE,
      chat: {
        initialMessages: copy.greeting
          ? [{ role: "assistant" as const, content: copy.greeting }]
          : GREETING,
        placeholder: copy.placeholder ?? INPUT_PLACEHOLDER,
        ...settings.chat,
        // The conversation the learner had on the last page beats any greeting.
        ...(restoredCard && restoredCard.messages.length > 0
          ? { initialMessages: restoredCard.messages }
          : {}),
        ...(restoredCard?.draft ? { initialInput: restoredCard.draft } : {}),
      },
    }),
    [settings, copy, restoredCard],
  )

  const readDraft = useCallback(
    () =>
      cardRef.current?.querySelector<HTMLTextAreaElement>(
        "textarea, input[type='text']",
      )?.value ?? "",
    [],
  )
  const hasDraft = useCallback(() => Boolean(readDraft().trim()), [readDraft])

  // Close button and Escape: a request that was started but not filed asks
  // first, since closing wipes it and nothing reaches support.
  const requestClose = useCallback(() => {
    // A typed draft still counts after filing: it is a new request to lose.
    const nothingToLose = (filed.current || filing.current) && !hasDraft()
    if (!nothingToLose && (conversationStarted.current || hasDraft())) {
      focusBeforeConfirm.current = document.activeElement as HTMLElement | null
      setConfirmingClose(true)
      return
    }
    setOpen(false)
  }, [hasDraft])

  // Each open gets its own handler: closing doesn't cancel a request, so a
  // reply can land after the card that sent it is gone and must not touch the
  // refs the next card relies on.
  const onTrackingEvent = React.useMemo(() => {
    const session = open ? cardSession.current : -1
    return (event: TrackingEvent) => {
      if (session !== cardSession.current) {
        return
      }
      if (event.type === TrackingEventType.Error) {
        filing.current = false
      }
      if (event.type === TrackingEventType.Response) {
        filing.current = false
        setSentLabels(pendingLabels.current)
        setUnanswered(false)
        const reply = String(event.data?.value ?? "")
        filed.current = Boolean(extractCommentsData(reply)?.filed)
        saveCard({
          messages: [
            ...(savedCard.current?.messages ?? []),
            { role: "assistant", content: reply },
          ],
          filed: filed.current,
          sentLabels: pendingLabels.current,
        })
      }
    }
  }, [open, saveCard])

  const keepChatting = useCallback(() => {
    // An inert element can't take focus, so lift it before focusing.
    cardRef.current?.firstElementChild?.removeAttribute("inert")
    setConfirmingClose(false)
    const previous = focusBeforeConfirm.current
    previous?.focus()
    // Right after Send the old target is disabled or body, which can't take it.
    if (!previous || document.activeElement !== previous) {
      cardRef.current
        ?.querySelector<HTMLElement>("textarea, input[type='text']")
        ?.focus()
    }
  }, [])

  // Desktop leaves the page behind interactive, so wrap Tab inside the dialog.
  const trapConfirmTab = useCallback((event: KeyboardEvent) => {
    const buttons = confirmRef.current?.querySelectorAll("button")
    if (!buttons?.length) {
      return
    }
    const first = buttons[0]
    const last = buttons[buttons.length - 1]
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }, [])

  // The card behind the confirmation must not take Tab or screen reader focus.
  useEffect(() => {
    const body = cardRef.current?.firstElementChild
    if (!confirmingClose || !body) {
      return
    }
    body.setAttribute("inert", "")
    confirmRef.current
      ?.querySelector<HTMLElement>("[data-keep-chatting]")
      ?.focus()
    return () => body.removeAttribute("inert")
  }, [confirmingClose])

  // No click outside closes the card: a click on the host page is often its own
  // navigation, and the card stays until the learner closes it.
  useEffect(() => {
    if (!open) {
      return
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Tab" && confirmingClose) {
        trapConfirmTab(event)
        return
      }
      if (event.key !== "Escape") {
        return
      }
      // Escape aimed at a host dropdown or autofill must not take the card with
      // it. Body counts as ours only with nothing to lose: sending disables the
      // Send button that had focus, so focus lands on body with the card still
      // the only thing on screen, but so does a click on the page mid-draft.
      const focused = document.activeElement
      const inCard = Boolean(focused && cardRef.current?.contains(focused))
      if (confirmingClose) {
        // A click on the backdrop leaves focus on body, which is still ours.
        if (inCard || !focused || focused === document.body) {
          keepChatting()
        }
        return
      }
      const strayButHarmless =
        (!focused || focused === document.body) && !hasDraft()
      if (!inCard && !strayButHarmless) {
        return
      }
      requestClose()
    }
    document.addEventListener("keydown", onKeyDown)
    return () => {
      document.removeEventListener("keydown", onKeyDown)
    }
  }, [
    open,
    hasDraft,
    requestClose,
    confirmingClose,
    keepChatting,
    trapConfirmTab,
  ])

  // The full-screen card covers everything, so the page behind it is inerted
  // rather than left for a screen reader or Tab to wander into. Browsers skip
  // inert content, so this is also what keeps focus in the card.
  useEffect(() => {
    if (!open || !fullScreen) {
      return
    }
    const card = cardRef.current
    // init({ container }) renders into the host's own element, so the page
    // behind is the siblings of every ancestor up to body, not body's children.
    const hidden: HTMLElement[] = []
    for (
      let node = card as Element | null;
      node && node !== document.body;
      node = node.parentElement
    ) {
      const siblings = Array.from(node.parentElement?.children ?? [])
      hidden.push(
        ...siblings.filter(
          (element): element is HTMLElement =>
            element !== node &&
            element instanceof HTMLElement &&
            !element.hasAttribute(KEEP_INTERACTIVE) &&
            // Clearing this on close would hand back interactivity the host
            // had deliberately taken away.
            !element.hasAttribute("inert"),
        ),
      )
    }
    hidden.forEach((element) => element.setAttribute("inert", ""))
    const hostOverflow = document.body.style.overflow
    document.body.style.overflow = "hidden"
    return () => {
      hidden.forEach((element) => element.removeAttribute("inert"))
      document.body.style.overflow = hostOverflow
    }
  }, [open, fullScreen])

  // Runs after the re-render that makes the launcher visible again (WCAG 2.4.3).
  useEffect(() => {
    if (wasOpen.current && !open) {
      launcherRef.current?.focus()
      // Closing and reopening is how a learner starts another request on
      // purpose, so the next send should clear history again instead of
      // continuing the thread (and ticket) from this visit.
      conversationStarted.current = false
      historyCleared.current = false
      filed.current = false
      filing.current = false
      cardSession.current += 1
      setConfirmingClose(false)
      // Only the learner closing it ends the saved card; a host unmount keeps
      // it for the next page.
      forgetSavedCard(storageKey)
      savedCard.current = null
      setRestoredCard(null)
      setUnanswered(false)
    }
    wasOpen.current = open
  }, [open, storageKey])

  // The draft is saved as it is typed, since a host can unmount the launcher
  // with no page load. pagehide saves too, so leaving a page counts as activity
  // for the expiry.
  useEffect(() => {
    const card = cardRef.current
    if (!open || !card) {
      return
    }
    const saveDraft = () => {
      const draft = readDraft()
      saveCard({ draft: draft.trim() ? draft : undefined })
    }
    // A page back from the back/forward cache holds an older card than the
    // one a later page saved, so only the last page to save may save again.
    const onPageHide = () => {
      if (readSavedAt(storageKey) === savedCard.current?.savedAt) {
        saveDraft()
      }
    }
    card.addEventListener("input", saveDraft)
    window.addEventListener("pagehide", onPageHide)
    return () => {
      card.removeEventListener("input", saveDraft)
      window.removeEventListener("pagehide", onPageHide)
    }
  }, [open, readDraft, saveCard, storageKey])

  return (
    <>
      {showLabel ? (
        <LauncherLabelButton
          ref={launcherRef}
          className={className}
          variant="primary"
          edge="circular"
          size="large"
          startIcon={<RiSparkling2Line />}
          aria-label={launcherLabel}
          onClick={onLauncherClick}
          data-open={open ? "" : undefined}
        >
          <LauncherText>{launcherLabel}</LauncherText>
        </LauncherLabelButton>
      ) : (
        <LauncherIconButton
          ref={launcherRef}
          className={className}
          variant="primary"
          edge="circular"
          size="large"
          aria-label={launcherLabel}
          onClick={onLauncherClick}
          data-open={open ? "" : undefined}
        >
          <RiSparkling2Line />
        </LauncherIconButton>
      )}
      {open ? (
        <PopoverCard
          ref={cardRef}
          role="dialog"
          aria-label={CARD_TITLE}
          aria-modal={fullScreen || undefined}
        >
          <CardBody
            variant="slot"
            open
            // On desktop the page behind stays usable, and the card stays open
            // when the learner goes to it; trapping Tab would leave the
            // keyboard no way across. Full screen needs no trap
            // either, since the inert page behind already keeps Tab in the card.
            trapFocus={false}
            openedViaKeyboard={openedViaKeyboard}
            // A restored card opens on page load, not on a click, and the
            // learner may already be typing in the page. Full screen still
            // takes focus: the page behind it is inert.
            focusOnOpen={!restoredCard || fullScreen}
            onClose={requestClose}
            onTrackingEvent={onTrackingEvent}
            settings={cardSettings}
            transformBody={transformBody}
            escalation={
              copy.hide_escalate_button
                ? undefined
                : {
                    label:
                      escalateLabel ?? copy.escalate_label ?? ESCALATE_LABEL,
                  }
            }
            onEscalate={() => {
              escalating.current = true
            }}
            messageActions={(message) =>
              !unanswered && message.data?.awaiting_send
                ? [
                    {
                      id: "send",
                      label: (sentLabels ?? shownLabels.current).send,
                      onPress: () => {
                        confirming.current = true
                      },
                    },
                    {
                      id: "cancel",
                      label: (sentLabels ?? shownLabels.current).cancel,
                      onPress: () => {
                        cancelling.current = true
                      },
                    },
                  ]
                : []
            }
          />
          {confirmingClose ? (
            <ConfirmBackdrop>
              <div
                role="alertdialog"
                aria-modal
                aria-label="Close request?"
                aria-describedby={confirmTextId}
                ref={confirmRef}
              >
                <p id={confirmTextId}>{CONFIRM_CLOSE_TEXT}</p>
                <div className="actions">
                  <Button
                    variant="secondary"
                    size="small"
                    onClick={() => setOpen(false)}
                  >
                    Close anyway
                  </Button>
                  <Button
                    variant="primary"
                    size="small"
                    data-keep-chatting
                    onClick={keepChatting}
                  >
                    Keep chatting
                  </Button>
                </div>
              </div>
            </ConfirmBackdrop>
          ) : null}
        </PopoverCard>
      ) : null}
    </>
  )
}

export { ContactUsLauncher, KEEP_INTERACTIVE }
export type { ContactUsLauncherProps }
