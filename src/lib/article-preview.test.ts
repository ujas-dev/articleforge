import { describe, it, expect } from 'vitest';
import { attachHeadingIds, buildArticlePreview, headingAnchorIds } from './article-preview';
import { absoluteUrl } from './site';

describe('headingAnchorIds', () => {
  it('slugifies heading text in order', () => {
    expect(
      headingAnchorIds([
        { level: 2, text: 'Getting Started' },
        { level: 3, text: "What's New?" }
      ])
    ).toEqual(['getting-started', 'whats-new']);
  });

  it('dedupes repeated headings with -2, -3, ...', () => {
    expect(
      headingAnchorIds([
        { level: 2, text: 'Intro' },
        { level: 2, text: 'Intro' },
        { level: 3, text: 'Intro' }
      ])
    ).toEqual(['intro', 'intro-2', 'intro-3']);
  });

  it('does not collide with a naturally numbered heading', () => {
    expect(
      headingAnchorIds([
        { level: 2, text: 'Intro' },
        { level: 2, text: 'Intro 2' },
        { level: 2, text: 'Intro' }
      ])
    ).toEqual(['intro', 'intro-2', 'intro-3']);
  });

  it('uses section for empty heading text', () => {
    expect(
      headingAnchorIds([
        { level: 2, text: '' },
        { level: 2, text: '   ' },
        { level: 2, text: '' }
      ])
    ).toEqual(['section', 'section-2', 'section-3']);
  });
});

describe('buildArticlePreview', () => {
  const base = {
    title: 'Best Running Shoes',
    keyword: 'running shoes',
    slug: 'best-running-shoes',
    content_html: '<h2>Intro</h2><p>One two three.</p><h3>Details</h3><p>Four five.</p>',
    status: 'draft'
  };

  it('uses manual SEO overrides over the generated strategy', () => {
    const preview = buildArticlePreview({
      ...base,
      seo_json: {
        title: 'My Custom Title',
        metaDescription: 'My custom description for searchers.',
        canonicalPath: '/articles/custom-path/',
        ogImage: 'https://cdn.example/og.png'
      }
    });
    expect(preview.seo.title).toBe('My Custom Title');
    expect(preview.seo.metaDescription).toBe('My custom description for searchers.');
    expect(preview.seo.strategy.title).toBe('My Custom Title');
    expect(preview.canonicalUrl).toBe(absoluteUrl('/articles/custom-path/'));
    expect(preview.titleLength).toBe('My Custom Title'.length);
    expect(preview.metaDescriptionLength).toBe('My custom description for searchers.'.length);
  });

  it('derives the canonical URL from the slug when there is no override', () => {
    const preview = buildArticlePreview(base);
    expect(preview.canonicalUrl).toBe(absoluteUrl('/articles/best-running-shoes/'));
  });

  it('counts words and reading minutes for a known body', () => {
    // Heading + body text: Intro(1) One(2) two(3) three(4) Details(5) Four(6) five(7)
    const preview = buildArticlePreview(base);
    expect(preview.wordCount).toBe(7);
    // Math.ceil(7 / 220) = 1
    expect(preview.readingMinutes).toBe(1);
  });

  it('rounds reading minutes up and returns 0 for an empty body', () => {
    const long = buildArticlePreview({
      ...base,
      content_html: `<p>${'word '.repeat(441)}</p>`
    });
    expect(long.wordCount).toBe(441);
    expect(long.readingMinutes).toBe(3); // ceil(441/220)

    const empty = buildArticlePreview({ ...base, content_html: '' });
    expect(empty.wordCount).toBe(0);
    expect(empty.readingMinutes).toBe(0);
  });

  it('builds toc ids matching the headings order', () => {
    const preview = buildArticlePreview({
      ...base,
      content_html: '<h2>Intro</h2><p>x</p><h3>Details</h3><h2>Intro</h2>'
    });
    expect(preview.headings).toEqual([
      { level: 2, text: 'Intro' },
      { level: 3, text: 'Details' },
      { level: 2, text: 'Intro' }
    ]);
    expect(preview.toc).toEqual([
      { level: 2, text: 'Intro', id: 'intro' },
      { level: 3, text: 'Details', id: 'details' },
      { level: 2, text: 'Intro', id: 'intro-2' }
    ]);
    expect(preview.toc.map((t) => t.id)).toEqual(headingAnchorIds(preview.headings));
  });
});

describe('attachHeadingIds', () => {
  it('assigns ids to heading opening tags in order', () => {
    const html = '<p>Before</p><h2>Intro</h2><p>Middle</p><h3>Details</h3>';
    expect(attachHeadingIds(html, [
      { level: 2, text: 'Intro' },
      { level: 3, text: 'Details' }
    ])).toBe('<p>Before</p><h2 id="intro">Intro</h2><p>Middle</p><h3 id="details">Details</h3>');
  });

  it('uses toc ids when headings already carry them, and dedupes repeats', () => {
    const html = '<h2>Intro</h2><h2>Intro</h2>';
    expect(attachHeadingIds(html, [
      { level: 2, text: 'Intro', id: 'intro' },
      { level: 2, text: 'Intro', id: 'intro-2' }
    ])).toBe('<h2 id="intro">Intro</h2><h2 id="intro-2">Intro</h2>');
  });

  it('preserves other attributes and other tags untouched', () => {
    const html = '<p id="keep-me">Text</p><h3 class="sub" data-x="1">Details</h3><p>After</p>';
    expect(attachHeadingIds(html, [{ level: 3, text: 'Details' }])).toBe(
      '<p id="keep-me">Text</p><h3 id="details" class="sub" data-x="1">Details</h3><p>After</p>'
    );
  });

  it('replaces an existing id instead of duplicating the attribute', () => {
    const html = '<h2 id="old-id">Intro</h2>';
    expect(attachHeadingIds(html, [{ level: 2, text: 'Intro' }])).toBe('<h2 id="intro">Intro</h2>');
  });

  it('leaves extra headings untouched when there are fewer toc entries than tags', () => {
    const html = '<h2>Intro</h2><h2>Extra</h2>';
    expect(attachHeadingIds(html, [{ level: 2, text: 'Intro' }])).toBe('<h2 id="intro">Intro</h2><h2>Extra</h2>');
  });

  it('returns the html unchanged when there are no headings', () => {
    const html = '<p>No headings</p>';
    expect(attachHeadingIds(html, [])).toBe(html);
  });
});
