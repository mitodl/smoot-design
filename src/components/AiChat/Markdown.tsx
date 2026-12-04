import * as React from "react"
import { useMemo } from "react"
import ReactMarkdown from "react-markdown"
import rehypeMathjax from "rehype-mathjax/browser"
import remarkMath from "remark-math"
import { MathJax } from "better-react-mathjax"
import remarkSupersub from "remark-supersub"
import { contentHash } from "../../utils/string"

/**
 * Component that provides isolation between React and MathJax DOM manipulation.
 *
 * Seeing errors e.g. Error: Failed to execute 'insertBefore' on 'Node': The node before which the new node is to be inserted is not a child of this node.
 *
 * MathJax manipulates the DOM directly, and when React tries to reconcile during updates during streaming, it encounters DOM nodes that MathJax has modified or replaced.
 *
 * Here we hash the content to provide a key to ensure React creates new DOM elements when the content changes instead of trying to reconcile with MathJax modifications.
 */
const MathJaxWrapper: React.FC<{
  children: React.ReactElement<{ children: string }>
}> = ({ children }) => {
  const contentKey = useMemo(() => {
    return contentHash(children.props.children || "")
  }, [children])
  return (
    <MathJax key={contentKey} style={{ isolation: "isolate" }}>
      {children}
    </MathJax>
  )
}

type MarkdownProps = {
  children?: string
  useMathJax?: boolean
}

const Markdown: React.FC<MarkdownProps> = ({ children, useMathJax }) => {
  const remarkPlugins = useMathJax
    ? [remarkMath, remarkRepairDisplayMath, remarkSupersub]
    : [remarkSupersub]
  const rehypePlugins = useMathJax ? [rehypeMathjax] : undefined

  const markdown = (
    <ReactMarkdown
      skipHtml={true}
      remarkPlugins={remarkPlugins}
      rehypePlugins={rehypePlugins}
      components={{
        a: ({ href, children, ...props }) => (
          <a href={href} target="_blank" rel="noopener noreferrer" {...props}>
            {children}
          </a>
        ),
      }}
    >
      {useMathJax ? replaceMathjax(children || "") : children}
    </ReactMarkdown>
  )

  return useMathJax ? <MathJaxWrapper>{markdown}</MathJaxWrapper> : markdown
}

// react-markdown expects Mathjax delimiters to be $...$ or $$...$$
// the prompt for the tutorbot asks for Mathjax tags with $ format but
// the LLM does not get it right all the time
// this function replaces the Mathjax tags with the correct format
// eventually we will probably be able to remove this as LLMs get better
function replaceMathjax(inputString: string): string {
  // Replace instances of \(...\) and \[...\] Mathjax tags with $...$
  // and $$...$$ tags.
  const INLINE_MATH_REGEX = /\\\((.*?)\\\)/g
  const DISPLAY_MATH_REGEX = /\\\[(([\s\S]*?))\\\]/g
  inputString = inputString.replace(
    INLINE_MATH_REGEX,
    (_match, p1) => `$${p1}$`,
  )
  return inputString.replace(DISPLAY_MATH_REGEX, (_match, p1) => `$$${p1}$$`)
}

type MdastNode = {
  type: string
  value?: string
  children?: MdastNode[]
  position?: { start: { offset?: number }; end: { offset?: number } }
}

// Each repair parses the whole message again, so limit the work per render.
// Blocks are repaired first to last; blocks past either limit stay as
// remark-math parsed them.
const MAX_REPAIRS = 20
const MAX_REPARSED_CHARS = 200_000

// Index of the first "$$" in text[from, to) that is not backslash-escaped,
// not inside \verb|...| and not in a TeX comment (% to the end of the line);
// -1 if there is none; or null if a \verb before it may hold that "$$".
function findDisplayMathDelimiter(
  text: string,
  from: number,
  to: number,
): number | null {
  // A \verb span is skipped when it closes within 200 characters on its line;
  // the cap keeps a line of unclosed ones cheap to scan. As in MathJax, the
  // delimiter is the next non-space character (there is no \verb*). Any other
  // \verb could hold a "$$" (MathJax's span can cross lines), so it is unclear.
  const DELIMITER_OR_SKIPPED =
    /\\verb(?![a-zA-Z])[ \t]*(\S)[^\r\n]{0,200}?\1|(\\verb(?![a-zA-Z]))|\\[\s\S]|%[^\r\n]*|\$\$/gu
  DELIMITER_OR_SKIPPED.lastIndex = from
  const scanned = text.slice(0, to)
  let match
  while ((match = DELIMITER_OR_SKIPPED.exec(scanned))) {
    if (match[2]) return null
    if (match[0] === "$$") return match.index
  }
  return -1
}

const lineStartBefore = (text: string, index: number) => {
  let i = index
  while (i > 0 && text[i - 1] !== "\n" && text[i - 1] !== "\r") i--
  return i
}
const lineEndAfter = (text: string, index: number) => {
  let i = index
  while (i < text.length && text[i] !== "\n" && text[i] !== "\r") i++
  return i
}
// Math text for comparison. Spaces inside it are kept: they can matter to TeX.
const normalizeMath = (text: string) => text.replace(/\r\n?/g, "\n").trimEnd()

