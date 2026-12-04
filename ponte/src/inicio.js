// Tela inicial do PAINEL e do app: clima de Tianguá e Viçosa, curiosidades do dia
// (história, Bíblia e céu) e futebol. Uma resposta pequena, igual para os dois, guardada 20 min.
import { BIBLIA, BIBLIA_DIA, pascoa, BIBLIA_PASCOA } from "./biblia.js";
import { BIBLIA_MAIS, BIBLIA_DIA_MAIS, BIBLIA_PASCOA_MAIS } from "./biblia_mais.js";
import { BIBLIA_WIKI, BIBLIA_DIA_WIKI, BIBLIA_PASCOA_WIKI } from "./biblia_wiki.js";

// texto de um artigo da Wikipédia em português (procura pelo termo), cortado no fim de uma frase
async function wiki(termo, max = 1500) {
  if (!termo) return null;
  try {
    const u = "https://pt.wikipedia.org/w/api.php?action=query&format=json&prop=extracts&explaintext=1&exsectionformat=plain&redirects=1"
      + "&generator=search&gsrlimit=1&gsrsearch=" + encodeURIComponent(termo) + "&exchars=" + (max + 400);
    const r = await fetch(u, { headers: { "User-Agent": "painel-casa/1.0" } }); if (!r.ok) return null;
    const j = await r.json(); const pg = Object.values((j.query || {}).pages || {})[0]; if (!pg || !pg.extract) return null;
    let t = pg.extract.split("\n").map(l => l.trim()).filter(l => l.length > 60).join(" ");   // tira titulos de secao e linhas soltas
    t = t.replace(/\s*\([^)]*(pronúncia|AFI|grego|hebraico|latim|em inglês)[^)]*\)/gi, "").replace(/\s+/g, " ").trim();
    if (t.length > max) { const corte = t.lastIndexOf(". ", max); t = t.slice(0, corte > max * 0.5 ? corte + 1 : max).trim(); }
    return { titulo: pg.title, texto: t };
  } catch { return null; }
}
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
// Serie B 2027 (CBF: de 20/3 a 27/11/2027). Antes de comecar, so a lista dos 20 clubes; com a bola rolando, linhas [pos, nome, pts, sg, zona].
const SERIEB = { titulo: "Série B 2027 · de 20/3", pre: true,
  texto: "Ceará, Sport, Náutico, CRB, Santa Cruz, Inter e mais 14",
  grupos: [
    ["caíram da Série A", ["Botafogo", "Internacional", "Remo", "Chapecoense"]],
    ["ficaram na Série B", ["Ceará", "Sport", "Náutico", "CRB", "Goiás", "Atlético GO", "Criciúma", "Cuiabá", "Operário PR", "Athletic", "Botafogo SP", "São Bernardo"]],
    ["subiram da Série C", ["Maringá", "Ferroviária", "Santa Cruz", "Inter de Limeira"]]],
  linhas: [] };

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
    // escolhe a pagina que mais fala do proprio acontecimento (nao do pais, cargo ou cidade citados)
    const txt = e.text.toLowerCase();
    const GENERICO = /\b(país|países|estado soberano|capital|cidade|município|freguesia|continente|cargo|título|oceano|região|língua|idioma|religião)\b/i;
    const EVENTO = /\b(acidente|desastre|batalha|guerra|tratado|revolução|eleição|ataque|atentado|naufrágio|incêndio|terremoto|sismo|lançamento|missão|fundação|independência|morte|assassinato|golpe)\b/i;
    const nota = x => { const t = (x.normalizedtitle || x.titles?.normalized || x.title || "").replace(/_/g, " "), d = x.description || "", ex = x.extract || "";
      let n = 0; if (txt.includes(t.toLowerCase())) n += 2; if (t.split(" ").length >= 2) n += 1; if (EVENTO.test(t) || EVENTO.test(d)) n += 3;
      if (GENERICO.test(d) || GENERICO.test(ex.slice(0, 160))) n -= 4; if (/^\d{4}$/.test(t)) n -= 5; return n; };
    const pg = (e.pages || []).filter(x => x.extract && x.extract.length > 80).sort((x, y) => nota(y) - nota(x));
    const titulo = pg[0] ? (pg[0].normalizedtitle || pg[0].title || "").replace(/_/g, " ") : "";
    const w = titulo ? await wiki(titulo, 1600) : null;
    const mais = w ? w.texto : pg[0] ? pg[0].extract.replace(/\s+/g, " ").trim() : "";
    return { ano: e.year, texto: e.text.replace(/\s+/g, " ").trim(), mais, titulo: w ? w.titulo : titulo };
  } catch { return null; }
}

