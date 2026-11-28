#!/usr/bin/env bun
/**
 * Valida los workflows de `.github/workflows/` sin dispararlos.
 *
 *   bun scripts/check-workflows.mjs [directorio]
 *
 * Un error de YAML o de una expresión en un workflow no se ve hasta que el run
 * arranca, y para entonces ya se empujó un tag o se gastó un dispatch. Este
 * chequeo lo adelanta a `verify`: parsea cada archivo con `Bun.YAML` (nativo,
 * sin dependencias), revisa la forma de `on`/`jobs`/`steps`, valida cada
 * `${{ … }}` contra la gramática de las expresiones de GitHub y compila con
 * `bash -n` cada bloque `run:`.
 *
 * Lo que no puede saber desde acá —si el secreto existe, si el runner trae el
 * SDK— queda para el run. Lo que sí: que el archivo se lea, que las expresiones
 * nombren contextos y funciones que existen, que `steps.<id>`, `needs` e
 * `inputs.<nombre>` apunten a algo declarado, que cada paso haga una sola cosa
 * (`uses` o `run`) y que el shell de cada paso compile.
 *
 * Sin red y sin `gh`: sólo mira el repositorio.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const ROOT = path.resolve(import.meta.dir, '..');
const DIR = process.argv[2] ? path.resolve(process.argv[2]) : path.join(ROOT, '.github/workflows');

/** Problemas encontrados: se juntan todos y al final se falla una sola vez. */
const problems = [];

function complain(file, where, message) {
  problems.push(`${file}${where ? ` · ${where}` : ''}: ${message}`);
}

/** Funciones que las expresiones de GitHub ofrecen. */
const FUNCTIONS = new Set([
  'contains',
  'startsWith',
  'endsWith',
  'format',
  'join',
  'toJSON',
  'fromJSON',
  'hashFiles',
  'success',
  'failure',
  'always',
  'cancelled',
]);

/** Las de estado no llevan argumentos. */
const STATUS_FUNCTIONS = new Set(['success', 'failure', 'always', 'cancelled']);

/** Contextos disponibles dentro de un workflow. */
const CONTEXTS = new Set([
  'github',
  'env',
  'vars',
  'job',
  'steps',
  'runner',
  'secrets',
  'strategy',
  'matrix',
  'needs',
  'inputs',
]);

/**
 * Contextos que existen en cada lugar. `steps` no está a nivel de workflow ni
 * de job —los pasos todavía no corrieron— y `concurrency` de workflow sólo ve
 * `github`, `inputs` y `vars`, que es la razón por la que el grupo se arma con
 * una expresión en vez de con un output.
 */
const SCOPE_CONTEXTS = {
  workflow: ['github', 'inputs', 'vars'],
  job: ['github', 'needs', 'vars', 'inputs', 'matrix', 'strategy', 'env', 'secrets', 'job', 'runner'],
  step: [
    'github',
    'needs',
    'vars',
    'inputs',
    'matrix',
    'strategy',
    'env',
    'secrets',
    'job',
    'runner',
    'steps',
  ],
};

/* ------------------------------------------------------------------ *
 * Gramática de expresiones: `a || b && !c`, comparaciones, literales,
 * rutas de contexto (`steps.tag.outputs.tag`) y llamadas a funciones.
 * ------------------------------------------------------------------ */

