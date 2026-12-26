import { auditContent, extractHeadings, type HeadingEntry } from './content-audit';
import { resolveSeo, type ResolvedSeo } from './seo-settings';
import { slugify } from './slugify';
import { absoluteUrl } from './site';

export interface TocEntry {
  level: number;
  text: string;
  id: string;
}

export interface ArticlePreviewInput {
  title: string;
  keyword: string;
  slug: string;
  content_html: string;
  seo_json?: unknown;
  status?: string;
  published_at?: string | null;
  created_at?: string | null;
}

export interface ArticlePreview {
  seo: ResolvedSeo;
  canonicalUrl: string;
  headings: HeadingEntry[];
  toc: TocEntry[];
  wordCount: number;
  readingMinutes: number;
  titleLength: number;
  metaDescriptionLength: number;
}

/**
 * Anchor id for every heading, in document order.
 * Base is `slugify(text)`; repeats get `-2`, `-3`, ... (skipping any id a
 * naturally numbered heading already claimed). Empty text has no slug, so it
 * falls back to `section` rather than slugify's generic `article` fallback.
 */
export function headingAnchorIds(headings: readonly HeadingEntry[]): string[] {
  const seen = new Set<string>();
  return headings.map((heading) => {
    const text = heading?.text ?? '';
    const slug = slugify(text);
    const base = !text.trim() || (slug === 'article' && !/[a-z0-9]/i.test(text)) ? 'section' : slug;
    let candidate = base;
    let suffix = 2;
    while (seen.has(candidate)) {
      candidate = `${base}-${suffix}`;
      suffix += 1;
    }
    seen.add(candidate);
    return candidate;
  });
}

function safeAnchorId(value: unknown): string | undefined {
  return typeof value === 'string' && /^[A-Za-z0-9_-]+$/.test(value) ? value : undefined;
}

/**
 * Writes toc ids onto the opening heading tags of already-sanitized HTML, in
 * document order. Sanitized output is safe to rewrite this way: the only new
 * text is an `id="..."` attribute whose value is slug-safe ([a-z0-9-_]).
 * An existing id attribute (the sanitizer allows `id`) is replaced, other
 * attributes are preserved, and headings beyond the supplied list are left
 * untouched. Tags that are not headings never change.
 */
export function attachHeadingIds(
  html: string,
  headings: readonly { level?: number; text?: string; id?: string }[]
): string {
  if (!html || headings.length === 0) return html ?? '';
  const fallbackIds = headingAnchorIds(
    headings.map((h) => ({ level: h.level ?? 2, text: h.text ?? '' }))
  );
  const ids = headings.map((h, i) => safeAnchorId(h.id) ?? fallbackIds[i]);
  let index = 0;
  return html.replace(/<(h[1-6])\b([^>]*)>/gi, (match, tag: string, attrs: string) => {
    if (index >= ids.length) return match;
    const id = ids[index];
    index += 1;
    const cleanAttrs = attrs.replace(/\s+id\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/i, '');
    return `<${tag} id="${id}"${cleanAttrs}>`;
  });
}

/**
 * Everything the preview page shows, derived through the same resolvers the
 * public page uses (resolveSeo / extractHeadings / slugify) so the preview
 * can never disagree with what publishing would emit.
 *
 * Reading time choice: `Math.ceil(words / 220)` with 0 words -> 0. The editor
 * shows `max(1, round(words / 220))` (so even an empty draft reads "1 min"),
 * but a preview of an empty article reporting a minute would be misleading,
 * so this helper reports 0 for 0 words.
 *
 * Callers that render the result should pass sanitized HTML as `content_html`
 * (see sanitizeArticleHtml) so heading extraction matches the rendered body.
 */
export function buildArticlePreview(input: ArticlePreviewInput): ArticlePreview {
  const seo = resolveSeo({
    title: input.title ?? '',
    keyword: input.keyword ?? '',
    slug: input.slug ?? '',
    seo: input.seo_json
  });
  const html = input.content_html ?? '';
  const headings = extractHeadings(html);
  const ids = headingAnchorIds(headings);
  const toc: TocEntry[] = headings.map((heading, i) => ({
    level: heading.level,
    text: heading.text,
    id: ids[i]
  }));
  // Reuse the audit's plain-text word counter instead of re-deriving it here.
  const wordCount = auditContent({
    html,
    title: input.title ?? '',
    keyword: input.keyword ?? '',
    metaDescription: seo.metaDescription
  }).wordCount;
  const readingMinutes = wordCount === 0 ? 0 : Math.ceil(wordCount / 220);
  return {
    seo,
    canonicalUrl: absoluteUrl(seo.canonicalPath),
    headings,
    toc,
    wordCount,
    readingMinutes,
    titleLength: seo.title.length,
    metaDescriptionLength: seo.metaDescription.length
  };
}
