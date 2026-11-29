/**
 * `Uint8Array.prototype.toHex` es una propuesta reciente del lenguaje: los
 * WebView de Android con Chromium < 133 no la traen. pdf.js 6 la usa dentro del
 * worker al calcular `fingerprints` del documento, así que en esos dispositivos
 * importar un PDF fallaba con «a.toHex is not a function».
 *
 * Se instala junto al resto de los polyfills de pdf.js, en la página y en el
 * worker (src/utils/pdfjs.bootstrap.ts), y no hace nada donde la API ya existe.
 */
type Uint8ArrayWithHex = Uint8Array & { toHex?: () => string };

export function installUint8ArrayToHex(): void {
  const proto = Uint8Array.prototype as Uint8ArrayWithHex;
  if (typeof proto.toHex === 'function') return;
  Object.defineProperty(proto, 'toHex', {
    configurable: true,
    writable: true,
    value: function toHex(this: Uint8Array): string {
      let hex = '';
      for (let i = 0; i < this.length; i += 1) {
        hex += this[i].toString(16).padStart(2, '0');
      }
      return hex;
    },
  });
}
