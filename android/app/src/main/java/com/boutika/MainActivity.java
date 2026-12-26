package com.boutika;

import android.os.Bundle;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.webkit.WebSettingsCompat;
import androidx.webkit.WebViewFeature;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @SuppressWarnings("deprecation")
    private void hardenWebViewForAllAndroidDevices() {
        try {
            if (getBridge() == null) return;
            WebView webView = getBridge().getWebView();
            if (webView == null) return;
            WebSettings settings = webView.getSettings();
            settings.setDomStorageEnabled(true);
            settings.setDatabaseEnabled(true);
            int currentZoom = settings.getTextZoom();
            if (currentZoom < 95 || currentZoom > 108) {
                settings.setTextZoom(Math.min(Math.max(currentZoom, 95), 108));
            }
            if (WebViewFeature.isFeatureSupported(WebViewFeature.ALGORITHMIC_DARKENING)) {
                WebSettingsCompat.setAlgorithmicDarkeningAllowed(settings, false);
            }
            if (WebViewFeature.isFeatureSupported(WebViewFeature.FORCE_DARK)) {
                WebSettingsCompat.setForceDark(settings, WebSettingsCompat.FORCE_DARK_OFF);
            }
        } catch (Throwable ignored) {
        }
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(BoutikaDirectTransferPlugin.class);
        registerPlugin(BoutikaApkInstallerPlugin.class);
        super.onCreate(savedInstanceState);
        hardenWebViewForAllAndroidDevices();
    }
}
