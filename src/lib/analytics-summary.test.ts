import { describe, it, expect } from 'vitest';
import { summarizeAnalytics, buildAnalyticsCsv } from './analytics-summary';
import type { AnalyticsEventRow } from './analytics-summary';

const ev = (article_id: string, event_type: string, referrer_host = ''): AnalyticsEventRow => ({
  article_id,
  event_type,
  referrer_host,
});

describe('summarizeAnalytics', () => {
  it('handles empty input', () => {
    const s = summarizeAnalytics([], []);
    expect(s.totalViews).toBe(0);
    expect(s.articlesWithViews).toBe(0);
    expect(s.topReferrer).toBeNull();
    expect(s.articles).toEqual([]);
    expect(s.topReferrers).toEqual([]);
    expect(s.scrollTotals).toEqual({ scroll_25: 0, scroll_50: 0, scroll_75: 0, scroll_100: 0 });
    expect(s.overallCompletionRate).toBe(0);
  });

  it('counts views per article and includes zero-view articles', () => {
    const s = summarizeAnalytics(
      [
        { id: 'a', title: 'Alpha' },
        { id: 'b', title: 'Beta' },
      ],
      [ev('a', 'view'), ev('a', 'view')],
    );
    expect(s.totalViews).toBe(2);
    expect(s.articlesWithViews).toBe(1);
    expect(s.articles).toHaveLength(2);
    expect(s.articles[0]).toMatchObject({ articleId: 'a', title: 'Alpha', views: 2 });
    expect(s.articles[1]).toMatchObject({ articleId: 'b', title: 'Beta', views: 0 });
  });

  it('counts scroll events per article and in totals', () => {
    const s = summarizeAnalytics(
      [{ id: 'a', title: 'Alpha' }],
      [
        ev('a', 'view'),
        ev('a', 'view'),
        ev('a', 'scroll_25'),
        ev('a', 'scroll_50'),
        ev('a', 'scroll_75'),
        ev('a', 'scroll_100'),
        ev('a', 'scroll_100'),
      ],
    );
    expect(s.articles[0].scroll).toEqual({ scroll_25: 1, scroll_50: 1, scroll_75: 1, scroll_100: 2 });
    expect(s.scrollTotals).toEqual({ scroll_25: 1, scroll_50: 1, scroll_75: 1, scroll_100: 2 });
  });

  it('computes completionRate and reach25Rate, 0 when no views', () => {
    const s = summarizeAnalytics(
      [
        { id: 'a', title: 'Alpha' },
        { id: 'b', title: 'Beta' },
      ],
      [ev('a', 'view'), ev('a', 'view'), ev('a', 'view'), ev('a', 'view'), ev('a', 'scroll_100'), ev('a', 'scroll_25'), ev('a', 'scroll_25')],
    );
    const a = s.articles.find((x) => x.articleId === 'a');
    const b = s.articles.find((x) => x.articleId === 'b');
    expect(a?.completionRate).toBe(0.25);
    expect(a?.reach25Rate).toBe(0.5);
    expect(b?.completionRate).toBe(0);
    expect(b?.reach25Rate).toBe(0);
    expect(s.overallCompletionRate).toBe(0.25);
  });

  it('caps completionRate at 1 when scroll_100 exceeds views', () => {
    const s = summarizeAnalytics(
      [{ id: 'a', title: 'Alpha' }],
      [ev('a', 'view'), ev('a', 'scroll_100'), ev('a', 'scroll_100'), ev('a', 'scroll_100')],
    );
    expect(s.articles[0].completionRate).toBe(1);
    expect(s.overallCompletionRate).toBe(1);
  });

  it('ignores unknown event types everywhere', () => {
    const s = summarizeAnalytics(
      [{ id: 'a', title: 'Alpha' }],
      [ev('a', 'view'), ev('a', 'click', 'spam.example'), ev('a', 'VIEW', 'spam.example'), ev('a', '')],
    );
    expect(s.totalViews).toBe(1);
    expect(s.articles[0].views).toBe(1);
    expect(s.scrollTotals).toEqual({ scroll_25: 0, scroll_50: 0, scroll_75: 0, scroll_100: 0 });
    expect(s.topReferrers).toEqual([{ host: 'direct', count: 1 }]);
  });

  it('counts unknown-article events in totals/referrers/scrollTotals but not per-article rows', () => {
    const s = summarizeAnalytics(
      [{ id: 'a', title: 'Alpha' }],
      [
        ev('ghost', 'view', 'news.example'),
        ev('ghost', 'scroll_100'),
        ev('ghost', 'scroll_25'),
      ],
    );
    expect(s.totalViews).toBe(1);
    expect(s.articlesWithViews).toBe(1);
    expect(s.articles).toHaveLength(1);
    expect(s.articles[0]).toMatchObject({ articleId: 'a', views: 0 });
    expect(s.articles[0].scroll).toEqual({ scroll_25: 0, scroll_50: 0, scroll_75: 0, scroll_100: 0 });
    expect(s.scrollTotals.scroll_100).toBe(1);
    expect(s.scrollTotals.scroll_25).toBe(1);
    expect(s.topReferrers).toEqual([{ host: 'news.example', count: 1 }]);
    expect(s.topReferrer).toBe('news.example');
    // overall completion uses total scroll_100 / total views (capped)
    expect(s.overallCompletionRate).toBe(1);
  });

  it("maps empty referrer to 'direct' and sorts by count desc then host asc", () => {
    const s = summarizeAnalytics(
      [{ id: 'a', title: 'Alpha' }],
      [
        ev('a', 'view', ''),
        ev('a', 'view', 'beta.example'),
        ev('a', 'view', 'alpha.example'),
        ev('a', 'view', 'beta.example'),
        // scroll events must not inflate referrer counts (views-only, as before)
        ev('a', 'scroll_25', 'alpha.example'),
      ],
    );
    expect(s.topReferrers).toEqual([
      { host: 'beta.example', count: 2 },
      { host: 'alpha.example', count: 1 },
      { host: 'direct', count: 1 },
    ]);
    expect(s.topReferrer).toBe('beta.example');
  });

  it('sorts articles by views desc then title asc', () => {
    const s = summarizeAnalytics(
      [
        { id: 'b', title: 'Beta' },
        { id: 'a', title: 'Alpha' },
        { id: 'c', title: 'Gamma' },
      ],
      [ev('b', 'view'), ev('a', 'view'), ev('c', 'view'), ev('c', 'view')],
    );
    expect(s.articles.map((x) => x.articleId)).toEqual(['c', 'a', 'b']);
  });
});

