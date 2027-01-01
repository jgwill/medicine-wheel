/**
 * The five forms of a decomposition and the twenty ways between them (jgwill/medicine-wheel#221).
 *
 * Each example was written by the code of the prototype it is an example of, from one
 * invented prompt (see `fixtures/decomposition/README.md` in ontology-core).
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import * as F from '@medicine-wheel/ontology-core/decomposition-forms';
import * as W from '@medicine-wheel/prompt-decomposition/forms';
import { MedicineWheelDecomposer } from '@medicine-wheel/prompt-decomposition';

const root = process.cwd();
const json = (path: string) => JSON.parse(readFileSync(resolve(root, path), 'utf8'));
const SHELF = 'src/ontology-core/fixtures/decomposition';
const site = json(`${SHELF}/site.json`);
const factory = json(`${SHELF}/factory.json`);
const miaco = json(`${SHELF}/miaco.json`);
const episode = json(`${SHELF}/episode.json`);
const wheel = json('src/prompt-decomposition/fixtures/wheel.json');

const schemas = {
  site: F.SiteDecompositionSchema,
  factory: F.FactoryDecompositionSchema,
  miaco: F.MiacoDecompositionSchema,
  episode: F.EpisodeDecompositionSchema,
  wheel: W.WheelDecompositionSchema,
} as const;
const examples = { site, factory, miaco, episode, wheel } as const;

/** Every pair, from its example. An episode gives its reading and the file of its folder. */
const pairs: Record<string, (r?: any) => F.Translation<any>> = {
  'site>factory': (r = site) => F.siteToFactory(r),
  'site>miaco': (r = site) => F.siteToMiaco(r),
  'site>episode': (r = site) => F.siteToEpisode(r),
  'site>wheel': (r = site) => W.siteToWheel(r),
  'factory>site': (r = factory) => F.factoryToSite(r),
  'factory>miaco': (r = factory) => F.factoryToMiaco(r),
  'factory>episode': (r = factory) => F.factoryToEpisode(r),
  'factory>wheel': (r = factory) => W.factoryToWheel(r),
  'miaco>site': (r = miaco) => F.miacoToSite(r),
  'miaco>factory': (r = miaco) => F.miacoToFactory(r),
  'miaco>episode': (r = miaco) => F.miacoToEpisode(r),
  'miaco>wheel': (r = miaco) => W.miacoToWheel(r),
  'episode>site': (r = episode) => F.episodeToSite(r, miaco),
  'episode>factory': (r = episode) => F.episodeToFactory(r, miaco),
  'episode>miaco': (r = episode) => F.episodeToMiaco(r, miaco),
  'episode>wheel': (r = episode) => W.episodeToWheel(r, miaco),
  'wheel>site': (r = wheel) => W.wheelToSite(r),
  'wheel>factory': (r = wheel) => W.wheelToFactory(r),
  'wheel>miaco': (r = wheel) => W.wheelToMiaco(r),
  'wheel>episode': (r = wheel) => W.wheelToEpisode(r),
};
const losses: Record<string, readonly F.PossibleLoss[]> = { ...F.TRANSLATION_LOSSES, ...W.WHEEL_TRANSLATION_LOSSES };
const anyItem = (path: string) => path.replace(/\[\d+\]/g, '[]');
const words = (v: unknown): string[] =>
  typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(words) : [];

