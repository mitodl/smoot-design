import * as React from "react"
import { useEffect, useRef, useState, useCallback } from "react"
import type { FC } from "react"
import styled from "@emotion/styled"
import Typography from "@mui/material/Typography"
import classNames from "classnames"
import {
  RiSendPlaneFill,
  RiStopFill,
  RiThumbUpLine,
  RiThumbDownLine,
  RiThumbUpFill,
  RiThumbDownFill,
} from "@remixicon/react"
import { Input, AdornmentButton } from "../Input/Input"
import type { AiChatDisplayProps, AiChatMessage, AiChatProps } from "./types"
import { EntryScreen } from "./EntryScreen"
import { ScrollSnap } from "../ScrollSnap/ScrollSnap"
import { SrAnnouncer } from "../SrAnnouncer/SrAnnouncer"
import { VisuallyHidden } from "../VisuallyHidden/VisuallyHidden"
import { Alert } from "../Alert/Alert"
import { ChatTitle } from "./ChatTitle"
import { AiChatProvider, useAiChat } from "./AiChatContext"
import { useScrollSnap } from "../ScrollSnap/useScrollSnap"
import type { Message } from "@ai-sdk/react"
import Markdown from "./Markdown"
import EllipsisIcon from "./EllipsisIcon"
import { SimpleSelectField } from "../SimpleSelect/SimpleSelect"
import { useFetch } from "./utils"
import { SelectChangeEvent } from "@mui/material/Select"
import type { MathJax3Config } from "better-react-mathjax"
import { MathJaxContext } from "better-react-mathjax"
import deepmerge from "@mui/utils/deepmerge"
import { ActionButton } from "../Button/ActionButton"
import { Tooltip } from "../Tooltip/Tooltip"
import {
  useTranslation,
  TRANSLATION_KEYS,
} from "../../contexts/TranslationContext"
import { stripMarkdown } from "../../utils/string"

const ConditionalMathJaxWrapper: React.FC<{
  useMathJax: boolean
  config?: MathJax3Config
  children: React.ReactNode
}> = ({ useMathJax, config = {}, children }) => {
  if (!useMathJax) {
    return <>{children}</>
  }

  return (
    <MathJaxContext
      config={deepmerge(
        {
          startup: {
            typeset: false,
          },
          loader: { load: ["[tex]/boldsymbol"] },
          tex: {
            packages: { "[+]": ["boldsymbol"] },
          },
        },
        config,
      )}
    >
      {children}
    </MathJaxContext>
  )
}

const classes = {
  root: "MitAiChat--root",
  title: "MitAiChat--title",
  entryScreenContainer: "MitAiChat--entryScreenContainer",
  conversationStarter: "MitAiChat--conversationStarter",
  chatScreenContainer: "MitAiChat--chatScreenContainer",
  messagesContainer: "MitAiChat--messagesContainer",
  messageRow: "MitAiChat--messageRow",
  messageRowUser: "MitAiChat--messageRowUser",
  messageRowAssistant: "MitAiChat--messageRowAssistant",
  message: "MitAiChat--message",
  input: "MitAiChat--input",
  bottomSection: "MitAiChat--bottomSection",
}

const Container = styled.div()

const ChatScreen = styled.div<{ externalScroll: boolean }>(
  ({ externalScroll, theme }) => ({
    padding: "16px 32px 0",
    [theme.breakpoints.down("md")]: {
      padding: "16px 16px 0",
    },
    boxSizing: "border-box",
    background: "white",
    position: "absolute",
    bottom: 0,
    top: 0,
    left: 0,
    right: 0,
    zIndex: 1,
    ...(externalScroll && {
      padding: "0 32px",
      [theme.breakpoints.down("md")]: {
        padding: "0 16px",
      },
    }),
  }),
)

const ChatContainer = styled.div<{ externalScroll: boolean }>(
  ({ externalScroll }) => ({
    width: "100%",
    height: externalScroll ? "auto" : "100%",
    minHeight: externalScroll ? "100%" : "auto",
    display: "flex",
    flexDirection: "column",
  }),
)

