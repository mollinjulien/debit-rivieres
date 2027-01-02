"use strict";
const $ = (id) => document.getElementById(id);
const LOCAL = ["localhost", "127.0.0.1"].includes(location.hostname), EXEMPLE = LOCAL && new URLSearchParams(location.search).has("exemple");
const CLASSES = ["très bas", "bas", "normal", "haut", "très haut"], COULEUR = (c) => (c < 0 ? "var(--muted)" : `var(--c${c})`), ROND = (c) => "rond" + (c < 0 ? " vide" : "") + (c === -1 ? " vieux" : "");      // classe -1 : pas de relevé récent ; -2 : pas assez d'années de mesures pour comparer ; -3 : pas de prévision
const COURRIEL = "74.76.73.73.70.75.71.7c.73.70.6c.75.47.6e.74.68.70.73.35.6a.76.74";
/* prévisions, de demain (1) à J+7 : s.prev = [débit moyen de chaque jour, sa couleur], seulement si le fichier du matin existe ; sinon, un tiret partout. La carte montre toujours l'état actuel (choix de Julien) */
const jours = () => (D.prevision ? D.prevision.jours : [1, 2, 3, 4, 5, 6, 7].map((n) => new Date(Date.parse(D.jour + "T12:00Z") + n * JOUR).toISOString().slice(0, 10))), midi = (n) => Date.parse(jours()[n - 1] + "T12:00Z"), classeDe = (s, n) => (s.prev ? s.prev[1][n - 1] : -3), debitDe = (s, n) => (s.prev ? s.prev[0][n - 1] : null);
const JOUR = 864e5, HEURE = 36e5, TZ = "Europe/Paris";
let D, S, R, carte, couche = {}, traces = {}, filtre = null, choix = { r: null, s: null }, graph = null, periode = 30, retour = null, etiquette = null;
const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const lire = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } }, garder = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* sans effet */ } };
const html = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const simple = (s) => s.toLowerCase().replace(/œ/g, "oe").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

