// Worker propio de pdf.js: instala los polyfills antes de evaluar el worker de
// la librería, que los necesita al abrir el documento.
import '../utils/pdfjs.bootstrap';
import 'pdfjs-dist/build/pdf.worker.min.mjs';
