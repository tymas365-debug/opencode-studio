import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"
import { openBrowser } from "../lib/browserPanel"

export function Markdown({ children }: { children: string }) {
  return (
    <div className="prose-oc">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          // Links open beside the chat, signed in, instead of leaving the app.
          // Ctrl/Cmd/Shift-click still hands the address to the system browser.
          a: ({ node: _node, href, children: label, ...props }) => (
            <a
              {...props}
              href={href}
              target="_blank"
              rel="noreferrer noopener"
              onClick={(event) => {
                if (!href || !/^https?:\/\//i.test(href)) return
                if (event.ctrlKey || event.metaKey || event.shiftKey) return
                event.preventDefault()
                openBrowser(href)
              }}
            >
              {label}
            </a>
          ),
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  )
}
