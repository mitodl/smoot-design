import * as React from "react"
import type { Meta, StoryObj } from "@storybook/nextjs"
import { AiChat } from "./AiChat"
import styled from "@emotion/styled"
import { handlers } from "./test-utils/api"

const TEST_API_STREAMING = "http://localhost:4567/streaming"
const TEST_API_STREAMING_MATH = "http://localhost:4567/streaming-math"

const Container = styled.div({
  width: "100%",
})

const meta: Meta<typeof AiChat> = {
  title: "smoot-design/AI/AiChat Markdown",
  component: AiChat,
  parameters: {
    msw: { handlers },
  },
  render: (args) => <AiChat {...args} />,
  decorators: (Story, context) => {
    return (
      <Container style={{ height: context.parameters.height || "500px" }}>
        <Story key={String(context.args.entryScreenEnabled)} />
      </Container>
    )
  },
  args: {
    requestOpts: { apiUrl: TEST_API_STREAMING },
    askTimTitle: "to recommend a course",
    initialMessages: [
      {
        role: "assistant",
        content: `A simple ordered list:
1. Item 1
2. Item 3
3. Item 3`,
      },
    ],
  },
  argTypes: {
    conversationStarters: {
      control: { type: "object", disable: true },
    },
    initialMessages: {
      control: { type: "object", disable: true },
    },
    requestOpts: {
      control: { type: "object", disable: true },
      table: { readonly: true }, // See above
    },
  },
}

export default meta

type Story = StoryObj<typeof AiChat>

export const Typical: Story = {
  args: {
    requestOpts: { apiUrl: TEST_API_STREAMING },
    entryScreenEnabled: false,
    conversationStarters: [],
    initialMessages: [
      {
        role: "user",
        content: "What is this course about?",
      },
      {
        role: "assistant",
        content: `Let me search for the core focus of this course.

Based on the search results, this course (The Human Brain) focuses on studying how the human brain implements core perceptual and cognitive abilities of the mind. Here are the main aspects of what the course covers:

Key Focus:
- Examines how different parts of the brain carry out specific cognitive and perceptual functions
- Studies the functional organization of the human brain and how it gives rise to mental abilities
- Explores the relationship between mind and brain

Specific Topics Covered:
1. Visual perception (color, shape, motion)
2. Recognition of faces, places, bodies, and words
3. Scene perception and navigation
4. Numerical understanding
5. Speech and music perception
6. Language comprehension
7. Understanding other minds (social cognition)

Main Approaches:
- Examines each mental function by:
  1. Understanding how it works in the mind (what is computed and how)
  2. Studying its brain basis (specialized machinery, information representation, timing)
- Uses multiple research methods including psychophysics, neuropsychology, fMRI, and other cognitive neuroscience techniques

Important Note:
The course emphasizes understanding principles rather than memorizing details, and takes students to the cutting edge of the field by having them read current research papers rather than textbooks. The professor notes that while it's called "The Human Brain," it focuses on cognitive neuroscience - understanding how the brain gives rise to mental functions, rather than purely biological aspects of the brain.

The course aims to help students understand both the big questions in the field and the methods used to answer them, while bringing them to the current frontiers of cognitive neuroscience research.`,
      },
    ],
  },
}

export const Textual: Story = {
  args: {
    requestOpts: { apiUrl: TEST_API_STREAMING },
    entryScreenEnabled: false,
    conversationStarters: [],
    initialMessages: [
      {
        role: "assistant",
        content: `Here is a longer paragraph and **bold text** and *italic text*. Lorem ipsum dolor sit amet, consectetur adipiscing elit
sed do eiusmod tempor [incididunt](https://mit.edu) ut labore et dolore magna aliqua. Ut enim ad minim veniam.

And some inline code, \`\`<inline></inline>\`\` and code block:
\`\`\`
def f(x):
    print(x)
\`\`\``,
      },
    ],
  },
}

/**
 * Shows MathJax rendering of inline and block math.
 *
 * We set `startup.typeset` to false in the MathJax config as by default MathJax will typeset math anywhere on the page and outside of our components - the following should not appear typeset:
 * \\(x = \\frac{-b\\pm\\sqrt{b^2-4ac}}{2a}\\)
 */
