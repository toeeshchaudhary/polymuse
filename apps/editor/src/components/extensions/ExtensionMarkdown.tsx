import type { ReactNode } from "react";
import { desktop } from "../../lib/desktop";

/**
 * Minimal, safe markdown renderer for extension READMEs. Text nodes only: no HTML,
 * no dangerouslySetInnerHTML. Links open externally through the main process.
 */
export function ExtensionMarkdown({ text }: { text: string }) {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  let key = 0;

  const push = (node: ReactNode) => blocks.push(<div key={key++}>{node}</div>);

  while (i < lines.length) {
    const line = lines[i]!;
    if (!line.trim()) {
      i++;
      continue;
    }
    const fence = /^```(\w*)\s*$/.exec(line);
    if (fence) {
      i++;
      const code: string[] = [];
      while (i < lines.length && !/^```\s*$/.test(lines[i]!)) code.push(lines[i++]!);
      i++;
      push(
        <pre className="my-2 overflow-x-auto rounded-sm border border-border bg-obsidian p-2 font-mono text-[11px] leading-[1.5] text-text">
          <code>{code.join("\n")}</code>
        </pre>
      );
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      const level = heading[1]!.length;
      push(
        <p className={level <= 2 ? "mb-1 mt-3 text-[13px] font-semibold text-bright" : "mb-1 mt-2 text-[12.5px] font-semibold text-bright"}>
          {inline(heading[2]!)}
        </p>
      );
      i++;
      continue;
    }
    if (/^\s*(?:---+|\*\*\*+|___+)\s*$/.test(line)) {
      push(<hr className="my-3 border-border" />);
      i++;
      continue;
    }
    if (/^\s*>/.test(line)) {
      const quote: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i]!)) quote.push(lines[i++]!.replace(/^\s*>\s?/, ""));
      push(<blockquote className="my-2 border-l-2 border-border-strong pl-2 text-muted">{inline(quote.join(" "))}</blockquote>);
      continue;
    }
    if (/^\s*[-*+]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i]!)) items.push(lines[i++]!.replace(/^\s*[-*+]\s+/, ""));
      push(
        <ul className="my-1 list-disc space-y-0.5 pl-4 text-[12.5px] leading-[1.5] text-text">
          {items.map((it, n) => (
            <li key={n}>{inline(it)}</li>
          ))}
        </ul>
      );
      continue;
    }
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i]!)) items.push(lines[i++]!.replace(/^\s*\d+\.\s+/, ""));
      push(
        <ol className="my-1 list-decimal space-y-0.5 pl-4 text-[12.5px] leading-[1.5] text-text">
          {items.map((it, n) => (
            <li key={n}>{inline(it)}</li>
          ))}
        </ol>
      );
      continue;
    }
    // Paragraph: gather until blank or a new block marker.
    const para: string[] = [];
    while (i < lines.length && lines[i]!.trim() && !/^(#{1,6}\s|```|\s*[-*+]\s|\s*\d+\.\s|\s*>)/.test(lines[i]!)) para.push(lines[i++]!);
    push(<p className="my-1 text-[12.5px] leading-[1.55] text-text">{inline(para.join(" "))}</p>);
  }

  return <div className="extension-readme">{blocks}</div>;
}

function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\)|!\[[^\]]*\]\([^)]+\))/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let key = 0;
  while ((m = pattern.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const token = m[0];
    if (token.startsWith("**")) {
      out.push(<strong key={key++} className="font-semibold text-bright">{token.slice(2, -2)}</strong>);
    } else if (token.startsWith("`")) {
      out.push(<code key={key++} className="rounded-sm bg-slate px-1 py-px font-mono text-[11.5px] text-text">{token.slice(1, -1)}</code>);
    } else if (token.startsWith("![")) {
      const alt = /^!\[([^\]]*)\]/.exec(token)?.[1] ?? "";
      if (alt) out.push(<span key={key++} className="text-muted">{alt}</span>);
    } else {
      const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
      if (link) {
        out.push(
          <a
            key={key++}
            href={/^https?:\/\//.test(link[2]!) ? link[2] : undefined}
            rel="noreferrer noopener"
            className="text-accent-text hover:underline"
            onClick={(e) => {
              e.preventDefault();
              if (/^https?:\/\//.test(link[2]!)) void desktop?.app.openExternal(link[2]!);
            }}
          >
            {link[1]}
          </a>
        );
      } else out.push(token);
    }
    last = m.index + token.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}
