import { useState, type ReactNode } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';

interface FormattedGenieTextProps {
  text: string;
  hasCatalogCards?: boolean;
  preferText?: boolean;
}

const INLINE_TOKEN_RE =
  /(\*\*\*[^*\n]+\*\*\*|\*\*[^*\n]+\*\*|\*[^*\n]+\*|`[^`\n]+`)/g;
const ORDERED_LINE_RE = /^\s*\d+[.)]\s+/;
const BULLET_LINE_RE = /^\s*[-•*]\s+/;
const HEADING_LINE_RE = /^\s*#{1,4}\s+/;

function isListLine(line: string): boolean {
  return ORDERED_LINE_RE.test(line) || BULLET_LINE_RE.test(line);
}

function renderInline(line: string, keyPrefix: string): ReactNode[] {
  const parts = line.split(INLINE_TOKEN_RE);
  return parts.map((part, idx) => {
    const key = `${keyPrefix}-${idx}`;
    if (part.startsWith('***') && part.endsWith('***') && part.length > 6) {
      return (
        <strong key={key} className="font-semibold text-[#FCFBF7] italic">
          {part.slice(3, -3)}
        </strong>
      );
    }
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={key} className="font-semibold text-[#FCFBF7]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <em key={key} className="text-[#F5F1E8]/80 italic">
          {part.slice(1, -1)}
        </em>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={key}
          className="rounded bg-[#041B14]/60 px-1.5 py-0.5 font-mono text-[12px] text-[#E2A93B]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <span key={key}>{part}</span>;
  });
}

function renderBlocks(raw: string): ReactNode[] {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const nodes: ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const current = lines[i];
    if (!current.trim()) {
      i += 1;
      continue;
    }

    if (HEADING_LINE_RE.test(current)) {
      const headingText = current.replace(HEADING_LINE_RE, '').trim();
      nodes.push(
        <p
          key={`h-${i}`}
          className="font-nav pt-1 text-xs font-bold tracking-[0.06em] text-[#E2A93B] uppercase"
        >
          {renderInline(headingText, `h-${i}`)}
        </p>,
      );
      i += 1;
      continue;
    }

    // Group ordered lines strictly together; keep nested/subsequent bullets in their own <ul>.
    if (ORDERED_LINE_RE.test(current)) {
      const items: string[] = [];
      while (i < lines.length) {
        const line = lines[i];
        if (!line.trim()) {
          if (i + 1 < lines.length && ORDERED_LINE_RE.test(lines[i + 1])) {
            i += 1;
            continue;
          }
          break;
        }
        if (ORDERED_LINE_RE.test(line)) {
          items.push(line.replace(ORDERED_LINE_RE, '').trim());
          i += 1;
          continue;
        }
        break;
      }
      nodes.push(
        <ol
          key={`ol-${i}`}
          className="my-1.5 list-decimal space-y-1.5 pl-5 text-[13px] leading-relaxed text-[#F5F1E8]/90 marker:text-[#E2A93B]"
        >
          {items.map((item, idx) => (
            <li key={idx} className="pl-1">
              {renderInline(item, `ol-${i}-${idx}`)}
            </li>
          ))}
        </ol>,
      );
      continue;
    }

    if (BULLET_LINE_RE.test(current)) {
      const isIndented = /^\s{2,}[-•*]\s+/.test(current);
      const items: string[] = [];
      while (i < lines.length) {
        const line = lines[i];
        if (!line.trim()) {
          if (i + 1 < lines.length && BULLET_LINE_RE.test(lines[i + 1])) {
            i += 1;
            continue;
          }
          break;
        }
        if (BULLET_LINE_RE.test(line)) {
          items.push(line.replace(BULLET_LINE_RE, '').trim());
          i += 1;
          continue;
        }
        break;
      }
      nodes.push(
        <ul
          key={`ul-${i}`}
          className={`my-1 list-disc space-y-1 text-[13px] leading-relaxed text-[#F5F1E8]/85 marker:text-[#7C9A63] ${
            isIndented ? 'pl-8' : 'pl-4'
          }`}
        >
          {items.map((item, idx) => (
            <li key={idx} className="pl-1">
              {renderInline(item, `ul-${i}-${idx}`)}
            </li>
          ))}
        </ul>,
      );
      continue;
    }

    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !isListLine(lines[i]) &&
      !HEADING_LINE_RE.test(lines[i])
    ) {
      paraLines.push(lines[i].trim());
      i += 1;
    }
    nodes.push(
      <p key={`p-${i}`} className="text-[13.5px] leading-[1.65] text-[#F5F1E8]/92">
        {renderInline(paraLines.join(' '), `p-${i}`)}
      </p>,
    );
  }

  return nodes;
}

function splitSummaryAroundRedundantList(raw: string): {
  summary: string;
  hasListDump: boolean;
} {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const firstListIdx = lines.findIndex((line) => isListLine(line));
  let lastListIdx = -1;
  for (let idx = lines.length - 1; idx >= 0; idx -= 1) {
    if (isListLine(lines[idx])) {
      lastListIdx = idx;
      break;
    }
  }

  if (firstListIdx === -1 || lastListIdx === -1) {
    return { summary: raw.trim(), hasListDump: false };
  }

  const listLineCount = lines.filter((line) => isListLine(line)).length;
  if (listLineCount < 2) {
    return { summary: raw.trim(), hasListDump: false };
  }

  const leadLines = lines
    .slice(0, firstListIdx)
    .map((line) => line.trim())
    .filter(Boolean);
  const outroLines = lines
    .slice(lastListIdx + 1)
    .map((line) => line.trim())
    .filter(Boolean);

  const leadText =
    leadLines.length > 0
      ? leadLines.join(' ').replace(/:$/, '.')
      : 'Here are matching options for you.';
  const outroText = outroLines.join(' ');
  const combinedExisting = `${leadText} ${outroText}`.toLowerCase();
  const alreadyGuidesUser =
    /\b(tap|click|card|below|add it|cart|bag)\b/.test(combinedExisting);

  const parts = [leadText];
  if (outroText) {
    parts.push(outroText);
  } else if (!alreadyGuidesUser) {
    parts.push('Tap any card below to add it to your bag, or tell me to narrow it down.');
  }

  return { summary: parts.join(' '), hasListDump: true };
}

export function FormattedGenieText({
  text,
  hasCatalogCards = false,
  preferText = false,
}: FormattedGenieTextProps) {
  const [expanded, setExpanded] = useState(false);

  if (hasCatalogCards && !preferText) {
    const { summary, hasListDump } = splitSummaryAroundRedundantList(text);
    if (hasListDump) {
      return (
        <div className="space-y-2">
          <p className="text-[13.5px] leading-[1.62] text-[#F5F1E8]/92">
            {renderInline(summary, 'summary')}
          </p>
          {expanded && (
            <div className="rounded-xl border border-white/10 bg-[#041B14]/45 px-3.5 py-2.5">
              <div className="space-y-1.5">{renderBlocks(text)}</div>
            </div>
          )}
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="font-nav inline-flex cursor-pointer items-center gap-1 text-[11px] font-medium text-[#E2A93B]/90 transition hover:text-[#E2A93B]"
          >
            {expanded ? (
              <>
                <ChevronUp className="h-3.5 w-3.5" />
                Hide text summary
              </>
            ) : (
              <>
                <ChevronDown className="h-3.5 w-3.5" />
                Show text summary
              </>
            )}
          </button>
        </div>
      );
    }
  }

  return <div className="space-y-2">{renderBlocks(text)}</div>;
}