const AssignmentSelect = styled(SimpleSelectField)({
  width: "295px",
  "> div": {
    width: "inherit",
  },
  label: {
    display: "none",
  },
})

const MessagesContainer = styled(ScrollSnap)<{ externalScroll: boolean }>(
  ({ externalScroll }) => ({
    display: "flex",
    flexDirection: "column",
    flex: 1,
    padding: "14px 0",
    overflow: externalScroll ? "visible" : "auto",
    gap: "16px",
    [`> .${classes.messageRowAssistant}:first-child`]: {
      marginTop: "16px",
    },
  }),
)

const MessageRow = styled.div({
  display: "flex",
  width: "100%",
  gap: "10px",
  [`&.${classes.messageRowUser}`]: {
    flexDirection: "row-reverse",
  },
  "> *": {
    minWidth: 0,
  },
  position: "relative",
})

const Message = styled.div(({ theme }) => ({
  color: theme.custom.colors.darkGray2,
  backgroundColor: theme.custom.colors.white,
  ...theme.typography.body2,
  // A URL or error code has nowhere to break, so without this it runs off the
  // side and is clipped - there is no horizontal scrollbar to chase it with.
  overflowWrap: "break-word",
  "p:first-of-type": {
    marginTop: 0,
  },
  "p:last-of-type": {
    marginBottom: 0,
  },
  "ol,ul": {
    paddingInlineStart: "16px",
    margin: "12px 0 12px 4px",
  },
  "ol > li, ul > li": {
    margin: "12px 0",
    "ol,ul": {
      margin: "12px 0 12px 4px",
    },
    li: {
      margin: "6px 0",
    },
  },
  ul: {
    paddingInlineStart: 0,
    "> li": {
      listStyleType: "none",
      position: "relative",
      "&::before": {
        content: '"–"',
        position: "absolute",
        left: 0,
        color: "#888",
        marginRight: "8px",
      },
      paddingLeft: "16px",
    },
  },
  "ol + ul": {
    marginLeft: "24px",
    li: {
      margin: "6px 0",
    },
  },
  a: {
    color: theme.custom.colors.red,
    fontWeight: "normal",
  },
  // The support bot sends the request it will file as a blockquote.
  blockquote: {
    margin: "0 0 12px",
    padding: "12px 16px",
    border: `1px solid ${theme.custom.colors.lightGray2}`,
    borderRadius: "8px",
    backgroundColor: theme.custom.colors.lightGray1,
  },
  // p:last-of-type drops the paragraph's bottom margin, so space the quote here.
  "p + blockquote": {
    marginTop: "12px",
  },
  borderRadius: "12px",
  [`.${classes.messageRowUser} &`]: {
    padding: "12px 16px",
    borderRadius: "8px 0px 8px 8px",
    backgroundColor: theme.custom.colors.lightGray1,
  },
  "a:has(sup)": {
    textDecoration: "none",
    fontSize: "0.83em",
  },
}))

const StarterContainer = styled.div({
  alignSelf: "flex-end",
  alignItems: "end",
  display: "flex",
  flexDirection: "column",
  gap: "12px",
})

const Starter = styled.button(({ theme }) => ({
  border: `1px solid ${theme.custom.colors.lightGray2}`,
  backgroundColor: theme.custom.colors.white,
  padding: "8px 16px",
  ...theme.typography.body3,
  cursor: "pointer",
  boxSizing: "border-box",
  "&:hover": {
    color: theme.custom.colors.white,
    backgroundColor: theme.custom.colors.silverGrayDark,
    borderColor: "transparent",
  },
  borderRadius: "8px",
}))

const StyledSendButton = styled(RiSendPlaneFill)(({ theme }) => ({
  fill: theme.custom.colors.red,
}))

const StyledStopButton = styled(RiStopFill)(({ theme }) => ({
  fill: theme.custom.colors.red,
}))

const BottomSection = styled.div<{ externalScroll: boolean }>(
  ({ externalScroll, theme }) => ({
    padding: "12px 0 16px",
    ...(externalScroll && {
      position: "sticky",
      bottom: 0,
      background: theme.custom.colors.white,
    }),
    "button:focus-visible": {
      outlineOffset: "-1px",
      borderRadius: "7px",
    },
  }),
)

