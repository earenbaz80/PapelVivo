/**
 * IndexedDB en memoria para las comprobaciones: transacciones y peticiones que
 * terminan en microtareas, como la API real. Lo comparten los checks que
 * ejercitan el almacenamiento sin navegador.
 */
export function installMemoryIndexedDb() {
  const bases = new Map(); // nombre -> Map(almacén -> Map(id -> registro))

  const base = (name) => {
    if (!bases.has(name)) bases.set(name, new Map());
    return bases.get(name);
  };

  // Una transacción puede abarcar varios stores (`['books', 'contents']`),
  // como la API real: cada `objectStore(nombre)` opera sobre su propio mapa y
  // las escrituras se ven al instante dentro de la transacción.
  const transaccion = (storeNames, name) => {
    const data = base(name);
    const names = Array.isArray(storeNames) ? storeNames : [storeNames];
    for (const storeName of names) {
      if (!data.has(storeName)) data.set(storeName, new Map());
    }
    const tx = { error: null, oncomplete: null, onerror: null, onabort: null };
    queueMicrotask(() => tx.oncomplete?.());
    tx.objectStore = (storeName) => {
      const store = data.get(storeName);
      return {
        put: (record) => {
          store.set(record.id, record);
        },
        delete: (id) => {
          store.delete(id);
        },
        get: (id) => {
          const req = { result: store.get(id), error: null, onsuccess: null, onerror: null };
          queueMicrotask(() => req.onsuccess?.());
          return req;
        },
        getAll: () => {
          const req = { result: [...store.values()], error: null, onsuccess: null, onerror: null };
          queueMicrotask(() => req.onsuccess?.());
          return req;
        },
      };
    };
    return tx;
  };

  return {
    open(name) {
      const req = { result: null, error: null, onsuccess: null, onerror: null, onupgradeneeded: null };
      queueMicrotask(() => {
        const data = base(name);
        // `result` va antes de `onupgradeneeded`: `bookStorage` lo usa ahí para
        // crear el almacén, igual que la API real.
        req.result = {
          objectStoreNames: { contains: (store) => data.has(store) },
          createObjectStore: (store) => data.set(store, new Map()),
          transaction: (store) => transaccion(store, name),
          close: () => undefined,
        };
        if (data.size === 0) req.onupgradeneeded?.();
        req.onsuccess?.();
      });
      return req;
    },
  };
}
