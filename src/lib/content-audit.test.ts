import { describe, it, expect } from 'vitest';
import { auditContent, extractHeadings } from './content-audit';

describe('extractHeadings', () => {
  it('extracts heading levels and plain text in document order', () => {
    expect(extractHeadings('<h2>Intro</h2><p>x</p><h3>Details <strong>here</strong></h3>')).toEqual([
      { level: 2, text: 'Intro' },
      { level: 3, text: 'Details here' }
    ]);
  });

  it('ignores headings without a matching close tag', () => {
    expect(extractHeadings('<h2>Open<h3>Next</h3>')).toEqual([{ level: 3, text: 'Next' }]);
  });
});

describe('auditContent', () => {
  const good = {
    title: 'Best Running Shoes for 2026',
    keyword: 'running shoes',
    metaDescription:
      'A practical guide to the best running shoes for 2026, covering fit, cushioning, and budget picks.',
    html: `
      <h2>Why running shoes matter</h2>
      <p>Choosing the right running shoes keeps every run comfortable and injury-free.</p>
      <img src="https://cdn.example/a.png" alt="A running shoe">
      <h3>How to choose</h3>
      <p>Look at fit and cushioning before price.</p>
      <p>${'filler '.repeat(300)}</p>
    `
  };

  it('passes every check for a complete article', () => {
    const result = auditContent(good);
    expect(result.checks.length).toBeGreaterThanOrEqual(5);
    expect(result.checks.filter((c) => !c.ok)).toEqual([]);
    expect(result.wordCount).toBeGreaterThan(0);
  });

  it('flags an over-long title and a blank meta description', () => {
    const result = auditContent({ ...good, title: 'x'.repeat(61), metaDescription: '' });
    const byId = Object.fromEntries(result.checks.map((c) => [c.id, c]));
    expect(byId.title?.ok).toBe(false);
    expect(byId.metaDescription?.ok).toBe(false);
  });

  it('flags a keyword that is missing from the title or meta description', () => {
    const result = auditContent({
      ...good,
      title: 'A Different Topic',
      metaDescription: 'A completely unrelated sentence about something else entirely.'
    });
    const byId = Object.fromEntries(result.checks.map((c) => [c.id, c]));
    expect(byId.keywordTitle?.ok).toBe(false);
    expect(byId.keywordMeta?.ok).toBe(false);
  });

  it('requires the body to start at H2 and not skip levels', () => {
    expect(auditContent({ ...good, html: '<h3>Starts too deep</h3>' }).checks.find((c) => c.id === 'headings')?.ok).toBe(false);
    expect(auditContent({ ...good, html: '<h2>Intro</h2><h4>Skip</h4>' }).checks.find((c) => c.id === 'headings')?.ok).toBe(false);
    expect(auditContent({ ...good, html: '<h2>Intro</h2><h3>Child</h3>' }).checks.find((c) => c.id === 'headings')?.ok).toBe(true);
  });

  it('requires at least one heading', () => {
    const result = auditContent({ ...good, html: '<p>No headings here.</p>' });
    expect(result.checks.find((c) => c.id === 'headings')?.ok).toBe(false);
  });

  it('flags images that are missing an alt attribute but allows empty alt for decorative images', () => {
    const missing = auditContent({ ...good, html: `${good.html}<img src="https://cdn.example/b.png">` });
    expect(missing.checks.find((c) => c.id === 'imageAlt')?.ok).toBe(false);
    const decorative = auditContent({ ...good, html: `${good.html}<img src="https://cdn.example/b.png" alt="">` });
    expect(decorative.checks.find((c) => c.id === 'imageAlt')?.ok).toBe(true);
  });

  it('flags content below 300 words', () => {
    const result = auditContent({ ...good, html: '<h2>Short</h2><p>Just a few words.</p>' });
    expect(result.checks.find((c) => c.id === 'length')?.ok).toBe(false);
  });
});