function tokenize(source) {
  const tokens = [];
  let index = 0;
  while (index < source.length) {
    const char = source[index];
    if (/\s/.test(char)) {
      index += 1;
      continue;
    }
    if (char === "'") {
      // Cadena entre comillas simples; la comilla se escapa duplicándola.
      let cursor = index + 1;
      let value = '';
      let closed = false;
      while (cursor < source.length) {
        if (source[cursor] === "'") {
          if (source[cursor + 1] === "'") {
            value += "'";
            cursor += 2;
            continue;
          }
          closed = true;
          cursor += 1;
          break;
        }
        value += source[cursor];
        cursor += 1;
      }
      if (!closed) throw new Error('comilla simple sin cerrar');
      tokens.push({ kind: 'string', value });
      index = cursor;
      continue;
    }
    const pair = source.slice(index, index + 2);
    if (['==', '!=', '<=', '>=', '&&', '||'].includes(pair)) {
      tokens.push({ kind: 'operator', value: pair });
      index += 2;
      continue;
    }
    if ('()[]!<>,.*'.includes(char)) {
      tokens.push({ kind: 'operator', value: char });
      index += 1;
      continue;
    }
    if (/[0-9]/.test(char)) {
      let cursor = index;
      while (cursor < source.length && /[0-9._]/.test(source[cursor])) cursor += 1;
      tokens.push({ kind: 'number', value: source.slice(index, cursor) });
      index = cursor;
      continue;
    }
    if (/[A-Za-z_]/.test(char)) {
      let cursor = index;
      // Los nombres de contexto admiten guiones (`github.action_status`), los de
      // función no, pero aceptar guión acá no cambia el veredicto: la lista de
      // funciones es cerrada.
      while (cursor < source.length && /[A-Za-z0-9_-]/.test(source[cursor])) cursor += 1;
      tokens.push({ kind: 'identifier', value: source.slice(index, cursor) });
      index = cursor;
      continue;
    }
    throw new Error(`carácter inesperado «${char}»`);
  }
  return tokens;
}

class ExpressionParser {
  constructor(tokens) {
    this.tokens = tokens;
    this.position = 0;
    /** Referencias que el llamador valida: contextos y funciones usados. */
    this.contexts = [];
    this.functions = [];
  }

  peek() {
    return this.tokens[this.position];
  }

  eat(value) {
    const token = this.peek();
    if (!token || token.value !== value) return false;
    this.position += 1;
    return true;
  }

  expect(value) {
    if (!this.eat(value)) throw new Error(`falta «${value}»`);
  }

  parse() {
    this.parseOr();
    if (this.position < this.tokens.length) {
      throw new Error(`sobra «${this.peek().value}»`);
    }
    return this;
  }

  parseOr() {
    this.parseAnd();
    while (this.eat('||')) this.parseAnd();
  }

  parseAnd() {
    this.parseComparison();
    while (this.eat('&&')) this.parseComparison();
  }

  parseComparison() {
    this.parseUnary();
    while (['==', '!=', '<', '<=', '>', '>='].some((operator) => this.eat(operator))) {
      this.parseUnary();
    }
  }

  parseUnary() {
    if (this.eat('!')) {
      this.parseUnary();
      return;
    }
    this.parsePrimary();
  }

  parsePrimary() {
    const token = this.peek();
    if (!token) throw new Error('expresión incompleta');
    if (this.eat('(')) {
      this.parseOr();
      this.expect(')');
      return;
    }
    if (token.kind === 'string' || token.kind === 'number') {
      this.position += 1;
      return;
    }
    if (token.kind !== 'identifier') throw new Error(`no se esperaba «${token.value}»`);

    const name = token.value;
    this.position += 1;

    if (this.eat('(')) {
      this.functions.push(name);
      if (STATUS_FUNCTIONS.has(name)) {
        this.expect(')');
        return;
      }
      if (this.eat(')')) throw new Error(`«${name}» necesita al menos un argumento`);
      this.parseOr();
      while (this.eat(',')) this.parseOr();
      this.expect(')');
      return;
    }

    if (!CONTEXTS.has(name)) throw new Error(`«${name}» no es un contexto de GitHub`);
    const route = [name];
    while (this.eat('.')) {
      const part = this.peek();
      if (!part) throw new Error(`ruta de contexto incompleta después de «${route.join('.')}»`);
      if (part.kind === 'identifier' || part.value === '*') {
        route.push(part.value);
        this.position += 1;
        continue;
      }
      if (part.kind === 'number') {
        // Índice por número: `matrix.foo.0`.
        route.push(part.value);
        this.position += 1;
        continue;
      }
      throw new Error(`«${part.value}» no puede seguir a «${route.join('.')}»`);
    }
    if (this.eat('[')) {
      // Índice calculado: no se puede validar el nombre, pero sí la expresión.
      this.parseOr();
      this.expect(']');
    }
    this.contexts.push(route.join('.'));
  }
}

/**
 * Extrae y valida cada expresión de un texto. `if:` admite la expresión sin
 * `${{ }}`, así que ahí se parsea el texto entero cuando no hay envoltorio.
 */
