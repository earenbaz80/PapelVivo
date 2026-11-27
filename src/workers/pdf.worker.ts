// Worker propio de pdf.js: instala el polyfill de `toHex` antes de evaluar el
// worker de la librería, que lo necesita al abrir el documento.
import '../utils/uint8arrayHex.bootstrap';
import 'pdfjs-dist/build/pdf.worker.min.mjs';
