export interface HeadingEntry {
  level: number;
  text: string;
}

export interface ContentAuditCheck {
  id: string;
  label: string;
  ok: boolean;
  detail: string;
}

export interface ContentAuditResult {
  checks: ContentAuditCheck[];
  headings: HeadingEntry[];
  wordCount: number;
}

const TITLE_MAX = 60;
const META_DESCRIPTION_MIN = 50;
const META_DESCRIPTION_MAX = 160;
const MIN_WORDS = 300;

function decodeEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'");
}

function plainText(html: string): string {
  return decodeEntities(html.replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractHeadings(html: string): HeadingEntry[] {
  const headings: HeadingEntry[] = [];
  const re = /<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1\s*>/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(html)) !== null) {
    headings.push({
      level: Number(match[1]),
      text: plainText(match[2])
    });
  }
  return headings;
}

function countImagesMissingAlt(html: string): { total: number; missing: number } {
  const images = html.match(/<img\b[^>]*>/gi) ?? [];
  const missing = images.filter((tag) => !/\salt\s*=/i.test(tag)).length;
  return { total: images.length, missing };
}

function countWords(html: string): number {
  const text = plainText(html);
  return text ? text.split(' ').filter(Boolean).length : 0;
}

function check(id: string, label: string, ok: boolean, detail: string): ContentAuditCheck {
  return { id, label, ok, detail };
}

/**
 * Lightweight client-side content checks (spec US-2 / FR-3). Everything is
 * advisory: the editor still lets the creator save a draft that fails a check,
 * but the checklist makes heading hierarchy, keyword usage and media
 * accessibility visible while writing.
 */
export function auditContent(input: {
  html: string;
  title: string;
  keyword: string;
  metaDescription?: string;
}): ContentAuditResult {
  const html = input.html ?? '';
  const title = (input.title ?? '').trim();
  const keyword = (input.keyword ?? '').trim();
  const keywordLower = keyword.toLowerCase();
  const metaDescription = (input.metaDescription ?? '').trim();
  const headings = extractHeadings(html);
  const wordCount = countWords(html);
  const bodyText = plainText(html).toLowerCase();

  const headingFailures: string[] = [];
  if (headings.length === 0) {
    headingFailures.push('add at least one H2 heading');
  } else {
    if (headings[0].level !== 2) {
      headingFailures.push(`first heading is H${headings[0].level}, expected H2`);
    }
    for (let i = 1; i < headings.length; i++) {
      if (headings[i].level > headings[i - 1].level + 1) {
        headingFailures.push(`H${headings[i - 1].level} jumps to H${headings[i].level}`);
        break;
      }
    }
  }

  const images = countImagesMissingAlt(html);
  const hasKeyword = (value: string) => Boolean(keywordLower) && value.toLowerCase().includes(keywordLower);

  return {
    headings,
    wordCount,
    checks: [
      check(
        'title',
        'Title tag length',
        title.length >= 15 && title.length <= TITLE_MAX,
        title.length === 0
          ? 'missing title'
          : `${title.length}/${TITLE_MAX} characters`
      ),
      check(
        'metaDescription',
        'Meta description length',
        metaDescription.length >= META_DESCRIPTION_MIN && metaDescription.length <= META_DESCRIPTION_MAX,
        metaDescription.length === 0
          ? 'missing meta description'
          : `${metaDescription.length} characters (recommended ${META_DESCRIPTION_MIN}-${META_DESCRIPTION_MAX})`
      ),
      check(
        'keywordTitle',
        'Keyword in title',
        hasKeyword(title),
        keyword ? (hasKeyword(title) ? `includes "${keyword}"` : `title does not include "${keyword}"`) : 'no target keyword set'
      ),
      check(
        'keywordMeta',
        'Keyword in meta description',
        hasKeyword(metaDescription),
        keyword
          ? hasKeyword(metaDescription)
            ? `includes "${keyword}"`
            : `meta description does not include "${keyword}"`
          : 'no target keyword set'
      ),
      check(
        'keywordContent',
        'Keyword in article body',
        hasKeyword(bodyText),
        keyword
          ? hasKeyword(bodyText)
            ? `includes "${keyword}"`
            : `body does not include "${keyword}"`
          : 'no target keyword set'
      ),
      check(
        'headings',
        'Heading hierarchy',
        headingFailures.length === 0,
        headingFailures.length === 0
          ? `${headings.length} heading${headings.length === 1 ? '' : 's'}, starts at H2`
          : headingFailures.join('; ')
      ),
      check(
        'imageAlt',
        'Image alt text',
        images.missing === 0,
        images.total === 0
          ? 'no images'
          : images.missing === 0
            ? `all ${images.total} image${images.total === 1 ? '' : 's'} have alt text`
            : `${images.missing} of ${images.total} image${images.total === 1 ? '' : 's'} missing alt attribute`
      ),
      check(
        'length',
        'Article length',
        wordCount >= MIN_WORDS,
        `${wordCount} words (recommended at least ${MIN_WORDS})`
      )
    ]
  };
}
