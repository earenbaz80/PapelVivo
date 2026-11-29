package com.papelvivo.app;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.util.ArrayList;

/**
 * Puente entre la web y {@link SpeechService}.
 *
 * Las acciones van como intents para que el servicio pueda arrancar en primer
 * plano, y los eventos vuelven por el puente. El permiso de notificaciones es
 * opcional: si se niega, se lee igual pero sin controles visibles, así que se
 * pide una vez y nunca se bloquea la lectura.
 */
@CapacitorPlugin(
    name = "SpeechService",
    permissions = {
        @Permission(alias = "notifications", strings = {Manifest.permission.POST_NOTIFICATIONS})
    }
)
public class SpeechServicePlugin extends Plugin {

    @Override
    public void load() {
        SpeechService.setListener(new SpeechService.Listener() {
            @Override
            public void onSegment(int index) {
                JSObject data = new JSObject();
                data.put("index", index);
                notifyListeners("segment", data);
            }

            @Override
            public void onState(String state, int index) {
                JSObject data = new JSObject();
                data.put("state", state);
                data.put("index", index);
                notifyListeners("state", data);
            }

            @Override
            public void onNeedSegments(int index) {
                JSObject data = new JSObject();
                data.put("index", index);
                notifyListeners("needSegments", data);
            }

            @Override
            public void onError(String message) {
                JSObject data = new JSObject();
                data.put("message", message);
                notifyListeners("error", data);
            }
        });
    }

    @Override
    protected void handleOnDestroy() {
        SpeechService.setListener(null);
    }

    @PluginMethod
    public void start(PluginCall call) {
        Intent intent = new Intent(getContext(), SpeechService.class).setAction(SpeechService.ACTION_START);
        ArrayList<String> segments = new ArrayList<>();
        var list = call.getArray("segments");
        if (list != null) {
            for (int i = 0; i < list.length(); i++) {
                String text = list.optString(i, "");
                if (!text.isEmpty()) segments.add(text);
            }
        }
        if (segments.isEmpty()) {
            call.reject("No hay texto para leer", "EMPTY");
            return;
        }
        intent.putStringArrayListExtra("segments", segments);
        intent.putExtra("startIndex", call.getInt("startIndex", 0));
        intent.putExtra("lang", call.getString("lang", "es-ES"));
        intent.putExtra("rate", call.getDouble("rate", 1.0).floatValue());
        intent.putExtra("voice", call.getInt("voice", -1));
        intent.putExtra("title", call.getString("title", "PapelVivo"));
        intent.putExtra("chapter", call.getString("chapter", ""));
        ContextCompat.startForegroundService(getContext(), intent);
        call.resolve();
    }

    @PluginMethod
    public void append(PluginCall call) {
        SpeechService service = SpeechService.get();
        if (service == null) {
            call.reject("La lectura no está activa", "NOT_RUNNING");
            return;
        }
        Intent intent = new Intent(getContext(), SpeechService.class).setAction(SpeechService.ACTION_APPEND);
        ArrayList<String> segments = new ArrayList<>();
        var list = call.getArray("segments");
        if (list != null) {
            for (int i = 0; i < list.length(); i++) {
                String text = list.optString(i, "");
                if (!text.isEmpty()) segments.add(text);
            }
        }
        intent.putStringArrayListExtra("segments", segments);
        getContext().startService(intent);
        call.resolve();
    }

    @PluginMethod
    public void pause(PluginCall call) {
        send(SpeechService.ACTION_PAUSE);
        call.resolve();
    }

    @PluginMethod
    public void resume(PluginCall call) {
        send(SpeechService.ACTION_RESUME);
        call.resolve();
    }

    @PluginMethod
    public void next(PluginCall call) {
        send(SpeechService.ACTION_NEXT);
        call.resolve();
    }

    @PluginMethod
    public void previous(PluginCall call) {
        send(SpeechService.ACTION_PREVIOUS);
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        send(SpeechService.ACTION_STOP);
        call.resolve();
    }

    @PluginMethod
    public void setRate(PluginCall call) {
        Intent intent = new Intent(getContext(), SpeechService.class).setAction(SpeechService.ACTION_RATE);
        intent.putExtra("rate", call.getDouble("rate", 1.0).floatValue());
        send(intent);
        call.resolve();
    }

    /** Estado actual del servicio; `null` si no hay lectura activa. */
    @PluginMethod
    public void getState(PluginCall call) {
        SpeechService service = SpeechService.get();
        JSObject ret = new JSObject();
        ret.put("running", service != null);
        call.resolve(ret);
    }

    /**
     * Permiso de notificaciones: se pregunta una vez y se responde siempre, con
     * `granted` en false si se niega. Sin permiso se sigue leyendo, sólo que la
     * notificación no aparece.
     */
    @PluginMethod
    public void requestNotifications(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            JSObject ret = new JSObject();
            ret.put("granted", true);
            call.resolve(ret);
            return;
        }
        if (getPermissionState("notifications") == com.getcapacitor.PermissionState.GRANTED) {
            JSObject ret = new JSObject();
            ret.put("granted", true);
            call.resolve(ret);
            return;
        }
        requestPermissionForAlias("notifications", call, "notificationsResult");
    }

    @PermissionCallback
    private void notificationsResult(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", getPermissionState("notifications") == com.getcapacitor.PermissionState.GRANTED);
        call.resolve(ret);
    }

    private void send(String action) {
        Intent intent = new Intent(getContext(), SpeechService.class).setAction(action);
        send(intent);
    }

    private void send(Intent intent) {
        if (SpeechService.get() == null) return;
        getContext().startService(intent);
    }
}
