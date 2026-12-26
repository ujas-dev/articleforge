import { escapeHtml } from './escape';
import { slugify } from './slugify';

export interface ArticleExportInput {
  title: string;
  keyword?: string;
  slug?: string;
  content_html: string;
}

type Node =
  | { type: 'text'; text: string }
  | { type: 'element'; tag: string; attrs: Record<string, string>; children: Node[] };

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'
]);

const CONTAINER_TAGS = new Set([
  'address', 'article', 'body', 'div', 'figcaption', 'figure', 'footer', 'header', 'html', 'main', 'section'
]);

const BLOCK_TAGS = new Set([
  'blockquote', 'dd', 'dl', 'dt', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'li', 'ol', 'p', 'pre', 'table', 'ul'
]);

const HEADING_LEVELS: Record<string, number> = {
  h1: 1,
  h2: 2,
  h3: 3,
  h4: 4,
  h5: 5,
  h6: 6
};

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' '
};

function decodeEntities(text: string): string {
  return text.replace(/&(amp|lt|gt|quot|apos|nbsp);|&#(\d+);|&#x([0-9a-fA-F]+);/g, (match, name, dec, hex) => {
    if (name) return ENTITIES[name as string] ?? match;
    const code = dec ? parseInt(dec as string, 10) : parseInt(hex as string, 16);
    return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
  });
}

function collapseInline(text: string): string {
  return decodeEntities(text).replace(/\s+/g, ' ');
}

function parseAttrs(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const pattern = /([a-zA-Z_:][\w:.-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'`=<>]+)))?/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(raw)) !== null) {
    const name = match[1].toLowerCase();
    attrs[name] = decodeEntities(match[2] ?? match[3] ?? match[4] ?? '').trim();
  }
  return attrs;
}

function parseHtml(html: string): Node[] {
  // Script/style bodies are dropped wholesale before tokenizing, so their
  // contents can never leak into the output (nor confuse the tokenizer).
  const cleaned = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, '');

  const root: Node[] = [];
  const stack: { tag: string; children: Node[] }[] = [{ tag: '#root', children: root }];
  const top = () => stack[stack.length - 1];

  const tokenPattern =
    /<!--[\s\S]*?-->|<![^>]*>|<\?[\s\S]*?\?>|<\/\s*([a-zA-Z][\w-]*)\s*>|<\s*([a-zA-Z][\w-]*)\b([^>]*)>|([^<]+)|(<)/g;
  let match: RegExpExecArray | null;
  while ((match = tokenPattern.exec(cleaned)) !== null) {
    const [, closingTag, openingTag, rawAttrs, text, strayLt] = match;
    if (text !== undefined || strayLt !== undefined) {
      top().children.push({ type: 'text', text: text ?? strayLt });
      continue;
    }
    if (closingTag) {
      const tag = closingTag.toLowerCase();
      for (let i = stack.length - 1; i > 0; i--) {
        if (stack[i].tag === tag) {
          stack.length = i;
          break;
        }
      }
      continue;
    }
    if (!openingTag) continue; // comment / doctype / processing instruction

    const tag = openingTag.toLowerCase();
    // Tolerate common omitted end tags in stored HTML.
    if ((tag === 'li' && top().tag === 'li') || (BLOCK_TAGS.has(tag) && top().tag === 'p')) {
      stack.pop();
    }

    const selfClosing = /\/\s*$/.test(rawAttrs ?? '');
    const node: Node = {
      type: 'element',
      tag,
      attrs: parseAttrs(rawAttrs ?? ''),
      children: []
    };
    top().children.push(node);
    if (!selfClosing && !VOID_TAGS.has(tag)) {
      stack.push(node as { tag: string; children: Node[] });
    }
  }
  return root;
}

function textContent(nodes: Node[]): string {
  let out = '';
  for (const node of nodes) {
    if (node.type === 'text') out += decodeEntities(node.text);
    else if (node.tag !== 'script' && node.tag !== 'style') out += textContent(node.children);
  }
  return out;
}

function renderInlineNode(node: Node): string {
  if (node.type === 'text') return collapseInline(node.text);

  const { tag, attrs, children } = node;
  if (tag === 'script' || tag === 'style') return '';
  if (tag === 'br') return ' ';
  if (tag === 'img') {
    const src = attrs.src ?? '';
    if (!src) return collapseInline(attrs.alt ?? '');
    const alt = collapseInline(attrs.alt ?? '').trim();
    return `![${alt}](${src})`;
  }
  if (tag === 'code') {
    const code = textContent(children).replace(/\s+/g, ' ').trim();
    return code ? `\`${code}\`` : '';
  }
  if (tag === 'strong' || tag === 'b') {
    const inner = renderInline(children).trim();
    return inner ? `**${inner}**` : '';
  }
  if (tag === 'em' || tag === 'i') {
    const inner = renderInline(children).trim();
    return inner ? `*${inner}*` : '';
  }
  if (tag === 'a') {
    const inner = renderInline(children).trim();
    const href = (attrs.href ?? '').trim();
    if (!href) return inner;
    return `[${inner || href}](${href})`;
  }
  // Unknown (and any other) inline tags are unwrapped, keeping their text.
  return renderInline(children);
}

