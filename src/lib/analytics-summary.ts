/**
 * Pure aggregation for the analytics dashboard.
 *
 * Semantics (preserving the previous inline dashboard computation):
 * - Only known event types count (`view`, `scroll_25`, `scroll_50`,
 *   `scroll_75`, `scroll_100`); anything else is ignored everywhere.
 * - Events whose `article_id` is not in the supplied article list still
 *   count toward totals (`totalViews`, `articlesWithViews`, referrers and
 *   `scrollTotals` / `overallCompletionRate`), but produce no per-article
 *   row. This matches the old dashboard, which counted all view rows.
 * - Referrers are counted from `view` events only (scroll events carry the
 *   same host and would inflate counts); an empty/missing host is `direct`.
 * - Every supplied article appears in the per-article list, even with zero
 *   views.
 * - Completion / reach rates are `scroll_100 / views` (resp. `scroll_25 /
 *   views`), capped to 0..1 and 0 when there are no views.
 */

export interface AnalyticsArticleRef {
  id: string;
  title: string;
}

export interface AnalyticsEventRow {
  article_id: string;
  event_type: string;
  referrer_host?: string | null;
}

export interface AnalyticsScrollCounts {
  scroll_25: number;
  scroll_50: number;
  scroll_75: number;
  scroll_100: number;
}

export interface ArticleAnalyticsSummary {
  articleId: string;
  title: string;
  views: number;
  scroll: AnalyticsScrollCounts;
  /** scroll_100 / views, capped 0..1, 0 when views = 0. */
  completionRate: number;
  /** scroll_25 / views, capped 0..1, 0 when views = 0. */
  reach25Rate: number;
}

export interface AnalyticsSummary {
  totalViews: number;
  /** Distinct article_ids with at least one view (including unknown ids). */
  articlesWithViews: number;
  topReferrer: string | null;
  articles: ArticleAnalyticsSummary[];
  topReferrers: { host: string; count: number }[];
  scrollTotals: AnalyticsScrollCounts;
  /** total scroll_100 / total views, capped 0..1, 0 when totalViews = 0. */
  overallCompletionRate: number;
}

const SCROLL_TYPES = ['scroll_25', 'scroll_50', 'scroll_75', 'scroll_100'] as const;

function rate(numerator: number, denominator: number): number {
  if (!denominator) return 0;
  return Math.min(1, Math.max(0, numerator / denominator));
}

function compareTitle(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function summarizeAnalytics(
  articles: readonly AnalyticsArticleRef[],
  events: readonly AnalyticsEventRow[],
): AnalyticsSummary {
  const byArticle = new Map<string, ArticleAnalyticsSummary>();
  for (const article of articles) {
    if (!byArticle.has(article.id)) {
      byArticle.set(article.id, {
        articleId: article.id,
        title: article.title,
        views: 0,
        scroll: { scroll_25: 0, scroll_50: 0, scroll_75: 0, scroll_100: 0 },
        completionRate: 0,
        reach25Rate: 0,
      });
    }
  }

  const scrollTotals: AnalyticsScrollCounts = { scroll_25: 0, scroll_50: 0, scroll_75: 0, scroll_100: 0 };
  let totalViews = 0;
  const viewedIds = new Set<string>();
  const referrerCounts = new Map<string, number>();

  for (const event of events) {
    if (event.event_type === 'view') {
      totalViews += 1;
      viewedIds.add(event.article_id);
      const host = event.referrer_host ? event.referrer_host : 'direct';
      referrerCounts.set(host, (referrerCounts.get(host) ?? 0) + 1);
      const row = byArticle.get(event.article_id);
      if (row) row.views += 1;
    } else if ((SCROLL_TYPES as readonly string[]).includes(event.event_type)) {
      const key = event.event_type as keyof AnalyticsScrollCounts;
      scrollTotals[key] += 1;
      const row = byArticle.get(event.article_id);
      if (row) row.scroll[key] += 1;
    }
    // Unknown event types are ignored.
  }

  const articleRows = [...byArticle.values()];
  for (const row of articleRows) {
    row.completionRate = rate(row.scroll.scroll_100, row.views);
    row.reach25Rate = rate(row.scroll.scroll_25, row.views);
  }
  articleRows.sort((a, b) => b.views - a.views || compareTitle(a.title, b.title));

  const topReferrers = [...referrerCounts.entries()]
    .map(([host, count]) => ({ host, count }))
    .sort((a, b) => b.count - a.count || compareTitle(a.host, b.host));

  return {
    totalViews,
    articlesWithViews: viewedIds.size,
    topReferrer: topReferrers[0]?.host ?? null,
    articles: articleRows,
    topReferrers,
    scrollTotals,
    overallCompletionRate: rate(scrollTotals.scroll_100, totalViews),
  };
}

const CSV_HEADER = 'article_id,title,views,scroll_25,scroll_50,scroll_75,scroll_100,completion_rate';

function csvField(value: string | number): string {
  const text = String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * Serializes a summary to CSV (one row per article, in summary order).
 * `completion_rate` is a decimal in 0..1 rounded to 3 decimal places
 * (e.g. `0.500`), not a percentage. Lines are joined with `\n` and the
 * output always ends with a trailing newline.
 */
export function buildAnalyticsCsv(summary: AnalyticsSummary): string {
  const lines = summary.articles.map((row) =>
    [
      csvField(row.articleId),
      csvField(row.title),
      csvField(row.views),
      csvField(row.scroll.scroll_25),
      csvField(row.scroll.scroll_50),
      csvField(row.scroll.scroll_75),
      csvField(row.scroll.scroll_100),
      csvField(row.completionRate.toFixed(3)),
    ].join(','),
  );
  return [CSV_HEADER, ...lines].join('\n') + '\n';
}
