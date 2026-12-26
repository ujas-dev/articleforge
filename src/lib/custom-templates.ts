import { getSupabase } from './supabase';
import { escapeHtml } from './escape';
import { toFriendlyError } from './errors';

/** Prefix separating a custom-template row id from built-in template slugs in a <select>. */
export const CUSTOM_TEMPLATE_PREFIX = 'custom:';

const MAX_NAME = 80;
const MAX_DESCRIPTION = 200;
const MAX_HEADING = 120;
const MAX_HEADINGS = 20;

const TEMPLATE_COLUMNS = 'id, name, description, structure_json';

export interface CustomTemplate {
  id: string;
  name: string;
  description: string;
  outline: string[];
}

/** Collapses whitespace and trims, like the `text()` helper in seo-settings. */
function cleanText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim().replace(/\s+/g, ' ');
}

/** One heading per line: trim each line, collapse internal whitespace, drop blanks. */
export function parseOutlineInput(text: string): string[] {
  if (typeof text !== 'string') return [];
  return text
    .split(/\r?\n/)
    .map((line) => cleanText(line))
    .filter(Boolean);
}

export type ValidateCustomTemplateResult =
  | { ok: true; value: { name: string; description: string; outline: string[] } }
  | { ok: false; errors: string[] };

export function validateCustomTemplateInput(input: {
  name?: unknown;
  description?: unknown;
  outlineText?: unknown;
}): ValidateCustomTemplateResult {
  const errors: string[] = [];

  const name = cleanText(input?.name);
  if (!name) {
    errors.push('Name is required and must be 3-80 characters.');
  } else if (name.length < 3) {
    errors.push('Name must be at least 3 characters.');
  } else if (name.length > MAX_NAME) {
    errors.push(`Name must be at most ${MAX_NAME} characters.`);
  }

  const description = cleanText(input?.description);
  if (description.length > MAX_DESCRIPTION) {
    errors.push(`Description must be at most ${MAX_DESCRIPTION} characters.`);
  }

  let outline: string[] = [];
  if (typeof input?.outlineText === 'string') {
    outline = parseOutlineInput(input.outlineText);
  } else if (Array.isArray(input?.outlineText)) {
    outline = input.outlineText
      .filter((item): item is string => typeof item === 'string')
      .map((item) => cleanText(item))
      .filter(Boolean);
  }

  if (outline.length === 0) {
    errors.push('Outline is required: add at least one heading.');
  }
  if (outline.length > MAX_HEADINGS) {
    errors.push(`Outline must have at most ${MAX_HEADINGS} headings.`);
  }
  if (outline.some((heading) => heading.length > MAX_HEADING)) {
    errors.push(`Each heading must be at most ${MAX_HEADING} characters.`);
  }

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, value: { name, description, outline } };
}

/** Matches the seeded `structure_json` shape in supabase/migrations/0001_init.sql. */
export function toStructureJson(outline: string[]): { type: 'h2'; text: string }[] {
  if (!Array.isArray(outline)) return [];
  return outline
    .map((heading) => cleanText(heading))
    .filter(Boolean)
    .map((text) => ({ type: 'h2' as const, text }));
}

/**
 * Trust boundary: `structure_json` comes back from Postgres as `unknown`, so
 * accept the seeded `{type,text}` rows or plain strings, and drop everything
 * else (blank strings, numbers, objects without a text string).
 */
export function fromStructureJson(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const outline: string[] = [];
  for (const item of raw) {
    if (typeof item === 'string') {
      const text = cleanText(item);
      if (text) outline.push(text);
    } else if (typeof item === 'object' && item !== null) {
      const text = cleanText((item as Record<string, unknown>).text);
      if (text) outline.push(text);
    }
  }
  return outline;
}

/**
 * `<h2>heading</h2><p>Write about heading for keyword.</p>` per heading,
 * mirroring applyTemplate in templates.ts. The {keyword} placeholder is
 * replaced first, then heading and keyword are escaped, so user text can
 * never inject raw HTML into content_html.
 */
export function applyCustomTemplate(outline: string[], keyword: string): string {
  if (!Array.isArray(outline)) return '';
  const keywordText = cleanText(keyword);
  const escapedKeyword = escapeHtml(keywordText);
  return outline
    .map((heading) => {
      if (typeof heading !== 'string') return '';
      const replaced = cleanText(heading.replace(/\{keyword\}/g, keywordText));
      if (!replaced) return '';
      const escapedHeading = escapeHtml(replaced);
      return `<h2>${escapedHeading}</h2><p>Write about ${escapedHeading} for ${escapedKeyword}.</p>`;
    })
    .filter(Boolean)
    .join('\n');
}

export function customTemplateValue(id: string): string {
  const clean = typeof id === 'string' ? id.trim() : '';
  if (!clean) return '';
  return clean.startsWith(CUSTOM_TEMPLATE_PREFIX) ? clean : `${CUSTOM_TEMPLATE_PREFIX}${clean}`;
}

export function parseCustomTemplateValue(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed.startsWith(CUSTOM_TEMPLATE_PREFIX)) return null;
  const id = trimmed.slice(CUSTOM_TEMPLATE_PREFIX.length).trim();
  return id ? id : null;
}

interface TemplateRow {
  id: string;
  name: string;
  description: string;
  structure_json: unknown;
}

function toCustomTemplate(row: TemplateRow): CustomTemplate {
  return {
    id: String(row.id ?? ''),
    name: String(row.name ?? ''),
    description: String(row.description ?? ''),
    outline: fromStructureJson(row.structure_json)
  };
}

/** getUser() validates the token with Supabase Auth (finding F15, as in createArticle). */
async function requireUserId(): Promise<string> {
  const { data: auth, error: authError } = await getSupabase().auth.getUser();
  const user = auth?.user;
  if (authError || !user) throw new Error('Not authenticated');
  return user.id;
}

export async function listCustomTemplates(): Promise<CustomTemplate[]> {
  const userId = await requireUserId();
  const { data, error } = await getSupabase()
    .from('templates')
    .select(TEMPLATE_COLUMNS)
    .eq('author_id', userId)
    .eq('is_default', false)
    .order('created_at', { ascending: true });
  if (error) throw toFriendlyError(error, 'Load templates');
  return ((data ?? []) as TemplateRow[]).map(toCustomTemplate);
}

export async function createCustomTemplate(input: {
  name: string;
  description: string;
  outline: string[];
}): Promise<CustomTemplate> {
  const outlineText = Array.isArray(input?.outline)
    ? input.outline.join('\n')
    : input?.outline;
  const validated = validateCustomTemplateInput({
    name: input?.name,
    description: input?.description,
    outlineText
  });
  if (!validated.ok) throw new Error(validated.errors[0]);
  const userId = await requireUserId();
  const { data, error } = await getSupabase()
    .from('templates')
    .insert({
      author_id: userId,
      name: validated.value.name,
      description: validated.value.description,
      structure_json: toStructureJson(validated.value.outline),
      is_default: false
    })
    .select(TEMPLATE_COLUMNS)
    .single();
  if (error) throw toFriendlyError(error, 'Create template');
  return toCustomTemplate(data as TemplateRow);
}

export async function deleteCustomTemplate(id: string): Promise<void> {
  const userId = await requireUserId();
  const { error } = await getSupabase()
    .from('templates')
    .delete()
    .eq('id', id)
    .eq('author_id', userId);
  if (error) throw toFriendlyError(error, 'Delete template');
}
