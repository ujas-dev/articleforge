import { describe, it, expect } from 'vitest';
import { filterArticles } from './article-filters';
import type { ArticleStatus } from './article-state';

interface Item {
  id: string;
  title: string;
  slug: string;
  keyword: string;
  status: ArticleStatus;
  published_at: string | null;
  created_at: string;
}

const articles: Item[] = [
  {
    id: 'a1',
    title: 'Best Running Shoes',
    slug: 'best-running-shoes',
    keyword: 'marathon',
    status: 'published',
    published_at: '2026-01-01T00:00:00.000Z',
    created_at: '2026-01-01T00:00:00.000Z'
  },
  {
    id: 'a2',
    title: 'Coffee Brewing Guide',
    slug: 'coffee-brewing-guide',
    keyword: 'espresso',
    status: 'draft',
    published_at: null,
    created_at: '2026-01-02T00:00:00.000Z'
  },
  {
    id: 'a3',
    title: 'Retro Running Watch',
    slug: 'retro-watch-review',
    keyword: 'fitness',
    status: 'archived',
    published_at: null,
    created_at: '2026-01-03T00:00:00.000Z'
  }
];

const ids = (items: Item[]) => items.map((a) => a.id);

describe('filterArticles', () => {
  it('returns all articles when the query is blank and status is all', () => {
    expect(ids(filterArticles(articles, '', 'all'))).toEqual(['a1', 'a2', 'a3']);
    expect(ids(filterArticles(articles, '   ', 'all'))).toEqual(['a1', 'a2', 'a3']);
  });

  it('matches case-insensitively on title', () => {
    expect(ids(filterArticles(articles, 'running', 'all'))).toEqual(['a1', 'a3']);
    expect(ids(filterArticles(articles, 'RUNNING', 'all'))).toEqual(['a1', 'a3']);
  });

  it('matches on keyword', () => {
    expect(ids(filterArticles(articles, 'espresso', 'all'))).toEqual(['a2']);
  });

  it('matches on slug and trims the query', () => {
    expect(ids(filterArticles(articles, '  retro-watch  ', 'all'))).toEqual(['a3']);
  });

  it('filters by status', () => {
    expect(ids(filterArticles(articles, '', 'draft'))).toEqual(['a2']);
    expect(ids(filterArticles(articles, '', 'published'))).toEqual(['a1']);
    expect(ids(filterArticles(articles, '', 'archived'))).toEqual(['a3']);
  });

  it('combines query and status filters', () => {
    expect(ids(filterArticles(articles, 'running', 'archived'))).toEqual(['a3']);
    expect(ids(filterArticles(articles, 'running', 'draft'))).toEqual([]);
  });

  it('returns an empty array when nothing matches', () => {
    expect(filterArticles(articles, 'nonexistent', 'all')).toEqual([]);
  });

  it('does not mutate the input array', () => {
    const copy = [...articles];
    filterArticles(articles, 'coffee', 'all');
    expect(articles).toEqual(copy);
  });
});