const Disclaimer = styled(Typography)(({ theme }) => ({
  color: theme.custom.colors.silverGrayDark,
  marginTop: "16px",
  textAlign: "center",
}))

const StyledEllipsisIcon = styled(EllipsisIcon)(({ theme }) => ({
  ellipse: {
    fill: theme.custom.colors.darkGray2,
  },
  width: "24px",
  height: "24px",
}))

const FeedbackRowContainer = styled.div({
  display: "flex",
  gap: "4px",
  margin: "16px 0 10px 0",
})

const FeedbackButton = styled(ActionButton)(({ theme }) => ({
  borderRadius: "8px",
  ":hover:not(:disabled)": {
    backgroundColor: theme.custom.colors.lightGray2,
  },
  svg: {
    fill: theme.custom.colors.darkGray1,
  },
}))

const ChipRow = styled.div({
  display: "flex",
  flexWrap: "wrap",
  gap: "8px",
  margin: "12px 0 2px",
})

const PinnedChipRow = styled(ChipRow)({
  margin: "0 0 12px",
})

const EscalateChip = styled(Starter)(({ theme }) => ({
  color: theme.custom.colors.darkGray2,
}))

const hasMessageError = (message: AiChatMessage): boolean => {
  const errorMessage = message.data?.error?.message

  if (typeof errorMessage !== "string") {
    return false
  }

  return errorMessage.trim().length > 0
}

const FeedbackButtons: FC<{ message: AiChatMessage }> = ({ message }) => {
  const { submitFeedback } = useAiChat()
  const { t } = useTranslation()
  const [feedback, setFeedback] = useState<"like" | "dislike" | "">("")

  const onFeedback = useCallback(
    (newFeedback: "like" | "dislike") => () => {
      if (feedback === newFeedback) {
        setFeedback("")
        submitFeedback?.(message.id, "")
      } else {
        setFeedback(newFeedback)
        submitFeedback?.(message.id, newFeedback)
      }
    },
    [message.id, feedback, submitFeedback],
  )

  if (
    hasMessageError(message) ||
    !message.data?.checkpoint_pk ||
    !message.data?.thread_id
  ) {
    return null
  }

  return (
    <FeedbackRowContainer>
      <Tooltip title={t(TRANSLATION_KEYS.aiChat.feedbackGood)}>
        <FeedbackButton
          variant="text"
          size="small"
          onClick={onFeedback("like")}
          aria-label={t(TRANSLATION_KEYS.aiChat.feedbackGood)}
          aria-pressed={feedback === "like"}
        >
          {feedback === "like" ? <RiThumbUpFill /> : <RiThumbUpLine />}
        </FeedbackButton>
      </Tooltip>
      <Tooltip title={t(TRANSLATION_KEYS.aiChat.feedbackBad)}>
        <FeedbackButton
          variant="text"
          size="small"
          onClick={onFeedback("dislike")}
          aria-label={t(TRANSLATION_KEYS.aiChat.feedbackBad)}
          aria-pressed={feedback === "dislike"}
        >
          {feedback === "dislike" ? <RiThumbDownFill /> : <RiThumbDownLine />}
        </FeedbackButton>
      </Tooltip>
    </FeedbackRowContainer>
  )
}

