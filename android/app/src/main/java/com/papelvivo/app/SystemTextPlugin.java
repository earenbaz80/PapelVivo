package com.papelvivo.app;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Traducción del texto seleccionado, delegada.
 *
 * Manda el pasaje a las apps de traducción o de diccionario instaladas con
 * `ACTION_PROCESS_TEXT` y devuelve lo que contesten. PapelVivo no tiene
 * servidor ni claves de API: el texto lo procesa la app que elige la persona, y
 * si esa app consulta la red, eso pasa fuera de aquí. Por eso la interfaz avisa
 * antes de enviarlo.
 */
@CapacitorPlugin(name = "SystemText")
public class SystemTextPlugin extends Plugin {

    @PluginMethod
    public void processText(PluginCall call) {
        String text = call.getString("text");
        if (text == null || text.trim().isEmpty()) {
            call.reject("No hay texto seleccionado", "EMPTY_TEXT");
            return;
        }
        Intent intent = new Intent(Intent.ACTION_PROCESS_TEXT);
        intent.setType("text/plain");
        intent.putExtra(Intent.EXTRA_PROCESS_TEXT, text);
        // Sólo lectura: la app de destino no debe poder reemplazar la selección.
        intent.putExtra(Intent.EXTRA_PROCESS_TEXT_READONLY, true);
        getActivity().runOnUiThread(() -> {
            try {
                startActivityForResult(call, intent, "processTextResult");
            } catch (ActivityNotFoundException error) {
                call.reject("No hay ninguna app para procesar texto", "NO_HANDLER", error);
            }
        });
    }

    @ActivityCallback
    private void processTextResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null) {
            JSObject canceled = new JSObject();
            canceled.put("canceled", true);
            call.resolve(canceled);
            return;
        }
        CharSequence processed = data.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT);
        JSObject ret = new JSObject();
        ret.put("text", processed == null ? "" : processed.toString());
        call.resolve(ret);
    }
}
