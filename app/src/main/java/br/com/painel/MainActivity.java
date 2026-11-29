package br.com.painel;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.net.wifi.WifiManager;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * App do PAINEL: mostra exatamente a tela do painel da casa (o espelho que o proprio
 * painel serve em http://IP/). Acha o painel sozinho na rede Wi Fi de casa: manda
 * "PAINEL?" na porta 4210 e o painel responde "PAINEL <ip>". Guarda o ultimo IP.
 */
public class MainActivity extends Activity {
    private WebView web;
    private SharedPreferences prefs;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private volatile boolean procurando = false;
    private String ipAtual = null;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        prefs = getSharedPreferences("painel", MODE_PRIVATE);
        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(11, 15, 20));
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setCacheMode(WebSettings.LOAD_NO_CACHE);
        web.addJavascriptInterface(new Ponte(), "Android");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public void onReceivedError(WebView v, WebResourceRequest req, WebResourceError err) {
                if (!req.isForMainFrame()) return;
                if ("fora".equals(ipAtual)) mensagem("Sem internet", "Não deu para falar com o painel pela internet.", true);
                else procurar();   // o painel mudou de IP ou esta desligado
            }
        });
        setContentView(web);
        String ip = prefs.getString("ip", null);
        if (ip != null) testarEAbrir(ip); else procurar();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
    }

    @Override
    protected void onPause() { super.onPause(); web.onPause(); }

    private void abrir(String ip) {
        ipAtual = ip;
        prefs.edit().putString("ip", ip).apply();
        web.loadUrl("http://" + ip + "/");
    }

    /** confere se o IP guardado ainda e o painel; se nao, procura de novo */
    private void testarEAbrir(final String ip) {
        mensagem("Conectando ao painel…", "", false);
        new Thread(() -> {
            boolean ok = false;
            try {
                HttpURLConnection c = (HttpURLConnection) new URL("http://" + ip + "/info").openConnection();
                c.setConnectTimeout(2500); c.setReadTimeout(2500);
                ok = c.getResponseCode() == 200;
                if (ok) guardarPonte(ler(c));
                c.disconnect();
            } catch (Exception ignored) { }
            final boolean achou = ok;
            ui.post(() -> { if (achou) abrir(ip); else procurar(); });
        }).start();
    }

    private void procurar() {
        if (procurando) return;
        procurando = true;
        ipAtual = null;
        mensagem("Procurando o painel na rede…", "O celular precisa estar no Wi Fi de casa.", false);
        new Thread(() -> {
            String achado = null;
            WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            WifiManager.MulticastLock trava = wm.createMulticastLock("painel");
            trava.acquire();
            try (DatagramSocket sock = new DatagramSocket()) {
                sock.setBroadcast(true);
                sock.setSoTimeout(1500);
                byte[] msg = "PAINEL?".getBytes(StandardCharsets.US_ASCII);
                for (int tentativa = 0; tentativa < (temPonte() ? 3 : 6) && achado == null; tentativa++) {
                    sock.send(new DatagramPacket(msg, msg.length, InetAddress.getByName("255.255.255.255"), 4210));
                    try {
                        byte[] buf = new byte[64];
                        DatagramPacket p = new DatagramPacket(buf, buf.length);
                        sock.receive(p);
                        String r = new String(p.getData(), 0, p.getLength(), StandardCharsets.US_ASCII).trim();
                        if (r.startsWith("PAINEL ")) achado = r.substring(7).trim();
                    } catch (java.net.SocketTimeoutException ignored) { }
                }
            } catch (Exception ignored) {
            } finally {
                trava.release();
            }
            final String ip = achado;
            ui.post(() -> {
                procurando = false;
                if (ip != null) { abrir(ip); pegarInfo(ip); }
                else if (temPonte()) abrirDeFora();
                else mensagem("Painel não encontrado", "Na primeira vez, abra o app no Wi Fi de casa: ele aprende a chave do painel e depois funciona de qualquer lugar.", true);
            });
        }).start();
    }

    /** /info do painel traz o endereco da ponte e a chave; so da para pegar no Wi Fi de casa */
    private void guardarPonte(String json) {
        try {
            org.json.JSONObject o = new org.json.JSONObject(json);
            String p = o.optString("ponte", ""), k = o.optString("chave", "");
            if (p.startsWith("https://") && !p.contains("SUBDOMINIO") && k.length() >= 24)
                prefs.edit().putString("ponte", p).putString("chave", k).apply();
        } catch (Exception ignored) { }
    }

    private static String ler(HttpURLConnection c) throws java.io.IOException {
        java.io.InputStream in = c.getInputStream(); java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
        byte[] b = new byte[512]; int n; while ((n = in.read(b)) > 0) out.write(b, 0, n);
        return new String(out.toByteArray(), StandardCharsets.UTF_8);
    }

    private void pegarInfo(final String ip) {
        new Thread(() -> {
            try {
                HttpURLConnection c = (HttpURLConnection) new URL("http://" + ip + "/info").openConnection();
                c.setConnectTimeout(3000); c.setReadTimeout(3000);
                if (c.getResponseCode() == 200) guardarPonte(ler(c));
                c.disconnect();
            } catch (Exception ignored) { }
        }).start();
    }

    private boolean temPonte() { return prefs.getString("ponte", null) != null && prefs.getString("chave", null) != null; }

    private void abrirDeFora() {
        ipAtual = "fora";
        web.loadUrl(prefs.getString("ponte", "") + "/?k=" + prefs.getString("chave", ""));
    }

    private void mensagem(String titulo, String detalhe, boolean botoes) {
        String ultimo = prefs.getString("ip", "192.168.0.3");
        String html = "<!doctype html><html><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'>"
                + "<style>body{margin:0;background:#0B0F14;color:#F2F4F6;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;text-align:center}"
                + "div{padding:24px;max-width:360px}h2{font-weight:600}p{color:#AAB4BF}"
                + "button{background:#3DA9FC;color:#fff;border:0;border-radius:12px;padding:14px 22px;font-size:17px;margin:8px}"
                + "input{background:#171C22;color:#F2F4F6;border:1px solid #2C3540;border-radius:10px;padding:12px;font-size:17px;width:180px;text-align:center}"
                + ".g{width:42px;height:42px;border:4px solid #2C3540;border-top-color:#3DA9FC;border-radius:50%;margin:0 auto 18px;animation:r 1s linear infinite}"
                + "@keyframes r{to{transform:rotate(360deg)}}</style></head><body><div>"
                + (botoes ? "" : "<div class='g'></div>")
                + "<h2>" + titulo + "</h2><p>" + detalhe + "</p>"
                + (botoes ? "<button onclick='Android.procurar()'>Procurar de novo</button>"
                + "<p style='margin-top:28px'>ou digite o IP do painel</p><input id='ip' value='" + ultimo + "' inputmode='decimal'>"
                + "<br><button onclick='Android.usar(document.getElementById(\"ip\").value)'>Abrir</button>" : "")
                + "</div></body></html>";
        web.loadDataWithBaseURL(null, html, "text/html", "utf-8", null);
    }

    private class Ponte {
        @JavascriptInterface public void procurar() { ui.post(MainActivity.this::procurar); }
        @JavascriptInterface public void usar(String ip) { ui.post(() -> testarEAbrir(ip.trim())); }
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack(); else super.onBackPressed();
    }
}