// remark-math reads a line that starts with "$$" as a fence, like a code
// fence: the rest of that line is not rendered, and the block only ends at a
// line holding nothing but a "$$" fence. LLMs often write
//
//   $$a = b,
//   c = d$$
//
// which loses "a = b," and turns the rest of the message into math.
//
// Returns the source with that block's "$$" on their own lines, with the
// math the repaired block should hold and the range its end offset should
// fall in; or null to leave the block alone.
//
// Text on the opening line is always taken as math. Openings of three or
// more dollars are skipped. A "$$" inside the math itself (\text{$a$$b$})
// is taken for the block's end, which breaks an otherwise well-formed block.
function fenceDisplayMath(
  source: string,
  node: MdastNode,
): { source: string; math: string; end: [number, number] } | null {
  const start = node.position?.start.offset
  const end = node.position?.end.offset
  if (start === undefined || end === undefined) return null
  if (!source.startsWith("$$", start) || source[start + 2] === "$") return null

  const openingEnd = start + 2
  const firstLineEnd = Math.min(lineEndAfter(source, openingEnd), end)
  const firstLine = source.slice(openingEnd, firstLineEnd)
  const hasFirstLine = firstLine.trim() !== ""
  const value = node.value ?? ""
  // A "$$" inside the value is where the block was meant to end. The value
  // has no container prefixes, so a ">" in it is math, not a blockquote.
  const valueClosing = findDisplayMathDelimiter(value, 0, value.length)
  if (valueClosing === null) return null
  if (!hasFirstLine && valueClosing === -1) return null
  // An opening line at the end of the message may still be arriving: a
  // one-line "$$x$$" looks like this until its closing "$$" comes.
  if (valueClosing === -1 && firstLineEnd === source.length) return null

  // Added lines repeat what precedes the opening "$$": indentation and ">",
  // with list markers blanked. A ">" takes the space after it, so add one.
  const prefix = source.slice(lineStartBefore(source, start), start)
  const continuation = prefix
    .replace(/>(?![ \t])/g, "> ")
    .replace(/[-*+]|\d{1,9}[.)]/g, (marker) => " ".repeat(marker.length))

  // Edits go last to first so earlier offsets stay valid. `shift` is how far
  // the closing fence has moved.
  let result = source
  let body = value
  let shift = 0
  // Where the block ends: its closing fence, or where the parser ended it.
  let blockEnd: [number, number] = [end, end]
  if (valueClosing !== -1) {
    // A \verb on the opening line may run on and hold that "$$". The opening
    // line itself never holds a "$$": remark-math would not take it as a fence.
    if (findDisplayMathDelimiter(source, openingEnd, firstLineEnd) === null) {
      return null
    }
    body = value.slice(0, valueClosing)
    const closing = findDisplayMathDelimiter(source, firstLineEnd, end)
    if (closing === null || closing === -1) return null
    let closingEnd = closing + 2
    while (source[closingEnd] === "$") closingEnd++
    const trailingEnd = lineEndAfter(source, closingEnd)
    const trailing = source.slice(closingEnd, trailingEnd)
    blockEnd = [closingEnd, trailingEnd]
    if (trailing.trim()) {
      const trailingLine = `\n${continuation}${trailing.trimStart()}`
      result =
        result.slice(0, closingEnd) + trailingLine + result.slice(trailingEnd)
      blockEnd = [closingEnd, closingEnd]
    }
    const lastLine = body.slice(
      Math.max(body.lastIndexOf("\n"), body.lastIndexOf("\r")) + 1,
    )
    if (lastLine.trim()) {
      const added = `\n${continuation}`
      result = result.slice(0, closing) + added + result.slice(closing)
      shift += added.length
    }
  }
  if (hasFirstLine) {
    const moved = `\n${continuation}${firstLine}`
    result = result.slice(0, openingEnd) + moved + result.slice(firstLineEnd)
    shift += moved.length - firstLine.length
  }
  if (result === source) return null
  return {
    source: result,
    math: normalizeMath(hasFirstLine ? `${firstLine}\n${body}` : body),
    end: [blockEnd[0] + shift, blockEnd[1] + shift],
  }
}

// First display math node after offset `after` that `visit` accepts.
function findDisplayMath<T>(
  node: MdastNode,
  after: number,
  visit: (math: MdastNode, offset: number) => T | null,
): T | null {
  if (node.type === "math") {
    const offset = node.position?.start.offset
    return offset === undefined || offset <= after ? null : visit(node, offset)
  }
  for (const child of node.children ?? []) {
    const found = findDisplayMath(child, after, visit)
    if (found !== null) return found
  }
  return null
}

// Repairs display math that remark-math misread (see fenceDisplayMath) and
// parses the whole corrected message again. It returns that new tree, so
// plugins that change the tree (remark-supersub) must run after it.
function remarkRepairDisplayMath(this: { parse: (text: string) => MdastNode }) {
  const parse = (text: string) => this.parse(text)
  return (tree: MdastNode, file: { value?: unknown }) => {
    let source = String(file.value ?? "")
    let after = -1
    let reparsed = 0
    for (let repairs = 0; repairs < MAX_REPAIRS; repairs++) {
      const repair = findDisplayMath(tree, after, (math, offset) => {
        const fenced = fenceDisplayMath(source, math)
        return fenced && { ...fenced, offset }
      })
      if (!repair) break
      reparsed += repair.source.length
      if (reparsed > MAX_REPARSED_CHARS) break
      after = repair.offset
      // Keep the repair only if the parser now sees a block at the same
      // place, holding the intended math and ending at its closing fence.
      const repaired = parse(repair.source)
      const took = findDisplayMath(
        repaired,
        repair.offset - 1,
        (math, offset) => {
          const end = math.position?.end.offset
          return offset === repair.offset &&
            normalizeMath(math.value ?? "") === repair.math &&
            end !== undefined &&
            end >= repair.end[0] &&
            end <= repair.end[1]
            ? true
            : null
        },
      )
      if (took) {
        source = repair.source
        tree = repaired
      }
    }
    file.value = source
    return tree
  }
}

export default Markdown
export { replaceMathjax, remarkRepairDisplayMath, fenceDisplayMath }
