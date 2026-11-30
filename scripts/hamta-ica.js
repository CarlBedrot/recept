// Hämtar receptförslag från ica.se till ica.json.
// ICA har inget öppet API och blockerar enkla anrop, så vi läser sidorna med en riktig
// (huvudlös) webbläsare och plockar ut receptets schema.org-data (JSON-LD).
// Kör: node scripts/hamta-ica.js   (kräver Playwright + Chromium)
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");

// [id, namn, sidor på ica.se, max antal kandidater, extra kategorier receptet också hör till]
// Kategorier i BARA_MAT tar bara med huvudrätter/maträtter (inga drycker, såser, godis eller desserter).
const BARA_MAT = new Set(["vego", "vegan", "vegopasta"]);
// Spärr: kött/fisk utan vegetariskt alternativ på samma rad = inte vegetariskt
const KÖTT = /\b(kyckling|kött|köttfärs|nötfärs|fläskfärs|blandfärs|fläsk|bacon|korv|skinka|lax|torsk|fisk|räkor|tonfisk|biff(?!tomat)|lamm|kalkon|ansjovis|sardell|kassler|chorizo|salami|pancetta|prosciutto)/i;
const VEGO_OK = /\beller\b|vego|vegetarisk|växtbaserad|quorn|soja|vegansk|oumph|fisksås/i;
const VEGO_KATS = new Set(["vego", "vegan", "vegopasta"]);
const INTE_MAT_NAMN = /sås\b|senap\b|knäck|godis|fudge|kola\b|dressing/i;
const INTE_MAT = /dryck|drink|godis|efterrätt|dessert|fika|bakverk|kaka|sås|dressing|tillbehör|bröd|frukost|mellanmål|snacks|plockmat/i;
const V = "/recept/vegetarisk/";
const KATEGORIER = [
  ["vego", "Vegetariskt", [V + "middag/", V + "huvudratt/", V + "gryta/", V + "wok/", V + "soppa/", V, V + "linser/", V + "sallad/", V + "paj/", V + "indisk/", V + "asiatisk/", V + "italiensk/", V + "tex-mex/", V + "pizza/", V + "gratang/", V + "biffar/", V + "burgare/", V + "risotto/", V + "curry/", V + "bonor/", V + "halloumi/", V + "tofu/", V + "svamp/"], 220],
  ["vegan", "Veganskt", ["/recept/vegan/", "/recept/vegan/vegetarisk/"], 40, ["vego"]],
  ["vegopasta", "Vegopasta", [V + "pasta/", V + "lasagne/", V + "gnocchi/", V + "spaghetti/"], 50, ["vego"]],
  ["middag", "Middag", ["/recept/middag/", "/recept/vardag/", "/recept/huvudratt/"], 50],
  ["snabbt", "Snabbt", ["/recept/under-30-minuter/", "/recept/snabb/", "/recept/enkel/"], 50],
  ["kyckling", "Kyckling", ["/recept/kyckling/"], 24],
  ["fisk", "Fisk", ["/recept/fisk/", "/recept/lax/"], 40],
  ["fars", "Färs", ["/recept/kott/fars/"], 24],
  ["pasta", "Pasta", ["/recept/pasta/"], 24],
  ["asiatiskt", "Asiatiskt", ["/recept/asiatisk/", "/recept/wok/", "/recept/indisk/"], 50],
  ["italienskt", "Italienskt", ["/recept/italiensk/", "/recept/pizza/"], 40],
  ["texmex", "Tex-mex", ["/recept/tacos/"], 24],
  ["soppa", "Soppa", ["/recept/soppa/"], 24],
  ["gryta", "Gryta", ["/recept/gryta/"], 24],
  ["sallad", "Sallad", ["/recept/sallad/"], 24],
  ["paj", "Paj", ["/recept/paj/"], 24],
  ["lunch", "Lunch", ["/recept/snabb/lunch/"], 24],
  ["husman", "Husman", ["/recept/husmanskost/"], 24],
  ["frukost", "Frukost", ["/recept/frukost/"], 20],
  ["bakverk", "Bakat", ["/recept/bakverk/"], 24],
  ["efterratt", "Efterrätt", ["/recept/efterratt/"], 20],
];
const BAS = "https://www.ica.se";
const sov = ms => new Promise(r => setTimeout(r, ms));