function renderInline(nodes: Node[]): string {
  return nodes.map(renderInlineNode).join('');
}

function containsBlockNode(nodes: Node[]): boolean {
  return nodes.some(
    (node) =>
      node.type === 'element' &&
      (BLOCK_TAGS.has(node.tag) || CONTAINER_TAGS.has(node.tag) || containsBlockNode(node.children))
  );
}

function renderList(node: Extract<Node, { type: 'element' }>): string {
  const ordered = node.tag === 'ol';
  const items = node.children.filter((child) => child.type === 'element' && child.tag === 'li');
  const lines: string[] = [];

  items.forEach((item, index) => {
    const marker = ordered ? `${index + 1}. ` : '- ';
    const content = renderBlocks(item.type === 'element' ? item.children : []).join('\n\n').trim();
    if (!content) {
      lines.push(marker.trimEnd());
      return;
    }
    const contentLines = content.split('\n');
    lines.push(marker + contentLines[0]);
    for (const line of contentLines.slice(1)) {
      lines.push(line ? ' '.repeat(marker.length) + line : '');
    }
  });

  return lines.join('\n');
}

function renderBlocks(nodes: Node[]): string[] {
  const blocks: string[] = [];
  let inlineBuffer = '';

  const flushInline = () => {
    const text = inlineBuffer.replace(/\s+/g, ' ').trim();
    inlineBuffer = '';
    if (text) blocks.push(text);
  };

  for (const node of nodes) {
    if (node.type === 'text') {
      inlineBuffer += collapseInline(node.text);
      continue;
    }

    const { tag, children } = node;
    if (tag === 'script' || tag === 'style') continue;

    if (tag === 'pre') {
      flushInline();
      const code = textContent(children)
        .replace(/\r\n?/g, '\n')
        .replace(/^\n+/, '')
        .replace(/\n+$/, '');
      if (code.trim() !== '') blocks.push('```\n' + code + '\n```');
      continue;
    }

    if (tag === 'hr') {
      flushInline();
      blocks.push('---');
      continue;
    }

    if (tag === 'ul' || tag === 'ol') {
      flushInline();
      const list = renderList(node);
      if (list.trim() !== '') blocks.push(list);
      continue;
    }

    if (tag === 'blockquote') {
      flushInline();
      const inner = renderBlocks(children).join('\n\n');
      if (inner.trim() !== '') {
        blocks.push(
          inner
            .split('\n')
            .map((line) => (line ? `> ${line}` : '>'))
            .join('\n')
        );
      }
      continue;
    }

    if (HEADING_LEVELS[tag]) {
      flushInline();
      const text = renderInline(children).replace(/\s+/g, ' ').trim();
      if (text) blocks.push(`${'#'.repeat(HEADING_LEVELS[tag])} ${text}`);
      continue;
    }

    if (tag === 'p' || tag === 'figcaption') {
      flushInline();
      const text = renderInline(children).replace(/\s+/g, ' ').trim();
      if (text) blocks.push(text);
      continue;
    }

    if (CONTAINER_TAGS.has(tag) || containsBlockNode(children)) {
      flushInline();
      blocks.push(...renderBlocks(children));
      continue;
    }

    inlineBuffer += renderInlineNode(node);
  }

  flushInline();
  return blocks;
}

export function articleToMarkdown(input: ArticleExportInput): string {
  const title = String(input.title ?? '').replace(/\s+/g, ' ').trim();
  const body = renderBlocks(parseHtml(String(input.content_html ?? ''))).join('\n\n');

  let result = body ? `# ${title}\n\n${body}` : `# ${title}`;
  result = result.replace(/[ \t]+\n/g, '\n');
  // Collapse runs of blank lines down to a single blank line.
  result = result.replace(/\n{3,}/g, '\n\n');
  return result.trimEnd() + '\n';
}

export function articleToHtmlDocument(input: ArticleExportInput): string {
  const keyword = String(input.keyword ?? '').trim();
  const lines = [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    `<title>${escapeHtml(input.title ?? '')}</title>`,
    ...(keyword ? [`<meta name="keywords" content="${escapeHtml(keyword)}">`] : []),
    '</head>',
    '<body>',
    // content_html is emitted as-is: callers pass the already-sanitized stored HTML.
    String(input.content_html ?? ''),
    '</body>',
    '</html>',
    ''
  ];
  return lines.join('\n');
}

export function exportFilename(slugOrTitle: string, format: 'md' | 'html'): string {
  const raw = String(slugOrTitle ?? '').trim();
  const base = raw ? slugify(raw) : '';
  return `${base || 'article'}.${format}`;
}
