import type { ArticleStatus } from './article-state';

export type ArticleStatusFilter = 'all' | ArticleStatus;

export interface FilterableArticle {
  title: string;
  slug: string;
  keyword: string;
  status: ArticleStatus;
}

/**
 * Filters dashboard articles by a trimmed, case-insensitive substring query
 * across title, keyword, and slug, plus an optional status filter.
 */
export function filterArticles<T extends FilterableArticle>(
  articles: readonly T[],
  query: string,
  status: ArticleStatusFilter = 'all'
): T[] {
  const needle = query.trim().toLowerCase();
  return articles.filter((article) => {
    if (status !== 'all' && article.status !== status) return false;
    if (!needle) return true;
    return (
      article.title.toLowerCase().includes(needle) ||
      article.keyword.toLowerCase().includes(needle) ||
      article.slug.toLowerCase().includes(needle)
    );
  });
}
