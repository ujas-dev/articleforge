import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * Supabase is mocked like src/lib/articles.test.ts so these tests pin the
 * shape of every query: table, columns, filters, and auth via getUser().
 * Pure helpers are tested without any DB involvement.
 */
const mocks = vi.hoisted(() => ({ from: vi.fn(), getUser: vi.fn() }));

vi.mock('./supabase', () => ({
  getSupabase: () => ({ from: mocks.from, auth: { getUser: mocks.getUser } })
}));

import {
  CUSTOM_TEMPLATE_PREFIX,
  applyCustomTemplate,
  createCustomTemplate,
  customTemplateValue,
  deleteCustomTemplate,
  fromStructureJson,
  listCustomTemplates,
  parseCustomTemplateValue,
  parseOutlineInput,
  toStructureJson,
  validateCustomTemplateInput
} from './custom-templates';

interface DbResult {
  data: unknown;
  error: { code?: string; message: string } | null;
}

type CallRecorder = Record<string, unknown[][]>;

const CHAIN = ['select', 'eq', 'is', 'order', 'limit', 'insert', 'update', 'delete'] as const;

function fakeBuilder(result: DbResult) {
  const calls: CallRecorder = {};
  const builder: Record<string, unknown> = {};
  for (const method of CHAIN) {
    builder[method] = (...args: unknown[]) => {
      calls[method] = [...(calls[method] ?? []), args];
      return builder;
    };
  }
  builder.single = () => Promise.resolve(result);
  builder.maybeSingle = () => Promise.resolve(result);
  builder.then = (
    onFulfilled: (value: DbResult) => unknown,
    onRejected?: (reason: unknown) => unknown
  ) => Promise.resolve(result).then(onFulfilled, onRejected);
  return { builder, calls };
}

/** Queues one fake query builder per upcoming `from()` call and records their args. */
function stubQueries(...results: DbResult[]): CallRecorder[] {
  const recorders: CallRecorder[] = [];
  const queue = results.map((result) => {
    const { builder, calls } = fakeBuilder(result);
    recorders.push(calls);
    return builder;
  });
  let index = 0;
  mocks.from.mockImplementation(() => queue[index++] ?? queue[queue.length - 1]);
  return recorders;
}

const ok = (data: unknown): DbResult => ({ data, error: null });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getUser.mockResolvedValue({ data: { user: { id: 'user-1' } }, error: null });
  mocks.from.mockReset();
});

describe('parseOutlineInput', () => {
  it('splits one heading per line, trims, and drops blanks', () => {
    expect(parseOutlineInput('  Intro  \n\n   \nBody\n  FAQ ')).toEqual(['Intro', 'Body', 'FAQ']);
  });

  it('handles CRLF line endings', () => {
    expect(parseOutlineInput('Intro\r\nBody\r\n')).toEqual(['Intro', 'Body']);
  });

  it('collapses runs of internal whitespace', () => {
    expect(parseOutlineInput('My   Heading')).toEqual(['My Heading']);
  });

  it('returns an empty array for empty or blank-only text', () => {
    expect(parseOutlineInput('')).toEqual([]);
    expect(parseOutlineInput('  \n \n')).toEqual([]);
  });
});

