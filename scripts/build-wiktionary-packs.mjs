#!/usr/bin/env bun
/**
 * Genera los packs de vocabulario real a partir de Wikcionario.
 *
 * Uso:
 *   bun scripts/build-wiktionary-packs.mjs            # genera ambos packs
 *   bun scripts/build-wiktionary-packs.mjs --limit 20 # prueba rápida
 *
 * Salida:
 *   public/dictionaries/pack-es-wikcionario.json
 *   public/dictionaries/pack-en-wikcionario.json
 *   public/dictionaries/packs.index.json   (metadatos: entradas, bytes, licencia)
 *   src/data/wiktionaryPacks.index.json     (metadatos que importa la app)
 *
 * Los packs NO se importan en el bundle: viajan como archivos estáticos y se
 * descargan sólo cuando el usuario los instala. Así el arranque offline no
 * carga léxico que nadie pidió.
 *
 * Fuente: Wikcionario (es.wiktionary.org / en.wiktionary.org), CC BY-SA 4.0.
 */

import { mkdir, writeFile } from 'node:fs/promises';

const LIMIT = (() => {
  const i = process.argv.indexOf('--limit');
  return i > -1 ? Number(process.argv[i + 1]) : Infinity;
})();

const OUT_DIR = 'public/dictionaries';

const ES_WORDS = `faro puerto marea ola velero proa popa ancla brújula timón cubierta mástil cordel sedal
aparejo escollera acantilado arrecife bahía ensenada cala duna rompiente espuma salitre viento brisa
temporal tormenta niebla bruma relámpago trueno aguacero llovizna escarcha helada nevada ventisca
aurora crepúsculo alba ocaso mediodía madrugada anochecer sombra penumbra destello resplandor fulgor
lumbre hoguera farol linterna candil lámpara vela mecha cera pabilo bosque arboleda robledal hayedo
pinar encinar sendero trocha claro espesura maleza helecho musgo liquen corteza savia rama tronco raíz
semilla brote yema hoja flor pétalo estambre polen fruto baya bellota castaña nuez seta hongo corzo
ciervo jabalí zorro lobo oso lince comadreja nutria tejón erizo murciélago búho lechuza halcón milano
cuervo urraca gorrión jilguero golondrina cigüeña garza grulla gaviota alcatraz cormorán pelícano foca
delfín ballena orca tiburón pulpo calamar medusa cangrejo langosta mejillón almeja ostra caracol
luciérnaga abeja avispa hormiga escarabajo mariposa libélula araña saltamontes grillo memoria olvido
recuerdo añoranza nostalgia desvelo sosiego hastío tedio asombro estupor pavor zozobra congoja desazón
anhelo antojo desgano coraje temple brío arrojo mesura templanza prudencia astucia candor franqueza
recelo suspicacia indolencia diligencia premura pausa soslayo umbral dintel alféizar pretil baranda
rellano escalera pasillo zaguán patio aljibe pozo noria molino acequia canal presa dique puente barca
remo quilla amarra boya muelle andén bodega desván buhardilla tejado teja alero viga muro tapia verja
reja aldaba picaporte cerradura llave cerrojo pestillo divisar atisbar otear escrutar vislumbrar
contemplar recorrer vagar deambular merodear trepar descender ascender cruzar vadear navegar zarpar
atracar encallar naufragar rescatar remar izar arriar anudar desatar enhebrar zurcir remendar tallar
esculpir fundir forjar templar afilar pulir lijar barnizar tejer hilar urdir trenzar sembrar cosechar
segar trillar amasar hornear cocer guisar sazonar aderezar probar saborear degustar masticar tragar
sorber libar umbrío umbroso frondoso áspero liso rugoso terso mate bruñido opaco translúcido diáfano
tenue desvaído mustio lozano marchito yermo baldío fértil escaso exiguo holgado angosto recoleto
apartado remoto cercano contiguo recóndito insondable incesante fugaz perdurable vetusto flamante
macilento`

const EN_WORDS = `lighthouse harbor tide wave sail bow stern anchor compass helm deck mast rope net cliff
reef bay cove dune surf foam brine wind breeze gale storm fog mist lightning thunder downpour drizzle
frost thaw snowdrift blizzard dawn dusk twilight noon midnight shadow gloom gleam glare ember blaze
bonfire lantern torch candle wick wax beam ray spark smoke ash soot forest grove thicket glade path
trail undergrowth fern moss lichen bark sap branch trunk root seed sprout bud leaf petal pollen fruit
berry acorn chestnut walnut mushroom deer stag boar fox wolf bear lynx otter badger hedgehog bat owl
hawk kite raven magpie sparrow finch swallow stork heron crane gull gannet cormorant seal dolphin whale
orca shark octopus squid jellyfish crab lobster mussel clam oyster snail firefly bee wasp ant beetle
butterfly dragonfly spider grasshopper cricket memory oblivion recollection longing nostalgia
restlessness calm weariness tedium wonder awe dread anxiety anguish unease yearning whim reluctance
courage spirit vigor daring restraint temperance prudence cunning candor frankness mistrust suspicion
sloth diligence haste pause threshold lintel sill railing landing staircase corridor hall courtyard well
mill canal dam dike bridge boat oar keel mooring buoy pier wharf hold attic garret roof tile eave rafter
wall gate latch doorknob lock key bolt glimpse gaze scan wander roam climb descend cross wade dock
strand wreck rescue row hoist lower knot untie thread mend carve sculpt melt forge temper sharpen polish
sand varnish weave spin braid sow reap mow thresh knead bake boil stew season taste savor chew swallow
sip shady lush rough smooth wrinkled sleek matte polished opaque translucent faint faded withered fresh
barren fallow fertile scarce meager loose narrow secluded remote nearby adjacent hidden fathomless
ceaseless fleeting lasting ancient gaunt brisk`