function minuter(iso) {
  const m = /PT(?:(\d+)H)?(?:(\d+)M)?/.exec(iso || "");
  return m ? (+m[1] || 0) * 60 + (+m[2] || 0) : 0;
}
function steg(instr) {
  const ut = [];
  (function gå(x) {
    if (!x) return;
    if (typeof x === "string") return x.split(/\n+/).forEach(s => s.trim() && ut.push(s.trim()));
    if (Array.isArray(x)) return x.forEach(gå);
    if (x.itemListElement) return gå(x.itemListElement);
    if (x.text) ut.push(String(x.text).trim());
  })(instr);
  return ut;
}
const tal = s => { const m = /([\d.,]+)/.exec(s || ""); return m ? Math.round(parseFloat(m[1].replace(",", "."))) : null; };
const städa = s => String(s || "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();

(async () => {
  const webbläsare = await chromium.launch();
  const sida = await webbläsare.newPage({ locale: "sv-SE" });
  const länkar = new Map(); // url -> [kategorier]

  for (const [id, , sidor, max, extra = []] of KATEGORIER) {
    const valda = [];
    for (const url of sidor) {
      if (valda.length >= max) break;
      try {
        const svar = await sida.goto(BAS + url, { waitUntil: "domcontentloaded", timeout: 45000 });
        await sida.waitForTimeout(1500);
        if (svar.status() !== 200) { console.warn("Hoppar över", url, svar.status()); continue; }
        const hittade = await sida.$$eval('a[href*="/recept/"]', as =>
          [...new Set(as.map(a => a.href.split("?")[0]).filter(h => /-\d{3,}\/?$/.test(h)))]);
        for (const h of hittade) if (valda.length < max && !valda.includes(h)) valda.push(h);
        console.log(url, hittade.length, "recept");
      } catch (e) { console.warn("Fel på", url, e.message); }
      await sova(700);
    }
    valda.forEach(h => länkar.set(h, [...new Set([...(länkar.get(h) || []), id, ...extra])]));
  }

  const recept = [];
  for (const [url, kats] of länkar) {
    try {
      const svar = await sida.goto(url, { waitUntil: "domcontentloaded", timeout: 45000 });
      if (svar.status() !== 200) { console.warn(svar.status(), url); continue; }
      const block = await sida.$$eval('script[type="application/ld+json"]', s => s.map(x => x.textContent));
      let r = null;
      for (const b of block) {
        try {
          const j = JSON.parse(b);
          r = [].concat(j["@graph"] || j).find(x => [].concat(x["@type"]).includes("Recipe"));
          if (r) break;
        } catch (e) {}
      }
      if (!r || !r.recipeIngredient || !r.recipeInstructions) { console.warn("Ingen receptdata:", url); continue; }
      const typ = [].concat(r.recipeCategory || []).join(",");
      if (kats.every(k => BARA_MAT.has(k)) && !/huvudrätt|middag|lunch/i.test(typ) && (INTE_MAT.test(typ) || INTE_MAT_NAMN.test(r.name || ""))) { console.log("– hoppar över (" + typ + "):", städa(r.name)); continue; }
      let katsUt = kats;
      if (kats.some(k => VEGO_KATS.has(k)) && r.recipeIngredient.some(i => KÖTT.test(i) && !VEGO_OK.test(i))) {
        katsUt = kats.filter(k => !VEGO_KATS.has(k));
        console.log("– inte vegetariskt:", städa(r.name));
        if (!katsUt.length) continue;
      }
      const idm = /-(\d+)\/?$/.exec(url);
      const n = r.nutrition || {};
      recept.push({
        id: idm[1],
        title: städa(r.name),
        desc: städa(r.description),
        img: [].concat(r.image || [])[0] ? String([].concat(r.image)[0].url || [].concat(r.image)[0]) : "",
        url,
        rating: r.aggregateRating ? Math.round(r.aggregateRating.ratingValue * 10) / 10 : null,
        votes: r.aggregateRating ? r.aggregateRating.reviewCount || r.aggregateRating.ratingCount || 0 : 0,
        min: minuter(r.totalTime || r.cookTime),
        yield: städa([].concat(r.recipeYield || [])[0] || ""),
        kcal: tal(n.calories), protein: tal(n.proteinContent), fat: tal(n.fatContent), carbs: tal(n.carbohydrateContent),
        typ,
        cats: katsUt,
        ing: r.recipeIngredient.map(städa).filter(Boolean),
        steps: steg(r.recipeInstructions),
      });
      console.log("✓", recept.at(-1).title);
    } catch (e) { console.warn("Fel på", url, e.message); }
    await sova(500);
  }
  await webbläsare.close();

  if (recept.length < 100) { console.error("För få recept hämtade (" + recept.length + "), skriver inte över ica.json"); process.exit(1); }
  const ut = { updated: new Date().toISOString().slice(0, 10), categories: KATEGORIER.map(([id, namn]) => ({ id, namn })), recipes: recept };
  fs.writeFileSync(path.join(__dirname, "..", "ica.json"), JSON.stringify(ut));
  console.log("Klart:", recept.length, "recept");
})();

async function sova(ms) { return sov(ms); }