export const Math: Story = {
  args: {
    requestOpts: { apiUrl: TEST_API_STREAMING },
    entryScreenEnabled: false,
    conversationStarters: [],
    initialMessages: [
      {
        role: "assistant",
        content: `Some inline math: $x = \\frac{-b\\pm\\sqrt{b^2-4ac}}{2a}$

And some block math:
\n

$$
x = \\frac{-b\\pm\\sqrt{b^2-4ac}}{2a}
$$

Math is rendered using MathJax only if the \`useMathJax\` prop is set to true.
`,
      },
    ],
    useMathJax: true,
  },
}

/**
 * Ensures that LaTeX delimiters `\\(...\\)` and `\\[...\\]`  are rendered correctly.
 *
 * better-react-mathjax expects TeX delimiters `$...$` or `$$...$$`, though the LLMs may produce LaTeX delimiters despite instruction.
 *
 */
export const MathLatexDelimiters: Story = {
  args: {
    requestOpts: { apiUrl: TEST_API_STREAMING },
    entryScreenEnabled: false,
    conversationStarters: [],
    initialMessages: [
      {
        role: "assistant",
        content: `Some inline math: \\(x = \\frac{-b\\pm\\sqrt{b^2-4ac}}{2a}\\)

And some block math:

\\[
x = \\frac{-b\\pm\\sqrt{b^2-4ac}}{2a}
\\]

Math is rendered using MathJax only if the \`useMathJax\` prop is set to true.`,
      },
    ],
    useMathJax: true,
  },
}

/**
 * LLMs often start a display equation on the line that opens it, or end it on
 * the line that closes it:
 *
 * ```
 * $$a = b,
 * c = d$$
 * ```
 *
 * `remark-math` reads a line that starts with `$$` as a fence, so without a
 * repair the first line is dropped and the rest of the message becomes one
 * math block. Every equation below should render, with the prose, list,
 * quote, code block, link and subscripts around them intact.
 */
export const MathMultilineDisplayBlocks: Story = {
  parameters: {
    height: "800px",
  },
  args: {
    requestOpts: { apiUrl: TEST_API_STREAMING },
    entryScreenEnabled: false,
    conversationStarters: [],
    initialMessages: [
      {
        role: "assistant",
        content: `The key relationship is between interplanar spacing and the length of a reciprocal-lattice vector:

$$d_{hkl}=\\frac{1}{|\\mathbf g_{hkl}|},\\qquad
\\mathbf g_{hkl}=h\\mathbf a_1^*+k\\mathbf a_2^*+l\\mathbf a_3^*.$$

Because the crystal axes meet at $90^\\circ$, you can combine those into a convenient equation:

$$\\frac{1}{d_{hkl}^{\\,2}}=\\frac{h^2}{a^2}+\\frac{k^2}{b^2}+\\frac{l^2}{c^2}.$$

Polar coordinates, as in the [course notes][notes], in an aligned block:

$$\\begin{aligned}
x &= r\\cos\\theta \\\\
y &= r\\sin\\theta
\\end{aligned}$$

[notes]: https://mit.edu

Water is H~2~O and carbon dioxide is CO~2~.

1. A list item holding a multi-line block:

   $$a^2 + b^2
   = c^2$$

2. The next item.

> A quote holding one:
>
> $$E = mc^2,
> p = mv$$

A code block whose line starts with \`$$\` stays literal code:

\`\`\`
$$this is not math
and neither is this$$
\`\`\`

That is the end of the message.

<!-- {"note": "tolerance default=\\"5%\\"", "thread_id": "story"} -->`,
      },
    ],
    useMathJax: true,
  },
}

/**
 * > **⚠ NOTE:** Although the `boldsymbol` package is lazily loaded by default,
 * > we have found that on slow networks a race condition can occur resulting in
 * > un-rendered boldsymbol commands. This behavior can be reproduced by removing
 * > the `loader` configuration that explicitly loads the `boldsymbol` package
 * > and using a throttled network connection.
 *
 * This story demonstrates math rendering of LaTeX commands from specialized
 * packages. MathJax includes some packages in its base configuration, loads
 * some packages lazily on demand ("autoloads"), and requires some packages to
 * be explicitly loaded.
 *
 * The responses here demonstrate commands from the following packages:
 *
 * | Package    | Included by default? | Lazy loaded by default? |
 * |------------|----------------------|-------------------------|
 * | `ams`        | yes                  | n/a                     |
 * | `boldsymbol` | no                   | yes                     |
 * | `physics`    | no                   | no                      |
 *
 * See [https://docs.mathjax.org/en/latest/input/tex/macros/index.html](https://docs.mathjax.org/en/latest/input/tex/macros/index.html)
 *
 * Therefore, we explicitly include boldsymbol in the `loader` configuration
 * to force it to be loaded up front.
 *
 * ```tsx
 * mathJaxConfig: {
 *   loader: { load: ["[tex]/physics"] },
 *   tex: { packages: { "[+]": ["physics"] } },
 * }
 * ```
 *
 * Note that multiple \<MathJaxContext\> instances on the page share a single state. If they have different configs, only the first is applied.
 *
 */
