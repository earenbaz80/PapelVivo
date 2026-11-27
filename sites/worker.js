/**
 * Publicación estática de PapelVivo. Sirve `sites/app/` —el output de
 * `sites/prepare.py`— y resuelve las rutas sin extensión con `index.html`, para
 * que /privacidad —la URL que se declara en Google Play— responda 200 al entrar
 * directo, al recargar y desde un enlace externo. Un archivo faltante sigue
 * devolviendo 404 en vez de HTML.
 */
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const looksLikeFile = /\.[a-z0-9]+$/i.test(url.pathname);
    const response = await env.ASSETS.fetch(request);

    if (looksLikeFile) {
      const contentType = response.headers.get('content-type') ?? '';
      if (response.ok && contentType.includes('text/html')) {
        return new Response('No encontrado', {
          status: 404,
          headers: {'content-type': 'text/plain; charset=utf-8'},
        });
      }
      return response;
    }

    if (response.status !== 404) return response;
    return env.ASSETS.fetch(new Request(new URL('/index.html', url), request));
  },
};
