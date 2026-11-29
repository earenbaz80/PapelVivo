/**
 * `Map.prototype.getOrInsertComputed` es una propuesta reciente del lenguaje y
 * pdf.js 6 la usa tanto en la página como en el worker, para cachear la promesa
 * de cada método del documento. En motores anteriores, abrir un PDF fallaba con
 * «getOrInsertComputed is not a function» —y con eso se perdía también la tapa
 * del PDF, que se pinta en la página—.
 *
 * Se instala antes de evaluar pdf.js (src/utils/pdfjs.bootstrap.ts) y no hace
 * nada donde la API ya existe.
 */
type MapWithComputed<K, V> = Map<K, V> & {
  getOrInsertComputed?: (key: K, computeForKey: (key: K) => V) => V;
};

export function installMapGetOrInsertComputed(): void {
  const proto = Map.prototype as MapWithComputed<unknown, unknown>;
  if (typeof proto.getOrInsertComputed === 'function') return;
  Object.defineProperty(proto, 'getOrInsertComputed', {
    configurable: true,
    writable: true,
    value: function getOrInsertComputed<K, V>(
      this: Map<K, V>,
      key: K,
      computeForKey: (key: K) => V
    ): V {
      if (!this.has(key)) this.set(key, computeForKey(key));
      // `get` es seguro: la clave acaba de existir.
      return this.get(key) as V;
    },
  });
}
