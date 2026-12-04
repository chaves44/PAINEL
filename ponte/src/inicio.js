// Tela inicial do PAINEL e do app: clima de Tianguá e Viçosa, curiosidades do dia
// (história, Bíblia e céu) e futebol. Uma resposta pequena, igual para os dois, guardada 20 min.
import { BIBLIA, BIBLIA_DIA, pascoa, BIBLIA_PASCOA } from "./biblia.js";
import CEU from "./ceu.json";

// Ceará: próximos jogos (Cearense 2027, tabela da FCF publicada em 16/10/2026)
const JOGOS = [
  ["2027-01-05", "Horizonte", "Ceará", "Cearense, 1ª rodada", "Domingão"],
  ["2027-01-10", "Ceará", "Maracanã", "Cearense, 2ª rodada", "PV"],
  ["2027-01-13", "Iguatu", "Ceará", "Cearense, 3ª rodada", "Morenão"],
  ["2027-01-16", "Ceará", "Ferroviário", "Cearense, 4ª rodada", "PV"],
  ["2027-01-20", "Ceará", "Maranguape", "Cearense, 5ª rodada", "PV"],
  ["2027-01-23", "Ceará", "Icasa", "Cearense, 6ª rodada", "PV"],
  ["2027-01-31", "Fortaleza", "Ceará", "Cearense, 7ª rodada", "Castelão"],
  ["2027-02-06", "Ceará", "Floresta", "Cearense, 8ª rodada", "PV"],
  ["2027-02-14", "Itapipoca", "Ceará", "Cearense, 9ª rodada", "Perilão"],
];
// Série B 2026, classificação final (38ª rodada)
const SERIEB = { titulo: "Série B 2026 · final", linhas: [
  [1, "Novorizontino", 73, 35, "s"], [2, "Juventude", 71, 25, "s"], [3, "Vila Nova", 66, 14, "p"], [4, "Fortaleza", 65, 12, "p"],
  [5, "Criciúma", 62, 6, "p"], [6, "Atlético GO", 61, 11, "p"], [16, "Ceará", 44, -9, ""], [17, "Avaí", 43, -10, "c"]] };

const hojeLocal = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);

async function clima() {
  const u = "https://api.open-meteo.com/v1/forecast?latitude=-3.73,-3.56&longitude=-40.99,-41.09"
    + "&current=temperature_2m,weather_code,relative_humidity_2m,apparent_temperature,wind_speed_10m"
    + "&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code,uv_index_max,sunrise,sunset,daylight_duration"
    + "&timezone=America%2FFortaleza&forecast_days=1&past_days=1";
  const r = await fetch(u); if (!r.ok) return null;
  const [t, v] = await r.json();
  const um = (x) => ({ t: x.current.temperature_2m, cod: x.current.weather_code, max: x.daily.temperature_2m_max[1], min: x.daily.temperature_2m_min[1],
    chuva: x.daily.precipitation_probability_max[1], codDia: x.daily.weather_code[1] });
  return { tiangua: um(t), vicosa: um(v), umid: t.current.relative_humidity_2m, sens: t.current.apparent_temperature, vento: t.current.wind_speed_10m,
    uv: t.daily.uv_index_max[1], nasce: t.daily.sunrise[1].slice(11), poe: t.daily.sunset[1].slice(11),
    luzSeg: Math.round(t.daily.daylight_duration[1]), luzDif: Math.round(t.daily.daylight_duration[1] - t.daily.daylight_duration[0]) };
}

async function historia(hoje) {
  const [, m, d] = hoje.split("-");
  try {
    const r = await fetch(`https://api.wikimedia.org/feed/v1/wikipedia/pt/onthisday/selected/${m}/${d}`, { headers: { "User-Agent": "painel-casa/1.0" } });
    if (!r.ok) throw 0;
    const j = await r.json();
    const ev = (j.selected || []).filter(e => e.text && e.text.length >= 30 && e.text.length <= 160);
    if (!ev.length) throw 0;
    const e = ev[(+d) % ev.length];
    return { ano: e.year, texto: e.text.replace(/\s+/g, " ").trim() };
  } catch { return null; }
}

