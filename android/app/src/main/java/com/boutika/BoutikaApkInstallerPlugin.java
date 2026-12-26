package com.boutika;

import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import android.content.pm.Signature;
import java.util.Arrays;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "BoutikaApkInstaller")
public class BoutikaApkInstallerPlugin extends Plugin {
    private static final long MAX_APK_BYTES = 160L * 1024L * 1024L;
    private static final String PREFS = "boutika_apk_update";
    private static final String APK_PATH_KEY = "downloaded_apk_path";
    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    @PluginMethod
    public void downloadApk(PluginCall call) {
        String rawUrl = call.getString("url", "");
        if (rawUrl == null || !rawUrl.trim().toLowerCase().startsWith("https://")) {
            call.reject("Le lien de mise à jour doit utiliser HTTPS.");
            return;
        }
        executor.execute(() -> {
            File output = null;
            HttpURLConnection connection = null;
            try {
                URL url = new URL(rawUrl.trim());
                if (!"https".equalsIgnoreCase(url.getProtocol())) {
                    throw new IllegalArgumentException("URL HTTPS obligatoire.");
                }
                connection = (HttpURLConnection) url.openConnection();
                connection.setConnectTimeout(20000);
                connection.setReadTimeout(45000);
                connection.setInstanceFollowRedirects(true);
                connection.setRequestProperty("Accept", "application/vnd.android.package-archive, application/octet-stream");
                int status = connection.getResponseCode();
                URL finalUrl = connection.getURL();
                if (status < 200 || status >= 300 || !"https".equalsIgnoreCase(finalUrl.getProtocol())) {
                    throw new IllegalStateException("Téléchargement refusé (HTTP " + status + ").");
                }
                long declaredLength = connection.getContentLengthLong();
                if (declaredLength > MAX_APK_BYTES) {
                    throw new IllegalStateException("Le fichier APK dépasse la taille autorisée.");
                }

                File updateDir = new File(getContext().getCacheDir(), "updates");
                if (!updateDir.exists() && !updateDir.mkdirs()) {
                    throw new IllegalStateException("Impossible de préparer le stockage temporaire.");
                }
                output = new File(updateDir, "boutika-update.apk");
                long total = 0;
                try (InputStream in = connection.getInputStream();
                     FileOutputStream out = new FileOutputStream(output, false)) {
                    byte[] buffer = new byte[32 * 1024];
                    int read;
                    while ((read = in.read(buffer)) != -1) {
                        total += read;
                        if (total > MAX_APK_BYTES) {
                            throw new IllegalStateException("Le fichier APK dépasse la taille autorisée.");
                        }
                        out.write(buffer, 0, read);
                    }
                    out.getFD().sync();
                }
                if (total < 1024) {
                    throw new IllegalStateException("Le fichier téléchargé est incomplet.");
                }
                verifyDownloadedPackage(output);
                SharedPreferences prefs = getContext().getSharedPreferences(PREFS, 0);
                prefs.edit().putString(APK_PATH_KEY, output.getAbsolutePath()).apply();

                JSObject result = new JSObject();
                result.put("downloaded", true);
                result.put("bytes", total);
                call.resolve(result);
            } catch (Exception error) {
                if (output != null && output.exists()) output.delete();
                call.reject(error.getMessage() == null ? "Échec du téléchargement de la mise à jour." : error.getMessage());
            } finally {
                if (connection != null) connection.disconnect();
            }
        });
    }

    @PluginMethod
    public void installApk(PluginCall call) {
        try {
            SharedPreferences prefs = getContext().getSharedPreferences(PREFS, 0);
            String path = prefs.getString(APK_PATH_KEY, "");
            File apk = path == null ? null : new File(path);
            if (apk == null || !apk.isFile() || apk.length() < 1024) {
                call.reject("Aucun APK vérifié n’est disponible. Relancez le téléchargement.");
                return;
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
                    !getContext().getPackageManager().canRequestPackageInstalls()) {
                Intent settings = new Intent(
                    android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + getContext().getPackageName())
                );
                settings.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(settings);
                JSObject result = new JSObject();
                result.put("needsPermission", true);
                call.resolve(result);
                return;
            }

            Uri contentUri = FileProvider.getUriForFile(
                getContext(),
                getContext().getPackageName() + ".fileprovider",
                apk
            );
            Intent install = new Intent(Intent.ACTION_VIEW);
            install.setDataAndType(contentUri, "application/vnd.android.package-archive");
            install.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(install);
            JSObject result = new JSObject();
            result.put("needsPermission", false);
            result.put("launched", true);
            call.resolve(result);
        } catch (Exception error) {
            call.reject(error.getMessage() == null ? "Impossible de lancer l’installateur Android." : error.getMessage());
        }
    }

    private void verifyDownloadedPackage(File apk) throws Exception {
        PackageManager pm = getContext().getPackageManager();
        PackageInfo installed;
        PackageInfo candidate;
        if (Build.VERSION.SDK_INT >= 28) {
            installed = pm.getPackageInfo(getContext().getPackageName(), PackageManager.GET_SIGNING_CERTIFICATES);
            candidate = pm.getPackageArchiveInfo(apk.getAbsolutePath(), PackageManager.GET_SIGNING_CERTIFICATES);
            if (candidate == null || !getContext().getPackageName().equals(candidate.packageName)) {
                throw new SecurityException("Ce fichier n’est pas une mise à jour BOUTIKA-GESTION valide.");
            }
            if (candidate.getLongVersionCode() <= installed.getLongVersionCode()) {
                throw new SecurityException("La version téléchargée n’est pas plus récente que celle installée.");
            }
            if (installed.signingInfo == null || candidate.signingInfo == null ||
                    !sameSignatures(installed.signingInfo.getApkContentsSigners(),
                                    candidate.signingInfo.getApkContentsSigners())) {
                throw new SecurityException("Signature APK différente : installation bloquée pour protéger vos données.");
            }
        } else {
            installed = pm.getPackageInfo(getContext().getPackageName(), PackageManager.GET_SIGNATURES);
            candidate = pm.getPackageArchiveInfo(apk.getAbsolutePath(), PackageManager.GET_SIGNATURES);
            if (candidate == null || !getContext().getPackageName().equals(candidate.packageName) ||
                    candidate.versionCode <= installed.versionCode ||
                    !sameSignatures(installed.signatures, candidate.signatures)) {
                throw new SecurityException("APK incompatible ou signature différente : installation bloquée.");
            }
        }
    }

    private boolean sameSignatures(Signature[] installed, Signature[] candidate) {
        if (installed == null || candidate == null || installed.length == 0 || candidate.length == 0) return false;
        for (Signature a : installed) {
            boolean found = false;
            for (Signature b : candidate) {
                if (Arrays.equals(a.toByteArray(), b.toByteArray())) {
                    found = true;
                    break;
                }
            }
            if (!found) return false;
        }
        return true;
    }
}