describe('buildAnalyticsCsv', () => {
  it('emits header and trailing newline for empty summary', () => {
    const csv = buildAnalyticsCsv(summarizeAnalytics([], []));
    expect(csv).toBe('article_id,title,views,scroll_25,scroll_50,scroll_75,scroll_100,completion_rate\n');
  });

  it('emits one row per article with completion_rate as 0-1 decimal rounded to 3dp', () => {
    const s = summarizeAnalytics(
      [
        { id: 'a', title: 'Alpha' },
        { id: 'b', title: 'Beta' },
      ],
      [ev('a', 'view'), ev('a', 'view'), ev('a', 'scroll_100'), ev('b', 'view'), ev('b', 'view'), ev('b', 'view')],
    );
    const csv = buildAnalyticsCsv(s);
    expect(csv).toBe(
      'article_id,title,views,scroll_25,scroll_50,scroll_75,scroll_100,completion_rate\n' +
        'b,Beta,3,0,0,0,0,0.000\n' +
        'a,Alpha,2,0,0,0,1,0.500\n',
    );
  });

  it('quotes fields containing comma, quote, or newline and doubles internal quotes', () => {
    const s = summarizeAnalytics(
      [
        { id: 'a', title: 'Hello, "World"' },
        { id: 'b', title: 'Line1\nLine2' },
        { id: 'c', title: 'Plain' },
      ],
      [ev('a', 'view'), ev('b', 'view'), ev('c', 'view')],
    );
    const csv = buildAnalyticsCsv(s);
    expect(csv).toContain('"Hello, ""World"""');
    expect(csv).toContain('"Line1\nLine2"');
    // plain title stays unquoted
    expect(csv).toContain(',Plain,');
    expect(csv.endsWith('\n')).toBe(true);
    expect(csv.startsWith('article_id,title,views,scroll_25,scroll_50,scroll_75,scroll_100,completion_rate\n')).toBe(true);
  });
});
