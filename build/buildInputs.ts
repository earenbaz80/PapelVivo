/**
 * Qué parte de `package.json` entra a un build.
 *
 * `check:artifacts` compara los artefactos contra el fuente por fecha de
 * modificación, y `package.json` estaba en esa lista como archivo entero: tocar
 * `scripts` —algo que no cambia un solo byte del bundle— marcaba `dist`,
 * `sites/app`, `iOS` y `Android` como viejos y obligaba a reconstruir los
 * cuatro.
 *
 * Para compararlo por contenido, el build deja en `dist/build-inputs.json` el
 * recorte de `package.json` con el que se compiló, y el chequeo lo compara con
 * el de ahora. La lista de campos vive acá, así que el build y el chequeo no
 * pueden discrepar.
 *
 * Sólo entran los campos que pueden cambiar un artefacto:
 *
 * - `version`: va al AAB y al IPA, y a los nombres de los binarios.
 * - `type`: `module` o `commonjs` cambia cómo resuelve Vite.
 * - `dependencies` y `devDependencies`: son el bundle y el propio toolchain.
 *
 * `scripts`, `private`, `name` y el resto de los metadatos no entran.
 */
export const BUILD_INPUT_KEYS = ['version', 'type', 'dependencies', 'devDependencies'] as const;

/** Nombre del archivo que el build escribe en `dist/`. */
export const BUILD_INPUTS_FILE = 'build-inputs.json';

export type BuildInputs = Record<string, unknown>;

/** Recorte de `package.json` con los campos que afectan al build. */
export function buildInputsOf(pkg: Record<string, unknown>): BuildInputs {
  const inputs: BuildInputs = {};
  for (const key of BUILD_INPUT_KEYS) {
    const value = pkg[key];
    if (value !== undefined) inputs[key] = value;
  }
  return inputs;
}

/**
 * Campos que difieren entre lo que se compiló y el `package.json` de ahora, del
 * más estable al más volátil para que el aviso se lea igual siempre.
 */
export function changedInputs(built: BuildInputs | null, current: BuildInputs): string[] {
  const keys = new Set([...Object.keys(built ?? {}), ...Object.keys(current)]);
  return [...keys]
    .filter((key) => JSON.stringify(built?.[key]) !== JSON.stringify(current[key]))
    .sort();
}