describe('validateCustomTemplateInput', () => {
  it('accepts valid input and trims/collapses whitespace like seo-settings text()', () => {
    const result = validateCustomTemplateInput({
      name: '  My   Template ',
      description: '  Some   description ',
      outlineText: ' Intro\n\n Step  1 '
    });
    expect(result).toEqual({
      ok: true,
      value: { name: 'My Template', description: 'Some description', outline: ['Intro', 'Step 1'] }
    });
  });

  it('treats a missing description as empty', () => {
    const result = validateCustomTemplateInput({ name: 'Valid name', outlineText: 'Intro' });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.description).toBe('');
  });

  it('rejects a missing name', () => {
    const result = validateCustomTemplateInput({ outlineText: 'Intro' });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join(' ')).toMatch(/name/i);
  });

  it('rejects a name shorter than 3 or longer than 80 characters', () => {
    expect(validateCustomTemplateInput({ name: 'ab', outlineText: 'Intro' }).ok).toBe(false);
    expect(validateCustomTemplateInput({ name: 'x'.repeat(81), outlineText: 'Intro' }).ok).toBe(false);
    expect(validateCustomTemplateInput({ name: 'abc', outlineText: 'Intro' }).ok).toBe(true);
    expect(validateCustomTemplateInput({ name: 'x'.repeat(80), outlineText: 'Intro' }).ok).toBe(true);
  });

  it('rejects a description longer than 200 characters', () => {
    const result = validateCustomTemplateInput({
      name: 'Valid name',
      description: 'd'.repeat(201),
      outlineText: 'Intro'
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join(' ')).toMatch(/description/i);
  });

  it('rejects a missing outline', () => {
    const result = validateCustomTemplateInput({ name: 'Valid name', outlineText: '  \n \n' });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join(' ')).toMatch(/outline|heading/i);
  });

  it('rejects more than 20 headings', () => {
    const outlineText = Array.from({ length: 21 }, (_, i) => `Heading ${i + 1}`).join('\n');
    const result = validateCustomTemplateInput({ name: 'Valid name', outlineText });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join(' ')).toMatch(/20/);
  });

  it('rejects a heading longer than 120 characters', () => {
    const result = validateCustomTemplateInput({ name: 'Valid name', outlineText: 'h'.repeat(121) });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join(' ')).toMatch(/120|heading/i);
  });

  it('collects multiple errors and rejects non-string input defensively', () => {
    const result = validateCustomTemplateInput({ name: 42, outlineText: undefined });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.length).toBeGreaterThanOrEqual(2);
  });
});

describe('structure_json round-trip', () => {
  it('serialises headings to the seeded {type:"h2",text} shape', () => {
    expect(toStructureJson(['Intro', 'Body'])).toEqual([
      { type: 'h2', text: 'Intro' },
      { type: 'h2', text: 'Body' }
    ]);
  });

  it('round-trips outline -> structure_json -> outline', () => {
    const outline = ['Intro', 'Step 1', 'FAQ'];
    expect(fromStructureJson(toStructureJson(outline))).toEqual(outline);
  });

  it('fromStructureJson is defensive about non-array input', () => {
    expect(fromStructureJson(null)).toEqual([]);
    expect(fromStructureJson(undefined)).toEqual([]);
    expect(fromStructureJson('Intro')).toEqual([]);
    expect(fromStructureJson(42)).toEqual([]);
    expect(fromStructureJson({ type: 'h2', text: 'Intro' })).toEqual([]);
  });

  it('fromStructureJson accepts strings and {type,text} objects, dropping junk', () => {
    expect(
      fromStructureJson([
        '  Intro ',
        { type: 'h2', text: ' Body ' },
        { type: 'h2' },
        { text: '' },
        { text: 123 },
        null,
        42,
        '   ',
        { type: 'h2', text: '  FAQ  ' }
      ])
    ).toEqual(['Intro', 'Body', 'FAQ']);
  });
});

describe('applyCustomTemplate', () => {
  it('renders one escaped <h2> plus a "Write about" paragraph per heading', () => {
    expect(applyCustomTemplate(['Intro', 'Body'], 'shoes')).toBe(
      '<h2>Intro</h2><p>Write about Intro for shoes.</p>\n<h2>Body</h2><p>Write about Body for shoes.</p>'
    );
  });

  it('replaces the {keyword} placeholder in heading and paragraph', () => {
    const html = applyCustomTemplate(['Best {keyword} guide'], 'running shoes');
    expect(html).toContain('<h2>Best running shoes guide</h2>');
    expect(html).toContain('<p>Write about Best running shoes guide for running shoes.</p>');
    expect(html).not.toContain('{keyword}');
  });

  it('escapes a <script> heading instead of inserting raw HTML', () => {
    const html = applyCustomTemplate(['<script>alert(1)</script>'], 'x');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  });

  it('escapes the keyword wherever it is inserted', () => {
    const html = applyCustomTemplate(['Intro {keyword}'], '<img src=x onerror=alert(1)>');
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).not.toContain('{keyword}');
  });

  it('returns empty string for an empty outline', () => {
    expect(applyCustomTemplate([], 'kw')).toBe('');
  });
});

