package com.papelvivo.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.drawable.Icon;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;

import androidx.annotation.Nullable;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Lectura en voz alta como servicio en primer plano.
 *
 * La reproducción vive acá, no en el WebView: así sigue con la pantalla apagada
 * y la app en segundo plano, con controles en la notificación y en los botones
 * del auricular. La web entrega la cola por capítulo y escucha lo que pasa.
 *
 * Pausa detiene el motor y recuerda el fragmento; reanudar lo repite desde el
 * principio, porque `TextToSpeech` no permite buscar dentro de una frase.
 */
public class SpeechService extends Service {

    public static final String CHANNEL_ID = "papelvivo_lectura";
    public static final int NOTIFICATION_ID = 4711;

    public static final String ACTION_START = "com.papelvivo.app.speech.START";
    public static final String ACTION_APPEND = "com.papelvivo.app.speech.APPEND";
    public static final String ACTION_PAUSE = "com.papelvivo.app.speech.PAUSE";
    public static final String ACTION_RESUME = "com.papelvivo.app.speech.RESUME";
    public static final String ACTION_NEXT = "com.papelvivo.app.speech.NEXT";
    public static final String ACTION_PREVIOUS = "com.papelvivo.app.speech.PREVIOUS";
    public static final String ACTION_STOP = "com.papelvivo.app.speech.STOP";
    public static final String ACTION_RATE = "com.papelvivo.app.speech.RATE";

    public static final String STATE_PLAYING = "playing";
    public static final String STATE_PAUSED = "paused";
    public static final String STATE_STOPPED = "stopped";
    public static final String STATE_ENDED = "ended";

    /** Lo que la web escucha: sin esto, el servicio no tendría a quién avisar. */
    public interface Listener {
        void onSegment(int index);

        void onState(String state, int index);

        void onNeedSegments(int index);

        void onError(String message);
    }

    private static SpeechService instance;
    private static Listener listener;

    public static SpeechService get() {
        return instance;
    }

    public static void setListener(Listener value) {
        listener = value;
    }

    private final ArrayList<String> queue = new ArrayList<>();
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable endIfStarved = this::finishIfStarved;

    private TextToSpeech tts;
    private boolean ready;
    private boolean pendingStart;
    private String state = STATE_STOPPED;
    private int index;
    private int utteranceSeq;
    private String currentUtterance;
    private float rate = 1f;
    private String lang = "es-ES";
    private int voiceIndex = -1;
    private String title = "PapelVivo";
    private String chapter = "";

