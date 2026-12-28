"use strict";
const $ = (id) => document.getElementById(id), BASE = "https://api.previsions-energie.workers.dev/rivers/v1/", html = (t) => String(t).replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
const simple = (t) => String(t ?? "").toLowerCase().replace(/œ/g, "oe").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const nb = (x) => (x == null ? "–" : x.toLocaleString("fr-FR", { maximumSignificantDigits: 3 }));
let L = null, code = "V300002002", langue = "python";

/* mode nuit : le même réglage que sur la carte */
function theme(n) { document.documentElement.dataset.theme = n; $("theme").setAttribute("aria-pressed", n === "dark"); }
try { theme(localStorage.getItem("theme_rivieres") || "light"); } catch (e) { theme("light"); }
$("theme").onclick = () => { const n = document.documentElement.dataset.theme === "dark" ? "light" : "dark"; theme(n); try { localStorage.setItem("theme_rivieres", n); } catch (e) { /* sans effet */ } };

const EXEMPLES = {
  python: (c) => `import requests

url = "${BASE}station/${c}.json"
station = requests.get(url, timeout=30).json()

print(station["riviere"], "à", station["lieu"])
print(station["debit"], "m3/s le", station["heure"])

# les 30 derniers jours, heure par heure
import pandas as pd
m = station["mesures"]
debits = pd.Series(m["debit"], pd.date_range(m["debut"], periods=len(m["debit"]), freq="h"))
print(debits.tail())`,
  js: (c) => `const url = "${BASE}station/${c}.json";
const station = await (await fetch(url)).json();

console.log(station.riviere, "à", station.lieu);
console.log(station.debit, "m3/s le", station.heure);

// les 30 derniers jours, heure par heure
const debut = Date.parse(station.mesures.debut);
const debits = station.mesures.debit.map((q, i) => ({ heure: new Date(debut + i * 3600000), q }));
console.log(debits.slice(-5));`,
  r: () => `# toutes les stations dans un tableau
stations <- read.csv("${BASE}stations.csv")

# les stations très hautes pour la saison
subset(stations, etat == "tres_haut", select = c(riviere, lieu, debit, debit_habituel))`
};
function ecrireCode() { $("code").textContent = EXEMPLES[langue](code); document.querySelectorAll("[data-l]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.l === langue)); }
document.querySelectorAll("[data-l]").forEach((b) => { b.onclick = () => { langue = b.dataset.l; ecrireCode(); }; });
async function copier(b, t) { try { await navigator.clipboard.writeText(t); b.textContent = "Copié"; } catch (e) { b.textContent = "Copie refusée"; } setTimeout(() => { b.textContent = "Copier"; }, 1500); }
$("copier-code").onclick = () => copier($("copier-code"), $("code").textContent);

/* trouver sa station */
const ou = (l) => (/^Les? /.test(l) ? l.replace(/^Le(s?) /, "au$1 ").replace("aus ", "aux ") : "à " + l);      // « au Pian-Médoc », « aux Sorinières »
function montrer(R, titre, n = 0) {
  $("choix").innerHTML = `<h2>${html(titre)}</h2>` + (R.length ? `<div class="adresses">${R.map((s) => `<div><span><b>${html(s.riviere)} ${html(ou(s.lieu))}</b><small>${html([s.departement, nb(s.debit) + " m³/s"].filter(Boolean).join(", "))}</small></span><a href="${BASE}station/${s.code}.json"><code>station/${s.code}.json</code></a><button type="button" data-c="${s.code}">Copier</button></div>`).join("")}</div>` : '<p class="note">Essayez un autre nom de rivière ou de ville.</p>') + (n > R.length ? `<p class="note">Les ${R.length} plus gros débits. Précisez votre recherche pour voir les autres.</p>` : "");
  $("choix").querySelectorAll("[data-c]").forEach((b) => { b.onclick = () => { code = b.dataset.c; ecrireCode(); copier(b, `${BASE}station/${code}.json`); }; });
}
/* d'abord la rivière du nom cherché, puis la ville, puis le département */
const rang = (s, m) => { const dans = (t) => m.some((y) => (" " + simple(t)).includes(" " + y)); return dans(s.riviere) ? 0 : dans([s.lieu, s.commune].join(" ")) ? 1 : 2; };
/* une ville sans station : les plus gros débits à moins de 25 km, sinon les stations les plus proches */
let villes = null;
async function autour(q) {
  if (!villes) { try { villes = (await (await fetch("../data/reperes.json")).json()).villes; } catch (e) { return null; } }
  const sans = (t) => simple(t).replace(/^(l|le|la|les) (?=.)/, ""), v = villes.map((x) => [x, sans(x[0])]).filter((x) => x[1].startsWith(sans(q))).sort((a, b) => (b[1] === sans(q)) - (a[1] === sans(q)) || b[0][3] - a[0][3])[0]; if (!v) return null;
  const P = L.filter((s) => s.debit != null).map((s) => ({ s, km: 111.2 * Math.hypot(s.latitude - v[0][2], (s.longitude - v[0][1]) * Math.cos(v[0][2] * Math.PI / 180)) })).sort((a, b) => a.km - b.km), pres = P.filter((x) => x.km < 25);
  return { ville: v[0][0], exact: v[1] === sans(q), R: (pres.length > 2 ? pres.sort((a, b) => b.s.debit - a.s.debit) : P).slice(0, 5).map((x) => x.s) };
}
async function chercher() {
  if (!L) return; const t = simple($("cherche").value).replace(/\bst\b/g, "saint").replace(/\bste\b/g, "sainte"), m = t.split(" ").filter(Boolean); if (!m.length) return montrer(L.filter((s) => s.code === "V300002002"), "Par exemple, le Rhône à Lyon");
  let R = L.filter((s) => m.every((x) => (" " + s.cle).includes(" " + x))).sort((a, b) => rang(a, m) - rang(b, m) || (b.debit ?? -1) - (a.debit ?? -1)), n = R.length, titre = n ? `${n} station${n > 1 ? "s" : ""}` : "Aucune station";
  if (t.length > 2 && !R.some((s) => [s.riviere, s.lieu, s.commune].some((x) => simple(x || "").replace(/^(l|le|la|les) (?=.)/, "").replace(/\bst\b/g, "saint") === t.replace(/^(l|le|la|les) (?=.)/, "")))) { const v = await autour(t); if (simple($("cherche").value).replace(/\bst\b/g, "saint").replace(/\bste\b/g, "sainte") !== t) return; if (v && (!n || v.exact)) { R = v.R; n = R.length; titre = `Autour de ${v.ville}`; } }
  montrer(R.slice(0, 8), titre, n); if (R.length) { code = R[0].code; ecrireCode(); }
}
$("cherche").oninput = chercher; ecrireCode();
(async () => {
  try {
    const d = await (await fetch("v1/stations.json")).json(); L = d.stations; L.forEach((s) => { s.cle = simple([s.riviere, s.lieu, s.commune, s.departement, s.code].join(" ")); });
    $("surtitre").textContent = `Sans clé, sans inscription. Mesures jusqu'au ${new Date(d.mesures_jusqu_a).toLocaleString("fr-FR", { timeZone: "Europe/Paris", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" })}`; chercher();
  } catch (e) { $("choix").innerHTML = '<p class="attente">La liste des stations n\'a pas pu être chargée. Rechargez la page.</p>'; }
})();
