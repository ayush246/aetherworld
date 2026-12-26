import type { MindAsk } from '../shared/mind';
import { isAsk, Thinker } from './mind';

const who = { name: 'Mira', title: 'Elf Gardener', home: 'Arcane Reach', nature: 'kind', mood: 'glad', friends: ['Tobin'], rivals: [], memories: [] };
const ask: MindAsk = { kind: 'ambition', who, scene: 'It is dusk.', choices: ['Grow a garden', 'Bring Tobin a gift'] };

/** A stand-in for Ollama that says what it is told to. */
const model = (said: string, names = ['qwen3.5:4b']) => {
  const calls: string[] = [];
  const get = (async (url: string) => {
    calls.push(String(url));
    return Response.json(String(url).endsWith('/tags') ? { models: names.map((name) => ({ name })) } : { message: { content: said } });
  }) as unknown as typeof fetch;
  return { get, calls };
};

describe('thinking', () => {
  it('turns the answer into one of the choices', async () => {
    const { get } = model('{"choice":2,"thought":"He would like that."}');
    expect(await new Thinker(get).think(ask)).toEqual({ choice: 1, thought: 'He would like that.' });
  });
  it('takes nothing that is not on the list', async () => {
    for (const said of ['{"choice":7,"thought":"x"}', '{"choice":1}', 'Certainly! Here is', '[]', 'null']) expect(await new Thinker(model(said).get).think(ask)).toBeNull();
  });
  it('is not hurried', async () => {
    let now = 100_000;
    const { get, calls } = model('{"choice":1,"thought":"x"}');
    const t = new Thinker(get, () => now);
    const [a, b] = await Promise.all([t.think(ask), t.think(ask)]);
    expect([a, b].filter(Boolean)).toHaveLength(1);
    now += 3000;
    expect(await t.think(ask)).toBeNull();
    now += 10_000;
    expect(await t.think(ask)).not.toBeNull();
    expect(calls.filter((c) => c.endsWith('/chat'))).toHaveLength(2);
  });
  it('stops when nobody wants to know any more', async () => {
    const gone = new AbortController();
    const { get } = model('');
    const slow = ((url: string, init?: RequestInit) =>
      url.endsWith('/chat') ? new Promise((_, no) => init!.signal!.addEventListener('abort', () => no(new Error('aborted')))) : get(url, init)) as unknown as typeof fetch;
    const answer = new Thinker(slow).think(ask, gone.signal);
    setTimeout(() => gone.abort(), 5);
    expect(await answer).toBeNull();
  });
  it('gets along without a model', async () => {
    const none = (async () => {
      throw new Error('refused');
    }) as unknown as typeof fetch;
    expect(await new Thinker(none).ready()).toBeNull();
    expect(await new Thinker(none).think(ask)).toBeNull();
    expect(await new Thinker(model('', ['nomic-embed-text']).get).ready()).toBeNull();
  });
  it('knows a question when it sees one', () => {
    expect(isAsk(ask)).toBe(true);
    for (const junk of [null, 'x', {}, { kind: 'ambition' }, { ...ask, choices: [] }, { kind: 'talk', a: who }]) expect(isAsk(junk)).toBe(false);
  });
});
