package com.moneyvault.app;

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.provider.Settings;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.widget.Toast;

import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.view.WindowCompat;
import androidx.documentfile.provider.DocumentFile;

import com.getcapacitor.BridgeActivity;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;

public class MainActivity extends BridgeActivity {

    private static final int SAF_FOLDER_REQUEST = 2001;

    // Pending "open with" vault, buffered for the web layer to collect on page load
    // (cold-start safe: injected evaluateJavascript can race/be dropped before
    // app.js listeners are ready).
    private volatile String pendingVaultText = null;
    private volatile String pendingVaultUri = null;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // Push any previously saved SAF URI to JS on startup (best-effort; JS also
        // re-queries via mvAndroid.getSafTreeUri() since this can run before MV.store exists)
        if (getBridge() != null && getBridge().getWebView() != null) {
            postSavedSafUriToWeb();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                getBridge().getWebView().setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_YES);
            }
            getBridge().getWebView().getSettings().setSaveFormData(true);
        }

        // Handle status bar so web header doesn't go behind it (edge-to-edge)
        Window window = getWindow();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
            window.setStatusBarColor(0x00000000); // transparent so topbar bg shows
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            WindowCompat.setDecorFitsSystemWindows(window, false);
        }

        checkAndRequestPermissions();
        handleIntent(getIntent());
        initAndroidBridge();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIntent(intent);
    }

    private void handleIntent(Intent intent) {
        if (intent == null || intent.getData() == null) return;
        Uri uri = intent.getData();
        int takeFlags = intent.getFlags() & (Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        try {
            if (takeFlags != 0) {
                getContentResolver().takePersistableUriPermission(uri, takeFlags);
            }
        } catch (Exception ignore) {}
        try {
            InputStream is = getContentResolver().openInputStream(uri);
            if (is == null) return;
            BufferedReader reader = new BufferedReader(new InputStreamReader(is, "UTF-8"));
            StringBuilder sb = new StringBuilder();
            String line;
            while ((line = reader.readLine()) != null) {
                sb.append(line).append("\n");
            }
            reader.close();
            is.close();
            final String content = sb.toString();
            final String uriString = uri.toString();
            pendingVaultText = content;
            pendingVaultUri = uriString;
            // Pass both content and the original URI so we can write back to the exact file later
            getBridge().getWebView().post(() -> {
                String js = "(function() {" +
                    "  var text = " + org.json.JSONObject.quote(content) + ";" +
                    "  var uri = " + org.json.JSONObject.quote(uriString) + ";" +
                    "  window.__MV_OPEN_VAULT = text;" +
                    "  window.__MV_OPEN_URI = uri;" +
                    "  document.dispatchEvent(new CustomEvent('mvault-file-open', { detail: { text: text, uri: uri } }));" +
                    "})();";
                getBridge().getWebView().evaluateJavascript(js, null);
            });
        } catch (Exception e) {
            e.printStackTrace();
            runOnUiThread(() -> Toast.makeText(this, "Couldn't read that file. Use Open existing vault and pick it again.", Toast.LENGTH_LONG).show());
        }
    }

    private void initAndroidBridge() {
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().addJavascriptInterface(new AndroidBridge(this), "mvAndroid");
        }
    }

    private void checkAndRequestPermissions() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            SharedPreferences prefs = getSharedPreferences("mv_prefs", MODE_PRIVATE);
            boolean firstRun = prefs.getBoolean("first_run", true);
            if (firstRun) {
                prefs.edit().putBoolean("first_run", false).apply();
            }

            String[] perms = {
                android.Manifest.permission.READ_EXTERNAL_STORAGE,
                android.Manifest.permission.WRITE_EXTERNAL_STORAGE
            };

            boolean needRequest = false;
            for (String p : perms) {
                if (ContextCompat.checkSelfPermission(this, p) != PackageManager.PERMISSION_GRANTED) {
                    needRequest = true;
                    break;
                }
            }
            if (needRequest) {
                ActivityCompat.requestPermissions(this, perms, 1001);
            }

            // SAF folder picker is used instead of broad "All files access" permission.
            // User picks once; we persist the tree URI for quiet writes.
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == 1001) {
            boolean allGranted = true;
            for (int result : grantResults) {
                if (result != PackageManager.PERMISSION_GRANTED) {
                    allGranted = false;
                    break;
                }
            }
            final boolean granted = allGranted;
            if (getBridge() != null && getBridge().getWebView() != null) {
                getBridge().getWebView().post(() -> {
                    String js = "(function() { " +
                        "  if (window.MV && MV.util && MV.util.toast) { " +
                        "    MV.util.toast('Storage access ' + (" + (granted ? "true" : "false") + " ? 'granted' : 'limited/denied') + '. Use Open vault to pick files.', 'good'); " +
                        "  } " +
                        "})();";
                    getBridge().getWebView().evaluateJavascript(js, null);
                });
            }
        }
    }

    /**
     * Bridge for writing back to a content URI we received when the user opened a .mvault file.
     * This allows "save back to the exact opened file" similar to desktopPath on Electron.
     */
    public static class AndroidBridge {
        private MainActivity activity;

        AndroidBridge(MainActivity act) {
            this.activity = act;
        }

        @JavascriptInterface
        public boolean writeVaultToUri(String uriStr, String content) {
            if (uriStr == null || content == null) return false;
            try {
                Uri uri = Uri.parse(uriStr);
                // Try to persist permission if this is a document tree / SAF uri
                try {
                    int takeFlags = Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
                    activity.getContentResolver().takePersistableUriPermission(uri, takeFlags);
                } catch (Exception ignore) {}

                OutputStream os = activity.getContentResolver().openOutputStream(uri, "w");
                if (os != null) {
                    os.write(content.getBytes("UTF-8"));
                    os.flush();
                    os.close();
                    return true;
                }
            } catch (Exception e) {
                e.printStackTrace();
            }
            return false;
        }

        @JavascriptInterface
        public void requestSafFolder() {
            activity.requestSafFolderPicker();
        }

        @JavascriptInterface
        public String getSafTreeUri() {
            SharedPreferences prefs = activity.getSharedPreferences("mv_prefs", MODE_PRIVATE);
            return prefs.getString("saf_tree_uri", null);
        }

        @JavascriptInterface
        public boolean writeToSafTree(String treeUriStr, String relPath, String content) {
            return activity.writeToSafTree(treeUriStr, relPath, content);
        }

        @JavascriptInterface
        public String takePendingVault() {
            String text = activity.pendingVaultText;
            if (text == null) return null;
            try {
                org.json.JSONObject o = new org.json.JSONObject();
                o.put("text", text);
                if (activity.pendingVaultUri != null) o.put("uri", activity.pendingVaultUri);
                return o.toString();
            } catch (Exception e) {
                return null;
            }
        }

        @JavascriptInterface
        public void clearPendingVault() {
            activity.pendingVaultText = null;
            activity.pendingVaultUri = null;
        }
    }

    public void requestSafFolderPicker() {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(
            Intent.FLAG_GRANT_READ_URI_PERMISSION |
            Intent.FLAG_GRANT_WRITE_URI_PERMISSION |
            Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
        );
        startActivityForResult(intent, SAF_FOLDER_REQUEST);
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == SAF_FOLDER_REQUEST && resultCode == RESULT_OK && data != null) {
            Uri treeUri = data.getData();
            if (treeUri != null) {
                // Persist the permission
                try {
                    int flags = Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
                    getContentResolver().takePersistableUriPermission(treeUri, flags);
                } catch (Exception e) {
                    e.printStackTrace();
                }

                // Save for future use
                SharedPreferences prefs = getSharedPreferences("mv_prefs", MODE_PRIVATE);
                prefs.edit().putString("saf_tree_uri", treeUri.toString()).apply();

                // Notify web layer so it can use the tree for quiet saves
                if (getBridge() != null && getBridge().getWebView() != null) {
                    final String uriStr = treeUri.toString();
                    getBridge().getWebView().post(() -> {
                        String js = "(function() {" +
                            "  if (window.MV && MV.store) {" +
                            "    MV.store.mobileSafUri = " + org.json.JSONObject.quote(uriStr) + ";" +
                            "    if (MV.util && MV.util.toast) MV.util.toast('Folder saved for quiet auto-saves (one-time).', 'good');" +
                            "  }" +
                            "})();";
                        getBridge().getWebView().evaluateJavascript(js, null);
                    });
                }
            }
        }
    }

    private void postSavedSafUriToWeb() {
        SharedPreferences prefs = getSharedPreferences("mv_prefs", MODE_PRIVATE);
        String saved = prefs.getString("saf_tree_uri", null);
        if (saved != null && getBridge() != null && getBridge().getWebView() != null) {
            final String uriStr = saved;
            getBridge().getWebView().post(() -> {
                String js = "if (window.MV && MV.store) MV.store.mobileSafUri = " + org.json.JSONObject.quote(uriStr) + ";";
                getBridge().getWebView().evaluateJavascript(js, null);
            });
        }
    }

    public boolean writeToSafTree(String treeUriStr, String relPath, String content) {
        if (treeUriStr == null || relPath == null || content == null) return false;
        try {
            Uri treeUri = Uri.parse(treeUriStr);
            DocumentFile root = DocumentFile.fromTreeUri(this, treeUri);
            if (root == null || !root.canWrite()) return false;

            String[] segments = relPath.split("/");
            DocumentFile dir = root;
            for (int i = 0; i < segments.length - 1; i++) {
                if (segments[i].isEmpty()) continue;
                DocumentFile sub = dir.findFile(segments[i]);
                if (sub == null) {
                    sub = dir.createDirectory(segments[i]);
                }
                if (sub == null) return false;
                dir = sub;
            }

            String fileName = segments[segments.length - 1];
            DocumentFile file = dir.findFile(fileName);
            if (file == null) {
                file = dir.createFile("application/octet-stream", fileName);
            }
            if (file == null || !file.canWrite()) return false;

            try (OutputStream os = getContentResolver().openOutputStream(file.getUri(), "w")) {
                if (os != null) {
                    os.write(content.getBytes("UTF-8"));
                    os.flush();
                    return true;
                }
            }
        } catch (Exception e) {
            e.printStackTrace();
        }
        return false;
    }
}