const AiChatDisplay: FC<AiChatDisplayProps> = ({
  conversationStarters,
  askTimTitle,
  entryScreenEnabled = true,
  entryScreenTitle,
  srLoadingMessages,
  placeholder = "",
  className,
  scrollElement,
  ref,
  useMathJax = false,
  mathJaxConfig,
  onSubmit,
  escalation,
  onEscalate,
  messageActions,
  problemSetListUrl,
  problemSetInitialMessages,
  problemSetEmptyMessages,
  ...others // Could contain data attributes
}) => {
  const { t } = useTranslation()
  const messagesContainerRef = useRef<HTMLDivElement>(null)
  const chatScreenRef = useRef<HTMLDivElement>(null)
  const promptInputRef = useRef<HTMLDivElement>(null)
  const { response: problemSetListResponse } = useFetch<{
    problem_set_titles: string[]
  }>(problemSetListUrl)
  const [needsProblemSet, setNeedsProblemSet] = useState(!!problemSetListUrl)

  const {
    messages,
    input,
    handleInputChange,
    handleSubmit,
    append,
    isLoading,
    stop,
    error,
    initialMessages,
    status,
    additionalBody,
    setMessages,
    setAdditionalBody,
  } = useAiChat()

  const [messagesContainerElement, setMessagesContainerElement] =
    useState<HTMLDivElement | null>(null)

  useScrollSnap({
    scrollElement: scrollElement || messagesContainerElement,
    contentElement: scrollElement ? messagesContainerElement : null,
    threshold: 200,
  })

  const showEntryScreen =
    entryScreenEnabled &&
    !messages.some(
      (m) => m.role === "user" || ["submitted", "streaming"].includes(status),
    )

  useEffect(() => {
    if (!showEntryScreen) {
      promptInputRef.current
        ?.querySelector("input")
        ?.focus({ preventScroll: true })
    }
  }, [showEntryScreen])

  // The composer is multiline, so MUI renders a textarea, not an input.
  const focusComposer = () => {
    promptInputRef.current
      ?.querySelector("textarea")
      ?.focus({ preventScroll: true })
  }

  // A chip can unmount while focused for reasons other than its own press
  // (a reply starts loading, the host hides the escalation). Removal fires no
  // blur, so this stays true and focus is moved off <body> after the commit.
  const chipHasFocus = useRef(false)
  React.useLayoutEffect(() => {
    if (
      chipHasFocus.current &&
      (!document.activeElement || document.activeElement === document.body)
    ) {
      chipHasFocus.current = false
      focusComposer()
    }
  })

  useEffect(() => {
    if (
      problemSetListResponse &&
      !problemSetListResponse.problem_set_titles?.length
    ) {
      if (problemSetEmptyMessages) {
        setMessages(
          problemSetEmptyMessages.map((message, i) => ({
            id: `initial-${i}`,
            ...message,
          })),
        )
      } else {
        setMessages([
          {
            id: "initial-0",
            role: "assistant",
            content: t(TRANSLATION_KEYS.aiChat.noAssignmentsMessage),
          },
        ])
      }
    }
  }, [problemSetListResponse, problemSetEmptyMessages, setMessages, t])

  const showStarters = messages.length === (initialMessages?.length || 0)

  // The greeting counts; a failed send that leaves the user's message last
  // doesn't move it.
  const lastAssistantIndex = messages.reduce(
    (last, message, index) => (message.role === "assistant" ? index : last),
    -1,
  )

  const waiting =
    !showStarters && !error && messages[messages.length - 1]?.role === "user"
  const stoppable = isLoading && messages[messages.length - 1]?.role !== "user"

  const scrollToBottom = () => {
    const element = scrollElement || messagesContainerRef.current
    element?.scrollBy({
      behavior: "instant",
      top: element?.scrollHeight,
    })
  }

  const onProblemSetChange = (event: SelectChangeEvent<string | string[]>) => {
    if (problemSetInitialMessages) {
      setMessages(
        problemSetInitialMessages.map((message, i) => ({
          content: message.content?.replace(
            "<title>",
            event.target.value as string,
          ),
          role: message.role,
          id: `initial-${i}`,
        })),
      )
    }
    setNeedsProblemSet(!event.target.value)
    setAdditionalBody?.({ problem_set_title: event.target.value as string })
  }

  const lastMsg = messages[messages.length - 1]

  // Not while loading: a streaming reply's data is still partial.
  const lastActions =
    !isLoading && lastAssistantIndex >= 0
      ? (messageActions?.(messages[lastAssistantIndex] as AiChatMessage) ?? [])
      : []
  // Hidden while loading: append() won't abort the open request, so a press
  // would run two turns at once. A message's own actions replace the offer:
  // they are already its next step.
  const showEscalation =
    !!escalation &&
    !isLoading &&
    lastAssistantIndex >= 0 &&
    lastActions.length === 0

  const renderActions = (
    row: { id?: string; label: string; onPress?: () => void }[],
    Row: typeof ChipRow = ChipRow,
  ) =>
    row.length > 0 ? (
      <Row>
        {row.map((action) => (
          <EscalateChip
            // An id keeps focus on the same chip through a relabel or reorder.
            key={action.id ?? action.label}
            type="button"
            onFocus={() => {
              chipHasFocus.current = true
            }}
            onBlur={() => {
              chipHasFocus.current = false
            }}
            onClick={() => {
              // The chip unmounts on press; keep focus off <body>.
              focusComposer()
              scrollToBottom()
              // Before append() so transformBody sees the flag.
              action.onPress?.()
              append({ role: "user", content: action.label })
            }}
          >
            {action.label}
          </EscalateChip>
        ))}
      </Row>
    ) : null

  const externalScroll = !!scrollElement

  return (
    <Container className={className}>
      {showEntryScreen ? (
        <EntryScreen
          className={classes.entryScreenContainer}
          title={entryScreenTitle}
          placeholder={placeholder}
          conversationStarters={conversationStarters}
          onPromptSubmit={(prompt, meta) => {
            if (prompt.trim() === "") {
              return
            }
            append({ role: "user", content: prompt })
            onSubmit?.(prompt, meta)
          }}
        />
      ) : (
        <ChatScreen
          className={classes.chatScreenContainer}
          data-testid="ai-chat-screen"
          externalScroll={externalScroll}
          ref={chatScreenRef}
        >
          <ChatContainer
            className={classNames(className, classes.root)}
            externalScroll={externalScroll}
            {...others}
          >
            <ChatTitle
              askTimTitle={askTimTitle}
              externalScroll={externalScroll}
              className={classNames(className, classes.title)}
              control={
                problemSetListResponse?.problem_set_titles?.length ? (
                  <AssignmentSelect
                    label={t(TRANSLATION_KEYS.aiChat.assignmentsLabel)}
                    options={[
                      {
                        value: "",
                        label: t(TRANSLATION_KEYS.aiChat.selectAssignment),
                        disabled: true,
                      },
                      ...problemSetListResponse.problem_set_titles.map(
                        (title) => ({
                          value: title,
                          label: title,
                        }),
                      ),
                    ]}
                    value={additionalBody?.problem_set_title ?? ""}
                    onChange={onProblemSetChange}
                  />
                ) : null
              }
            />
            <ConditionalMathJaxWrapper
              useMathJax={useMathJax}
              config={mathJaxConfig}
            >
              <MessagesContainer
                className={classes.messagesContainer}
                externalScroll={externalScroll}
                ref={(el) => {
                  messagesContainerRef.current = el
                  setMessagesContainerElement(el)
                }}
              >
                {messages.map((message: Message, index: number) => {
                  const aiChatMessage = message as AiChatMessage
                  const hasError = hasMessageError(aiChatMessage)

                  return (
                    <MessageRow
                      key={index}
                      data-chat-role={message.role}
                      className={classNames(classes.messageRow, {
                        [classes.messageRowUser]: message.role === "user",
                        [classes.messageRowAssistant]:
                          message.role === "assistant",
                      })}
                    >
                      <Message className={classes.message}>
                        <VisuallyHidden
                          as={message.role === "user" ? "h5" : "h6"}
                        >
                          {message.role === "user"
                            ? t(TRANSLATION_KEYS.aiChat.srYouSaid)
                            : t(TRANSLATION_KEYS.aiChat.srAssistantSaid)}
                        </VisuallyHidden>
                        {message.role === "assistant" && hasError ? (
                          <Alert severity="error" closable>
                            {t(TRANSLATION_KEYS.aiChat.errorHiddenResponse)}
                          </Alert>
                        ) : (
                          <>
                            <Markdown useMathJax={useMathJax}>
                              {message.content}
                            </Markdown>
                            <FeedbackButtons message={aiChatMessage} />
                          </>
                        )}
                        {index === lastAssistantIndex
                          ? renderActions(lastActions)
                          : null}
                      </Message>
                    </MessageRow>
                  )
                })}
                {showStarters ? (
                  <StarterContainer>
                    {conversationStarters?.map((m) => (
                      <Starter
                        className={classes.conversationStarter}
                        key={m.content}
                        onClick={() => {
                          scrollToBottom()
                          append({ role: "user", content: m.content })
                          onSubmit?.(m.content, {
                            source: "conversation-starter",
                          })
                        }}
                      >
                        {m.content}
                      </Starter>
                    ))}
                  </StarterContainer>
                ) : null}
                {waiting ? (
                  <MessageRow
                    className={classNames(
                      classes.messageRow,
                      classes.messageRowAssistant,
                    )}
                    key={"loading"}
                  >
                    <Message>
                      <StyledEllipsisIcon />
                    </Message>
                  </MessageRow>
                ) : null}
                {error ? (
                  <Alert severity="error" closable>
                    {t(TRANSLATION_KEYS.aiChat.errorGeneric)}
                  </Alert>
                ) : null}
              </MessagesContainer>
            </ConditionalMathJaxWrapper>
            <BottomSection
              externalScroll={externalScroll}
              className={classes.bottomSection}
            >
              {showEscalation
                ? renderActions(
                    [
                      {
                        id: "escalation",
                        label: escalation.label,
                        onPress: onEscalate,
                      },
                    ],
                    PinnedChipRow,
                  )
                : null}
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  if (isLoading && stoppable) {
                    stop()
                  }
                  scrollToBottom()
                  handleSubmit(e)
                  onSubmit?.(input, { source: "input" })
                }}
              >
                <Input
                  ref={promptInputRef}
                  fullWidth
                  multiline
                  maxRows={20}
                  size="chat"
                  className={classes.input}
                  placeholder={
                    placeholder || t(TRANSLATION_KEYS.aiChat.askQuestion)
                  }
                  name="message"
                  sx={{ flex: 1 }}
                  value={input}
                  onChange={handleInputChange}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey) {
                      event.preventDefault()
                      if (input.trim() && !isLoading) {
                        const form = event.currentTarget.closest("form")
                        form?.requestSubmit()
                      }
                    }
                  }}
                  inputProps={{
                    // Speech-input users say the label they can see, so the
                    // name has to follow the placeholder (WCAG 2.5.3).
                    "aria-label":
                      placeholder || t(TRANSLATION_KEYS.aiChat.askQuestion),
                  }}
                  disabled={needsProblemSet}
                  endAdornment={
                    isLoading ? (
                      <AdornmentButton
                        aria-label={t(TRANSLATION_KEYS.aiChat.stop)}
                        type="submit"
                        disabled={!stoppable}
                      >
                        <StyledStopButton />
                      </AdornmentButton>
                    ) : (
                      <AdornmentButton
                        type="submit"
                        aria-label={t(TRANSLATION_KEYS.aiChat.send)}
                        disabled={needsProblemSet}
                      >
                        <StyledSendButton />
                      </AdornmentButton>
                    )
                  }
                />
              </form>
              <Disclaimer variant="body3">
                {t(TRANSLATION_KEYS.aiChat.disclaimer)}
              </Disclaimer>
            </BottomSection>
            {/*
             * Separate aria-live region rather than marking the main message
             * area as live. LLM responses are streamed word-by-word; a live
             * region on the message area would announce every token as it
             * arrives, which is very noisy. This region only announces once
             * streaming is complete. Raw markdown is stripped so screen
             * readers don't read "star star bold star star".
             */}
            <SrAnnouncer
              isLoading={isLoading}
              loadingMessages={srLoadingMessages}
              message={
                lastMsg?.role === "assistant" && !isLoading
                  ? stripMarkdown(lastMsg.content)
                  : ""
              }
            />
          </ChatContainer>
        </ChatScreen>
      )}
    </Container>
  )
}

const AiChat: FC<AiChatProps> = ({
  requestOpts,
  initialMessages,
  initialInput,
  chatId,
  parseContent,
  ...displayProps
}) => {
  return (
    <AiChatProvider
      requestOpts={requestOpts}
      chatId={chatId}
      initialMessages={initialMessages}
      initialInput={initialInput}
      parseContent={parseContent}
    >
      <AiChatDisplay {...displayProps} />
    </AiChatProvider>
  )
}

export { AiChatDisplay, AiChat }