export const MathWithExtensionPackages: Story = {
  parameters: {
    height: "800px",
  },
  args: {
    requestOpts: { apiUrl: TEST_API_STREAMING_MATH },
    entryScreenEnabled: false,
    conversationStarters: [],
    initialMessages: [
      {
        role: "assistant",
        content:
          "Ask me something and I'll respond with math that includes TeX symbols that are not in the base MathJax package",
      },
    ],
    useMathJax: true,
  },
}

export const SimpleOrderedList: Story = {
  args: {
    requestOpts: { apiUrl: TEST_API_STREAMING },
    entryScreenEnabled: false,
    conversationStarters: [],
    initialMessages: [
      {
        role: "assistant",
        content: `A simple ordered list:
1. Item 1
2. Item 2
3. Item 3`,
      },
    ],
  },
}

export const SimpleUnorderedList: Story = {
  args: {
    requestOpts: { apiUrl: TEST_API_STREAMING },
    entryScreenEnabled: false,
    conversationStarters: [],
    initialMessages: [
      {
        role: "assistant",
        content: `A simple unordered list:
- Item 1
- Item 2
- Item 3`,
      },
    ],
  },
}

export const NestedOrderedList: Story = {
  args: {
    requestOpts: { apiUrl: TEST_API_STREAMING },
    entryScreenEnabled: false,
    conversationStarters: [],
    initialMessages: [
      {
        role: "assistant",
        content: `A nested ordered list:
1. Item 1
    1. Item 1.1
    2. Item 1.2
2. Item 2
    1. Item 2.1
    2. Item 2.2
3. Item 3
    1. Item 3.1
    2. Item 3.2`,
      },
    ],
  },
}

export const NestedUnorderedList: Story = {
  args: {
    requestOpts: { apiUrl: TEST_API_STREAMING },
    entryScreenEnabled: false,
    conversationStarters: [],
    initialMessages: [
      {
        role: "assistant",
        content: `A nested unordered list:
- Item 1
    - Item 1.1
    - Item 1.2
- Item 2
    - Item 2.1
    - Item 2.2
- Item 3
    - Item 3.1
    - Item 3.2`,
      },
    ],
  },
}

export const NestedOrderedUnorderedList: Story = {
  args: {
    requestOpts: { apiUrl: TEST_API_STREAMING },
    entryScreenEnabled: false,
    conversationStarters: [],
    initialMessages: [
      {
        role: "assistant",
        content: `A nested ordered and unordered list:
1. Item 1
    - Item 1.1
    - Item 1.2
2. Item 2
    - Item 2.1
    - Item 2.2
3. Item 3
    - Item 3.1
    - Item 3.2`,
      },
    ],
  },
}

export const NestedUnorderedOrderedList: Story = {
  args: {
    requestOpts: { apiUrl: TEST_API_STREAMING },
    entryScreenEnabled: false,
    conversationStarters: [],
    initialMessages: [
      {
        role: "assistant",
        content: `A nested unordered and ordered list:
- Item 1
    1. Item 1.1
    2. Item 1.2
- Item 2
    1. Item 2.1
    2. Item 2.2
- Item 3
    1. Item 3.1
    2. Item 3.2`,
      },
    ],
  },
}

export const UnexpectedList: Story = {
  args: {
    requestOpts: { apiUrl: TEST_API_STREAMING },
    entryScreenEnabled: false,
    conversationStarters: [],
    initialMessages: [
      {
        role: "assistant",
        content: `LLMs may produce lists that are semantically nested, but do not reliably indent the markdown for the nested list items,
producing sibling ordered and unordered lists. We address this by assuming that if &lt;ul&gt; immediately follows &lt;ol&gt; in the DOM, it is a
"semantic sublist" of the last list item, and we style accordingly:

1. Item 1
- Semantic subitem 1.1
- Semantic subitem 1.2

2. Item 2
- Semantic subitem 2.1
- Semantic subitem 2.2`,
      },
    ],
  },
}