function checkString(raw, { file, where, scope, allowBare = false, inputs = null, stepIds = null, triggers = null }) {
  const values = [];
  const wrapper = /\$\{\{([\s\S]*?)\}\}/g;
  let match;
  let found = false;
  while ((match = wrapper.exec(raw)) !== null) {
    found = true;
    values.push(match[1]);
  }
  if (!found && allowBare && raw.trim()) values.push(raw);

  for (const value of values) {
    let parser;
    try {
      parser = new ExpressionParser(tokenize(` ${value} `)).parse();
    } catch (error) {
      complain(file, where, `expresión inválida «\${{ ${value.trim()} }}»: ${error.message}`);
      continue;
    }
    for (const name of parser.functions) {
      if (!FUNCTIONS.has(name)) {
        complain(file, where, `«${name}» no es una función de GitHub (${[...FUNCTIONS].sort().join(', ')})`);
      }
    }
    for (const route of parser.contexts) {
      const [root, second] = route.split('.');
      const allowed = SCOPE_CONTEXTS[scope.kind];
      if (!allowed.includes(root)) {
        complain(
          file,
          where,
          `«${route}»: en ${scope.label} no existe el contexto «${root}» (sólo ${allowed.join(', ')})`,
        );
        continue;
      }
      if (root === 'inputs' && triggers && !triggers.has('workflow_dispatch') && !triggers.has('workflow_call')) {
        complain(file, where, `«${route}»: el workflow no declara \`workflow_dispatch\` ni \`workflow_call\``);
        continue;
      }
      if (root === 'inputs' && inputs && second && second !== '*' && !inputs.has(second)) {
        complain(file, where, `«${route}»: el workflow no declara el input «${second}»`);
      }
      if (root === 'steps' && stepIds && second && second !== '*' && !stepIds.has(second)) {
        complain(
          file,
          where,
          `«${route}»: no hay ningún paso con \`id: ${second}\` antes de este paso`,
        );
      }
      if (root === 'needs' && scope.needs && second && second !== '*' && !scope.needs.has(second)) {
        complain(file, where, `«${route}»: \`needs\` no declaró el job «${second}»`);
      }
    }
  }
}

/** `bash -n` sobre un bloque `run:`, que es lo único que valida su sintaxis. */
function checkShell(run, { file, where, shell }) {
  if (shell && !/bash/.test(shell)) return;
  const result = spawnSync('bash', ['-n'], { input: run, encoding: 'utf8' });
  if (result.error) {
    complain(file, where, `no se pudo ejecutar bash -n: ${result.error.message}`);
    return;
  }
  if (result.status !== 0) {
    const detail = (result.stderr || '').trim().split('\n').slice(0, 3).join(' / ');
    complain(file, where, `el bloque run: no compila con bash -n: ${detail || `código ${result.status}`}`);
  }
}

/**
 * Escalares con `${{ … }}` sin comillas que YAML parte en dos: el caso real es
 * un `: ` o un `#` dentro de la expresión. En YAML un valor plano que empieza
 * con `$` es válido, pero un `: ` adentro lo convierte en un mapa.
 */