/* ------------------------------------------------------------ nombres et dates (toujours en heure de Paris) */
const nf = {}, nb = (x, d) => (nf[d] = nf[d] || new Intl.NumberFormat("fr-FR", { maximumFractionDigits: d })).format(x).replace(/\u202f/g, "\u00a0");
const debit = (q) => (q == null ? "–" : nb(q, q >= 100 ? 0 : q >= 10 ? 1 : q >= 1 ? 2 : 3));
const litres = (q) => `${nb(q * 1000, 0)} litres par seconde`;
const df = {}, date = (t, o) => { const k = JSON.stringify(o); return (df[k] = df[k] || new Intl.DateTimeFormat("fr-FR", { timeZone: TZ, ...o })).format(t).replace(/(^| )1(?= \p{L})/u, "$11er"); };
const heure = (t) => date(t, { hour: "numeric", minute: "2-digit", hourCycle: "h23" }).replace(/^0(\d)/, "$1").replace(":", " h ");
const jourLong = (t) => date(t, { weekday: "long", day: "numeric", month: "long" }), jourCourt = (t) => date(t, { weekday: "short", day: "numeric" }), jourMois = (t) => date(t, { day: "numeric", month: "short" });
const quand = (t) => { const j = date(t, { day: "numeric", month: "numeric" }), n = Date.parse(D.mesure); return `${j === date(n, { day: "numeric", month: "numeric" }) ? "le " + date(t, { day: "numeric", month: "long" }) : "le " + jourLong(t)} à ${heure(t).replace(/ /g, "\u00a0")}`; };
const decalage = (t) => { const p = date(t, { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).match(/\d+/g).map(Number); return Date.UTC(p[2], p[1] - 1, p[0], p[3], p[4]) - Math.floor(t / 6e4) * 6e4; };
const minuit = (t) => { const o = decalage(t), m = Math.floor((t + o) / JOUR) * JOUR - o; return m + o - decalage(m); };      // début du jour à Paris, changements d'heure compris

/* ------------------------------------------------------------ démarrage */
async function json(u) { const r = await fetch(u, { cache: "no-cache" }); if (!r.ok) throw new Error(u + " : " + r.status); return r.json(); }
async function depart() {
  theme(lire("theme_rivieres") || "light");
  $("theme").onclick = () => { const n = document.documentElement.dataset.theme === "dark" ? "light" : "dark"; garder("theme_rivieres", n); theme(n); };
  $("exemple").hidden = !EXEMPLE;
  $("courriel").onclick = (e) => { e.preventDefault(); const a = $("courriel"), m = COURRIEL.split(".").map((x) => String.fromCharCode(parseInt(x, 16) - 7)).join(""); a.textContent = m; a.href = "mailto:" + m; location.href = "mailto:" + m; };      // l'adresse n'est écrite nulle part en clair
  try { D = await json(EXEMPLE ? "data_exemple/carte.json" : "data/carte.json"); } catch (e) { $("panneau").innerHTML = '<p class="attente">Les débits ne sont pas disponibles pour le moment. Réessayez dans quelques minutes.</p>'; return; }
  S = D.stations.map((l) => Object.fromEntries(D.champs.map((c, i) => [c, l[i]]))); R = D.rivieres; S.forEach((s, i) => { s.i = i; if (s.prev && s.classe !== -1 && surJour(s) > 0) { const m = Math.max(...s.prev[0]); s.pic = s.prev[0].indexOf(m) + 1; s.monte = m / surJour(s); } s.nom = R[s.riviere].nom; s.cle = " " + simple(`${s.nom} ${s.ou} ${s.commune} ${s.dep} ${s.lieu}`); }); Object.entries(R).forEach(([c, r]) => { r.code = c; });
  const vus = {}; Object.values(R).forEach((r) => { (vus[r.nom.toLowerCase()] = vus[r.nom.toLowerCase()] || []).push(r); });      // deux rivières du même nom (l'Orne…) : on ajoute le département
  Object.values(vus).filter((l) => l.length > 1).forEach((l) => l.forEach((r) => { const der = S[r.s[r.s.length - 1]]; r.ou = l.some((x) => x !== r && S[x.s[x.s.length - 1]].dep === der.dep) ? der.ou : der.dep; }));
  $("surtitre").textContent = `Débits mesurés jusqu'au ${jourLong(Date.parse(D.mesure))}, ${heure(Date.parse(D.mesure))}`;
  if (D.prevision) periode = 7; faireCarte(); legende(); faireTableau(); recherche(); window.addEventListener("hashchange", suivre); suivre(true);
}
function theme(n) { document.documentElement.dataset.theme = n; $("theme").setAttribute("aria-pressed", n === "dark"); if (carte) { peindre(); if (fond.pays) fond.pays.setStyle(stylePays()); if (fond.bassin) fond.bassin.setStyle(styleBassin()); barrages.forEach((m) => m.setStyle(styleBarrage())); } if (graph) dessiner(); if (grapheAn) dessinerAnnee(); if (grapheErr && D.precision) courbeErreurs(D.precision.h); }
const lieu = (s) => (/^Les? /.test(s.ou) ? s.ou.replace(/^Le(s?) /, "au$1 ").replace("aus ", "aux ") : "à " + s.ou), entier = (s) => `${s.nom} ${lieu(s)}`;      // « au Pont-de-Claix », « aux Riceys »
const nomRiviere = (r) => r.nom + (r.ou ? ` (${r.ou})` : ""), pluriel = (n, m) => `${nb(n, 0)} ${m}${n > 1 ? "s" : ""}`;

/* ------------------------------------------------------------ carte */
const fond = {}, zones = {}; let surStation = false;
const pts = (l) => { let x = 0, y = 0; const o = []; for (let i = 0; i < l.length; i += 2) { x += l[i]; y += l[i + 1]; o.push([y / 1e4, x / 1e4]); } return o; };      // écarts en 1/10 000 de degré
const stylePays = () => ({ color: css("--terre-bord"), weight: 1, fillColor: css("--terre"), fillOpacity: 1 });
function faireCarte() {
  carte = L.map("carte", { zoomSnap: .25, zoomDelta: .75, wheelPxPerZoomLevel: 110, attributionControl: false, zoomControl: false, preferCanvas: true, renderer: L.canvas({ tolerance: 7, padding: .4 }), maxZoom: 11.5, fadeAnimation: false });
  L.control.zoom({ position: "topleft", zoomInTitle: "Zoomer", zoomOutTitle: "Dézoomer" }).addTo(carte);
  const b = L.latLngBounds(S.map((s) => [s.lat, s.lon])); france(b, false); carte.setMinZoom(carte.getZoom() - .25); carte.setMaxBounds(b.pad(.35));
  $("france").onclick = () => { deselectionner(); france(b, true); };
  $("choisi").onclick = () => $("panneau").scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  document.querySelector(".marque").onclick = (e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); deselectionner(); france(b, false); scrollTo(0, 0); };      // retour à l'accueil sans tout recharger
  /* téléphone : tant que toute la France est visible, un doigt fait défiler la page ; une fois zoomé, il déplace la carte */
  const z0 = carte.getZoom(), tactile = matchMedia("(pointer: coarse)").matches, glisse = () => { const z = carte.getZoom() > z0 + .1; $("france").hidden = !z && !choix.r; if (tactile) carte.dragging[z ? "enable" : "disable"](); };
  carte.createPane("villes").style.zIndex = 450; carte.getPane("villes").style.pointerEvents = "none";
  carte.on("zoomend", () => { glisse(); peindre(); }); carte.on("moveend", placer); glisse(); carte.on("tooltipopen", (e) => { etiquette = e.tooltip; });
  [...S].sort((a, b2) => !!a.prev - !!b2.prev || Math.abs(a.classe - 2) * (a.classe >= 0) - Math.abs(b2.classe - 2) * (b2.classe >= 0) || b2.moyen - a.moyen).forEach((s) => {
    const m = L.circleMarker([s.lat, s.lon], { bubblingMouseEvents: false }); couche[s.code] = m; m.on("click", (e) => { const P = carte.mouseEventToContainerPoint(e.originalEvent), d = (x) => carte.latLngToContainerPoint([x.lat, x.lon]).distanceTo(P) - (x.prev ? 4 : 0); location.hash = "s=" + S.filter((x) => couche[x.code].options.interactive).reduce((p, x) => (d(x) < d(p) ? x : p), s).code; }); m.on("mouseover", () => { surStation = true; }); m.on("mouseout", () => { surStation = false; });
    m.bindTooltip(() => `<b>${html(entier(s))}</b>${s.classe === -1 ? "pas de relevé récent" : `${debit(s.q)} m³/s${s.classe < 0 ? "" : `, ${CLASSES[s.classe]} pour la saison`}`}`, { direction: "top", offset: [0, -6] }); m.addTo(carte);
  });
  peindre(); tracer();
  new ResizeObserver(() => { if (tab.vue === "carte") carte.invalidateSize({ pan: false }); }).observe($("carte"));
}
/* sans « location.hash = "" », qui ferait remonter la page */
function deselectionner() { if (location.hash) { history.pushState(null, "", location.pathname + location.search); suivre(); } }
function france(b, anime) { carte.fitBounds(b, { padding: [14, 14], animate: anime }); }
async function tracer() {      // contour de la France et cours d'eau
  if (!D.trace) return;
  let T; try { T = await json("data/cours_eau.json"); } catch (e) { return; }
  fond.pays = L.polygon(T.pays.map(pts), { ...stylePays(), interactive: false, smoothFactor: .6 }).addTo(carte);
  const lignes = [], tracee = (l, lisse, plus) => { const p = L.polyline(l.map(pts), { smoothFactor: lisse, interactive: false }); lignes.push({ p, b: p.getBounds(), ...plus }); return p; };
  fond.autres = L.featureGroup(T.autres.map(([nom, l]) => tracee(l, 1, { texte: `<b>${html(nom)}</b>pas de station suivie` }))).addTo(carte);      // rivières sans station : dessinées en pâle, avec leur nom
  Object.entries(T.rivieres).forEach(([c, l]) => { if (!R[c]) return; traces[c] = L.featureGroup([...troncons(R[c], l.map(pts))].map(([k, m]) => { const p = L.polyline(m, { smoothFactor: .8, interactive: false }); p.classe = k; lignes.push({ p, b: p.getBounds(), code: c, texte: `<b>${html(nomRiviere(R[c]))}</b>${k < 0 ? "" : CLASSES[k] + " ici pour la saison, "}${pluriel(R[c].s.length, "station")}` }); return p; })).addTo(carte); });
  survol(lignes);
  if (fond.bassin) { fond.bassin.bringToBack(); fond.pays.bringToBack(); } Object.values(couche).forEach((m) => m.bringToFront()); peindre(); chargerReperes();
  const s = S.find((x) => x.code === choix.s); if (choix.r && cleBassin(R[choix.r], s) in zones) cadrer(R[choix.r], s, false);      // sinon « suivre » cadre quand le bassin arrive
}
/* la rivière porte la couleur : chaque bout prend celle de la station la plus proche sur la même rivière ; à plus de 50 km de toute station, ou si l'appareil est bloqué, il reste pâle ; une station sur un vieux bras (NOTES) ne parle pas pour toute la rivière */
const LOIN = (50 / 111.2) ** 2;
function troncons(r, lignes) {
  const X = r.s.map((i) => S[i]).filter((s) => s.classe >= 0 && !NOTES[s.code] && !(s.souci && /fige|arriere/.test(s.souci[0]))), T = new Map(), ajouter = (c, l) => { if (l.length > 1) T.has(c) ? T.get(c).push(l) : T.set(c, [l]); };
  lignes.forEach((l) => {
    const k = Math.cos(l[0][0] * Math.PI / 180) ** 2, c = l.map(([y, x]) => { let d = LOIN, m = -3; for (const s of X) { const e = (y - s.lat) ** 2 + (x - s.lon) ** 2 * k; if (e < d) { d = e; m = s.classe; } } return m; });
    let j = 0; for (let i = 1; i < l.length; i++) if (c[i] !== c[j]) { ajouter(c[j], l.slice(j, i + 1)); j = i; } ajouter(c[j], l.slice(j));
  });
  return T;
}
function survol(lignes) {      // la rivière la plus proche du doigt ou de la souris, et non la dernière dessinée
  const bulle = L.tooltip({ direction: "top", offset: [0, -8] }), boite = carte.getContainer(); let attente = 0;
  const proche = (e) => {
    const m = 10, P = e.containerPoint, zone = L.latLngBounds(carte.containerPointToLatLng(P.subtract([m, m])), carte.containerPointToLatLng(P.add([m, m]))); let mieux = null, d = m;
    lignes.forEach((l) => { if (!l.b.intersects(zone)) return; const q = l.p.closestLayerPoint(e.layerPoint); if (!q) return; const x = q.distance - l.p.options.weight / 2 + (l.code ? 0 : 3); if (x < d) { d = x; mieux = l; } });
    return mieux;
  };
  const cacher = () => { bulle.remove(); boite.style.cursor = ""; }, montrer = (l, e) => { bulle.setContent(l.texte).setLatLng(e.latlng).addTo(carte); etiquette = bulle; };
  carte.on("mousemove", (e) => { if (attente) return; attente = requestAnimationFrame(() => { attente = 0; const l = surStation ? null : proche(e); if (!l) return cacher(); boite.style.cursor = "pointer"; montrer(l, e); }); });
  carte.on("mouseout movestart zoomstart", () => { cancelAnimationFrame(attente); attente = 0; cacher(); });
  carte.on("click", (e) => { const l = proche(e); if (!l) { cacher(); if (choix.r) deselectionner(); return; } if (l.code) location.hash = "r=" + l.code; else montrer(l, e); });
}
/* de loin, seulement les stations au plus gros débit (trois fois plus à chaque cran de zoom) et la principale de chaque coin ; toutes à partir du zoom 9 */
const paliers = {};
function montrees(zoom) {
  const z = Math.round(zoom * 2) / 2; if (paliers[z]) return paliers[z];
  const n = 45 * 3 ** (z - 5), tri = [...S].sort((a, b) => b.moyen - a.moyen), P = tri.map((s) => carte.project([s.lat, s.lon], z)), vues = new Set(), pris = [];
  tri.forEach((s, i) => {
    if (z >= 9) return void vues.add(s.code); const p = P[i]; let d = 1e9; for (const q of pris) { const e = (p.x - q.x) ** 2 + (p.y - q.y) ** 2; if (e < d) d = e; }
    if ((i < n && d > 81) || d > 4900) { vues.add(s.code); pris.push(p); }
  });
  return (paliers[z] = vues);
}
/* quelques villes pour se repérer, espacées partout pareil ; les barrages, petits et pâles, seulement de près ou sur la rivière choisie : ils expliquent pourquoi il passe moins d'eau en aval */
let reperes = null; const villes = new Map(), barrages = new Map(), semis = {};
const Barrage = L.CircleMarker.extend({      // un crochet en travers de la rivière, ouvert vers l'amont ; zone de clic réduite, pour ne pas gêner celui de la rivière
  _updatePath() {
    const l = this, r = l._renderer, p = l._point, k = l._radius, t = l.options.sens * Math.PI / 180, x = Math.cos(t), y = Math.sin(t); if (!r._drawing || l._empty()) return; const c = r._ctx;
    c.save(); c.globalAlpha = 1; c.lineCap = "round"; c.lineJoin = "round"; c.beginPath(); c.moveTo(p.x - y * k - x * k * .7, p.y + x * k - y * k * .7); c.lineTo(p.x - y * k, p.y + x * k); c.lineTo(p.x + y * k, p.y - x * k); c.lineTo(p.x + y * k - x * k * .7, p.y - x * k - y * k * .7);
    c.strokeStyle = l.options.fond; c.lineWidth = 3.2; c.stroke(); c.globalAlpha = .85; c.strokeStyle = l.options.color; c.lineWidth = 1.4; c.stroke(); c.restore();
  },
  _containsPoint(p) { return p.distanceTo(this._point) <= this._radius + 1; }
});
const styleBarrage = () => ({ color: css("--barrage"), fond: css("--terre") });
const taille = (b) => ({ h: `${nb(b[3], b[3] < 10 ? 1 : 0)} m de haut`, c: `chute d'eau de ${nb(b[3], b[3] < 10 ? 1 : 0)} m`, m: `${nb(b[3], 0)} m ou plus` })[b[4]] || "hauteur non indiquée";
async function chargerReperes() { try { reperes = await json("data/reperes.json"); } catch (e) { return; } placer(); }
function noms(zoom) {      // les villes d'un zoom, les mêmes où que soit la carte : de la plus peuplée à la moins peuplée, chacune loin des précédentes
  const z = Math.round(zoom * 2) / 2; if (semis[z]) return semis[z]; const pop = z < 7 ? 100 : z < 8 ? 30 : z < 9 ? 10 : z < 10 ? 5 : 3, pris = [];
  for (const v of reperes.villes) { if (v[3] < pop) break; const p = carte.project([v[2], v[1]], z); if (!pris.some((q) => ((p.x - q.p.x) / 170) ** 2 + ((p.y - q.p.y) / 120) ** 2 < 1)) pris.push({ p, v }); }
  return (semis[z] = pris.map((q) => q.v));
}
function placer() {
  if (!reperes) return; const z = carte.getZoom(), vue = carte.getBounds().pad(.15), dedans = (b) => vue.contains([b[2], b[1]]), z0 = carte.getMinZoom() + .25;
  const haut = z < 9.5 ? 1e9 : z < 10 ? 20 : z < 10.5 ? 10 : 0, k = Math.min(6.5, 4 + Math.max(0, z - 7) * .8) + Math.max(0, z - 10), pris = [];
  const B = new Set(reperes.barrages.filter((b) => {      // sur la rivière choisie : ceux de 5 m et plus à tous les zooms, du plus haut au plus bas, sans les entasser
    if (!dedans(b)) return false; if (b[3] >= haut) return true; if (!choix.r || b[7] !== choix.r || b[3] < 5) return false;
    const p = carte.latLngToContainerPoint([b[2], b[1]]); if (pris.some((q) => q.distanceTo(p) < 20)) return false; pris.push(p); return true;
  }));
  barrages.forEach((m, b) => { if (!B.has(b)) { m.remove(); barrages.delete(b); } }); let neuf = false;
  B.forEach((b) => {
    let m = barrages.get(b); if (m) return void m.setRadius(k); neuf = true;
    m = new Barrage([b[2], b[1]], { ...styleBarrage(), sens: b[6], radius: k, bubblingMouseEvents: false }); m.on("mouseover", () => { surStation = true; }); m.on("mouseout", () => { surStation = false; });
    m.bindTooltip(`<b>${html(b[0] || "Barrage")}</b>${/barrage/i.test(b[0]) || !b[0] ? "" : "barrage, "}${taille(b)}${b[5] ? " · " + html(b[5]) : ""}`, { direction: "top", offset: [0, -6] }).addTo(carte); barrages.set(b, m);
  });
  if (neuf) devant();
  const V = new Map(), ronds = S.filter((s) => couche[s.code].options.interactive && vue.contains([s.lat, s.lon])).map((s) => { const p = carte.latLngToContainerPoint([s.lat, s.lon]); return [p.x, p.y, couche[s.code].options.radius]; }).concat([...B].map((b) => { const p = carte.latLngToContainerPoint([b[2], b[1]]); return [p.x, p.y, k]; }));
  if (z >= z0 + .5) noms(z).filter(dedans).forEach((v) => {      // un nom s'écarte un peu s'il cache une station ou un barrage
    const p = carte.latLngToContainerPoint([v[2], v[1]]), l = v[0].length * 3.6 + 5, gene = (y) => ronds.filter((q) => Math.abs(p.x - q[0]) < l + q[2] - 4 && Math.abs(y - q[1]) < 6 + q[2]).length;
    V.set(v, [0, -14, 14, -23, 23].map((d) => [gene(p.y + d), d]).reduce((a, b) => (b[0] < a[0] ? b : a))[1]);
  });
  villes.forEach((m, v) => { if (!V.has(v)) { m.remove(); villes.delete(v); } });
  V.forEach((dy, v) => { if (!villes.has(v)) villes.set(v, L.marker([v[2], v[1]], { pane: "villes", interactive: false, keyboard: false, icon: L.divIcon({ className: "ville" + (v[3] >= 100 ? " grande" : ""), html: `<span>${html(v[0])}</span>`, iconSize: [0, 0] }) }).addTo(carte)); villes.get(v).getElement().firstChild.style.top = dy + "px"; });
}
const devant = () => { Object.values(couche).forEach((m) => { if (m.options.interactive) m.bringToFront(); }); if (choix.s) couche[choix.s].bringToFront(); };
/* bassin versant : toute la zone dont l'eau finit dans la rivière choisie ou, si une station est choisie, passe par cette station */
const styleBassin = () => ({ color: css("--eau"), weight: 1.5, opacity: .75, fillColor: css("--eau"), fillOpacity: .16, lineJoin: "round" });
const cleBassin = (r, s) => (s ? "s/" + s.code : r ? r.code : null);
async function bassin(r, s) {
  const k = cleBassin(r, s); if (fond.bassin && fond.bassin.code !== k) { fond.bassin.remove(); fond.bassin = null; }
  if (!k || fond.bassin) return;
  if (!(k in zones)) { try { zones[k] = await json("data/bassins/" + k + ".json"); } catch (e) { zones[k] = null; } }
  const z = zones[k]; if (!z || !z.c || cleBassin(R[choix.r], S.find((x) => x.code === choix.s)) !== k || fond.bassin) return;
  fond.bassin = L.polygon(z.c.map((c) => [pts(c)]), { ...styleBassin(), interactive: false, smoothFactor: .8 }).addTo(carte); fond.bassin.code = k; fond.bassin.bringToBack(); if (fond.pays) fond.pays.bringToBack();
}
const texteBassin = (r, s) => {
  const z = zones[cleBassin(r, s)]; if (!z) return ""; const etr = z.etr ? ", sans la partie à l'étranger, qui n'est pas dessinée" : "";
  if (z.non) return `<p class="note">${z.non === "hors" ? "Son bassin versant est presque entièrement à l'étranger : il n'est pas dessiné." : "Son bassin versant n'est pas dessiné : son contour est trop incertain."}</p>`;
  return `<p class="note bassin"><i></i><span>${s ? `En bleu sur la carte : le bassin versant jusqu'à cette station, c'est-à-dire toute la zone dont l'eau passe ici${etr}.` : `En bleu sur la carte : son bassin versant. Toute la pluie qui tombe dans cette zone et qui s'écoule finit dans la rivière. Environ ${nb(z.km2, 0)} km²${etr}.`}</span></p>`;
};
function peindre() {
  if (!carte) return; const zoom = carte.getZoom(), z = Math.max(0, zoom - 5.5), pres = Math.min(1, Math.max(0, (zoom - 6.1) / 1.4)), fin = zoom < 5.3 ? .6 : 1, an = css("--anneau"), enc = css("--ink");
  if (fond.autres) fond.autres.setStyle({ color: css(fond.bassin ? "--riviere" : "--riviere-fond"), opacity: fond.bassin ? .5 : 1, weight: (.6 + .25 * z) * fin });
  const teinte = [0, 1, 2, 3, 4].map((c) => css("--c" + c)), pale = css("--riviere-fond");
  Object.entries(traces).forEach(([c, g]) => { const m = Math.max(...R[c].s.map((i) => S[i].moyen)), on = c === choix.r; g.eachLayer((p) => p.setStyle({ color: teinte[p.classe] || pale, weight: ((on ? 1.9 : .6) + Math.log10(1 + m) * .85 + .35 * z) * fin, opacity: choix.r ? (on ? 1 : .3) : filtre != null && p.classe !== filtre ? .16 : 1 })); });
  const vues = montrees(zoom);      // la station choisie, celles de la rivière choisie et celles d'une couleur choisie se voient toujours
  S.forEach((s) => {
    const sel = s.code === choix.s, vue = sel || vues.has(s.code) || (choix.r && s.riviere === choix.r) || (!choix.r && filtre < 0 && filtre != null && s.classe === filtre), mien = !choix.r || s.riviere === choix.r, ok = (filtre == null || s.classe === filtre) && mien, vide = s.classe < 0, seule = !vide && !traces[s.riviere];      // les stations sont des points blancs, sauf si leur rivière n'est pas dessinée
    if (!vue) { couche[s.code].options.interactive = false; couche[s.code].setStyle({ stroke: false, fillOpacity: 0 }); return; }
    const t = sel ? 1 : choix.r && mien ? Math.max(pres, .75) : filtre != null && ok ? Math.max(pres, .4) : Math.max(pres, .45), plein = (2.6 + 1.25 * Math.log10(1 + s.moyen)) * (1 + .09 * z) * (sel ? 1.35 : 1);      // de loin, on voit les rivières ; les stations grossissent en zoomant
    couche[s.code].options.interactive = t > .2;
    couche[s.code].setStyle({ radius: 1.1 * fin + t * (plein - 1.1 * fin), stroke: t > .2, color: sel ? enc : seule ? an : css(vide ? "--muted" : "--ink-2"), weight: sel ? 3 : vide ? 1.5 : Math.min(1.2, .4 + t), dashArray: s.classe === -1 && !sel ? "2 2.5" : null, opacity: ok || sel ? 1 : 0, fillColor: seule ? teinte[s.classe] : an, fillOpacity: ok || sel ? 1 : .14 });
    if (sel) couche[s.code].bringToFront();
  });
  if (barrages.size) devant();
}
function legende() {
  const n = (c) => S.filter((s) => s.classe === c).length, d = date(Date.parse(D.jour + "T12:00Z"), { day: "numeric", month: "long" });
  $("legende").innerHTML = `<p>Zoomez pour voir plus de stations, puis les barrages <svg class="mur" viewBox="0 0 22 12" width="22" height="12" aria-hidden="true"><path class="eau" d="M1 6h20"/><path d="M8.500 1.200H13v9.600H8.500"/></svg> ; une rivière choisie montre les siens. Couleur des rivières : débit des 24 dernières heures à la station la plus proche, comparé à d'habitude autour du ${d}, depuis ${D.annees[0]}</p>` + [0, 1, 2, 3, 4, -2, -1].filter((c) => n(c)).map((c) => `<button type="button" data-c="${c}" aria-pressed="false"><i class="${c < 0 ? ROND(c) : "trait"}" style="--c:${COULEUR(c)}"></i>${c === -1 ? "sans relevé récent" : c < 0 ? "pas de comparaison" : CLASSES[c]} <span>${n(c)}</span></button>`).join("");
  $("legende").querySelectorAll("button").forEach((b) => { b.onclick = () => { const c = +b.dataset.c; filtre = filtre === c ? null : c; $("legende").querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", filtre === +x.dataset.c)); peindre(); }; });
}

/* ------------------------------------------------------------ recherche */
const DEPARTEMENTS = "Ain|Aisne|Allier|Alpes-de-Haute-Provence|Hautes-Alpes|Alpes-Maritimes|Ardèche|Ardennes|Ariège|Aube|Aude|Aveyron|Bouches-du-Rhône|Calvados|Cantal|Charente|Charente-Maritime|Cher|Corrèze|Corse|Côte-d'Or|Côtes-d'Armor|Creuse|Dordogne|Doubs|Drôme|Eure|Eure-et-Loir|Finistère|Gard|Haute-Garonne|Gers|Gironde|Hérault|Ille-et-Vilaine|Indre|Indre-et-Loire|Isère|Jura|Landes|Loir-et-Cher|Loire|Haute-Loire|Loire-Atlantique|Loiret|Lot|Lot-et-Garonne|Lozère|Maine-et-Loire|Manche|Marne|Haute-Marne|Mayenne|Meurthe-et-Moselle|Meuse|Morbihan|Moselle|Nièvre|Nord|Oise|Orne|Pas-de-Calais|Puy-de-Dôme|Pyrénées-Atlantiques|Hautes-Pyrénées|Pyrénées-Orientales|Bas-Rhin|Haut-Rhin|Rhône|Haute-Saône|Saône-et-Loire|Sarthe|Savoie|Haute-Savoie|Paris|Seine-Maritime|Seine-et-Marne|Yvelines|Deux-Sèvres|Somme|Tarn|Tarn-et-Garonne|Var|Vaucluse|Vendée|Vienne|Haute-Vienne|Vosges|Yonne|Territoire de Belfort|Essonne|Hauts-de-Seine|Seine-Saint-Denis|Val-de-Marne|Val-d'Oise".split("|");
/* ce qui est tapé : sans accents ni article, « st » = « saint » ; un numéro de département devient son nom */
const demande = (t) => simple(t).replace(/^(l|le|la|les) (?=.)/, "").replace(/\bst\b/g, "saint").replace(/\bste\b/g, "sainte");
const departement = (q) => (/^(0[1-9]|[1-8]\d|9[0-5])$/.test(q) ? (q === "20" ? "Corse" : DEPARTEMENTS[q - 1]) : q === "2a" ? "Corse-du-Sud" : q === "2b" ? "Haute-Corse" : null), duDep = (s, d) => s.dep === d || (d === "Corse" && /Corse/.test(s.dep));
/* une ville sans station : les plus gros débits à moins de 25 km, sinon les stations les plus proches */
function autour(v) {
  const L = S.filter((s) => s.classe !== -1).map((s) => ({ s, km: 111.2 * Math.hypot(s.lat - v[2], (s.lon - v[1]) * Math.cos(v[2] * Math.PI / 180)) })).sort((a, b) => a.km - b.km), P = L.filter((x) => x.km < 25);
  return (P.length > 2 ? P.sort((a, b) => b.s.moyen - a.s.moyen) : L).slice(0, 5).map(({ s, km }) => ({ h: "s=" + s.code, t: entier(s), d: `à ${Math.max(1, Math.round(km))} km ${v[0].startsWith("Le ") ? "du " + v[0].slice(3) : v[0].startsWith("Les ") ? "des " + v[0].slice(4) : /^[AEIOUYÉÈ]/.test(v[0]) ? "d'" + v[0] : "de " + v[0]}`, c: s.classe }));
}
function recherche() {
  const I = [...Object.values(R).map((r) => ({ h: "r=" + r.code, t: nomRiviere(r), d: pluriel(r.s.length, "station"), k: simple(r.nom).replace(/^(l|le|la|les) /, ""), w: 1e4 + r.s.length * 100 + Math.max(...r.s.map((i) => S[i].moyen)) })), ...S.map((s) => ({ h: "s=" + s.code, t: s.ou, d: s.nom, c: s.classe, k: simple(s.ou), k2: simple(`${s.commune} ${s.dep} ${s.nom} ${s.lieu}`), w: s.moyen }))];
  const ch = $("cherche"), ul = $("trouve"); let L2 = [], a = 0;
  const fermer = () => { ul.hidden = true; ch.setAttribute("aria-expanded", "false"); ch.removeAttribute("aria-activedescendant"); };
  const aller = (x) => { if (!x) return; fermer(); ch.value = ""; ch.blur(); location.hash = x.h; };
  const montrer = () => {
    const q = demande(ch.value); if (!q) return fermer(); const m = q.split(" "), dep = departement(q);
    L2 = I.map((x) => { const tout = `${x.k} ${x.k2 || ""}`; return { x, n: x.k === q ? 4 : x.k.startsWith(q) ? 3 : (" " + x.k).includes(" " + q) ? 2 : m.every((v) => (" " + tout).includes(" " + v)) ? 1 : 0 }; }).filter((o) => o.n).sort((p, r) => r.n - p.n || r.x.w - p.x.w).slice(0, 12).map((o) => o.x); a = 0;
    if (dep) L2 = S.filter((s) => duDep(s, dep)).sort((x, y) => y.moyen - x.moyen).slice(0, 12).map((s) => ({ h: "s=" + s.code, t: entier(s), d: s.dep, c: s.classe }));
    else if (reperes && !L2.some((x) => x.k === q && x.h[0] === "s")) { const V = q.length > 2 ? reperes.villes.map((v) => [v, simple(v[0]).replace(/^(l|le|la|les) (?=.)/, "")]).filter((v) => v[1].startsWith(q)).sort((x, y) => (y[1] === q) - (x[1] === q) || y[0][3] - x[0][3])[0] : null; if (V && (V[1] === q || !L2.length)) L2 = [...L2.filter((x) => x.k === q), ...autour(V[0]), ...L2.filter((x) => x.k !== q)].slice(0, 12); }
    ul.innerHTML = L2.length ? L2.map((x, i) => `<li role="option" id="o${i}" aria-selected="${i === 0}" data-i="${i}">${x.h[0] === "r" ? '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M2 9c3.500-3 6.500-3 10 0s6.500 3 10 0M2 16c3.500-3 6.500-3 10 0s6.500 3 10 0" fill="none" stroke="var(--eau)" stroke-width="2.400" stroke-linecap="round"/></svg>' : `<i class="${ROND(x.c)}" style="--c:${COULEUR(x.c)}"></i>`}<span>${html(x.t)}</span><small>${html(x.d)}</small></li>`).join("") : '<li class="rien">Aucune rivière ni ville trouvée</li>';
    ul.hidden = false; ch.setAttribute("aria-expanded", "true"); if (L2.length) ch.setAttribute("aria-activedescendant", "o0");
  };
  ch.oninput = () => { if (!tab.on) return montrer(); tab.texte = ch.value; tab.n = PAGE; lister(); }; ch.onfocus = () => { if (!tab.on) montrer(); };      // sous l'onglet « Tableau », la même case filtre les lignes
  ch.onblur = () => setTimeout(fermer, 150); ul.onmousedown = (e) => { e.preventDefault(); const li = e.target.closest("[data-i]"); if (li) aller(L2[+li.dataset.i]); };
  ch.onkeydown = (e) => {
    if (tab.on) return; if (e.key === "Escape") return fermer(); if (e.key === "Enter") { e.preventDefault(); return ul.hidden ? montrer() : aller(L2[a]); } if (!["ArrowDown", "ArrowUp"].includes(e.key) || !L2.length) return; e.preventDefault(); a = (a + (e.key === "ArrowDown" ? 1 : -1) + L2.length) % L2.length;
    ul.querySelectorAll("[data-i]").forEach((li, i) => { li.setAttribute("aria-selected", i === a); if (i === a) { li.scrollIntoView({ block: "nearest" }); ch.setAttribute("aria-activedescendant", li.id); } });
  };
}

/* ------------------------------------------------------------ tableau : toutes les stations, à classer et à filtrer */
const PAGE = 60, tab = { on: false, vue: "carte", tri: "q", sens: -1, classe: null, une: false, texte: "", n: PAGE, y: 0, carte: "" };
const surJour = (s) => s.j24 ?? s.q;      // ce qui est jugé : la moyenne des 24 dernières heures, à défaut le dernier relevé
const vu = (s, v) => (s.classe === -1 ? null : v);      // sans relevé récent : rien à classer
const evolue = (x) => (x >= 3 ? `${nb(x, x < 10 ? 1 : 0)} fois plus` : x < 1 && x > 0 && x < .01 ? "−99 %" : `${x < .995 ? "−" : x >= 1.005 ? "+" : ""}${nb(Math.abs(x - 1) * 100, 0)} %`);
let COLONNES = [
  { c: "q", t: "Débit", u: "m³/s", v: (s) => vu(s, s.q), a: debit }, { c: "habituel", t: "D'habitude", u: "m³/s", v: (s) => s.habituel, a: debit },
  { c: "ecart", t: "Écart", u: "à l'habitude, sur 24 h", v: (s) => (s.habituel > 0 ? vu(s, surJour(s) / s.habituel) : null), a: (x, s) => evolue(x) + (s.classe >= 0 ? `<small>${CLASSES[s.classe]}</small>` : "") }, { c: "ev24", t: "Évolution", u: "depuis 24 h", v: (s) => (s.ev24 == null || !s.q ? null : vu(s, 1 + s.ev24 / 100)), a: evolue },
  { c: "surface", t: "Bassin versant", u: "km²", v: (s) => s.surface, a: (x) => nb(x, 0) }
];
const TRIS = [["Plus gros débits", "q", -1], ["Plus bas que d'habitude", "ecart", 1], ["Plus hauts que d'habitude", "ecart", -1], ["Montent le plus", "ev24", -1], ["Baissent le plus", "ev24", 1], ["Plus grands bassins versants", "surface", -1]];
function faireTableau() {
  COLONNES = COLONNES.concat([...new Set([1, 3, jours().length])].filter((n) => n && n <= jours().length).map((n) => ({ c: "j" + n, t: `Prévu ${jourCourt(midi(n))}`, u: "m³/s", v: (s) => debitDe(s, n), a: debit })), { c: "monte", t: "Plus haut prévu", u: `en ${jours().length} jours`, v: (s) => s.monte ?? null, a: (x, s) => `${evolue(x)}<small>${jourCourt(midi(s.pic))}</small>` }, { c: "err", t: "Notre erreur", u: "pour demain", v: (s) => s.err ?? null, a: (x) => nb(x, x < 10 ? 1 : 0) + " %" }, ...(D.precision && D.champs.includes("nse") ? [{ c: "nse", t: "NSE", u: "pour demain", v: (s) => s.nse ?? null, a: note2 }] : []));
  if (D.prevision) TRIS.push(["Vont monter le plus", "monte", -1]); if (D.precision) TRIS.push(["Prévisions les plus précises", "err", 1]);
  const n = (c) => S.filter((s) => s.classe === c).length, aller = (c, d) => { tab.tri = c; tab.sens = d; tab.n = PAGE; history.replaceState(null, "", adresse()); lister(); };
  $("vue-tableau").innerHTML = `<div class="tri" role="group" aria-label="Classer les stations">${TRIS.map(([t], i) => `<button type="button" data-i="${i}">${t}</button>`).join("")}</div><div class="filtres"><label>Montrer <select id="t-classe"><option value="">toutes les stations</option>${[0, 1, 2, 3, 4, -2, -1].filter(n).map((c) => `<option value="${c}">${c === -1 ? "sans relevé récent" : c < 0 ? "pas de comparaison" : CLASSES[c] + " pour la saison"} (${nb(n(c), 0)})</option>`).join("")}</select></label><label><input type="checkbox" id="t-une"> Une seule station par rivière</label><output id="t-n"></output></div>
    <table class="stations large"><thead><tr><th class="no"><span class="sr">Rang</span></th><th class="ou">Station</th>${COLONNES.map((k) => `<th class="c c-${k.c}" data-c="${k.c}"><button type="button">${k.t}<span></span><small>${k.u}</small></button></th>`).join("")}</tr></thead><tbody id="t-corps"></tbody></table><button type="button" class="plus" id="t-plus">Voir la suite</button><p class="note" id="t-note"></p>`;
  $("vue-tableau").querySelectorAll(".tri button").forEach((b) => { b.onclick = () => aller(...TRIS[+b.dataset.i].slice(1)); });
  $("vue-tableau").querySelectorAll("th button").forEach((b) => { const c = b.parentNode.dataset.c; b.onclick = () => aller(c, tab.tri === c ? -tab.sens : -1); });
  $("t-classe").onchange = (e) => { tab.classe = e.target.value === "" ? null : +e.target.value; tab.n = PAGE; lister(); }; $("t-une").onchange = (e) => { tab.une = e.target.checked; tab.n = PAGE; lister(); }; $("t-plus").onclick = () => { tab.n += PAGE; lister(); };
  $("t-corps").onclick = (e) => { const l = e.target.closest("tr"); if (l && !e.target.closest("a")) location.hash = "s=" + l.dataset.s; };
  $("onglet-tableau").onclick = () => { if (!tab.on) location.hash = adresse(); }; $("onglet-precision").onclick = () => { if (tab.vue !== "precision") location.hash = "p"; };
  $("onglet-carte").onclick = () => { if (tab.vue === "carte") return; if (tab.carte) location.hash = tab.carte; else { history.pushState(null, "", location.pathname + location.search); suivre(); } };
  $("onglets").onkeydown = (e) => { const d = { ArrowLeft: 2, ArrowRight: 1 }[e.key]; if (!d) return; const b = $("onglet-" + VUES[(VUES.indexOf(tab.vue) + d) % 3]); b.focus(); b.click(); };
}
const adresse = () => `#t=${tab.sens > 0 ? "-" : ""}${tab.tri}`;
const VUES = ["carte", "tableau", "precision"];
function basculer(v) {
  if (tab.on) tab.y = scrollY; tab.vue = v; tab.on = v === "tableau"; VUES.forEach((x) => { $("vue-" + x).hidden = x !== v; $("onglet-" + x).setAttribute("aria-selected", x === v); $("onglet-" + x).tabIndex = x === v ? 0 : -1; });
  $("trouve").hidden = true; $("cherche").setAttribute("aria-expanded", "false"); $("cherche").value = tab.on ? tab.texte : ""; $("cherche").placeholder = tab.on ? "Filtrer : une rivière, un département…" : "Une rivière, une ville, un département…"; $("cherche").setAttribute("aria-label", tab.on ? "Filtrer le tableau : une rivière, une ville ou un département" : "Chercher une rivière, une ville ou un département");
}
function ouvrirTableau(v) {
  const c = v.replace(/^-/, ""), avant = tab.on; if (COLONNES.some((k) => k.c === c)) { tab.tri = c; tab.sens = v[0] === "-" ? 1 : -1; }
  if (!avant) basculer("tableau"); lister(); if (!avant && tab.y) scrollTo(0, tab.y);
}
function quitterTableau() {
  tab.carte = location.hash; if (tab.vue === "carte") return; basculer("carte"); carte.invalidateSize({ pan: false }); if ($("onglets").getBoundingClientRect().top < 0) $("onglets").scrollIntoView();
}
function lister() {
  const col = COLONNES.find((k) => k.c === tab.tri), m = demande(tab.texte).split(" ").filter(Boolean), dep = departement(demande(tab.texte)), compare = ["ecart", "ev24", "monte"].includes(tab.tri);
  let L2 = S.filter((s) => (tab.classe == null || s.classe === tab.classe) && (dep ? duDep(s, dep) : m.every((x) => s.cle.includes(" " + x)))).map((s) => ({ s, v: col.v(s), d: compare && souci(s)[0] ? 1 : 0 }));      // appareil bloqué ou relevés troués : l'écart n'est pas sûr, on les classe après les autres
  L2.sort((a, b) => (a.v == null) - (b.v == null) || a.d - b.d || (a.v - b.v) * tab.sens || b.s.moyen - a.s.moyen); const tard = L2.some((x) => x.d);
  if (tab.une) { const pris = new Set(); L2 = L2.filter(({ s }) => !pris.has(s.riviere) && pris.add(s.riviere)); }
  const tel = [tab.tri, tab.tri === "q" ? "ecart" : "q"], cl = (k) => `c c-${k.c}${tel.includes(k.c) ? " tel" : ""}${k.c === tab.tri ? " actif" : ""}`;
  $("t-corps").innerHTML = L2.slice(0, tab.n).map(({ s }, i) => `<tr data-s="${s.code}"><td class="no">${i + 1}</td><td class="ou"><div class="nom"><i class="${ROND(s.classe)}" style="--c:${COULEUR(s.classe)}"></i><div><a href="#s=${s.code}">${html(entier(s))}</a><small>${[s.dep, s.classe === -1 ? "pas de relevé récent" : souci(s)[0], NOTES[s.code] && NOTES[s.code][0]].filter(Boolean).map(html).join(" · ")}</small></div></div></td>${COLONNES.map((k) => { const v = k.v(s); return `<td class="${cl(k)}">${v == null ? "–" : k.a(v, s)}</td>`; }).join("")}</tr>`).join("") || `<tr class="rien"><td class="ou" colspan="${COLONNES.length + 2}">Aucune station trouvée</td></tr>`;
  $("vue-tableau").querySelectorAll("th[data-c]").forEach((t) => { const k = COLONNES.find((x) => x.c === t.dataset.c), on = k.c === tab.tri; t.className = cl(k); if (on) t.setAttribute("aria-sort", tab.sens > 0 ? "ascending" : "descending"); else t.removeAttribute("aria-sort"); t.querySelector("span").textContent = on ? (tab.sens > 0 ? "\u00a0↑" : "\u00a0↓") : ""; });
  $("vue-tableau").querySelectorAll(".tri button").forEach((b) => { const [, c, d] = TRIS[+b.dataset.i]; const oui = c === tab.tri && d === tab.sens, r = b.parentNode; b.setAttribute("aria-pressed", oui); if (oui && r.scrollWidth > r.clientWidth) r.scrollLeft = b.offsetLeft - r.offsetLeft - 20; });
  $("t-n").textContent = pluriel(L2.length, "station"); $("t-plus").hidden = L2.length <= tab.n;
  $("t-note").textContent = "Choisissez une ligne pour voir la station sur la carte, avec sa courbe." + (tard ? " Les stations dont les relevés sont incomplets ou bloqués sont classées après les autres." : "");
}

/* ------------------------------------------------------------ précision : nos prévisions passées contre les débits mesurés, sur un an */
const ECHEANCES = ["demain", "dans 2 jours", "dans 3 jours", "dans 4 jours", "dans 5 jours", "dans 6 jours", "dans 7 jours"], pc = (x) => (x == null ? "–" : nb(x, x < 10 ? 1 : 0) + "\u00a0%");
/* une ligne : [jours jugés, erreur %, erreur m³/s, jours ratés, % des heures dans la fourchette, jours « très haut » mesurés, annoncés, annoncés à tort, erreur % si on répète le dernier débit, NSE, NSE si on répète le dernier débit] */
const note2 = (x) => (x == null ? "–" : x.toFixed(x >= .995 && x < 1 ? 3 : 2).replace(/^-0\.00$/, "0.00").replace(".", ",").replace("-", "\u2212"));
const NSE = "NSE : 1 = parfait, 0 = pas mieux que toujours annoncer le débit moyen, moins de 0 = pire ; les crues y comptent le plus.";
function tableBilan(B, station) {      // station : des jours, à compter ; France : des parts, car des milliers de jours ne parlent pas
  const H = B && B.h, T = [["Erreur", "en moyenne", (l) => `<b>${pc(l[1])}</b>${station ? `<small>${debit(l[2])} m³/s</small>` : ""}`]].concat(H && H[0] && H[0][9] !== undefined ? [["NSE", "1 = parfait", (l) => `<b>${note2(l[9])}</b>`]] : [], [["Ratés", "de plus de 20\u00a0%", (l) => (station ? `${pluriel(l[3], "jour")}<small>sur ${l[0]}</small>` : pc(100 * l[3] / l[0]))], ["Fourchette", "objectif 80\u00a0%", (l) => pc(l[4])]], station
    ? [["Très hautes eaux", "annoncées", (l) => (l[5] ? `${l[6]} sur ${l[5]}` : "aucune") + (l[7] ? `<small>${l[7]} à tort</small>` : "")]]
    : [["Très hautes eaux", "annoncées", (l) => (l[5] ? pc(100 * l[6] / l[5]) : "–")], ["Fausses alertes", "parmi nos annonces", (l) => (l[6] + l[7] ? pc(100 * l[7] / (l[6] + l[7])) : "–")], ["Pour comparer", "dernier débit répété", (l) => pc(l[8])]]);
  return `<div class="cadre-table haute"><table class="semaine bilan"><thead><tr><th>Prévu pour</th>${T.map(([t, u]) => `<th>${t}<small>${u}</small></th>`).join("")}</tr></thead><tbody>${ECHEANCES.map((t, i) => `<tr><td>${t}</td>${T.map(([, , v]) => `<td>${H && H[i] ? v(H[i]) : "–"}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}
const jma = (j) => date(Date.parse(j + "T12:00Z"), { day: "numeric", month: "long", year: "numeric" });
/* prévisions rejouées après coup ou publiées le jour même : toujours dit */
const origine = (B) => `Du ${jma(B.du)} au ${jma(B.au)}. ` + (!("direct" in B) ? "Prévisions publiées ici chaque matin." : B.direct ? `Prévisions publiées ici depuis le ${jma(B.direct)} ; avant, recalculées avec ce qui était connu chaque matin.` : "Prévisions rejouées après coup, avec ce qui était connu chaque matin ; celles publiées ici depuis le 1er janvier 2027 n'y sont pas encore comptées.");
const FAUX = () => (EXEMPLE ? " (EXEMPLE, chiffres inventés)" : "");
function ouvrirPrecision() {
  if (tab.vue !== "precision") basculer("precision"); const B = D.precision, H = B && B.h, l = H && H[0], tuile = (t, v, sous) => `<div><dt>${t}</dt><dd>${v}<span class="sous">${sous}</span></dd></div>`;
  $("vue-precision").innerHTML = `<h2>La précision de nos prévisions${FAUX()}</h2><p class="sous-titre">${B ? `${pluriel(B.n, "station")}. ${origine(B)}` : "Pas encore de prévision. Le bilan sur un an s'affichera ici."}</p>
    <dl class="tuiles quatre">${tuile("Erreur, pour demain", l ? pc(l[1]) : "–", "en % du débit moyen")}${tuile("Ratés, pour demain", l ? pc(100 * l[3] / l[0]) : "–", "plus de 20 % d'écart")}${tuile("Dans la fourchette", l ? pc(l[4]) : "–", "objectif : 80 %")}${tuile("Très hautes eaux", l && l[5] ? pc(100 * l[6] / l[5]) : "–", "annoncées la veille")}</dl>
    <h3>De demain à dans 7 jours</h3>${tableBilan(B)}${H ? '<h3>L\'erreur selon l\'échéance</h3><div class="graphique"><canvas id="erreurs" role="img" aria-label="Erreur moyenne selon l\'échéance"></canvas></div><p class="cles"><span style="--c:var(--eau)">nos prévisions</span><span class="tirets" style="--c:var(--habituel-trait)">dernier débit répété</span></p>' : ""}
    <p class="note">Erreur : écart entre le débit moyen prévu pour un jour et celui mesuré, en % du débit moyen de la station ; ici, la station du milieu. Très hautes eaux : les 10 jours sur 100 les plus hauts à cette période de l'année.${H && H[0] && H[0][9] !== undefined ? " " + NSE : ""}</p>${H ? '<button type="button" class="plus" id="p-stations">Voir la précision station par station</button>' : ""}`;
  if (H) { $("p-stations").onclick = () => { location.hash = "t=-err"; }; courbeErreurs(H); }
}
async function courbeErreurs(H) {
  try { await Promise.resolve(window.Chart || script()); } catch (e) { return; } if (!$("erreurs")) return; if (grapheErr) grapheErr.destroy();
  const serie = (k, c, plus) => ({ data: H.map((l, i) => ({ x: i + 1, y: l && l[k] })), borderColor: css(c), backgroundColor: css(c), borderWidth: 2.5, pointRadius: 4, pointHoverRadius: 6, ...plus });
  grapheErr = new Chart($("erreurs"), { type: "line", data: { datasets: [{ ...serie(1, "--eau"), label: "nos prévisions" }, { ...serie(8, "--habituel-trait", { borderDash: [5, 4], borderWidth: 2, pointRadius: 3 }), label: "dernier débit répété" }] }, options: { responsive: true, maintainAspectRatio: false, animation: false, parsing: false, interaction: { mode: "index", intersect: false }, plugins: { legend: { display: false }, tooltip: { displayColors: false, callbacks: { title: (l) => ECHEANCES[l[0].parsed.x - 1], label: (c) => `${c.dataset.label} : ${pc(c.parsed.y)}` } } },
    scales: { x: { type: "linear", min: .8, max: 7.2, grid: { display: false }, border: { display: false }, afterBuildTicks: (a) => { a.ticks = [1, 2, 3, 4, 5, 6, 7].map((value) => ({ value })); }, ticks: { color: css("--muted"), callback: (v) => (v === 1 ? "demain" : v + " jours") } }, y: { beginAtZero: true, grid: { color: css("--grid") }, border: { display: false }, ticks: { color: css("--muted"), maxTicksLimit: 6, callback: (v) => nb(v, 1) + " %" } } } } });
}
/* station : le bilan, puis la courbe prévu / mesuré, chargée seulement si on l'ouvre ; l'échéance et la période choisies restent d'une station à l'autre */
const moisAn = (j) => date(Date.parse(j + "T12:00Z"), { month: "long", year: "numeric" });
function bilanStation(B) {
  const choixDe = (nom, k, L) => `<div class="segments" role="group" aria-label="${nom}">${L.map(([n, t]) => `<button type="button" data-k="${k}" data-v="${n}" aria-pressed="${vuAn[k] === n}">${t}</button>`).join("")}</div>`, rejoue = B && "direct" in B && !B.direct;
  return `<h3>Nos prévisions sur un an${B ? `, de ${moisAn(B.du)} à ${moisAn(B.au)}` : ""}${FAUX()}</h3>${tableBilan(B, true)}<p class="note">${B ? (rejoue ? "Année rejouée après coup, avec ce qui était connu chaque matin. " : origine(B) + " ") + "Raté : plus de 20 % d'écart avec le débit moyen mesuré ce jour-là." + (B.h[0] && B.h[0][9] !== undefined ? " " + NSE : "") : D.precision ? "Pas de bilan à cette station." : "Pas encore de prévision."}</p>`
    + (B ? `<details id="passe"><summary>Prévu et mesuré</summary><div class="reglages">${choixDe("Une valeur", "heure", [[1, "par heure"], [0, "par jour"]])}${choixDe("Prévision faite", "ech", [[1, "la veille"], [3, "3 jours avant"], [7, "7 jours avant"]])}${choixDe("Période affichée", "duree", [[7, "7 jours"], [30, "1 mois"], [91, "3 mois"], [366, "1 an"], [1e5, "tout"]])}</div><div class="defile"><button type="button" id="avant" aria-label="Période d'avant">‹</button><b id="dates" aria-live="polite"></b><button type="button" id="apres" aria-label="Période d'après">›</button></div>
    <div class="graphique"><canvas id="annee" role="img" aria-label="Débit prévu et mesuré"></canvas></div><p class="cles" id="cles-an"></p></details>` : "");
}
let grapheErr = null, grapheAn = null, annee = null; const vuAn = { heure: 1, ech: 1, duree: 30, fin: null };      // fin : dernier jour montré, compté depuis le début ; vide = le plus récent
/* tout l'historique d'une station : un fichier par année, puis les derniers jours, communs à toutes les stations */
async function passe(code) {
  const d = `data${EXEMPLE ? "_exemple" : ""}/passe/`, R = await json(d + "recent.json"), K = ["mesure", "p1", "p3", "p7"], A = await Promise.all(R.annees.map((y) => json(`${d}${y}/${code}.json`))), t0 = Date.parse(R.du + "T12:00Z"), n = Math.round((Date.parse(R.au + "T12:00Z") - t0) / JOUR) + 1, o = Object.fromEntries(K.map((k) => [k, Array(n).fill(null)]));
  const poser = (j0, v) => { const i0 = Math.round((Date.parse(j0 + "T12:00Z") - t0) / JOUR); K.forEach((k) => v[k].forEach((y, i) => { if (i0 + i >= 0 && i0 + i < n) o[k][i0 + i] = y; })); };
  A.forEach((a) => poser(a.j0, a)); const f = R.s[code]; if (f) poser(new Date(Date.parse(R.fin + "T12:00Z") + JOUR).toISOString().slice(0, 10), Object.fromEntries(K.map((k, i) => [k, f[i]])));
  const la = (i) => K.some((k) => o[k][i] != null); let a = 0, b = n - 1; while (a < b && !la(a)) a++; while (b > a && !la(b)) b--;      // du premier au dernier jour connu à cette station
  return { j0: new Date(t0 + a * JOUR).toISOString().slice(0, 10), ...Object.fromEntries(K.map((k) => [k, o[k].slice(a, b + 1)])) };
}
async function ouvrirPasse(s) {
  const c = $("passe"); if (!c.open || annee && annee.code === s.code && grapheAn) return;
  try { annee = { code: s.code, d: await passe(s.code) }; } catch (e) { annee = null; if ($("passe") === c) c.querySelector(".graphique").innerHTML = '<p class="attente">La courbe n\'a pas pu être chargée.</p>'; return; }
  if ($("passe") !== c) return; c.querySelectorAll("[data-k]").forEach((b) => { b.onclick = () => { vuAn[b.dataset.k] = +b.dataset.v; c.querySelectorAll(`[data-k="${b.dataset.k}"]`).forEach((x) => x.setAttribute("aria-pressed", x === b)); dessinerAnnee(); }; });
  [["avant", -1], ["apres", 1]].forEach(([id, sens]) => { $(id).onclick = () => { const f = fenetre(); vuAn.fin = f.b + sens * f.n; dessinerAnnee(); }; }); dessinerAnnee();
}
/* les jours montrés, de a à b, toujours dans ce qui existe */
function fenetre() { const der = annee.d.mesure.length - 1, n = Math.min(vuAn.duree, der + 1), b = Math.min(der, Math.max(n - 1, vuAn.fin ?? der)); return { a: b - n + 1, b, n, der }; }
/* heure par heure : un fichier par station et par année, lu seulement quand il le faut ; les années finies sont compressées */
let annees_ = null; const annees = () => (annees_ = annees_ || json(API + "heures/index.json").catch((e) => { annees_ = null; throw e; })), lues = new Map();
async function heuresDe(code, y) {
  const I = await annees(), a = I.annees.find((x) => x.annee === y), k = code + y; if (!a) return null; if (lues.has(k)) return lues.get(k);
  const p = (async () => { const x = await fetch(`${API}heures/${a.fichier.replace("{code}", code)}`, { cache: "no-cache" }); if (x.status === 404) return null; if (!x.ok) throw new Error(x.status); const b = await x.arrayBuffer(), z = new Uint8Array(b, 0, 2);
    return JSON.parse(z[0] === 31 && z[1] === 139 ? await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream("gzip"))).text() : new TextDecoder().decode(b)); })();
  lues.set(k, p); p.catch(() => lues.delete(k)); if (lues.size > 12) lues.delete(lues.keys().next().value); return p;
}
const anDe = (t) => +date(t, { year: "numeric" }), midiDe = (j0, i) => Date.parse(j0 + "T12:00Z") + i * JOUR;
/* ce que montre le graphique : une valeur par jour, ou par heure ; « jour » = la moyenne du jour là où la source n'a rien à l'heure */
async function serieDe({ a, b }, code, d) {
  const moyennes = d.mesure.slice(a, b + 1); if (!vuAn.heure) return { x0: midiDe(d.j0, a), pas: JOUR, mesure: moyennes, jour: moyennes.map(() => null), prevu: d["p" + vuAn.ech].slice(a, b + 1) };
  const x0 = minuit(midiDe(d.j0, a)), x1 = minuit(midiDe(d.j0, b + 1)), N = Math.round((x1 - x0) / HEURE), o = { x0: x0 + HEURE / 2, pas: HEURE, mesure: Array(N).fill(null), jour: Array(N).fill(null), prevu: Array(N).fill(null) }, Y = []; for (let y = anDe(x0); y <= anDe(x1 - HEURE); y++) Y.push(y);
  (await Promise.all(Y.map((y) => heuresDe(code, y)))).forEach((f) => { if (!f) return; const k0 = Math.round((Date.parse(f.debut) - x0) / HEURE), p = f["prevu_j" + vuAn.ech] || []; for (let i = Math.max(0, k0); i < Math.min(N, k0 + f.mesure.length); i++) { o.mesure[i] = f.mesure[i - k0]; o.prevu[i] = p[i - k0] ?? null; } });
  for (let i = 0, u = 0; i <= b - a; i++) { const v = Math.round((minuit(midiDe(d.j0, a + i + 1)) - x0) / HEURE); if (moyennes[i] != null && o.mesure.slice(u, v).every((y) => y == null)) o.jour.fill(moyennes[i], u, v); u = v; }
  return o;
}
let tour = 0;
async function dessinerAnnee() {
  if (!annee || !$("annee")) return; const moi = ++tour, { code, d } = annee, { a, b, n, der } = fenetre(), lent = setTimeout(() => { if (moi === tour && $("annee")) $("annee").style.opacity = .35; }, 250); let o;
  try { o = await serieDe({ a, b }, code, d); } catch (e) { if (moi === tour && vuAn.heure) { vuAn.heure = 0; $("passe").querySelectorAll('[data-k="heure"]').forEach((x) => { x.setAttribute("aria-pressed", x.dataset.v === "0"); if (x.dataset.v === "1") x.disabled = true; }); dessinerAnnee(); } return; } finally { clearTimeout(lent); }      // les heures n'ont pas pu être lues : on montre les jours
  if (moi !== tour || !annee || annee.code !== code || !$("annee")) return; $("annee").style.opacity = ""; if (grapheAn) grapheAn.destroy();
  const j1 = midiDe(d.j0, a), j2 = midiDe(d.j0, b), h = vuAn.heure, x0 = h ? o.x0 - HEURE / 2 : j1, x1 = h ? x0 + o.mesure.length * HEURE : j2, points = !h && n <= 31, etroit = $("annee").parentNode.clientWidth < 480, mois_ = etroit ? "short" : "long", entier_ = { day: "numeric", month: mois_, year: "numeric" };
  /* un trou de trois jours au plus (ou de quelques heures) : des tirets entre les deux mesures qui l'entourent */
  const tirets = o.mesure.map(() => null), court = h ? 72 : 4; let u = -1, troue = false; o.mesure.forEach((y, i) => { if (y == null) return; if (u >= 0 && i - u > 1 && i - u <= court && o.jour.slice(u, i).every((v) => v == null)) { troue = true; for (let k = u; k <= i; k++) tirets[k] = o.mesure[u] + (y - o.mesure[u]) * (k - u) / (i - u); } u = i; });
  const serie = (v, c, l, w, plus) => ({ label: l, data: v.map((y, i) => ({ x: o.x0 + i * o.pas, y })), borderColor: css(c), backgroundColor: css(c), borderWidth: w, pointRadius: points ? 2.5 : 0, pointHoverRadius: 4, tension: 0, ...plus });
  $("dates").textContent = `${date(j1, new Date(j1).getUTCFullYear() === new Date(j2).getUTCFullYear() ? { day: "numeric", month: mois_ } : entier_)} – ${date(j2, entier_)}`; $("avant").disabled = a === 0; $("apres").disabled = b === der;
  $("cles-an").innerHTML = [["mesuré", "--mesure"], ["prévu", "--eau"]].map(([t, c]) => `<span style="--c:var(${c})">${t}</span>`).join("") + (o.jour.some((y) => y != null) ? '<span style="--c:var(--mesure);--e:1px">mesuré, moyenne du jour</span>' : "") + (troue ? '<span class="tirets" style="--c:var(--mesure)">pas de mesure</span>' : "");
  const ticks = [], repere = (i) => (h ? minuit(midiDe(d.j0, a + i)) : j1 + i * JOUR); if (n > 200) { const e = new Date(j1), pas = [1, 2, 3, 4, 6, 12].find((p) => n / 30.4 / p <= (etroit ? 4 : 7)) || 12; for (let m = Math.ceil((e.getUTCMonth() + 1) / pas) * pas; Date.UTC(e.getUTCFullYear(), m, 1, 12) <= j2; m += pas) ticks.push({ value: Date.UTC(e.getUTCFullYear(), m, 1, 12) }); }
  else for (let i = n - 1, pas = n <= 7 ? (etroit ? 2 : 1) : (n <= 31 ? 5 : 14) * (etroit ? 1.5 : 1) | 0; i >= 0; i -= pas) ticks.unshift({ value: repere(i) });
  grapheAn = new Chart($("annee"), { type: "line", data: { datasets: [serie(o.prevu, "--eau", "prévu", 2), serie(o.mesure, "--mesure", "mesuré", 1.8), serie(o.jour, "--mesure", "mesuré, moyenne du jour", 1), serie(tirets, "--mesure", "", 1, { borderDash: [3, 4], pointRadius: 0, pointHoverRadius: 0 })] }, options: { responsive: true, maintainAspectRatio: false, animation: false, parsing: false, normalized: true, interaction: { mode: "index", intersect: false }, plugins: { legend: { display: false }, tooltip: { displayColors: false, filter: (c) => c.dataset.label && c.parsed.y != null, itemSort: (u, v) => v.datasetIndex - u.datasetIndex, callbacks: { title: (l) => (l.length ? date(l[0].parsed.x, { weekday: "long", ...entier_ }) + (h ? ", " + heure(l[0].parsed.x - HEURE / 2).replace(" h 00", " h") : "") : ""), label: (c) => `${c.dataset.label} : ${debit(c.parsed.y)} m³/s`, footer: (l) => (l.length && !l.some((c) => c.datasetIndex) ? "pas de mesure" : "") } } },
    scales: { x: { type: "linear", min: x0, max: x1, grid: { color: css("--grid") }, border: { display: false }, afterBuildTicks: (e) => { e.ticks = ticks; }, ticks: { color: css("--muted"), autoSkip: false, maxRotation: 0, callback: (v) => (n > 200 ? [date(v, { month: "short" }), date(v, { year: "numeric" })] : jourMois(v)) } }, y: { beginAtZero: true, grid: { color: css("--grid") }, border: { display: false }, ticks: { color: css("--muted"), maxTicksLimit: 6, callback: (v) => debit(v) }, title: { display: true, text: "m³/s", color: css("--muted") } } } } });
}

/* ------------------------------------------------------------ données à télécharger : des fichiers CSV, fabriqués ici, pour Excel en français */
const AVANT = [1, 2, 3, 4, 5, 6, 7].map((n) => `Prévu ${n === 1 ? "la veille" : n + " jours avant"} (m³/s)`), cellule = (v) => (v == null ? "" : typeof v === "number" ? String(v).replace(".", ",") : v);
function telecharger(nom, tete, lignes) { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\ufeff" + [tete, ...lignes].map((l) => l.map(cellule).join(";")).join("\r\n") + "\r\n"], { type: "text/csv;charset=utf-8" })); a.download = nom + ".csv"; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1e4); }
const quandCsv = (t) => [date(t, { day: "2-digit", month: "2-digit", year: "numeric" }), date(t, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }), new Date(t).toISOString().slice(0, 16) + "Z"], QUAND = ["Jour", "Heure de Paris", "Heure universelle"], jourCsv = (t) => date(t, { day: "2-digit", month: "2-digit", year: "numeric" }), net = (x) => (x == null ? null : +x.toPrecision(3));
async function fichierCsv(s, F, P, quoi, parHeure) {
  const nom = `${simple(entier(s)).replace(/ /g, "-")}-${{ prevision: "prevision-7-jours", mois: "dernier-mois" }[quoi] || (quoi.includes("-") ? "depuis-" + quoi.split("-")[0] : quoi)}-par-${parHeure ? "heure" : "jour"}`;
  if (quoi === "prevision") { const t0 = Date.parse(P.h0); return parHeure ? telecharger(nom, [...QUAND, "Prévu (m³/s)", "Bas de la fourchette", "Haut de la fourchette"], P.q.map((q, i) => [...quandCsv(t0 + i * HEURE), q, P.bas[i], P.haut[i]])) : telecharger(nom, ["Jour", "Prévu (m³/s)", "Débit habituel (m³/s)"], jours().map((j, i) => [jourCsv(midi(i + 1)), debitDe(s, i + 1), F.med[Math.round((Date.parse(j) - Date.parse(F.j0)) / JOUR)] ?? null])); }
  if (quoi === "mois") { const t0 = Date.parse(F.h0); let fin = F.q.length; while (fin && F.q[fin - 1] == null) fin--; return parHeure ? telecharger(nom, [...QUAND, "Mesuré (m³/s)"], F.q.slice(0, fin).map((q, i) => [...quandCsv(t0 + i * HEURE), q])) : telecharger(nom, ["Jour", "Mesuré (m³/s)", "Heures mesurées"], parJour(t0, F.q).map((x) => [jourCsv(x.j + 12 * HEURE), net(x.m), x.n])); }
  const [y0, y1] = quoi.split("-").map(Number), Y = []; for (let y = y0; y <= (y1 || y0); y++) Y.push(y); const A = (await Promise.all(Y.map((y) => heuresDe(s.code, y)))).filter(Boolean), K = [1, 2, 3, 4, 5, 6, 7], tete = s.err == null && !A.some((f) => f.prevu_j1) ? [] : AVANT, L = [];
  if (parHeure) { A.forEach((f) => { const t0 = Date.parse(f.debut), p = K.map((n) => f["prevu_j" + n] || []); f.mesure.forEach((m, i) => L.push([...quandCsv(t0 + i * HEURE), m, ...(tete.length ? p.map((v) => v[i] ?? null) : [])])); }); return telecharger(nom, [...QUAND, "Mesuré (m³/s)", ...tete], L); }
  const d = tete.length ? await passe(s.code) : null; A.forEach((f) => { const t0 = Date.parse(f.debut), G = [f.mesure, ...K.map((n) => f["prevu_j" + n] || [])].map((v) => new Map(parJour(t0, v).filter((x) => x.n >= 20).map((x) => [x.j, net(x.m)]))); for (let t = t0; t < t0 + f.mesure.length * HEURE; t = minuit(t + 36 * HEURE)) { const i = d ? Math.round((t + 12 * HEURE - Date.parse(d.j0 + "T12:00Z")) / JOUR) : -1, v = (k) => (d && i >= 0 ? d[k][i] : null); L.push([jourCsv(t + 12 * HEURE), v("mesure") ?? G[0].get(t) ?? null, ...(tete.length ? K.map((n) => (n === 1 || n === 3 || n === 7 ? v("p" + n) : null) ?? G[n].get(t) ?? null) : [])]); } });
  return telecharger(nom, ["Jour", "Mesuré (m³/s)", ...tete], L);
}
async function ouvrirDonnees(s, F, P) {
  const c = $("donnees"); if (!c.open || c.dataset.pret) return; c.dataset.pret = 1; let Y = []; try { Y = (await annees()).annees.filter((a) => F.bilan || a.fichier.endsWith(".json")).map((a) => a.annee); } catch (e) { /* pas d'historique par heure : il reste le mois et la prévision */ }
  if ($("donnees") !== c) return; const L = [P && ["Prévision des 7 prochains jours", "prevision"], F.q.some((x) => x != null) && ["Mesures du dernier mois", "mois"], Y.length > 1 && [`Mesuré et prévu, depuis ${Y[0]}`, `${Y[0]}-${Y[Y.length - 1]}`], ...Y.slice().reverse().map((y) => [`${F.bilan ? "Mesuré et prévu" : "Mesuré"}, ${y}`, "" + y])].filter(Boolean);
  c.querySelector(".cadre-table").innerHTML = `<table><thead><tr><th>Fichier CSV</th><th>Par heure</th><th>Par jour</th></tr></thead><tbody>${L.map(([t, q]) => `<tr><td>${t}</td>${[1, 0].map((p) => `<td><button type="button" class="lien" data-csv="${q}" data-pas="${p}" aria-label="${t}, ${p ? "par heure" : "par jour"}">Télécharger</button></td>`).join("")}</tr>`).join("")}</tbody></table>`;
  c.querySelectorAll("[data-csv]").forEach((b) => { b.onclick = async () => { b.disabled = true; try { await fichierCsv(s, F, P, b.dataset.csv, b.dataset.pas === "1"); } catch (e) { b.textContent = "Pas reçu, réessayez"; } b.disabled = false; }; });
}

/* ------------------------------------------------------------ navigation */
async function suivre(debut) {
  const h = decodeURIComponent(location.hash.slice(1)); if (/^t(=|$)/.test(h)) return ouvrirTableau(h.slice(2)); if (h === "p") return ouvrirPrecision(); quitterTableau();
  const v = h.slice(2), s = h.startsWith("s=") ? S.find((x) => x.code === v) : null, r = s ? R[s.riviere] : h.startsWith("r=") ? R[v] : null;
  if (etiquette) { carte.closeTooltip(etiquette); etiquette = null; }
  const avant = choix.r; choix = { r: r ? r.code : null, s: s ? s.code : null }; if (graph) { graph.destroy(); graph = null; } if (grapheAn) { grapheAn.destroy(); grapheAn = null; } annee = null;
  if (filtre != null && r) { filtre = null; $("legende").querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", "false")); }
  await bassin(r, s); if (choix.r !== (r ? r.code : null) || choix.s !== (s ? s.code : null)) return;      // un autre clic est arrivé pendant le chargement
  if (r && (!s || debut === true || avant !== choix.r || !carte.getBounds().contains(etendue(r, s)))) cadrer(r, s, debut !== true);      // d'une station à l'autre, la carte ne bouge que si le bassin dépasse
  $("france").hidden = !choix.r && carte.getZoom() <= carte.getMinZoom() + .35; peindre(); placer();
  $("choisi").hidden = !r; if (r) $("choisi").innerHTML = `<b>${html(s ? entier(s) : nomRiviere(r))}</b><span>${s ? (s.q == null || s.classe === -1 ? "" : debit(s.q) + " m³/s") : pluriel(r.s.length, "station")} ↓</span>`;      // au téléphone, la fiche est sous la carte
  if (s) await pageStation(s, r); else if (r) pageRiviere(r); else pageFrance();
  if (debut !== true) { const t = $("panneau").querySelector("h2"); if (t) t.focus({ preventScroll: true }); if (matchMedia("(max-width: 940px)").matches && $("panneau").getBoundingClientRect().top < 0) $("panneau").scrollIntoView({ block: "start" }); }      // la page reste sur la carte ; on ne remonte en haut de la fiche que si on était déjà plus bas, dans une liste
}
function etendue(r, s) {
  const z = fond.bassin && fond.bassin.code === cleBassin(r, s) ? fond.bassin.getBounds() : null; if (s && z) return L.latLngBounds([[s.lat, s.lon]]).extend(z);
  const b = L.latLngBounds(r.s.map((i) => [S[i].lat, S[i].lon])); if (traces[r.code]) b.extend(traces[r.code].getBounds()); if (z) b.extend(z); return b;
}
function cadrer(r, s, anime = true) {
  if (carte._animatingZoom) return void carte.once("zoomend", () => setTimeout(() => { if (choix.r === r.code && choix.s === (s ? s.code : null)) cadrer(r, s, anime); }));      // Leaflet ignore un cadrage demandé pendant un autre
  carte.fitBounds(etendue(r, s).pad(.06), { maxZoom: 9, padding: [24, 24], animate: anime });
}
const ligne = (s, sous, n) => {      // n : un jour prévu ; sans n, le débit mesuré
  const c = n ? classeDe(s, n) : s.classe, etat = n ? `${c < 0 ? "" : CLASSES[c] + " pour la saison, "}${jourLong(midi(n))}` : c === -1 ? (s.t ? "dernier relevé " + quand(Date.parse(s.t)) : "aucun relevé depuis un mois") : c < 0 ? "trop peu d'années pour comparer" : CLASSES[c] + " pour la saison";
  const val = n ? `${debit(debitDe(s, n))} m³/s<small>dernières 24 h : ${debit(surJour(s))}</small>` : `${debit(s.q)} m³/s${s.habituel == null ? "" : `<small>d'habitude ${debit(s.habituel)}</small>`}`;
  return `<li><button type="button" data-h="s=${s.code}"><i class="${ROND(c)}" style="--c:${COULEUR(c)}"></i><span><b>${html(sous ? entier(s) : s.ou)}</b><small>${etat}${NOTES[s.code] ? " · " + NOTES[s.code][0] : ""}${!n && souci(s)[0] ? " · " + souci(s)[0] : ""}</small></span><span class="val">${val}</span></button></li>`;
};
const relier = () => $("panneau").querySelectorAll("[data-h]").forEach((b) => { b.onclick = () => { location.hash = b.dataset.h; }; });

function pageFrance() {
  const V = S.filter((s) => s.classe >= 0), n = [0, 1, 2, 3, 4].map((c) => V.filter((s) => s.classe === c).length), bas = n[0] + n[1], haut = n[3] + n[4], sur10 = (x) => Math.round(10 * x / V.length), dit = (x) => (sur10(x) < 1 ? "moins d'une sur dix" : sur10(x) === 1 ? "une sur dix" : `${sur10(x)} sur 10`);
  const grandes = Object.values(R).map((r) => S[[...r.s].sort((a, b) => S[b].moyen - S[a].moyen).find((i) => S[i].classe !== -1) ?? r.s[0]]).sort((a, b) => b.moyen - a.moyen).slice(0, 8), hautes = V.filter((s) => s.classe >= 3 && s.habituel > 0).sort((a, b) => surJour(b) / b.habituel - surJour(a) / a.habituel).slice(0, 5);
  const montent = S.filter((s) => s.monte >= 1.5 && classeDe(s, s.pic) >= 3 && !souci(s)[0]).sort((a, b) => b.monte - a.monte).slice(0, 5);
  $("panneau").innerHTML = `<h2 tabindex="-1">La France aujourd'hui</h2><p class="sous-titre">Sur ${nb(V.length, 0)} stations de mesure, ${dit(bas)} ${sur10(bas) > 1 ? "ont" : "a"} moins d'eau que d'habitude à cette période, ${dit(haut)} en ${sur10(haut) > 1 ? "ont" : "a"} plus.</p><div class="bandes" role="img" aria-label="${n.map((x, c) => `${CLASSES[c]} : ${x}`).join(", ")}">${n.map((x, c) => (x ? `<i style="--c:var(--c${c});flex:${x}" title="${CLASSES[c]} : ${x}"></i>` : "")).join("")}</div>`
    + (montent.length ? `<h3>Vont monter le plus dans les ${jours().length} prochains jours</h3><ul class="liste">${montent.map((s) => ligne(s, true, s.pic)).join("")}</ul>` : "")
    + `<h3>Les plus gros débits, rivière par rivière</h3><ul class="liste">${grandes.map((s) => ligne(s, true)).join("")}</ul>` + (hautes.length ? `<h3>Les plus hautes par rapport à d'habitude</h3><ul class="liste">${hautes.map((s) => ligne(s, true)).join("")}</ul>` : ""); relier();
}
/* une station qui voit passer moins d'eau que la précédente, pourtant en amont */
const AIGUEBLANCHE = "Entre les deux, au barrage d'Aigueblanche, une partie de l'eau part dans une galerie jusqu'à la centrale électrique de Randens, sur l'Arc. L'Arc la rend à l'Isère plus bas, après Albertville.";
const CAUSES = {
  "W011001001>W030000301": AIGUEBLANCHE, "W011001001>W011001101": AIGUEBLANCHE,
  "H507104001>H507101002": "À Saint-Dizier, un canal prend de l'eau de la Marne pour remplir le lac du Der, surtout de novembre à juin. Le lac la rend à la rivière quand elle est basse."
};
/* une station dont le débit surprend, quoi que disent les autres */
const PRUDENCE = () => "Débit surestimé à la source : il s'écoule ici plus d'eau qu'il n'en tombe sur le bassin.";
const DURANCE = () => "Le barrage de Serre-Ponçon retient l'eau, puis une grande partie part dans un canal qui alimente des centrales électriques. Il n'en reste qu'une petite part dans le lit de la rivière, où se trouve la station.";
const NOTES = {
  V457001001: ["ancien lit du fleuve", "Pourquoi si peu d'eau à Bourg-Saint-Andéol ?", () => { const t = S.find((x) => x.code === "V720001002"); return `La station est sur le « Vieux Rhône », l'ancien lit du fleuve. Juste en amont, au barrage de Donzère, la plus grande partie de l'eau part dans le canal de Donzère-Mondragon, vers une centrale électrique. L'ancien lit garde surtout un débit minimum obligatoire, d'environ 75 m³/s. L'eau du canal revient plus bas${t && t.classe >= 0 ? ` : à Tarascon, il passe ${debit(t.q)} m³/s` : ""}.`; }],
  X051591001: ["eau détournée par un canal", "Pourquoi si peu d'eau à Valserres ?", DURANCE],
  X111501001: ["eau détournée par un canal", "Pourquoi si peu d'eau à Salignac ?", DURANCE],
  O654294001: ["mesure à prendre avec prudence", "Ce débit est-il fiable à Mirande ?", PRUDENCE],
  O622251001: ["mesure à prendre avec prudence", "Ce débit est-il fiable à Masseube ?", PRUDENCE]
};
const SOUCI = {
  trous: ([n, tot]) => ["relevés incomplets", n < 24 ? `Relevés incomplets : des mesures ${n} jours sur ${tot} seulement, le dernier mois.` : "Relevés incomplets : il manque plus de la moitié des heures du dernier mois."],
  fige: ([n], s) => [`même valeur depuis ${n} jours`, s.q > 0 ? `Même valeur depuis ${n} jours : l'appareil est peut-être bloqué, ou un barrage garde un débit constant.` : `Débit à zéro depuis ${n} jours : la rivière est à sec à cet endroit, ou l'appareil est bloqué.`],
  pause: ([n]) => [null, `Ce mois-ci, la valeur est restée la même pendant ${n} jours : l'appareil a peut-être été bloqué.`],
  arriere: () => [null, "Ici, l'appareil mesure parfois un débit négatif, comme si l'eau repartait en arrière. Ces heures-là ne sont pas affichées."]
};
const souci = (s) => (s.souci && SOUCI[s.souci[0]] ? SOUCI[s.souci[0]](s.souci.slice(1), s) : [null, null]);
const note = (s, ouvert) => (NOTES[s.code] ? `<details class="pourquoi"${ouvert ? " open" : ""}><summary>${html(NOTES[s.code][1])}</summary><p>${html(NOTES[s.code][2](s))}</p></details>` : "");
const baisses = (r) => { const L = r.s.slice(1).map((i, k) => [S[r.s[k]], S[i]]); Object.keys(CAUSES).forEach((k) => { const [u, v] = k.split(">").map((c) => S.find((s) => s.code === c)); if (u && v && u.riviere === r.code && !L.some(([a, b]) => a === u && b === v)) L.push([u, v]); }); return L.filter(([u, v]) => pourquoi(u, v)); };      // de l'amont vers l'aval : les stations où il passe moins d'eau que plus haut
/* le barrage entre les deux stations, nommé dans la phrase */
const leMur = (n) => {
  if (!n) return "un barrage"; const p = n[0].toLowerCase() + n.slice(1), a = (r) => r.test(n);
  if (a(/^barrages /i)) return "les " + p; if (a(/^(barrage|seuil|déversoir)\b/i)) return "le " + p; if (a(/^(usine|écluse)\b/i)) return "l'" + p; if (a(/^(prise|centrale|microcentrale|digue|chute)\b/i)) return "la " + p;
  return a(/^(lac|plan d'eau|moulin)\b/i) ? "le barrage du " + p : a(/^retenue\b/i) ? "le barrage de la " + p : a(/^étang\b/i) ? "le barrage de l'" + p : `le barrage « ${n} »`;
};
const mur = ([n, nom, h, q]) => { const t = `${leMur(nom)} (${taille([0, 0, 0, h, q])})`; return n > 1 ? `Entre les deux, il y a ${n} barrages de 5 m ou plus, qui peuvent retenir l'eau ou la détourner. Le plus haut : ${t}.` : `Entre les deux, il y a ${t}, qui peut retenir l'eau ou la détourner.`; };
function pourquoi(u, v, ouvert) {
  if (!u || !v || u.code.slice(0, 8) === v.code.slice(0, 8) || NOTES[u.code] || NOTES[v.code] || u.classe === -1 || v.classe === -1 || !(v.q < .95 * u.q)) return "";
  const cause = CAUSES[u.code + ">" + v.code], l = R[v.riviere].s, voisines = l[l.indexOf(v.i) - 1] === u.i, n = voisines ? v.sous : null, b = voisines && v.murs ? mur(v.murs) : "", souvent = n == null ? "" : ` Depuis ${D.annees[0]}, sur les jours mesurés aux deux stations, cela arrive ${n < 1 ? "moins d'un jour" : pluriel(n, "jour")} sur 100.`, h = Math.abs(Date.parse(u.t) - Date.parse(v.t)) / HEURE;
  const texte = cause ? cause + souvent : n >= 20 ? `C'est courant ici.${souvent} ${b || "En général, une partie de l'eau est prise entre les deux (centrale électrique, canal, arrosage), retenue par un barrage ou perdue dans le sol."}` : `Une hausse met des heures, parfois des jours, à descendre la rivière : elle est peut-être passée en amont sans être encore arrivée en aval. ${b || "Un barrage ou un canal peut aussi retenir de l'eau entre les deux."}${souvent}`;
  return `<details class="pourquoi"${ouvert ? " open" : ""}><summary>Pourquoi moins d'eau ${html(lieu(v))} qu'${html(lieu(u))} ?</summary><p>${html(v.ou)} est plus en aval, mais il y passe ${debit(v.q)} m³/s, contre ${debit(u.q)} ${html(lieu(u))}. ${texte}${h > 2 ? ` Les deux mesures n'ont pas été faites à la même heure : ${quand(Date.parse(v.t))} ${html(lieu(v))}, ${quand(Date.parse(u.t))} ${html(lieu(u))}.` : ""}</p></details>`;
}
/* dans la liste d'une rivière : le crochet du barrage entre deux stations, son nom au survol (ou au toucher) */
const crochet = (v) => { const [n, nom, h, q] = v.murs, t = `${nom || "Barrage"}, ${taille([0, 0, 0, h, q])}`, dit = n > 1 ? `${n} barrages de 5 m ou plus. Le plus haut : ${t}` : t; return `<li class="barre"><span tabindex="0" role="img" aria-label="${html(dit)}"><svg viewBox="0 0 18 10" width="18" height="10" aria-hidden="true"><path class="bord" d="M2 1.500V8h14V1.500"/><path d="M2 1.500V8h14V1.500"/></svg><span class="info">${html(dit)}</span></span></li>`; };
/* les jours à venir, station par station */
const pastille = (c) => `<i class="${ROND(c)}" style="--c:${COULEUR(c)}"${c < 0 ? "" : ` title="${CLASSES[c]} pour la saison"`}></i>`;
function semaine(r) {
  const L2 = r.s.map((i) => S[i]).filter((s) => s.prev || !D.prevision); if (!L2.length) return "";
  return `<h3>Prévision, jour par jour${FAUX()}</h3><div class="cadre-table haute"><table class="semaine"><thead><tr><th>Station</th>${jours().map((x, i) => `<th>${jourCourt(midi(i + 1))}</th>`).join("")}</tr></thead><tbody>${L2.map((s) => `<tr><td><button type="button" class="lien" data-h="s=${s.code}">${html(s.ou)}</button></td>${jours().map((x, i) => `<td>${classeDe(s, i + 1) === -3 ? "–" : pastille(classeDe(s, i + 1)) + debit(debitDe(s, i + 1))}</td>`).join("")}</tr>`).join("")}</tbody></table></div><p class="note">${D.prevision ? `Débit moyen de chaque jour, en m³/s. Prévision calculée ${quand(Date.parse(D.prevision.calcule))}.` : "Pas encore de prévision."}</p>`;
}
function pageRiviere(r) {
  const P = baisses(r), N = r.s.map((i) => S[i]).filter((s) => NOTES[s.code]), seul = P.length + N.length === 1;
  $("panneau").innerHTML = `<p class="fil"><button type="button" class="lien" data-h="">France</button></p><h2 tabindex="-1">${html(nomRiviere(r))}</h2><p class="sous-titre">${pluriel(r.s.length, "station")} de mesure${r.s.length > 1 ? ", de la source vers la mer" : ""}. Choisissez une station pour voir sa courbe et ses prévisions.</p>${texteBassin(r)}`
    + `<div style="margin-top:14px">${r.s.length > 1 ? '<span class="sens">amont ↓</span>' : ""}<ul class="liste${r.s.length > 1 ? " descente" : ""}">${r.s.map((i, k) => (k && S[i].murs ? crochet(S[i]) : "") + ligne(S[i])).join("")}</ul>${r.s.length > 1 ? '<span class="sens">aval</span>' : ""}</div>` + semaine(r) + N.map((s) => note(s, seul)).join("") + P.map(([u, v]) => pourquoi(u, v, seul)).join(""); relier();
}
async function pageStation(s, r) {
  const t = s.t ? Date.parse(s.t) : null, k = r.s.indexOf(s.i), am = S[r.s[k - 1]], av = S[r.s[k + 1]], ev = s.ev24, vieux = s.classe === -1;
  $("panneau").innerHTML = `<p class="fil"><button type="button" class="lien" data-h="">France</button> › <button type="button" class="lien" data-h="r=${r.code}">${html(nomRiviere(r))}</button></p><h2 tabindex="-1">${html(entier(s))}</h2><p class="sous-titre">${[s.lieu, s.dep, s.surface && `reçoit l'eau de ${nb(s.surface, 0)} km²`].filter(Boolean).map(html).join(" · ")}</p>${texteBassin(r, s)}`
    + (t ? `<dl class="tuiles"><div style="--c:${COULEUR(s.classe)}"><dt>${vieux ? "Dernier débit mesuré" : "Débit mesuré"}</dt><dd>${debit(s.q)}<small>m³/s</small><span class="sous">${quand(t)}<br>soit ${litres(s.q)}</span></dd></div><div><dt>D'habitude à cette période</dt><dd>${debit(s.habituel)}<small>${s.habituel == null ? "" : "m³/s"}</small>${s.habituel == null ? '<span class="sous">trop peu d\'années de mesures</span>' : ""}</dd></div><div><dt>Depuis 24 heures</dt><dd>${ev == null ? "–" : (ev > 0 ? "+" : ev < 0 ? "−" : "") + nb(Math.abs(ev), 0) + "\u00a0%"}</dd></div></dl>` : "") + '<div id="suite"><p class="attente">Chargement de la courbe…</p></div>'
    + (am || av ? `<div class="voisines">${am ? `<button type="button" class="lien" data-h="s=${am.code}">← En amont : ${html(am.ou)}</button>` : ""}${av ? `<button type="button" class="lien" data-h="s=${av.code}">En aval : ${html(av.ou)}\u00a0→</button>` : ""}</div>` : "") + note(s, true) + baisses(r).filter(([u, v]) => u === s || v === s).map(([u, v]) => pourquoi(u, v, v === s)).join(""); relier();
  let F; try { F = await fiche(s.code); await Promise.resolve(window.Chart || script()); } catch (e) { if (choix.s === s.code) $("suite").innerHTML = '<p class="attente">La courbe n\'a pas pu être chargée. Rechargez la page.</p>'; return; }
  if (choix.s !== s.code) return; retour = { s, F, P: D.prevision && F.prev ? F.prev : null }; suite();
}
/* la fiche d'une station : le même fichier que l'API publique (api/v1), avec des noms plus courts */
const API = "api/v1/", court = (a) => { const h = a.habituel, c = a.comparaison, p = a.prevision, b = a.precision; return { code: a.code, h0: a.mesures.debut, q: a.mesures.debit, j0: h.debut, b10: h.p10, bas: h.p25, med: h.mediane, haut: h.p75, h90: h.p90, part: c.jours_plus_bas_pct, min: c.min, max: c.max, an: c.depuis > D.annees[0] ? c.depuis : undefined,
  prev: p && { h0: p.debut, q: p.debit, bas: p.bas, haut: p.haut }, bilan: b && { du: b.du, au: b.au, ...("publiees_depuis" in b ? { direct: b.publiees_depuis } : {}), h: b.echeances.map((e) => e && [e.jours_compares, e.erreur_pct, e.erreur_m3s, e.jours_rates, e.dans_fourchette_pct, e.tres_hautes_eaux, e.annoncees, e.annoncees_a_tort, e.erreur_dernier_debit_repete_pct, e.nse, e.nse_dernier_debit_repete]) } }; };
async function fiche(c) { return court(await json(`${EXEMPLE ? "data_exemple/" : ""}${API}station/${c}.json`)); }
const script = () => new Promise((ok, ko) => { const e = document.createElement("script"); e.src = "https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.1/chart.umd.min.js"; e.integrity = "sha512-CQBWl4fJHWbryGE+Pc7UAxWMUMNMWzWxF4SQo9CgkJIN1kx6djDQZjh3Y8SZ1d+6I+1zze6Z7kHXO7q3UyZAWw=="; e.crossOrigin = "anonymous"; e.onload = ok; e.onerror = ko; document.head.append(e); });

/* ------------------------------------------------------------ courbe d'une station */
function suite() {
  const { s, F, P } = retour, d = date(Date.parse(D.jour + "T12:00Z"), { day: "numeric", month: "long" }), mes = F.q.some((x) => x != null), hab = F.med.some((x) => x != null);
  const phrase = s.classe < 0 ? "" : `<p class="etat"><i class="rond" style="--c:${COULEUR(s.classe)}"></i><span><b>${CLASSES[s.classe][0].toUpperCase() + CLASSES[s.classe].slice(1)} pour la saison.</b> ${s.j24 == null ? "" : `En moyenne ${debit(s.j24)} m³/s ces dernières 24 heures : `}${((x) => (s.j24 == null ? x[0].toUpperCase() + x.slice(1) : x))(F.part >= 50 ? `plus d'eau que ${F.part} jours sur 100` : `moins d'eau que ${100 - F.part} jours sur 100`)} autour du ${d}, depuis ${F.an || D.annees[0]}.</span></p>`;
  $("suite").innerHTML = phrase + (souci(s)[1] ? `<p class="souci">${html(souci(s)[1])}</p>` : "") + prevision(P, s) + (mes ? `<div class="graph-tete"><h3>${P ? "Mesuré, puis prévu" : "Débit mesuré, heure par heure"}</h3><div class="segments" role="group" aria-label="Durée affichée">${[[7, "7 jours"], [30, "1 mois"]].map(([n, t]) => `<button type="button" data-n="${n}" aria-pressed="${periode === n}">${t}</button>`).join("")}</div></div><div class="graphique"><canvas id="courbe" role="img" aria-label="Courbe du débit de ${html(entier(s))}"></canvas></div>`
    + `<p class="cles"><span style="--c:var(--mesure)">mesuré</span>${P ? '<span style="--c:var(--eau)">prévu</span><span style="--c:var(--eau-clair);--e:10px">fourchette, 8 fois sur 10</span>' : ""}${hab ? '<span class="tirets" style="--c:var(--habituel-trait)">habituel</span><span style="--c:var(--habituel);--e:10px">normal (un jour sur deux)</span><span style="--c:var(--habituel-large);--e:10px">courant (8 jours sur 10)</span>' : ""}</p>${F.q.slice(F.q.findIndex((x) => x != null), F.q.findLastIndex((x) => x != null)).includes(null) ? '<p class="note">Un blanc dans la courbe : aucun relevé pendant plus de 6 heures.</p>' : ""}<details><summary>Les chiffres, jour par jour</summary><div class="cadre-table" id="chiffres"></div><p class="note"><a href="https://api.previsions-energie.workers.dev/rivers/v1/station/${s.code}.json">Toutes les données de cette station</a> (<a href="api/">API</a>)</p></details>` : '<p class="attente">Aucun relevé reçu depuis un mois pour cette station.</p>') + bilanStation(F.bilan) + `<details id="donnees"><summary>Télécharger les données</summary><div class="cadre-table haute"></div><p class="note">Débits en m³/s ; les fichiers s'ouvrent dans Excel.${F.bilan ? " Case vide : pas de mesure à l'heure, ainsi du 12 mai au 26 novembre 2026." : ""} Pour un programme : <a href="api/">l'API</a>.</p></details>`; $("donnees").ontoggle = () => ouvrirDonnees(s, F, P); if ($("passe")) $("passe").ontoggle = () => ouvrirPasse(s);
  $("suite").querySelectorAll("[data-n]").forEach((b) => { b.onclick = () => { periode = +b.dataset.n; $("suite").querySelectorAll("[data-n]").forEach((x) => x.setAttribute("aria-pressed", x === b)); dessiner(); }; });
  if (mes) { dessiner(); $("chiffres").innerHTML = tableau(F, P); }
}
function parJour(h0, v) { const G = new Map(); v.forEach((x, i) => { if (x == null) return; const j = minuit(h0 + i * HEURE), g = G.get(j) || []; g.push(x); G.set(j, g); }); return [...G].map(([j, g]) => ({ j, n: g.length, m: g.reduce((a, b) => a + b, 0) / g.length, bas: Math.min(...g), haut: Math.max(...g) })); }
/* les 7 jours à venir : « samedi 2 » sur une ligne, le débit et son unité ; au téléphone, « sam. 2 » */
function prevision(P, s) {
  const unJour = (n) => `<div><small><span class="long">${date(midi(n), { weekday: "long", day: "numeric" })}</span><span class="bref">${jourCourt(midi(n))}</span></small><b>${debit(debitDe(s, n))} <span>m³/s</span></b>${classeDe(s, n) === -3 ? "" : pastille(classeDe(s, n))}</div>`;
  return `<h3>Prévision${FAUX()}</h3><div class="prevu"><div class="jours">${jours().map((x, i) => unJour(i + 1)).join("")}</div></div><p class="note">${P ? `Débit moyen de la journée. Calculé ${quand(Date.parse(D.prevision.calcule))}.` : D.prevision ? "Pas de prévision à cette station." : "Pas encore de prévision."}</p>`;
}
function tableau(F, P) {
  const L = parJour(Date.parse(F.h0), F.q).filter((x) => x.n >= 12).map((x) => ({ ...x, q: "mesuré" })).concat(P ? parJour(Date.parse(P.h0), P.q).filter((x) => x.n >= 12).map((x) => ({ ...x, q: "prévu" })) : []).reverse();
  return `<table><thead><tr><th>Jour</th><th></th><th>Moyenne</th><th>Plus bas</th><th>Plus haut</th></tr></thead><tbody>${L.map((x) => `<tr><td>${date(x.j + 12 * HEURE, { weekday: "short", day: "numeric", month: "short" })}</td><td>${x.q}</td><td>${debit(x.m)}</td><td>${debit(x.bas)}</td><td>${debit(x.haut)}</td></tr>`).join("")}</tbody></table><p class="note">En m³/s ; plus bas et plus haut des moyennes de chaque heure.</p>`;
}
function dessiner() {
  if (!retour || !$("courbe")) return; const { F, P } = retour; if (graph) graph.destroy();
  const h0 = Date.parse(F.h0), der = F.q.findLastIndex((x) => x != null), t1 = h0 + (der + 1) * HEURE, tp = P ? Date.parse(P.h0) : null, x1 = P ? tp + P.q.length * HEURE : Math.max(t1, Date.parse(D.mesure)), x0 = Math.max(h0, (P ? tp : x1) - periode * JOUR);
  /* chaque moyenne est placée au milieu de son heure */
  const pts = (a, d0) => a.map((y, i) => ({ x: d0 + (i + .5) * HEURE, y })).filter((p) => p.x >= x0), j0 = Date.parse(F.j0 + "T12:00Z"), hab = (a) => a.map((y, i) => ({ x: j0 + i * JOUR, y })).filter((p) => p.x >= x0 - JOUR && p.x <= x1 + JOUR), mes = pts(F.q.slice(0, der + 1), h0);
  const trait = { pointRadius: 0, pointHitRadius: 0, borderWidth: 2, tension: 0 }, muet = { ...trait, borderWidth: 0 }, ds = [{ ...muet, data: hab(F.h90), fill: false }, { ...muet, data: hab(F.b10), fill: "-1", backgroundColor: css("--habituel-large") }, { ...muet, data: hab(F.haut), fill: false }, { ...muet, data: hab(F.bas), fill: "-1", backgroundColor: css("--habituel") }, { ...trait, data: hab(F.med), borderColor: css("--habituel-trait"), borderWidth: 1.5, borderDash: [5, 4] }];
  if (P) ds.push({ ...muet, data: pts(P.haut, tp), fill: false }, { ...muet, data: pts(P.bas, tp), fill: "-1", backgroundColor: css("--eau-clair") }, { ...trait, nom: "prévu", data: pts(P.q, tp), borderColor: css("--eau"), borderWidth: 2.5 });
  ds.push({ ...trait, nom: "mesuré", data: mes, borderColor: css("--mesure"), spanGaps: false });
  /* la bande large peut monter bien au-dessus de la courbe : on la laisse sortir du cadre plutôt que d'écraser la courbe */
  const plafond = (d) => d.reduce((m, p) => (p.y > m ? p.y : m), 0), utile = 1.4 * Math.max(plafond(mes), plafond(hab(F.haut)), P ? plafond(pts(P.haut, tp)) : 0), rond = 10 ** Math.floor(Math.log10(utile || 1)), yMax = utile > 0 && plafond(hab(F.h90)) > utile ? [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((x) => x * rond >= utile * .999) * rond : undefined;
  const etroit = $("courbe").parentNode.clientWidth < 480, nj = (x1 - x0) / JOUR, pas = Math.max(1, Math.ceil(nj / (etroit ? 5 : 8))), ticks = []; for (let m = minuit(x1), i = 0; m >= x0; m = minuit(m - 12 * HEURE), i++) if (i % pas === 0) ticks.unshift({ value: m });
  const proche = (a, t0, x) => { const i = Math.floor((x - t0) / HEURE); return i >= 0 && i < a.length ? a[i] : null; };
  const reticule = { id: "reticule", afterEvent(c, a) { const e = a.event; c.$x = e.type === "mouseout" || !a.inChartArea ? null : e.x; a.changed = true; }, afterDraw(c) {
    const g = c.ctx, A = c.chartArea, X = c.scales.x, Y = c.scales.y; g.save();
    if (EXEMPLE && P) { g.globalAlpha = .16; g.fillStyle = "#c8282f"; g.font = `800 ${Math.min(74, A.width / 6)}px Helvetica, Arial, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("EXEMPLE", (A.left + A.right) / 2, (A.top + A.bottom) / 2); g.globalAlpha = 1; }
    if (P) { const x = X.getPixelForValue(tp); g.strokeStyle = css("--muted"); g.setLineDash([2, 3]); g.beginPath(); g.moveTo(x, A.top); g.lineTo(x, A.bottom); g.stroke(); g.setLineDash([]); }
    if (c.$x != null) {
      const t = X.getValueForPixel(c.$x), fut = P && t >= tp, v = fut ? proche(P.q, tp, t) : proche(F.q, h0, t), hr = Math.floor(t / HEURE) * HEURE, m = F.med[Math.round((t - j0) / JOUR)], xc = X.getPixelForValue(hr + HEURE / 2);
      const l = [`${jourCourt(hr)} ${date(hr, { month: "short" })}, ${heure(hr).replace(" h 00", " h")}`, v == null ? "pas de relevé" : `${debit(v)} m³/s ${fut ? "prévus" : "mesurés"}`]; if (fut && v != null) l.push(`entre ${debit(proche(P.bas, tp, t))} et ${debit(proche(P.haut, tp, t))}`); if (m != null) l.push(`d'habitude ${debit(m)}`);
      g.strokeStyle = css("--muted"); g.lineWidth = 1; g.beginPath(); g.moveTo(xc, A.top); g.lineTo(xc, A.bottom); g.stroke(); if (v != null) { g.fillStyle = css(fut ? "--eau" : "--mesure"); g.strokeStyle = css("--surface"); g.lineWidth = 2; g.beginPath(); g.arc(xc, Y.getPixelForValue(v), 5, 0, 7); g.fill(); g.stroke(); }
      const f = (i) => `${i === 1 ? "700 13px" : "12px"} "Helvetica Neue", Helvetica, Arial, sans-serif`, w = Math.max(...l.map((x, i) => { g.font = f(i); return g.measureText(x).width; })) + 20, h = l.length * 17 + 12, bx = xc + 12 + w > A.right ? Math.max(A.left, xc - 12 - w) : xc + 12, by = A.top + 4;
      g.fillStyle = css("--surface"); g.strokeStyle = css("--border"); g.lineWidth = 1; g.beginPath(); g.roundRect(bx, by, w, h, 10); g.fill(); g.stroke(); g.textAlign = "left"; g.textBaseline = "alphabetic"; l.forEach((x, i) => { g.font = f(i); g.fillStyle = css(i === 1 ? "--ink" : "--ink-2"); g.fillText(x, bx + 10, by + 19 + i * 17); });
    } g.restore(); } };
  graph = new Chart($("courbe"), { type: "line", data: { datasets: ds }, plugins: [reticule], options: { responsive: true, maintainAspectRatio: false, animation: false, parsing: false, normalized: true, events: ["mousemove", "mouseout", "touchstart", "touchmove"], plugins: { legend: { display: false }, tooltip: { enabled: false } }, hover: { mode: null },
    scales: { x: { type: "linear", min: x0, max: x1, grid: { color: css("--grid") }, border: { display: false }, afterBuildTicks: (a) => { a.ticks = ticks; }, ticks: { color: css("--muted"), autoSkip: false, maxRotation: 0, callback: (v) => jourMois(v) } }, y: { beginAtZero: true, max: yMax, grid: { color: css("--grid") }, border: { display: false }, ticks: { color: css("--muted"), maxTicksLimit: 6, callback: (v) => debit(v) }, title: { display: true, text: "m³/s", color: css("--muted") } } } } });
}

document.addEventListener("DOMContentLoaded", depart);