function biblia(hoje) {
  const [a, m, d] = hoje.split("-").map(Number);
  const dt = Date.UTC(a, m - 1, d), dif = String(Math.round((dt - pascoa(a).getTime()) / 86400e3));
  if (BIBLIA_PASCOA[dif]) return { txt: BIBLIA_PASCOA[dif], mais: BIBLIA_PASCOA_MAIS[dif] || "", wiki: BIBLIA_PASCOA_WIKI[dif] };
  const k = hoje.slice(5); if (BIBLIA_DIA[k]) return { txt: BIBLIA_DIA[k], mais: BIBLIA_DIA_MAIS[k] || "", wiki: BIBLIA_DIA_WIKI[k] };
  const doAno = Math.floor((dt - Date.UTC(a, 0, 1)) / 86400e3), i = (doAno + a * 7) % BIBLIA.length;
  return { txt: BIBLIA[i], mais: BIBLIA_MAIS[i] || "", wiki: BIBLIA_WIKI[i] };
}
// explicacao de cada tipo de evento do ceu
const CEU_MAIS = [
  [/Geminídeas/, "Os meteoros são grãos de poeira deixados pelo asteroide 3200 Faetonte. Quando a Terra passa por essa trilha, eles entram na atmosfera a cerca de 35 km/s e queimam, riscando o céu. Parecem sair da constelação de Gêmeos, que nasce a nordeste no começo da noite. Para ver: depois das 22 h, longe das luzes da cidade, deitado e olhando para o céu todo, sem binóculo. Os olhos levam uns 20 min para se acostumar ao escuro."],
  [/Quadrântidas/, "Vêm dos restos do asteroide 2003 EH1. Podem passar de 100 meteoros por hora no hemisfério norte, mas o ponto de onde saem fica muito ao norte e baixo para quem está em Tianguá, então daqui se veem poucos."],
  [/Líridas/, "São restos do cometa Thatcher, que só passa perto do Sol a cada 415 anos. É uma das chuvas mais antigas registradas: os chineses já a anotaram há mais de 2.600 anos. Os meteoros parecem sair da constelação da Lira e são mais numerosos de madrugada."],
  [/Eta Aquarídeas/, "São grãos deixados pelo cometa Halley. Parecem sair da constelação de Aquário, que nasce de madrugada a leste. Quem está perto do Equador ou no hemisfério sul vê muito mais do que quem está no norte, então Tianguá é um bom lugar. Os meteoros são rápidos e às vezes deixam rastros."],
  [/Delta Aquarídeas/, "Os meteoros parecem vir de Aquário e são mais fracos, mas constantes, com uns 20 por hora em céu escuro. A origem mais provável é o cometa 96P Machholz. Coincidem com o começo das Perseidas, então alguns meteoros de uma se misturam com os da outra."],
  [/Perseidas/, "Vêm do cometa Swift Tuttle e são famosas no hemisfério norte, com até 100 por hora. De Tianguá, a constelação de Perseu fica baixa ao norte, então se veem bem menos, só antes do amanhecer."],
  [/Oriônidas/, "Também são restos do cometa Halley, que deixa duas chuvas por ano: as Eta Aquarídeas em maio e as Oriônidas em outubro. Os meteoros parecem sair de Órion, a constelação das Três Marias, que fica bem visível de Tianguá depois da meia noite."],
  [/Leônidas/, "Vêm do cometa Tempel Tuttle. Em alguns anos, como 1833, 1966 e 2001, viraram verdadeiras tempestades, com milhares de meteoros por hora. Nos anos comuns são umas 15 por hora. Parecem sair da constelação de Leão, que nasce de madrugada."],
  [/Solstício de dezembro/, "No solstício, o Sol chega ao ponto mais ao sul do céu e para de avançar antes de voltar para o norte; solstício quer dizer Sol parado. A partir desse dia, as noites voltam a crescer no hemisfério sul. Em Tianguá, perto do Equador, a diferença entre o dia mais longo e o mais curto é de só uns 26 min, por isso quase não se nota."],
  [/Solstício de junho/, "É o dia em que o Sol chega ao ponto mais ao norte do céu. No hemisfério sul é o dia mais curto do ano e começa o inverno. Em Tianguá, o dia tem pouco menos de 12 h de sol, só uns 26 min a menos que em dezembro."],
  [/Equinócio/, "Nos equinócios, o Sol passa exatamente sobre o Equador, nasce bem a leste e se põe bem a oeste. O dia e a noite têm quase a mesma duração no planeta todo; equinócio quer dizer noite igual. Na prática o dia fica alguns minutos mais longo, porque a atmosfera desvia a luz do Sol e ele aparece antes de nascer de verdade."],
  [/Maior Lua do ano|Superlua/, "A órbita da Lua não é um círculo: a distância até a Terra varia entre uns 356 mil e 406 mil km. Quando a lua cheia acontece perto do ponto mais próximo, o perigeu, ela fica cerca de 14 % maior e 30 % mais brilhante do que a lua cheia mais distante do ano. A diferença é mais fácil de notar quando ela nasce, perto do horizonte, a leste, logo depois do pôr do sol. As marés também ficam um pouco maiores."],
  [/Lua cheia/, "Na lua cheia, a Lua fica do lado oposto ao Sol e aparece toda iluminada. Ela nasce a leste quando o Sol se põe e se põe a oeste quando o Sol nasce, ficando no céu a noite toda."],
  [/Sol a pino/, "Tianguá fica a 3,7° ao sul do Equador. Duas vezes por ano o Sol passa exatamente por cima da cidade ao meio dia, quando a sua altura no céu chega a 90°. Nesse momento, uma vara ou um poste em pé não fazem sombra nenhuma: ela fica toda debaixo do objeto. Fora dos trópicos isso nunca acontece. Vale tirar uma foto de um objeto em pé ao meio dia para ver a sombra sumir."],
  [/em oposição/, "Oposição é quando a Terra passa exatamente entre o Sol e o planeta. Nesse dia ele está mais perto de nós, mais brilhante, nasce a leste quando o Sol se põe e fica no céu a noite toda. É a melhor época do ano para ver o planeta, inclusive com binóculo ou luneta."],
  [/no ponto mais alto/, "Vênus gira mais perto do Sol do que a Terra, por isso nunca se afasta muito dele no céu. No maior afastamento, que chega a uns 47°, ela fica mais alta e visível por mais tempo: de manhã, antes do Sol nascer, é a estrela d'alva; à tarde, depois do pôr do sol, é a estrela vésper. É o astro mais brilhante do céu depois do Sol e da Lua."],
  [/quase encostados/, "É só efeito de perspectiva: os dois ficam na mesma direção vistos da Terra, mas na verdade estão a milhões de quilômetros um do outro. A olho nu, aparecem como dois pontos brilhantes bem próximos, e com binóculo cabem no mesmo campo de visão. É uma boa hora para fotos com o celular."],
  [/Eclipse do Sol/, "A Lua passa na frente do Sol e cobre parte dele. Em Tianguá o eclipse é parcial: o Sol fica com uma mordida e a luz do dia muda um pouco. NUNCA olhe para o Sol sem proteção, nem com óculos escuros, binóculo ou câmera: queima a retina sem doer. Use óculos próprios para eclipse ou um vidro de máscara de solda número 14. Um jeito seguro é fazer um furinho num papelão e projetar a imagem do Sol no chão."],
  [/Eclipse total da Lua/, "A Lua entra inteira na sombra da Terra. Ela não some: fica vermelha ou cor de cobre, porque a luz do Sol atravessa a atmosfera da Terra, se avermelha como num pôr do sol e chega até ela. Por isso o nome popular de Lua de sangue. Pode olhar à vontade, sem proteção, a olho nu ou com binóculo."],
  [/Eclipse penumbral/, "A Lua passa só pela parte mais clara da sombra da Terra, a penumbra. Ela escurece um pouco, de forma tão leve que a maioria das pessoas nem percebe. Uma foto antes e outra no meio do eclipse mostra a diferença."],
];
const maisCeu = (txt) => (CEU_MAIS.find(([r]) => r.test(txt)) || [0, ""])[1];
const CEU_WIKI = [[/Geminídeas/, "Geminídeas"], [/Quadrântidas/, "Quadrântidas"], [/Líridas/, "Líridas chuva de meteoros"], [/Eta Aquarídeas/, "Eta Aquáridas"],
  [/Delta Aquarídeas/, "Delta Aquáridas"], [/Perseidas/, "Perseidas"], [/Oriônidas/, "Oriónidas"], [/Leônidas/, "Leónidas chuva de meteoros"],
  [/Solstício/, "Solstício"], [/Equinócio/, "Equinócio"], [/Maior Lua do ano|Superlua/, "Superlua"], [/Lua cheia/, "Lua cheia"], [/Sol a pino/, "Ponto subsolar"],
  [/Marte em oposição/, "Marte (planeta)"], [/Júpiter em oposição/, "Júpiter (planeta)"], [/Saturno em oposição/, "Saturno (planeta)"],
  [/no ponto mais alto/, "Vênus (planeta)"], [/quase encostados/, "Conjunção (astronomia)"], [/Eclipse do Sol/, "Eclipse solar"],
  [/Eclipse total da Lua/, "Eclipse lunar"], [/Eclipse penumbral/, "Eclipse lunar penumbral"]];
