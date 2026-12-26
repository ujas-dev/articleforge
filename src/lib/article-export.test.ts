import { describe, it, expect } from 'vitest';
import { articleToHtmlDocument, articleToMarkdown, exportFilename } from './article-export';

describe('articleToMarkdown', () => {
  it('renders the title, headings, paragraphs and inline emphasis/code', () => {
    const md = articleToMarkdown({
      title: 'My Post',
      content_html:
        '<h2>Section</h2><p>Hello <strong>bold</strong>, <em>italic</em> and <code>code()</code>.</p>' +
        '<h3>Sub</h3><p>Next</p>'
    });

    expect(md).toBe(
      '# My Post\n\n## Section\n\nHello **bold**, *italic* and `code()`.\n\n### Sub\n\nNext\n'
    );
  });

  it('supports h4 and the <b>/<i> aliases', () => {
    const md = articleToMarkdown({
      title: 'T',
      content_html: '<h4>Deep</h4><p><b>bold</b> <i>ital</i></p>'
    });

    expect(md).toBe('# T\n\n#### Deep\n\n**bold** *ital*\n');
  });

  it('converts links, trimming the href and decoding entities in it', () => {
    const md = articleToMarkdown({
      title: 'T',
      content_html: '<p><a href=" https://example.com/?a=1&amp;b=2 ">Example</a></p>'
    });

    expect(md).toBe('# T\n\n[Example](https://example.com/?a=1&b=2)\n');
  });

  it('keeps link text without an href as plain text', () => {
    const md = articleToMarkdown({ title: 'T', content_html: '<p><a>Plain</a></p>' });

    expect(md).toBe('# T\n\nPlain\n');
  });

  it('renders unordered and sequentially numbered ordered lists', () => {
    const md = articleToMarkdown({
      title: 'T',
      content_html:
        '<ul><li>One</li><li>Two</li></ul><ol><li>First</li><li>Second</li><li>Third</li></ol>'
    });

    expect(md).toBe('# T\n\n- One\n- Two\n\n1. First\n2. Second\n3. Third\n');
  });

  it('renders pre blocks as fenced code and inline code with backticks', () => {
    const md = articleToMarkdown({
      title: 'T',
      content_html: '<pre>if (a &lt; b) {\n  run();\n}</pre><p>Use <code>run()</code></p>'
    });

    expect(md).toBe('# T\n\n```\nif (a < b) {\n  run();\n}\n```\n\nUse `run()`\n');
  });

  it('unwraps a <code> element inside <pre>', () => {
    const md = articleToMarkdown({
      title: 'T',
      content_html: '<pre><code>const x = 1;</code></pre>'
    });

    expect(md).toBe('# T\n\n```\nconst x = 1;\n```\n');
  });

  it('prefixes blockquote lines', () => {
    const md = articleToMarkdown({
      title: 'T',
      content_html: '<blockquote><p>Quoted line</p><p>Second</p></blockquote>'
    });

    expect(md).toBe('# T\n\n> Quoted line\n>\n> Second\n');
  });

  it('renders images from src and alt', () => {
    const md = articleToMarkdown({
      title: 'T',
      content_html: '<p>Before</p><img src="cat.jpg" alt="A cat"><p>After</p>'
    });

    expect(md).toBe('# T\n\nBefore\n\n![A cat](cat.jpg)\n\nAfter\n');
  });

  it('renders an image without alt text with an empty alt', () => {
    const md = articleToMarkdown({ title: 'T', content_html: '<img src="x.png">' });

    expect(md).toBe('# T\n\n![](x.png)\n');
  });

  it('turns <br> into a space and <hr> into ---', () => {
    const md = articleToMarkdown({
      title: 'T',
      content_html: '<p>One<br>Two</p><hr><p>Three</p>'
    });

    expect(md).toBe('# T\n\nOne Two\n\n---\n\nThree\n');
  });

  it('strips script and style blocks entirely but unwraps unknown tags', () => {
    const md = articleToMarkdown({
      title: 'T',
      content_html:
        '<p>Hi</p><script>alert("x")</script><style>.x { color: red; }</style>' +
        '<div><span>There</span> <weird>friend</weird></div>'
    });

    expect(md).toBe('# T\n\nHi\n\nThere friend\n');
    expect(md).not.toContain('alert');
    expect(md).not.toContain('color');
  });

  it('decodes the supported HTML entities', () => {
    const md = articleToMarkdown({
      title: 'T',
      content_html: '<p>Fish &amp; Chips &lt;tag&gt; &quot;quoted&quot; &#39;single&#39; a&nbsp;b</p>'
    });

    expect(md).toBe('# T\n\nFish & Chips <tag> "quoted" \'single\' a b\n');
  });

  it('collapses runs of blank lines and trims the end to a single newline', () => {
    const md = articleToMarkdown({
      title: 'T',
      content_html: '<p>One</p><p></p><p></p><p></p><p>Two</p><br><br><br><p>Three</p>'
    });

    expect(md).toBe('# T\n\nOne\n\nTwo\n\nThree\n');
    expect(md).not.toContain('\n\n\n');
    expect(md.endsWith('\n')).toBe(true);
    expect(md.endsWith('\n\n')).toBe(false);
  });

  it('handles empty body content', () => {
    expect(articleToMarkdown({ title: 'T', content_html: '' })).toBe('# T\n');
  });
});

describe('articleToHtmlDocument', () => {
  it('builds a minimal standalone document with escaped title and keyword', () => {
    const html = articleToHtmlDocument({
      title: 'A & B <Test>',
      keyword: 'run "fast"',
      slug: 'a-b',
      content_html: '<p>Hi</p>'
    });

    expect(html).toContain('<!doctype html>');
    expect(html).toContain('<meta charset="utf-8">');
    expect(html).toContain('<title>A &amp; B &lt;Test&gt;</title>');
    expect(html).toContain('<meta name="keywords" content="run &quot;fast&quot;">');
    expect(html).toContain('<p>Hi</p>');
  });

  it('omits the keyword meta when no keyword is present', () => {
    const html = articleToHtmlDocument({ title: 'Plain', content_html: '<p>Hi</p>' });

    expect(html).toContain('<title>Plain</title>');
    expect(html).not.toContain('name="keywords"');
  });
});

describe('exportFilename', () => {
  it('slugifies the given title or slug and appends the format', () => {
    expect(exportFilename('My Great Post!', 'md')).toBe('my-great-post.md');
    expect(exportFilename('my-post', 'html')).toBe('my-post.html');
  });

  it('falls back to article.<format> when the slug is empty', () => {
    expect(exportFilename('', 'md')).toBe('article.md');
    expect(exportFilename('   ', 'md')).toBe('article.md');
    expect(exportFilename('!!!', 'html')).toBe('article.html');
  });
});