describe('custom template select values', () => {
  it('uses the custom: prefix', () => {
    expect(CUSTOM_TEMPLATE_PREFIX).toBe('custom:');
    expect(customTemplateValue('abc-123')).toBe('custom:abc-123');
  });

  it('round-trips customTemplateValue <-> parseCustomTemplateValue', () => {
    expect(parseCustomTemplateValue(customTemplateValue('abc-123'))).toBe('abc-123');
    expect(parseCustomTemplateValue('custom:abc-123')).toBe('abc-123');
  });

  it('returns null for blank, prefix-only, and built-in values', () => {
    expect(parseCustomTemplateValue('')).toBeNull();
    expect(parseCustomTemplateValue('custom:')).toBeNull();
    expect(parseCustomTemplateValue('how-to')).toBeNull();
    expect(parseCustomTemplateValue(null)).toBeNull();
    expect(parseCustomTemplateValue(undefined)).toBeNull();
  });
});

describe('listCustomTemplates', () => {
  it("queries the user's non-default templates oldest first and maps structure_json", async () => {
    const [calls] = stubQueries(
      ok([
        { id: 't1', name: 'My Template', description: 'Desc', structure_json: [{ type: 'h2', text: 'Intro' }] },
        { id: 't2', name: 'Second', description: '', structure_json: ['Body'] }
      ])
    );

    await expect(listCustomTemplates()).resolves.toEqual([
      { id: 't1', name: 'My Template', description: 'Desc', outline: ['Intro'] },
      { id: 't2', name: 'Second', description: '', outline: ['Body'] }
    ]);

    expect(mocks.from).toHaveBeenCalledWith('templates');
    expect(String(calls.select?.[0]?.[0])).toContain('structure_json');
    expect(calls.eq).toEqual([
      ['author_id', 'user-1'],
      ['is_default', false]
    ]);
    expect(calls.order?.[0]).toEqual(['created_at', { ascending: true }]);
  });

  it('throws Not authenticated without querying when there is no user', async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: { message: 'Auth session missing!' } });

    await expect(listCustomTemplates()).rejects.toThrow('Not authenticated');
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it('surfaces a friendly error when the query fails', async () => {
    stubQueries({ data: null, error: { message: 'boom' } });

    await expect(listCustomTemplates()).rejects.toThrow('Load templates failed: boom');
  });
});

describe('createCustomTemplate', () => {
  it('inserts a non-default template for the user and returns the mapped row', async () => {
    const [calls] = stubQueries(
      ok({
        id: 't1',
        name: 'My Template',
        description: 'Desc',
        structure_json: [
          { type: 'h2', text: 'Intro' },
          { type: 'h2', text: 'Body' }
        ]
      })
    );

    await expect(
      createCustomTemplate({ name: 'My Template', description: 'Desc', outline: ['Intro', 'Body'] })
    ).resolves.toEqual({ id: 't1', name: 'My Template', description: 'Desc', outline: ['Intro', 'Body'] });

    expect(mocks.from).toHaveBeenCalledWith('templates');
    expect(calls.insert?.[0]?.[0]).toEqual({
      author_id: 'user-1',
      name: 'My Template',
      description: 'Desc',
      structure_json: [
        { type: 'h2', text: 'Intro' },
        { type: 'h2', text: 'Body' }
      ],
      is_default: false
    });
    expect(String(calls.select?.[0]?.[0])).toContain('structure_json');
  });

  it('throws the first validation error before touching the database', async () => {
    await expect(createCustomTemplate({ name: '', description: '', outline: [] })).rejects.toThrow(/name/i);
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it('throws Not authenticated for valid input when there is no user', async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: { message: 'Auth session missing!' } });

    await expect(
      createCustomTemplate({ name: 'My Template', description: '', outline: ['Intro'] })
    ).rejects.toThrow('Not authenticated');
    expect(mocks.from).not.toHaveBeenCalled();
  });
});

describe('deleteCustomTemplate', () => {
  it("deletes only the current user's template by id", async () => {
    const [calls] = stubQueries(ok(null));

    await deleteCustomTemplate('t1');

    expect(mocks.from).toHaveBeenCalledWith('templates');
    expect(calls.delete).toEqual([[]]);
    expect(calls.eq).toEqual([
      ['id', 't1'],
      ['author_id', 'user-1']
    ]);
  });

  it('throws Not authenticated without querying when there is no user', async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: { message: 'Auth session missing!' } });

    await expect(deleteCustomTemplate('t1')).rejects.toThrow('Not authenticated');
    expect(mocks.from).not.toHaveBeenCalled();
  });
});
