// Ponte do PAINEL: deixa o celular ver e tocar a tela do painel fora do Wi Fi de casa.
// O painel manda a imagem da tela (mesmo formato do /tela local: [quantidade, lo, hi] ...)
// e busca os toques; o celular puxa a imagem e manda os toques. Cada chave (k) e uma
// "sala" separada; so quem tem a chave do painel (pega no Wi Fi de casa) entra.
import { DurableObject } from "cloudflare:workers";
import { inicio } from "./inicio.js";

const VISTO_MS = 20000;   // celular olhando nos ultimos 20 s: painel manda a tela com frequencia

export class Ponte extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.quadro = null; this.q = ""; this.toques = [];
    this.vistoEm = 0; this.painelEm = 0;
  }
  async fetch(req) {
    const u = new URL(req.url), agora = Date.now();
    if (u.pathname === "/p") {                       // painel
      this.painelEm = agora;
      if (req.method === "POST") {
        const corpo = new Uint8Array(await req.arrayBuffer());
        if (corpo.length > 0) { this.quadro = corpo; this.q = req.headers.get("X-Q") || String(agora); }
      }
      const ativo = agora - this.vistoEm < VISTO_MS;
      const linhas = [ativo ? "v1" : "v0", ...this.toques.map(t => t.x + "," + t.y)];
      this.toques = [];
      return new Response(linhas.join("\n"), { headers: { "Cache-Control": "no-store" } });
    }
    if (u.pathname === "/v/tela") {                  // celular puxando a tela
      this.vistoEm = agora;
      const h = { "Cache-Control": "no-store", "X-Painel": String(agora - this.painelEm) };
      if (!this.quadro) return new Response(null, { status: 204, headers: h });
      h["X-Q"] = this.q;
      if (u.searchParams.get("q") === this.q) return new Response(null, { status: 204, headers: h });
      return new Response(this.quadro, { headers: { ...h, "Content-Type": "application/octet-stream" } });
    }
    if (u.pathname === "/v/toque") {                 // celular tocando
      this.vistoEm = agora;
      const x = parseInt(u.searchParams.get("x")), y = parseInt(u.searchParams.get("y"));
      if (x >= 0 && x < 480 && y >= 0 && y < 480 && this.toques.length < 20) this.toques.push({ x, y });
      return new Response("ok", { headers: { "Cache-Control": "no-store" } });
    }
    // ---- dados guardados: o app le daqui mesmo com o painel desligado ----
    // caixa1/caixa2: leitura dos sensores; calib1/calib2: CHEIA e VAZIA; contas: Enel das 3 casas
    if (u.pathname === "/d/tudo") {
      const m = await this.ctx.storage.get(CHAVES_DADOS);
      const o = {}; for (const [k, v] of m) o[k] = v;
      o.agora = agora;
      return Response.json(o, { headers: { "Cache-Control": "no-store" } });
    }
    if (u.pathname === "/d/set" && req.method === "POST") {
      const ch = u.searchParams.get("chave") || "";
      if (!CHAVES_DADOS.includes(ch)) return new Response("chave?", { status: 400 });
      const txt = await req.text();
      if (txt.length > 20000) return new Response("grande", { status: 413 });
      let v; try { v = JSON.parse(txt); } catch { return new Response("json?", { status: 400 }); }
      if (ch.startsWith("caixa")) v.em = agora;   // hora de chegada pelo relogio da ponte
      await this.ctx.storage.put(ch, v);
      return new Response("ok", { headers: { "Cache-Control": "no-store" } });
    }
    return new Response("?", { status: 404 });
  }
}
const CHAVES_DADOS = ["caixa1", "caixa2", "calib1", "calib2", "contas", "robo", "roboRede"];   // roboRede: IP do robo na rede de casa (o app pega na nuvem Xiaomi)   // robo: agenda, tempos aprendidos e comodo ativo

const PAGINA = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<meta name="theme-color" content="#0a0d10"><title>Painel</title>
<style>html,body{margin:0;background:#0a0d10;height:100%;overflow:hidden}
canvas{display:block;margin:0 auto;width:min(100vw,100vh);height:min(100vw,100vh);touch-action:none}
#s{position:fixed;left:0;right:0;bottom:12px;text-align:center;color:#7d8894;font:15px sans-serif}</style></head>
<body><canvas id="c" width="480" height="480"></canvas><div id="s">Conectando ao painel pela internet…</div><script>
const K=new URLSearchParams(location.search).get("k")||"";
const c=document.getElementById("c"),g=c.getContext("2d"),im=g.createImageData(480,480),d=im.data,st=document.getElementById("s");
let q="",ocup=false;
async function puxa(){if(ocup)return;ocup=true;
 try{const r=await fetch("/v/tela?k="+K+"&q="+q,{cache:"no-store"});
  const atras=+(r.headers.get("X-Painel")||0);
  if(r.status==200){q=r.headers.get("X-Q")||"";const b=new Uint8Array(await r.arrayBuffer());let p=0;
   for(let i=0;i+2<b.length;i+=3){const n=b[i],v=b[i+1]|(b[i+2]<<8),R=(v>>11&31)*255/31|0,G=(v>>5&63)*255/63|0,B=(v&31)*255/31|0;
    for(let k=0;k<n&&p<d.length;k++){d[p]=R;d[p+1]=G;d[p+2]=B;d[p+3]=255;p+=4}}
   g.putImageData(im,0,0)}
  st.textContent=atras>60000?"painel sem internet há "+Math.round(atras/60000)+" min":(q?"":"Conectando ao painel pela internet…")}
 catch(e){st.textContent="sem internet"}
 ocup=false}
c.addEventListener("pointerdown",async e=>{const r=c.getBoundingClientRect();
 const X=Math.round((e.clientX-r.left)*480/r.width),Y=Math.round((e.clientY-r.top)*480/r.height);
 try{await fetch("/v/toque?k="+K+"&x="+X+"&y="+Y,{cache:"no-store"})}catch(_){}
 setTimeout(puxa,600);setTimeout(puxa,1400)});
setInterval(puxa,900);puxa();
</script></body></html>`;

export default {
  async fetch(req, env, ctx) {
    const u = new URL(req.url), k = u.searchParams.get("k") || "";
    if (!/^[A-Za-z0-9]{24,64}$/.test(k)) return new Response("Painel", { status: 403 });
    if (u.pathname === "/inicio") return inicio(ctx);   // tela inicial: igual para todos, sem dado da casa
    if (u.pathname === "/") return new Response(PAGINA, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
    const sala = env.PONTE.get(env.PONTE.idFromName(k));
    return sala.fetch(req);
  },
};
