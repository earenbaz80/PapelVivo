import { installUint8ArrayToHex } from './uint8arrayHex';

// Se importa antes que pdf.js (página y worker) para que la API exista cuando
// el worker calcule las huellas del documento.
installUint8ArrayToHex();
