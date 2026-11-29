package com.papelvivo.app;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Los plugins propios se registran antes de crear el puente.
        registerPlugin(LibraryFolderPlugin.class);
        registerPlugin(SystemTextPlugin.class);
        registerPlugin(SpeechServicePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