const POS_MAP = {
  sustantivo: 'sust.',
  'sustantivo masculino': 'sust. m.',
  'sustantivo femenino': 'sust. f.',
  verbo: 'verbo',
  adjetivo: 'adj.',
  adverbio: 'adv.',
  pronombre: 'pron.',
  preposición: 'prep.',
  conjunción: 'conj.',
  interjección: 'interj.',
  noun: 'noun',
  verb: 'verb',
  adjective: 'adj.',
  adverb: 'adv.',
  pronoun: 'pron.',
  preposition: 'prep.',
  conjunction: 'conj.',
  interjection: 'interj.',
};

function stripMarkup(line) {
  let s = line;
  s = s.replace(/<!--[\s\S]*?-->/g, ' ');
  s = s.replace(/<ref[^>]*\/>/gi, ' ');
  s = s.replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, ' ');
  s = s.replace(/<[^>]+>/g, ' ');
  // [[destino|texto]] -> texto ; [[texto]] -> texto
  s = s.replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2');
  s = s.replace(/\[\[([^\]]+)\]\]/g, '$1');
  // Plantillas: {{ámbito|...}} y similares se descartan; {{plm|torre}} -> torre
  s = s.replace(
    /\{\{(ámbito|ambito|uso|región|region|variante|sinónimo|sinonimo|lb|lbl|m|l|w|W|Q|slim-wikt|wikipedia|commons|see|sense)[^{}]*\}\}/gi,
    ' '
  );
  s = s.replace(/\bQ\d+\b/g, ' ');
  s = s.replace(/\{\{([^{}]*)\}\}/g, (_m, body) => {
    const parts = body.split('|').slice(1).filter((p) => !p.includes('='));
    return parts.length ? parts[parts.length - 1] : '';
  });
  s = s.replace(/''+/g, '');
  s = s.replace(/\[\[?Archivo:[^\]]*\]\]?/gi, ' ');
  s = s.replace(/\s+/g, ' ').trim();
  s = s.replace(/^[,;:\s]+/, '');
  if (s.length > 220) s = `${s.slice(0, 217).trim()}…`;
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

