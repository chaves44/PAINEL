package br.com.painel;

import android.app.Activity;
import android.content.Context;
import android.graphics.Color;
import android.net.wifi.WifiManager;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Iterator;
import java.util.List;
import java.util.Map;

/**
 * App PAINEL independente: as telas ficam em assets/index.html e buscam os dados nas
 * fontes de verdade (clima, nuvem do solar, nuvem da Xiaomi e a ponte na Cloudflare).
 * Aqui so fica o que o navegador nao deixa fazer: pedidos HTTP sem bloqueio de origem,
 * contas de hash e achar o painel na rede de casa.
 */
public class MainActivity extends Activity {
    private WebView web;
    private final Handler ui = new Handler(Looper.getMainLooper());

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(10, 13, 16));
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(true);
        web.addJavascriptInterface(new Ponte(), "Android");
        web.setWebViewClient(new WebViewClient());
        setContentView(web);
        web.loadUrl("file:///android_asset/index.html");
    }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript("window.voltar&&window.voltar()", v -> {
            if (!"true".equals(v)) MainActivity.super.onBackPressed();
        });
    }

    private void responder(String id, JSONObject r) {
        final String js = "window.__resp(" + JSONObject.quote(id) + "," + r.toString() + ")";
        ui.post(() -> web.evaluateJavascript(js, null));
    }

    private class Ponte {
        /** pedido HTTP: o JSON traz method, url, headers {}, body (texto) e redirect (true/false) */
        @JavascriptInterface
        public void http(final String id, final String pedido) {
            new Thread(() -> {
                JSONObject r = new JSONObject();
                try {
                    JSONObject p = new JSONObject(pedido);
                    HttpURLConnection c = (HttpURLConnection) new URL(p.getString("url")).openConnection();
                    c.setConnectTimeout(p.optInt("timeout", 15000));
                    c.setReadTimeout(p.optInt("timeout", 15000));
                    c.setInstanceFollowRedirects(p.optBoolean("redirect", true));
                    String metodo = p.optString("method", "GET");
                    c.setRequestMethod(metodo);
                    JSONObject h = p.optJSONObject("headers");
                    if (h != null) for (Iterator<String> it = h.keys(); it.hasNext(); ) { String k = it.next(); c.setRequestProperty(k, h.getString(k)); }
                    String corpo = p.optString("body", null);
                    if (corpo != null && !metodo.equals("GET")) {
                        c.setDoOutput(true);
                        try (OutputStream o = c.getOutputStream()) { o.write(corpo.getBytes(StandardCharsets.UTF_8)); }
                    }
                    int code = c.getResponseCode();
                    r.put("status", code);
                    JSONObject hs = new JSONObject();
                    for (Map.Entry<String, List<String>> e : c.getHeaderFields().entrySet()) {
                        if (e.getKey() == null) continue;
                        hs.put(e.getKey().toLowerCase(), String.join("\n", e.getValue()));
                    }
                    r.put("headers", hs);
                    InputStream in = code >= 400 ? c.getErrorStream() : c.getInputStream();
                    ByteArrayOutputStream out = new ByteArrayOutputStream();
                    if (in != null) { byte[] buf = new byte[8192]; int n; while ((n = in.read(buf)) > 0) out.write(buf, 0, n); in.close(); }
                    r.put("body", new String(out.toByteArray(), StandardCharsets.UTF_8));
                    c.disconnect();
                } catch (Exception e) {
                    try { r.put("status", 0); r.put("erro", String.valueOf(e.getMessage())); } catch (Exception ignored) { }
                }
                responder(id, r);
            }).start();
        }

        /** hash de bytes em base64; alg = MD5, SHA-1 ou SHA-256; devolve base64 */
        @JavascriptInterface
        public String hash(String alg, String b64) {
            try {
                MessageDigest md = MessageDigest.getInstance(alg);
                return Base64.encodeToString(md.digest(Base64.decode(b64, Base64.NO_WRAP)), Base64.NO_WRAP);
            } catch (Exception e) { return ""; }
        }

        /**
         * Login da Xiaomi na tela da propria Xiaomi, dentro do app: a pessoa digita a senha e o codigo
         * de confirmacao la. Quando a Xiaomi manda para o endereco final (sts.api.io.mi.com), a janela
         * fecha e o app recebe so os cookies da conta (o passToken), sem nunca ver a senha.
         */
        @JavascriptInterface
        public void xiaomiLogin(final String id, final String deviceId) {
            ui.post(() -> {
                final android.webkit.CookieManager cm = android.webkit.CookieManager.getInstance();
                cm.setAcceptCookie(true);
                cm.setCookie("https://account.xiaomi.com", "deviceId=" + deviceId + "; domain=.xiaomi.com; path=/");
                cm.setCookie("https://account.xiaomi.com", "sdkVersion=accountsdk-18.8.15; domain=.xiaomi.com; path=/");
                final android.app.Dialog d = new android.app.Dialog(MainActivity.this, android.R.style.Theme_Black_NoTitleBar_Fullscreen);
                android.widget.LinearLayout col = new android.widget.LinearLayout(MainActivity.this);
                col.setOrientation(android.widget.LinearLayout.VERTICAL);
                android.widget.Button fechar = new android.widget.Button(MainActivity.this);
                fechar.setText("Cancelar");
                final WebView w = new WebView(MainActivity.this);
                w.getSettings().setJavaScriptEnabled(true);
                w.getSettings().setDomStorageEnabled(true);
                cm.setAcceptThirdPartyCookies(w, true);
                final boolean[] feito = {false};
                final Runnable terminar = () -> {
                    if (feito[0]) return; feito[0] = true;
                    cm.flush();
                    JSONObject r = new JSONObject();
                    try { r.put("cookies", String.valueOf(cm.getCookie("https://account.xiaomi.com/pass/serviceLogin"))); } catch (Exception ignored) { }
                    d.dismiss(); responder(id, r);
                };
                w.setWebViewClient(new WebViewClient() {
                    @Override public void onPageStarted(WebView v, String url, android.graphics.Bitmap f) {
                        String host = url == null ? "" : String.valueOf(android.net.Uri.parse(url).getHost());
                        if (host.endsWith("api.io.mi.com")) { v.stopLoading(); terminar.run(); }
                    }
                });
                fechar.setOnClickListener(v -> {
                    if (feito[0]) return; feito[0] = true;
                    JSONObject r = new JSONObject();
                    try { r.put("cancelado", true); } catch (Exception ignored) { }
                    d.dismiss(); responder(id, r);
                });
                col.addView(fechar, new android.widget.LinearLayout.LayoutParams(-1, -2));
                col.addView(w, new android.widget.LinearLayout.LayoutParams(-1, 0, 1f));
                d.setContentView(col);
                d.setOnCancelListener(x -> fechar.performClick());
                d.show();
                w.loadUrl("https://account.xiaomi.com/pass/serviceLogin?sid=xiaomiio&_locale=pt_BR&callback=" +
                        android.net.Uri.encode("https://sts.api.io.mi.com/sts"));
            });
        }

        /** abre um link no navegador do celular (verificacao da Xiaomi) */
        @JavascriptInterface
        public void abrir(String url) {
            try { startActivity(new android.content.Intent(android.content.Intent.ACTION_VIEW, android.net.Uri.parse(url))); } catch (Exception ignored) { }
        }

        /** acha o painel no Wi Fi de casa: "PAINEL?" na porta 4210, resposta "PAINEL <ip>" */
        @JavascriptInterface
        public void acharPainel(final String id) {
            new Thread(() -> {
                String achado = "";
                WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
                WifiManager.MulticastLock trava = wm.createMulticastLock("painel");
                trava.acquire();
                try (DatagramSocket sock = new DatagramSocket()) {
                    sock.setBroadcast(true); sock.setSoTimeout(1200);
                    byte[] msg = "PAINEL?".getBytes(StandardCharsets.US_ASCII);
                    for (int t = 0; t < 3 && achado.isEmpty(); t++) {
                        sock.send(new DatagramPacket(msg, msg.length, InetAddress.getByName("255.255.255.255"), 4210));
                        try {
                            byte[] buf = new byte[64]; DatagramPacket p = new DatagramPacket(buf, buf.length);
                            sock.receive(p);
                            String r = new String(p.getData(), 0, p.getLength(), StandardCharsets.US_ASCII).trim();
                            if (r.startsWith("PAINEL ")) achado = r.substring(7).trim();
                        } catch (java.net.SocketTimeoutException ignored) { }
                    }
                } catch (Exception ignored) {
                } finally { trava.release(); }
                JSONObject r = new JSONObject();
                try { r.put("ip", achado); } catch (Exception ignored) { }
                responder(id, r);
            }).start();
        }
    }
}