    private MediaSession session;
    private AudioManager audioManager;
    private AudioFocusRequest focusRequest;
    private PowerManager.WakeLock wakeLock;
    private Object focusListener;

    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;
        createChannel();
        audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        PowerManager power = (PowerManager) getSystemService(Context.POWER_SERVICE);
        wakeLock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "PapelVivo:lectura");
        wakeLock.setReferenceCounted(false);
        setupSession();
        setupTts();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || intent.getAction() == null) {
            startForegroundSafely();
            return START_NOT_STICKY;
        }
        switch (intent.getAction()) {
            case ACTION_START:
                startReading(intent);
                break;
            case ACTION_APPEND:
                appendSegments(intent.getStringArrayListExtra("segments"));
                break;
            case ACTION_PAUSE:
                pause();
                break;
            case ACTION_RESUME:
                resume();
                break;
            case ACTION_NEXT:
                skip(1);
                break;
            case ACTION_PREVIOUS:
                skip(-1);
                break;
            case ACTION_STOP:
                stopReading();
                break;
            case ACTION_RATE:
                setRate(intent.getFloatExtra("rate", 1f));
                break;
            default:
                break;
        }
        return START_NOT_STICKY;
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onDestroy() {
        instance = null;
        handler.removeCallbacksAndMessages(null);
        abandonFocus();
        releaseWakeLock();
        if (session != null) {
            session.setActive(false);
            session.release();
            session = null;
        }
        if (tts != null) {
            tts.stop();
            tts.shutdown();
            tts = null;
        }
        super.onDestroy();
    }

    // --- arranque y cola -----------------------------------------------------

    private void startReading(Intent intent) {
        ArrayList<String> segments = intent.getStringArrayListExtra("segments");
        queue.clear();
        if (segments != null) queue.addAll(segments);
        index = intent.getIntExtra("startIndex", 0);
        rate = intent.getFloatExtra("rate", 1f);
        lang = intent.getStringExtra("lang") != null ? intent.getStringExtra("lang") : "es-ES";
        voiceIndex = intent.getIntExtra("voice", -1);
        title = intent.getStringExtra("title") != null ? intent.getStringExtra("title") : "PapelVivo";
        chapter = intent.getStringExtra("chapter") != null ? intent.getStringExtra("chapter") : "";

        setupSession();
        startForegroundSafely();
        applyVoice();
        setState(STATE_PLAYING);
        requestFocus();
        acquireWakeLock();
        if (ready) {
            speakCurrent();
        } else {
            pendingStart = true;
        }
    }

    private void appendSegments(List<String> segments) {
        if (segments == null || segments.isEmpty()) return;
        handler.removeCallbacks(endIfStarved);
        queue.addAll(segments);
        if (STATE_PLAYING.equals(state) && tts != null && !tts.isSpeaking()) {
            speakCurrent();
        }
    }

    /** Fragmento actual; si la cola se quedó sin nada, pide el siguiente capítulo. */
    private void speakCurrent() {
        if (tts == null) return;
        if (index >= queue.size()) {
            // Se avisa a la web y se espera un momento antes de dar por terminado.
            if (listener != null) listener.onNeedSegments(index);
            handler.removeCallbacks(endIfStarved);
            handler.postDelayed(endIfStarved, 4000);
            return;
        }
        if (index < 0) index = 0;
        Bundle params = new Bundle();
        params.putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, 1f);
        currentUtterance = "pv-" + (++utteranceSeq);
        tts.setSpeechRate(clampRate(rate));
        tts.speak(queue.get(index), TextToSpeech.QUEUE_FLUSH, params, currentUtterance);
        updateNotification();
        updateSessionState(PlaybackState.STATE_PLAYING);
        if (listener != null) listener.onSegment(index);
    }

    private void finishIfStarved() {
        if (!STATE_PLAYING.equals(state) || index < queue.size()) return;
        setState(STATE_ENDED);
        releaseWakeLock();
        updateNotification();
    }

    // --- controles -----------------------------------------------------------

    private void pause() {
        if (tts != null) tts.stop();
        handler.removeCallbacks(endIfStarved);
        setState(STATE_PAUSED);
        releaseWakeLock();
        abandonFocus();
    }

    /** Reanuda repitiendo el fragmento donde se pausó. */
    private void resume() {
        if (queue.isEmpty()) return;
        setState(STATE_PLAYING);
        requestFocus();
        acquireWakeLock();
        speakCurrent();
    }

    private void skip(int delta) {
        if (queue.isEmpty()) return;
        index = Math.max(0, Math.min(queue.size() - 1, index + delta));
        if (STATE_PLAYING.equals(state)) {
            speakCurrent();
        } else {
            if (listener != null) listener.onSegment(index);
            updateNotification();
        }
    }

    private void setRate(float value) {
        rate = clampRate(value);
        if (STATE_PLAYING.equals(state)) speakCurrent();
    }

    private void stopReading() {
        if (tts != null) tts.stop();
        handler.removeCallbacks(endIfStarved);
        queue.clear();
        index = 0;
        setState(STATE_STOPPED);
        releaseWakeLock();
        abandonFocus();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE);
        } else {
            stopForeground(true);
        }
        stopSelf();
    }

    private static float clampRate(float value) {
        return Math.max(0.1f, Math.min(2.5f, value));
    }

    private void setState(String next) {
        state = next;
        if (listener != null) listener.onState(next, index);
        updateSessionState(
            STATE_PLAYING.equals(next) ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED
        );
        updateNotification();
    }

    // --- motor ---------------------------------------------------------------

    private void setupTts() {
        tts = new TextToSpeech(getApplicationContext(), status -> {
            if (status != TextToSpeech.SUCCESS) {
                if (listener != null) listener.onError("motor");
                setState(STATE_STOPPED);
                return;
            }
            ready = true;
            applyVoice();
            tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                @Override
                public void onStart(String utteranceId) {
                    // Nada: el estado ya está en «playing».
                }

                @Override
                public void onDone(String utteranceId) {
                    if (!STATE_PLAYING.equals(state)) return;
                    if (utteranceId == null || !utteranceId.equals(currentUtterance)) return;
                    index += 1;
                    speakCurrent();
                }

                @Override
                public void onError(String utteranceId) {
                    if (!STATE_PLAYING.equals(state)) return;
                    if (listener != null) listener.onError("reproduccion");
                    setState(STATE_STOPPED);
                    releaseWakeLock();
                }

                @Override
                public void onError(String utteranceId, int errorCode) {
                    onError(utteranceId);
                }
            });
            if (pendingStart) {
                pendingStart = false;
                speakCurrent();
            }
        });
    }

    /**
     * Idioma y voz: el idioma del libro puede no estar instalado, así que se
     * prueba su base y después español/inglés, igual que hacía la web.
     */
    private void applyVoice() {
        if (tts == null || !ready) return;
        List<String> candidates = new ArrayList<>();
        String base = lang == null ? "es" : lang.split("-")[0];
        candidates.add(lang == null ? "es-ES" : lang);
        if (!candidates.contains(base)) candidates.add(base);
        candidates.add("es-ES");
        candidates.add("en-US");
        for (String candidate : candidates) {
            try {
                int availability = tts.isLanguageAvailable(Locale.forLanguageTag(candidate));
                if (availability >= TextToSpeech.LANG_AVAILABLE) {
                    tts.setLanguage(Locale.forLanguageTag(candidate));
                    break;
                }
            } catch (Exception ignored) {
                // Idioma con formato raro: se prueba el siguiente.
            }
        }
        if (voiceIndex >= 0) {
            List<Voice> voices = new ArrayList<>(tts.getVoices());
            if (voiceIndex < voices.size()) {
                try {
                    tts.setVoice(voices.get(voiceIndex));
                } catch (Exception ignored) {
                    // Voz borrada del sistema: queda la del idioma.
                }
            }
        }
    }

    // --- notificación y sesión ----------------------------------------------

    private void createChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager == null) return;
        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID,
            "Lectura en voz alta",
            NotificationManager.IMPORTANCE_LOW
        );
        channel.setDescription("Controles de la lectura en voz alta");
        channel.setShowBadge(false);
        manager.createNotificationChannel(channel);
    }

    private Notification buildNotification() {
        boolean playing = STATE_PLAYING.equals(state);
        Intent open = new Intent(this, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(
            this, 0, open, pendingFlags()
        );

        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? new Notification.Builder(this, CHANNEL_ID)
            : new Notification.Builder(this);
        builder
            .setSmallIcon(android.R.drawable.ic_media_play)
            .setContentTitle(title)
            .setContentText(chapter.isEmpty() ? "Lectura en voz alta" : chapter)
            .setContentIntent(contentIntent)
            .setOngoing(playing)
            .setOnlyAlertOnce(true)
            .setVisibility(Notification.VISIBILITY_PUBLIC);

        builder.addAction(action(android.R.drawable.ic_media_previous, "Anterior", ACTION_PREVIOUS));
        builder.addAction(
            playing
                ? action(android.R.drawable.ic_media_pause, "Pausa", ACTION_PAUSE)
                : action(android.R.drawable.ic_media_play, "Seguir", ACTION_RESUME)
        );
        builder.addAction(action(android.R.drawable.ic_media_next, "Siguiente", ACTION_NEXT));
        builder.addAction(
            action(android.R.drawable.ic_menu_close_clear_cancel, "Detener", ACTION_STOP)
        );

        Notification.MediaStyle style = new Notification.MediaStyle();
        if (session != null) style.setMediaSession(session.getSessionToken());
        style.setShowActionsInCompactView(0, 1, 2);
        builder.setStyle(style);
        return builder.build();
    }

    private Notification.Action action(int icon, String title, String actionName) {
        Intent intent = new Intent(this, SpeechService.class).setAction(actionName);
        PendingIntent pending = PendingIntent.getService(this, actionName.hashCode(), intent, pendingFlags());
        return new Notification.Action.Builder(
            Icon.createWithResource(this, icon),
            title,
            pending
        ).build();
    }

    private static int pendingFlags() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
            ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            : PendingIntent.FLAG_UPDATE_CURRENT;
    }

    private void updateNotification() {
        if (STATE_STOPPED.equals(state)) return;
        NotificationManager manager =
            (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager != null) manager.notify(NOTIFICATION_ID, buildNotification());
    }

    private void startForegroundSafely() {
        Notification notification = buildNotification();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
    }

    private void setupSession() {
        if (session != null) return;
        session = new MediaSession(this, "PapelVivoLectura");
        session.setCallback(new MediaSession.Callback() {
            @Override
            public void onPlay() {
                resume();
            }

            @Override
            public void onPause() {
                pause();
            }

            @Override
            public void onSkipToNext() {
                skip(1);
            }

            @Override
            public void onSkipToPrevious() {
                skip(-1);
            }

            @Override
            public void onStop() {
                stopReading();
            }
        });
        session.setActive(true);
        updateMetadata();
        updateSessionState(PlaybackState.STATE_PAUSED);
    }

    private void updateMetadata() {
        if (session == null) return;
        MediaMetadata metadata = new MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, title)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, chapter.isEmpty() ? "PapelVivo" : chapter)
            .build();
        session.setMetadata(metadata);
    }

    private void updateSessionState(int playbackState) {
        if (session == null) return;
        PlaybackState.Builder builder = new PlaybackState.Builder()
            .setActions(
                PlaybackState.ACTION_PLAY
                    | PlaybackState.ACTION_PAUSE
                    | PlaybackState.ACTION_PLAY_PAUSE
                    | PlaybackState.ACTION_SKIP_TO_NEXT
                    | PlaybackState.ACTION_SKIP_TO_PREVIOUS
                    | PlaybackState.ACTION_STOP
            )
            .setState(playbackState, index, 1f);
        session.setPlaybackState(builder.build());
    }

    // --- foco de audio y pantalla -------------------------------------------

    private void requestFocus() {
        if (audioManager == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            if (focusRequest == null) {
                focusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                    .setAudioAttributes(
                        new AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_MEDIA)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                            .build()
                    )
                    .setWillPauseWhenDucked(true)
                    .setOnAudioFocusChangeListener(change -> {
                        if (change == AudioManager.AUDIOFOCUS_LOSS
                            || change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
                            pause();
                        }
                    })
                    .build();
            }
            audioManager.requestAudioFocus(focusRequest);
            return;
        }
        if (focusListener == null) {
            focusListener = (AudioManager.OnAudioFocusChangeListener) change -> {
                if (change == AudioManager.AUDIOFOCUS_LOSS
                    || change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
                    pause();
                }
            };
            audioManager.requestAudioFocus(
                (AudioManager.OnAudioFocusChangeListener) focusListener,
                AudioManager.STREAM_MUSIC,
                AudioManager.AUDIOFOCUS_GAIN
            );
        }
    }

    private void abandonFocus() {
        if (audioManager == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            if (focusRequest != null) audioManager.abandonAudioFocusRequest(focusRequest);
        } else if (focusListener != null) {
            audioManager.abandonAudioFocus((AudioManager.OnAudioFocusChangeListener) focusListener);
        }
    }

    private void acquireWakeLock() {
        if (wakeLock != null && !wakeLock.isHeld()) wakeLock.acquire();
    }

    private void releaseWakeLock() {
        if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
    }
}