function posFromHeading(heading) {
  const m = heading.match(/\{\{\s*([^|}]+)/);
  const key = (m ? m[1] : heading).toLowerCase().trim();
  for (const [needle, label] of Object.entries(POS_MAP)) {
    if (key.includes(needle)) return label;
  }
  return null;
}

/** Definiciones del Wikcionario en español: líneas `;1: ...` dentro de secciones de lengua == {{lengua|es}} ==. */
function parseEs(wikitext) {
  const start = wikitext.search(/^==\s*\{\{\s*lengua\s*\|\s*es\s*\}\}\s*==/m);
  if (start < 0) return null;
  const rest = wikitext.slice(start + 3);
  const nextLang = rest.search(/^==\s*\{\{\s*lengua\s*\|/m);
  const body = nextLang > -1 ? rest.slice(0, nextLang) : rest;

  const blocks = body.split(/^={3,4}\s*(.+?)\s*={3,4}\s*$/m);
  const definitions = [];
  let pos = '';

  for (let i = 1; i < blocks.length; i += 2) {
    const heading = blocks[i];
    const content = blocks[i + 1] ?? '';
    const detected = posFromHeading(heading);
    if (detected) pos = detected;
    if (!detected && !/^definición/i.test(heading)) continue;
    for (const rawLine of content.split('\n')) {
      const line = rawLine.trim();
      if (!/^;\d+\s*:|^#[^#:*]/.test(line)) continue;
      const text = stripMarkup(line.replace(/^;\d+\s*:\s*/, '').replace(/^#\s*/, ''));
      if (text.length < 3) continue;
      definitions.push(text);
      if (definitions.length >= 3) break;
    }
    if (definitions.length >= 3) break;
  }

  return definitions.length ? { pos: pos || 'léxico', definitions } : null;
}

/** Definiciones del Wikcionario en inglés: sección ==English== y líneas `# ...`. */
function parseEn(wikitext) {
  const start = wikitext.search(/^==\s*English\s*==\s*$/m);
  if (start < 0) return null;
  const rest = wikitext.slice(start + 3);
  const nextLang = rest.search(/^==\s*[A-Z][^=]*==\s*$/m);
  const body = nextLang > -1 ? rest.slice(0, nextLang) : rest;

  const blocks = body.split(/^===\s*(.+?)\s*===\s*$/m);
  const definitions = [];
  let pos = '';

  for (let i = 1; i < blocks.length; i += 2) {
    const heading = blocks[i];
    const content = blocks[i + 1] ?? '';
    const detected = posFromHeading(heading);
    if (detected) pos = detected;
    if (!detected) continue;
    for (const rawLine of content.split('\n')) {
      const line = rawLine.trim();
      if (!/^#[^*:#]/.test(line)) continue;
      const text = stripMarkup(line.replace(/^#+\s*/, ''));
      if (text.length < 3) continue;
      definitions.push(text);
      if (definitions.length >= 3) break;
    }
    if (definitions.length >= 3) break;
  }

  return definitions.length ? { pos: pos || 'lexical', definitions } : null;
}

async function fetchBatch(host, words) {
  const url =
    `https://${host}/w/api.php?action=query&prop=revisions&rvslots=main&rvprop=content` +
    `&format=json&formatversion=2&redirects=1&titles=${encodeURIComponent(words.join('|'))}`;
  const res = await fetch(url, {
    headers: { 'User-Agent': 'PapelVivo-dictionary-builder/1.0 (offline reader; contact edelarencibiabaez@gmail.com)' },
  });
  if (!res.ok) throw new Error(`${host} HTTP ${res.status}`);
  const data = await res.json();
  return data?.query?.pages ?? [];
}

async function buildPack({ id, host, lang, words, parser, title, subtitle, sourceLabel }) {
  const unique = Array.from(new Set(words.map((w) => w.trim().toLowerCase()).filter(Boolean))).slice(0, LIMIT);
  const entries = {};
  const batches = [];
  for (let i = 0; i < unique.length; i += 40) batches.push(unique.slice(i, i + 40));

  let done = 0;
  for (const batch of batches) {
    const pages = await fetchBatch(host, batch);
    for (const page of pages) {
      if (!page?.title || page.missing) continue;
      const wikitext = page.revisions?.[0]?.slots?.main?.content;
      if (typeof wikitext !== 'string') continue;
      const parsed = parser(wikitext);
      if (!parsed) continue;
      const key = page.title
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
      entries[key] = {
        pos: parsed.pos,
        definitions: parsed.definitions,
        sourceLabel,
      };
    }
    done += batch.length;
    process.stdout.write(`\r  ${id}: ${done}/${unique.length} pedidas, ${Object.keys(entries).length} entradas`);
    await new Promise((r) => setTimeout(r, 120));
  }
  process.stdout.write('\n');

  await mkdir(OUT_DIR, { recursive: true });
  const body = JSON.stringify(entries);
  const path = `${OUT_DIR}/${id}.json`;
  await writeFile(path, body);
  return {
    id,
    lang,
    title,
    subtitle,
    entryCount: Object.keys(entries).length,
    bytes: Buffer.byteLength(body),
    url: `dictionaries/${id}.json`,
    sources: [host],
    license: 'CC BY-SA 4.0',
    attribution: `Definiciones adaptadas de Wikcionario (${host}), CC BY-SA 4.0`,
  };
}

const packs = [];

packs.push(
  await buildPack({
    id: 'pack-es-wikcionario',
    host: 'es.wiktionary.org',
    lang: 'es',
    words: ES_WORDS.split(/\s+/),
    parser: parseEs,
    title: 'Wikcionario · Español esencial',
    subtitle: 'Definiciones reales de Wikcionario para vocabulario narrativo, natural y cotidiano',
    sourceLabel: 'Wikcionario ES · CC BY-SA 4.0',
  })
);

packs.push(
  await buildPack({
    id: 'pack-en-wikcionario',
    host: 'en.wiktionary.org',
    lang: 'en',
    words: EN_WORDS.split(/\s+/),
    parser: parseEn,
    title: 'Wiktionary · English core',
    subtitle: 'Real Wiktionary definitions for narrative, natural and everyday vocabulary',
    sourceLabel: 'Wiktionary EN · CC BY-SA 4.0',
  })
);

const index = {
  generatedAt: new Date().toISOString(),
  license: 'CC BY-SA 4.0',
  attribution: 'Definiciones adaptadas de Wikcionario y Wiktionary, CC BY-SA 4.0',
  packs,
};
await writeFile(`${OUT_DIR}/packs.index.json`, JSON.stringify(index, null, 2));
await writeFile('src/data/wiktionaryPacks.index.json', JSON.stringify(index, null, 2));

for (const p of packs) {
  console.log(`${p.id}: ${p.entryCount} entradas, ${(p.bytes / 1024).toFixed(1)} KB`);
}
