/// <reference lib="webworker" />
/**
 * Worker del respaldo: arma y lee el ZIP fuera del hilo principal, para que un
 * contenedor de hasta 150 MiB no bloquee la pantalla ni pese en su heap.
 *
 * Todo el trabajo está en `runBackupZipRequest`, que es el mismo módulo que usa
 * el camino directo: acá sólo se conecta a `postMessage`.
 */
import { runBackupZipRequest, type BackupZipRequest } from '../utils/backupZip';

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<BackupZipRequest>) => void) | null;
  postMessage: (message: unknown, transfer?: Transferable[]) => void;
};

scope.onmessage = async (event: MessageEvent<BackupZipRequest>) => {
  const request = event.data;
  // El avance sale como mensajes propios, antes de la respuesta final.
  const response = await runBackupZipRequest(request, undefined, (progress) => {
    scope.postMessage({
      id: request.id,
      kind: 'progress',
      done: progress.done,
      total: progress.total,
    });
  });
  // El ZIP se devuelve transferido: no se copia de un hilo al otro.
  if (response.kind === 'built') scope.postMessage(response, [response.data]);
  else scope.postMessage(response);
};