function biblia(hoje) {
  const [a, m, d] = hoje.split("-").map(Number);
  const dt = Date.UTC(a, m - 1, d), dif = Math.round((dt - pascoa(a).getTime()) / 86400e3);
  if (BIBLIA_PASCOA[String(dif)]) return BIBLIA_PASCOA[String(dif)];
  if (BIBLIA_DIA[hoje.slice(5)]) return BIBLIA_DIA[hoje.slice(5)];
  const doAno = Math.floor((dt - Date.UTC(a, 0, 1)) / 86400e3);
  return BIBLIA[(doAno + a * 7) % BIBLIA.length];
}

function ceu(hoje) {
  const prox = CEU.filter(e => e[0].slice(0, 10) >= hoje);
  const lista = prox.filter(e => e[2] > 0).slice(0, 6).map(e => ({ q: e[0], txt: e[1], hoje: e[0].slice(0, 10) === hoje }));
  const destaque = prox.find(e => e[0].slice(0, 10) === hoje && e[2] > 0) || prox.find(e => e[2] >= 2) || prox[0];
  return { proximo: destaque ? { q: destaque[0], txt: destaque[1], hoje: destaque[0].slice(0, 10) === hoje } : null, lista };
}

function lua(ms) {   // fase e iluminacao (ciclo sinodico a partir de uma lua nova conhecida)
  const idade = ((ms - Date.UTC(2000, 0, 6, 18, 14)) / 86400e3) % 29.530588853;
  const ilum = Math.round((1 - Math.cos(2 * Math.PI * idade / 29.530588853)) / 2 * 100);
  const nome = idade < 1.85 ? "Nova" : idade < 5.54 ? "Crescente" : idade < 9.23 ? "Quarto crescente" : idade < 12.92 ? "Crescente gibosa" : idade < 16.61 ? "Cheia"
    : idade < 20.3 ? "Minguante gibosa" : idade < 23.99 ? "Quarto minguante" : idade < 27.68 ? "Minguante" : "Nova";
  // proximas lua nova e cheia
  const falta = (alvo) => { let f = alvo - idade; if (f <= 0.3) f += 29.530588853; return f; };
  const data = (f) => new Date(ms - 3 * 3600e3 + f * 86400e3).toISOString().slice(0, 10);
  const hoje = data(0), ch = CEU.find(e => e[0].slice(0, 10) >= hoje && /Lua cheia|Superlua|Maior Lua/.test(e[1]));
  return { nome, ilum, crescendo: idade < 14.77, nova: data(falta(29.530588853)), cheia: ch ? ch[0].slice(0, 10) : data(falta(14.765)) };
}

function futebol(hoje) {
  const j = JOGOS.find(x => x[0] >= hoje);
  const prox = j ? { data: j[0], casa: j[1], fora: j[2], comp: j[3], local: j[4], dias: Math.round((Date.parse(j[0]) - Date.parse(hoje)) / 86400e3) } : null;
  return { proximo: prox, tabela: SERIEB };
}

export async function inicio(ctx) {
  const hoje = hojeLocal(), agora = new Date();
  const chave = "https://inicio.painel/v3/" + hoje + "/" + agora.getUTCHours() + "-" + Math.floor(agora.getUTCMinutes() / 20);
  const cache = caches.default;
  const guardado = await cache.match(chave);
  if (guardado) return guardado;
  const [cl, hi] = await Promise.all([clima().catch(() => null), historia(hoje)]);
  const o = { hoje, clima: cl, historia: hi, biblia: biblia(hoje), ceu: ceu(hoje), lua: lua(Date.now()), futebol: futebol(hoje), em: Date.now() };
  const resp = new Response(JSON.stringify(o), { headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "max-age=600", "Access-Control-Allow-Origin": "*" } });
  ctx.waitUntil(cache.put(chave, resp.clone()));
  return resp;
}
