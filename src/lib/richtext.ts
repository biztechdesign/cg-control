// A deliberately tiny, safe subset of Markdown for legal/body copy that
// needs a real link or an inline <code> span but must never accept raw HTML
// (see src/lib/content-schemas.ts's landing blocks for why plain text is the
// default everywhere else: nothing an editor types can break the markup,
// and there is no sanitiser to get wrong). This file never builds an HTML
// string — it returns plain data that RichText.astro renders through normal
// Astro expressions, so there is no injection surface to review.
//
// Supported inline syntax, applied within a single paragraph:
//   [label](href)   -- an anchor. href must match SAFE_HREF below.
//   `code`           -- an inline <code> span.
//   **bold**         -- an inline <strong> span.
// A blank line starts a new paragraph (the existing convention).

const SAFE_HREF = /^(https:\/\/|mailto:|tel:|\/)/i;

export type Segment =
  | { kind: 'text'; value: string }
  | { kind: 'code'; value: string }
  | { kind: 'bold'; value: string }
  | { kind: 'link'; label: string; href: string };

const INLINE = /\[([^\]]+)\]\(([^)]+)\)|`([^`]+)`|\*\*([^*]+)\*\*/g;

export function parseInline(text: string): Segment[] {
  const segments: Segment[] = [];
  let last = 0;
  for (const match of text.matchAll(INLINE)) {
    const [whole, linkLabel, linkHref, code, bold] = match;
    const start = match.index ?? 0;
    if (start > last) segments.push({ kind: 'text', value: text.slice(last, start) });
    if (code !== undefined) {
      segments.push({ kind: 'code', value: code });
    } else if (bold !== undefined) {
      segments.push({ kind: 'bold', value: bold });
    } else if (SAFE_HREF.test(linkHref)) {
      segments.push({ kind: 'link', label: linkLabel, href: linkHref });
    } else {
      // An unsafe/unrecognised href degrades to plain text rather than a
      // dead or dangerous link — never silently dropped.
      segments.push({ kind: 'text', value: whole });
    }
    last = start + whole.length;
  }
  if (last < text.length) segments.push({ kind: 'text', value: text.slice(last) });
  return segments;
}

/** Splits body text into paragraphs on blank lines — the same rule every other rich body field in this project already uses. */
export function paragraphs(text: string): string[] {
  return text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
}