const wikiCeu = (txt) => (CEU_WIKI.find(([r]) => r.test(txt)) || [0, null])[1];

function ceu(hoje) {
  const prox = CEU.filter(e => e[0].slice(0, 10) >= hoje);
  const lista = prox.filter(e => e[2] > 0).slice(0, 6).map(e => ({ q: e[0], txt: e[1], hoje: e[0].slice(0, 10) === hoje, mais: maisCeu(e[1]) }));
  const destaque = prox.find(e => e[0].slice(0, 10) === hoje && e[2] > 0) || prox.find(e => e[2] >= 2) || prox[0];
  return { proximo: destaque ? { q: destaque[0], txt: destaque[1], hoje: destaque[0].slice(0, 10) === hoje, mais: maisCeu(destaque[1]) } : null, lista };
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
  const chave = "https://inicio.painel/v7/" + hoje + "/" + agora.getUTCHours() + "-" + Math.floor(agora.getUTCMinutes() / 20);
  const cache = caches.default;
  const guardado = await cache.match(chave);
  if (guardado) return guardado;
  const bi = biblia(hoje), ce = ceu(hoje);
  const [cl, hi, wb, wc] = await Promise.all([clima().catch(() => null), historia(hoje), wiki(bi.wiki, 1100), ce.proximo ? wiki(wikiCeu(ce.proximo.txt), 1100) : null]);
  if (wb) { bi.mais = bi.mais + "\n\n" + wb.texto; bi.fonte = wb.titulo; } delete bi.wiki;
  if (ce.proximo && wc) { ce.proximo.mais = ce.proximo.mais + "\n\n" + wc.texto; ce.proximo.fonte = wc.titulo; }
  const o = { hoje, clima: cl, historia: hi, biblia: bi, ceu: ce, lua: lua(Date.now()), futebol: futebol(hoje), em: Date.now() };
  const resp = new Response(JSON.stringify(o), { headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "max-age=600", "Access-Control-Allow-Origin": "*" } });
  ctx.waitUntil(cache.put(chave, resp.clone()));
  return resp;
}