describe('the forms', () => {
  it.each(F.DECOMPOSITION_FORM_IDS)('%s: its example parses to itself, and a key it does not know is kept', id => {
    const example = examples[id];
    expect(schemas[id].parse(example)).toEqual(example);
    expect(schemas[id].parse({ ...example, later: { a: 1 } })).toEqual({ ...example, later: { a: 1 } });
  });

  it('the two records beside a form parse to themselves', () => {
    const meta = json(`${SHELF}/miaco-meta.json`);
    const entry = json(`${SHELF}/episode-entry.json`);
    expect(F.MiacoTreeMetaSchema.parse(meta)).toEqual(meta);
    expect(F.EpisodeDecompositionEntrySchema.parse(entry)).toEqual(entry);
  });

  it('each says where it comes from, and where its schema is', () => {
    for (const id of F.DECOMPOSITION_FORM_IDS) {
      const form = F.DECOMPOSITION_FORMS[id];
      expect(form.id).toBe(id);
      expect(form.source.commit).toMatch(/^[0-9a-f]{7,}$/);
      expect(form.source.read).toMatch(/^\d{4}-\d\d-\d\d$/);
      const held = form.schema.from.startsWith('@medicine-wheel/prompt-decomposition') ? W : F;
      expect(held).toHaveProperty(form.schema.name);
    }
  });

  it('the wheel\'s own form stays in its package: this entry refers to it and holds no copy', () => {
    expect(F.DECOMPOSITION_FORMS.wheel.schema.from).toBe('@medicine-wheel/prompt-decomposition/forms');
    expect(Object.keys(F).filter(k => /^Wheel/.test(k))).toEqual([]);
    for (const file of F.DECOMPOSITION_FORMS.wheel.source.files) expect(existsSync(resolve(root, file))).toBe(true);
  });

  it('the wheel depends on no Miadi package', () => {
    for (const pkg of ['ontology-core', 'prompt-decomposition']) {
      const m = json(`src/${pkg}/package.json`);
      expect(Object.keys({ ...m.dependencies, ...m.devDependencies }).filter(d => /miadi|^mia-co$/.test(d))).toEqual([]);
      for (const file of readdirSync(resolve(root, `src/${pkg}/src`))) {
        expect(readFileSync(resolve(root, `src/${pkg}/src/${file}`), 'utf8')).not.toMatch(/from ['"](@miadi\/|mia-co)/);
      }
    }
  });
});

describe('what the wheel\'s program writes whatever the prompt says', () => {
  const a = new MedicineWheelDecomposer().decompose('Install the shelf. Build the box. Write the card. Deploy the notice.');
  const b = new MedicineWheelDecomposer().decompose('Generate the map, run the script, ship the parcel, configure the lamp.');

  it('obligations, ceremony guidance and Wilson alignment are fixed', () => {
    for (const d of ['east', 'south', 'west', 'north'] as const) expect(a.directions[d].obligations).toEqual(b.directions[d].obligations);
    expect(a.ceremonyGuidance).not.toBeNull();
    expect(a.ceremonyGuidance!.opening_practice).toBe(b.ceremonyGuidance!.opening_practice);
    expect(a.ceremonyGuidance!.protocol).toBe(b.ceremonyGuidance!.protocol);
    expect([a.wilsonAlignment, b.wilsonAlignment]).toEqual([0.5, 0.5]);
  });

  it('the kind of knowing and the tools are never written', () => {
    for (const r of [a, b, wheel.result]) {
      expect(r.context.toolsRequired).toEqual([]);
      for (const action of r.actionStack) expect(action).not.toHaveProperty('epistemicSource');
    }
  });
});

describe('the twenty translations', () => {
  it('there is one for each pair, and each has its list of losses', () => {
    const all = F.DECOMPOSITION_FORM_IDS.flatMap(a => F.DECOMPOSITION_FORM_IDS.filter(b => b !== a).map(b => `${a}>${b}`));
    expect(Object.keys(pairs).sort()).toEqual(all.sort());
    expect(Object.keys(losses).sort()).toEqual(all.sort());
  });

  it.each(Object.keys(pairs))('%s: gives a whole record of the other form, and leaves its source as it was', pair => {
    const [from, to] = pair.split('>') as [keyof typeof examples, keyof typeof schemas];
    const before = structuredClone(examples[from]);
    const t = pairs[pair]!();
    expect([t.from, t.to]).toEqual([from, to]);
    expect(schemas[to].parse(t.record)).toEqual(t.record);
    expect(examples[from]).toEqual(before);
  });

  it.each(Object.keys(pairs))('%s: every word of the source is carried, or said to be lost or changed', pair => {
    const [from] = pair.split('>') as [keyof typeof examples];
    const t = pairs[pair]!();
    const found = JSON.stringify([t.record, t.lost, t.changed]);
    const sources = from === 'episode' ? [episode, miaco] : [examples[from]];
    for (const w of sources.flatMap(words)) expect(found).toContain(JSON.stringify(w).slice(1, -1));
  });

  it.each(Object.keys(pairs))('%s: each loss is in its list, with its reason', pair => {
    for (const l of pairs[pair]!().lost) {
      expect(losses[pair]!.map(p => p.path)).toContain(anyItem(l.path));
      expect(l.why).not.toMatch(/^No form names/);
    }
  });

  it.each(Object.keys(pairs).filter(p => !p.startsWith('episode')))('%s: a key no form knows is said to be lost, with its value', pair => {
    const [from] = pair.split('>') as [keyof typeof examples];
    const r = structuredClone(examples[from]) as any;
    r.correction = 'added by hand';
    r.result.primary.note = 'added by hand too';
    const lost = pairs[pair]!(r).lost;
    expect(lost).toContainEqual(expect.objectContaining({ path: 'correction', value: 'added by hand', why: expect.stringMatching(/^No form names this key/) }));
    expect(lost).toContainEqual(expect.objectContaining({ path: 'result.primary.note', value: 'added by hand too' }));
  });
});

describe('what a reader should know before translating', () => {
  const intention = (t: F.Translation<any>) => t.record.result.secondary.find((s: any) => s.target === 'a cabinet for the tools');

  it('an intention that a source contradicted reads as if it stood, everywhere but in mia-co', () => {
    expect(miaco.result.secondary[3].refuted).toBe(true);
    for (const pair of ['miaco>factory', 'miaco>site', 'miaco>wheel']) {
      const t = pairs[pair]!();
      expect(intention(t)).not.toHaveProperty('refuted');
      expect(t.lost).toContainEqual(expect.objectContaining({ path: 'result.secondary[3].refuted', value: true }));
    }
  });

  it('a title a person gave stays on the site', () => {
    for (const to of ['factory', 'miaco', 'episode', 'wheel']) {
      expect(pairs[`site>${to}`]!().lost).toContainEqual(expect.objectContaining({ path: 'meta.title', value: 'The opening, with the neighbours' }));
    }
  });

  it('what a person could owe is left empty, not written by the translation', () => {
    for (const from of ['site', 'factory', 'miaco', 'episode']) {
      const t = pairs[`${from}>wheel`]!();
      expect(t.record.result.secondary.flatMap((s: any) => s.obligations)).toEqual([]);
      expect(t.record.result.ceremonyGuidance).toBeNull();
      expect(t.filled.map(f => f.path)).toEqual(expect.arrayContaining(['result.secondary[].obligations', 'result.ceremonyGuidance', 'result.wilsonAlignment']));
    }
  });

  it('a dependency goes from words to an id and back, and words that name no action are said to be lost', () => {
    const t = pairs['miaco>wheel']!();
    const [write, read, , print] = t.record.result.actionStack;
    expect(read.dependency).toBe(write.id);
    expect(print.dependency).toBeNull();
    expect(t.lost).toContainEqual(expect.objectContaining({ path: 'result.actionStack[3].dependency', value: 'The neighbours agree with the wording' }));
    expect(W.wheelToMiaco(t.record).record.result.actionStack[1]!.dependency).toBe('Write the welcome sign');
  });

  it('finished actions go from a list to each action and back', () => {
    const there = F.siteToMiaco(site);
    expect(there.record.result.actionStack.map(a => a.completed)).toEqual([true, false, false, false, false]);
    expect(F.miacoToSite(there.record).record.completedActions).toEqual(site.completedActions);
  });

  it('a name written another way is said to be lost, not set aside', () => {
    const lost = (t: F.Translation<any>) => Object.fromEntries(t.lost.map(l => [l.path, l]));
    const odd = { ...miaco, folder_name: 'the-opening', parent_pde_id: 'the-first-one', pde_dir: '/home/example/elsewhere' };
    for (const t of [F.miacoToSite(odd), F.miacoToEpisode(odd), F.factoryToSite({ ...factory, folder_name: 'the-opening' }), F.factoryToEpisode({ ...factory, folder_name: 'the-opening' })]) {
      expect(lost(t).folder_name).toMatchObject({ value: 'the-opening', why: expect.stringMatching(/named another way/) });
    }
    expect(lost(F.miacoToEpisode(odd))).toMatchObject({ parent_pde_id: { value: 'the-first-one' }, pde_dir: { value: '/home/example/elsewhere' } });
    const near = F.miacoToEpisode({ ...miaco, pde_dir: miaco.pde_dir.slice(miaco.pde_dir.indexOf('.pde/')) });
    expect(near.record.path).toBe(episode.path);
    expect(lost(near)).not.toHaveProperty('pde_dir');
    const elsewhere = { ...episode, parent: '11111111-2222-4333-8444-555555555555' };
    for (const t of [F.episodeToFactory(elsewhere, miaco), F.episodeToMiaco(elsewhere, miaco)]) {
      expect(lost(t).parent).toMatchObject({ value: elsewhere.parent, why: expect.stringMatching(/another parent/) });
      expect(t.record.parent_pde_id).toBe(miaco.parent_pde_id);
    }
  });

  it('an action the record does not say is finished, or not, is named in `filled`', () => {
    const r = structuredClone(miaco);
    delete r.result.actionStack[2].completed;
    expect(F.miacoToFactory(r).record.result.actionStack[2]).not.toHaveProperty('completed');
    const toWheel = W.miacoToWheel(r);
    expect(toWheel.record.result.actionStack[2]!.completed).toBe(false);
    expect(toWheel.filled.map(f => f.path)).toContain('result.actionStack[2].completed');
    expect(F.miacoToSite(r).filled.map(f => f.path)).toContain('completedActions');
    expect(W.miacoToWheel(miaco).filled.map(f => f.path).filter(p => p.endsWith('.completed'))).toEqual([]);
  });

  it('the counts of the directions are the ones the wheel\'s own program gives', () => {
    for (const prompt of [wheel.prompt, 'Install the shelf. Build the box. Write the card. Deploy the notice.', 'Understand the river. Verify the map.']) {
      const own = new MedicineWheelDecomposer().decompose(prompt);
      const back = W.factoryToWheel(W.wheelToFactory({ id: own.id, timestamp: own.timestamp, prompt, result: own }).record).record.result;
      for (const key of ['balance', 'leadDirection', 'neglectedDirections', 'ceremonyRequired'] as const) expect(back[key]).toEqual(own[key]);
      expect(back.id).toBe(own.id);
    }
  });
});

describe('what a translation refuses', () => {
  it('a record without its prompt, or its date, where the other form requires them', () => {
    const { prompt, ...noPrompt } = factory;
    const { timestamp, ...noDate } = factory;
    expect(() => F.factoryToSite(noPrompt)).toThrow(/does not hold its prompt/);
    expect(() => F.factoryToMiaco(noDate)).toThrow(/does not say when it was made/);
    const t = F.factoryToMiaco(noPrompt, { prompt });
    expect(t.filled).toContainEqual({ path: 'prompt', value: prompt, why: 'Given by the caller.' });
  });

  it('an episode without the file of its folder, or with the file of another', () => {
    expect(() => F.episodeToSite(episode, undefined as never)).toThrow(/Give the file/);
    expect(() => W.episodeToWheel(episode, { ...miaco, id: '5b0f6c1e-2a6d-4f0e-9a51-0c6b7f1f0a11' })).toThrow(/the episode names/);
  });

  it('a name that holds no uuid, unless the caller gives one', () => {
    const r = { ...wheel, id: 'mw-pde-1a2b' };
    expect(() => W.wheelToMiaco(r)).toThrow(/holds no uuid/);
    expect(W.wheelToMiaco(r, { id: miaco.id }).record.id).toBe(miaco.id);
  });
});

describe('the specification', () => {
  const spec = readFileSync(resolve(root, 'rispecs/decomposition-forms.spec.md'), 'utf8');

  it('names everything a translation can lose', () => {
    const real = new Set(Object.values(losses).flat().filter(l => !l.copy).map(l => l.path.replace(/^file\./, '').replace(/^result\./, '')));
    for (const path of real) expect(spec).toContain(`\`${path.replace(/^directions\.\w+\./, 'directions.*.')}\``);
  });
});
