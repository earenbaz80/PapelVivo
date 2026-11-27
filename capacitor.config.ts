import type { CapacitorConfig } from '@capacitor/cli';

/**
 * Empaquetado nativo (Android e iOS).
 *
 * La app carga la web desde los assets locales del binario (`dist/`), así que
 * arranca y funciona sin red. Sólo piden conexión las funciones que la
 * necesitan por definición: el navegador integrado, la búsqueda online del
 * diccionario y los sitios externos que el usuario abra a propósito.
 */
const config: CapacitorConfig = {
  appId: 'com.papelvivo.app',
  appName: 'PapelVivo',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
    backgroundColor: '#F3F2EC',
  },
  ios: {
    // Las safe areas se aplican desde CSS con env(safe-area-inset-*): si el
    // WebView además inserta su propio margen, en iPhone con isla dinámica
    // queda un doble espacio superior.
    contentInset: 'never',
    backgroundColor: '#F3F2EC',
  },
};

export default config;