function checkUnquotedExpressions(raw, file) {
  raw.split('\n').forEach((line, index) => {
    // Cualquier valor plano —sin comillas, sin bloque— que lleve una expresión,
    // aunque la expresión no esté al principio del valor.
    const plain = /^\s*(?:-\s+)?[^\s#][^:]*:\s+([^'"#|>].*)$/.exec(line);
    if (!plain) return;
    const expressions = plain[1].match(/\$\{\{[\s\S]*?\}\}/g);
    if (!expressions) return;
    if (expressions.some((expression) => /: /.test(expression))) {
      complain(
        file,
        `línea ${index + 1}`,
        'una expresión sin comillas contiene «: », y YAML la corta como si fuera un mapa: entrecomillá el valor',
      );
    }
  });
}

function checkWorkflow(file) {
  const label = path.basename(file);
  const raw = fs.readFileSync(file, 'utf8');

  // Antes de parsear: un `: ` dentro de una expresión sin comillas es lo que
  // hace fallar el propio YAML, así que el aviso tiene que salir junto al error
  // de parseo y no perderse en el `return` de abajo.
  checkUnquotedExpressions(raw, label);

  let doc;
  try {
    doc = Bun.YAML.parse(raw);
  } catch (error) {
    complain(label, '', `YAML inválido: ${error.message}`);
    return null;
  }
  if (typeof doc !== 'object' || doc === null || Array.isArray(doc)) {
    complain(label, '', 'el archivo no es un mapa YAML');
    return null;
  }

  const triggers = new Set();
  const on = doc.on;
  if (typeof on === 'string') triggers.add(on);
  else if (Array.isArray(on)) on.forEach((name) => triggers.add(name));
  else if (on && typeof on === 'object') Object.keys(on).forEach((name) => triggers.add(name));
  if (triggers.size === 0) complain(label, 'on', 'no declara ningún disparador');

  let inputs = null;
  if (on && typeof on === 'object' && on.workflow_dispatch && typeof on.workflow_dispatch === 'object') {
    const declared = on.workflow_dispatch.inputs;
    inputs = new Set(declared && typeof declared === 'object' ? Object.keys(declared) : []);
  }

  const jobs = doc.jobs;
  if (!jobs || typeof jobs !== 'object' || Array.isArray(jobs)) {
    complain(label, 'jobs', 'no declara jobs');
    return null;
  }
  const jobIds = new Set(Object.keys(jobs));

  const workflowScope = { kind: 'workflow', label: 'el workflow' };
  const checkWorkflowLevel = (value, where) =>
    checkString(value, { file: label, where, scope: workflowScope, inputs, triggers });

  if (typeof doc.name === 'string') checkWorkflowLevel(doc.name, 'name');
  if (doc.env && typeof doc.env === 'object') {
    for (const [name, value] of Object.entries(doc.env)) {
      if (typeof value === 'string') checkWorkflowLevel(value, `env.${name}`);
    }
  }

  if (doc.concurrency !== undefined) {
    checkConcurrency(doc.concurrency, label, 'concurrency', checkWorkflowLevel);
  }

  let stepCount = 0;

  for (const [jobId, job] of Object.entries(jobs)) {
    if (!job || typeof job !== 'object') {
      complain(label, `jobs.${jobId}`, 'no es un mapa');
      continue;
    }
    const needs = new Set(
      (Array.isArray(job.needs) ? job.needs : job.needs ? [job.needs] : []).filter(
        (name) => typeof name === 'string',
      ),
    );
    for (const name of needs) {
      if (!jobIds.has(name)) complain(label, `jobs.${jobId}.needs`, `no existe el job «${name}»`);
    }
    const jobScope = { kind: 'job', label: `el job «${jobId}»`, needs };
    const checkJobLevel = (value, where) =>
      checkString(value, { file: label, where, scope: jobScope, inputs, triggers });

    if (job.runs-on === undefined) complain(label, `jobs.${jobId}`, 'no declara `runs-on`');
    else if (typeof job.runs-on === 'string') checkJobLevel(job.runs-on, `jobs.${jobId}.runs-on`);

    if (typeof job.name === 'string') checkJobLevel(job.name, `jobs.${jobId}.name`);
    if (typeof job.if === 'string') {
      checkString(job.if, {
        file: label,
        where: `jobs.${jobId}.if`,
        scope: jobScope,
        allowBare: true,
        inputs,
        triggers,
      });
    }
    if (job.concurrency !== undefined) {
      checkConcurrency(job.concurrency, label, `jobs.${jobId}.concurrency`, checkJobLevel);
    }
    if (job.env && typeof job.env === 'object') {
      for (const [name, value] of Object.entries(job.env)) {
        if (typeof value === 'string') checkJobLevel(value, `jobs.${jobId}.env.${name}`);
      }
    }
    if (job.outputs && typeof job.outputs === 'object') {
      for (const [name, value] of Object.entries(job.outputs)) {
        if (typeof value === 'string') checkJobLevel(value, `jobs.${jobId}.outputs.${name}`);
      }
    }

    const steps = job.steps;
    if (!Array.isArray(steps) || steps.length === 0) {
      complain(label, `jobs.${jobId}`, 'no declara pasos');
      continue;
    }

    const declaredIds = new Set();
    steps.forEach((step, index) => {
      stepCount += 1;
      const where = `jobs.${jobId}.steps[${index}]`;
      if (!step || typeof step !== 'object') {
        complain(label, where, 'no es un mapa');
        return;
      }
      const name = typeof step.name === 'string' ? ` (${step.name})` : '';
      const place = `${where}${name}`;

      const uses = typeof step.uses === 'string' ? step.uses : null;
      const run = typeof step.run === 'string' ? step.run : null;
      if (uses && run) complain(label, place, 'tiene `uses` y `run`: un paso hace una sola cosa');
      if (!uses && !run) complain(label, place, 'no tiene ni `uses` ni `run`');

      if (uses && !/^[^/@\s]+\/[^/@\s]+(\/[^@\s]+)?@[^@\s]+$/.test(uses)) {
        complain(label, place, `\`uses: ${uses}\` no fija la referencia con @version`);
      }

      const stepScope = { kind: 'step', label: `un paso de «${jobId}»`, needs };
      const checkStepLevel = (value, field) =>
        checkString(value, {
          file: label,
          where: `${place} · ${field}`,
          scope: stepScope,
          inputs,
          stepIds: declaredIds,
          triggers,
        });

      // `if` va aparte porque admite la expresión sin `${{ }}`.
      for (const [field, value] of Object.entries(step)) {
        if (typeof value !== 'string' || field === 'id' || field === 'if') continue;
        checkStepLevel(value, field);
      }
      if (typeof step.if === 'string') {
        checkString(step.if, {
          file: label,
          where: `${place} · if`,
          scope: stepScope,
          allowBare: true,
          inputs,
          stepIds: declaredIds,
          triggers,
        });
      }
      if (step.env && typeof step.env === 'object') {
        for (const [envName, value] of Object.entries(step.env)) {
          if (typeof value === 'string') checkStepLevel(value, `env.${envName}`);
        }
      }
      if (run) checkShell(run, { file: label, where: place, shell: step.shell });

      if (typeof step.id === 'string' && step.id) declaredIds.add(step.id);
    });
  }

  return { label, jobs: jobIds.size, steps: stepCount, triggers: [...triggers].sort() };
}

/** `concurrency` admite `group` y `cancel-in-progress`, y `group` es obligatorio. */
function checkConcurrency(concurrency, file, where, checkValue) {
  if (typeof concurrency === 'string') {
    checkValue(concurrency, where);
    return;
  }
  if (!concurrency || typeof concurrency !== 'object') {
    complain(file, where, 'tiene que ser un grupo de texto o un mapa con `group`');
    return;
  }
  for (const key of Object.keys(concurrency)) {
    if (!['group', 'cancel-in-progress'].includes(key)) {
      complain(file, where, `«${key}» no es una clave de concurrency (group, cancel-in-progress)`);
    }
  }
  if (typeof concurrency.group !== 'string' || !concurrency.group.trim()) {
    complain(file, where, 'no declara `group`');
  } else {
    checkValue(concurrency.group, `${where}.group`);
  }
  if ('cancel-in-progress' in concurrency && typeof concurrency['cancel-in-progress'] !== 'boolean') {
    const value = concurrency['cancel-in-progress'];
    if (typeof value !== 'string' || !value.includes('${{')) {
      complain(file, where, '`cancel-in-progress` tiene que ser booleano o una expresión');
    }
  }
}

/* ------------------------------------------------------------------ */

if (!fs.existsSync(DIR)) {
  console.error(`✖ no existe ${path.relative(ROOT, DIR) || DIR}`);
  process.exitCode = 1;
} else {
  const files = fs
    .readdirSync(DIR)
    .filter((name) => /\.ya?ml$/.test(name))
    .sort();
  if (files.length === 0) {
    console.error(`✖ ${path.relative(ROOT, DIR) || DIR} no tiene workflows`);
    process.exitCode = 1;
  }
  const summary = [];
  for (const name of files) {
    const result = checkWorkflow(path.join(DIR, name));
    if (result) summary.push(result);
  }

  if (problems.length > 0) {
    for (const problem of problems) console.error(`✖ ${problem}`);
    console.error(`\n${problems.length} problema(s) en ${files.length} workflow(s).`);
    process.exitCode = 1;
  } else {
    const detail = summary
      .map((item) => `${item.label} (${item.jobs} job, ${item.steps} pasos, ${item.triggers.join('/')})`)
      .join(' · ');
    console.log(`✔ Workflows válidos: ${summary.length} archivo(s) — ${detail}`);
  }
}
