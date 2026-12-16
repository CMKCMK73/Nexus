import Markdown from "react-markdown";
import gfm from "remark-gfm";
import { useState, type RefObject } from "react";
import { CaseSensitive } from "lucide-react";

function link(raw: string | undefined) {
  try {
    const url = new URL(raw || "");
    if (url.protocol !== "https:" || url.username || url.password) return null;
    return url;
  } catch {
    return null;
  }
}
export function Body({ text }: { text: string }) {
  return (
    <div className="prose">
      <Markdown
        skipHtml
        remarkPlugins={[gfm]}
        allowedElements={[
          "p",
          "br",
          "h1",
          "h2",
          "h3",
          "h4",
          "h5",
          "h6",
          "hr",
          "blockquote",
          "ul",
          "ol",
          "li",
          "table",
          "thead",
          "th",
          "tbody",
          "tr",
          "td",
          "code",
          "pre",
          "strong",
          "em",
          "del",
          "a",
        ]}
        components={{
          a({ href, children }) {
            if (href && /^#message-\d+$/.test(href))
              return <a href={href}>{children}</a>;
            const url = link(href);
            return url ? (
              <a
                href={url.href}
                target="_blank"
                rel="noreferrer noopener nofollow"
              >
                {children}{" "}
                <small title={url.href}>
                  {url.hostname}
                  {url.pathname !== "/"
                    ? " · " + url.pathname.slice(0, 45)
                    : ""}
                </small>
              </a>
            ) : (
              <span>{children}</span>
            );
          },
        }}
      >
        {text}
      </Markdown>
    </div>
  );
}
const formats = [
  ["Bold", "**", "**"],
  ["Italic", "_", "_"],
  ["Heading", "## ", ""],
  ["List", "- ", ""],
  ["Numbered", "1. ", ""],
  ["Quote", "> ", ""],
  ["Code", "`", "`"],
  ["Link", "[", "](https://)"],
  ["Table", "| Column | Column |\n| --- | --- |\n| ", " | Value |"],
];
export function Format({
  input,
  text,
  change,
}: {
  input: RefObject<HTMLTextAreaElement | null>;
  text: string;
  change: (next: string) => void;
}) {
  const [show, toggle] = useState(false);
  return (
    <>
      <button
        type="button"
        className="quiet"
        aria-label="Format"
        aria-expanded={show}
        onClick={() => toggle(!show)}
      >
        <CaseSensitive />
      </button>
      {show && (
        <div className="format">
          {formats.map(([name, a, b]) => (
            <button
              className="outline"
              type="button"
              key={name}
              onClick={() => {
                const n = input.current;
                if (!n) return;
                const start = n.selectionStart,
                  end = n.selectionEnd;
                const before = text.slice(0, start),
                  after = text.slice(end);
                const prefix =
                  (["Heading", "List", "Numbered", "Quote", "Table"].includes(
                    name,
                  ) &&
                  before &&
                  !before.endsWith("\n")
                    ? "\n"
                    : "") + a;
                const value = text.slice(start, end) || "text";
                const next = before + prefix + value + b + after;
                if (next.length > 4000) {
                  n.setCustomValidity("Formatting exceeds 4000 characters");
                  n.reportValidity();
                  n.setCustomValidity("");
                  return;
                }
                change(next);
                requestAnimationFrame(() => {
                  n.focus();
                  n.setSelectionRange(
                    start + prefix.length,
                    start + prefix.length + value.length,
                  );
                });
              }}
            >
              {name}
            </button>
          ))}
          <Body text={text} />
        </div>
      )}
    </>
  );
}
