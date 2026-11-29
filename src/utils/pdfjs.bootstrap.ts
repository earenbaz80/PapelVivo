import { installMapGetOrInsertComputed } from './mapGetOrInsertComputed';
import { installUint8ArrayToHex } from './uint8arrayHex';

// Se importa antes que pdf.js, en la página y en el worker, para que las APIs
// recientes que la librería da por hechas existan también en motores viejos.
installMapGetOrInsertComputed();
installUint8ArrayToHex();
