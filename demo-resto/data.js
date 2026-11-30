// Données de la démo restaurant (stockées dans le navigateur, aucune base de données)
var DEMO_KEY = 'qrguide_demo_resto_v1';
var DEMO_DEFAULT = {
  name: 'Le Fournil Créole',
  tagline: 'Cuisine réunionnaise & produits locaux', tagline_en: 'Reunion Island cuisine & local produce',
  title: 'Menu de la semaine', title_en: 'Menu of the week',
  special: { on: true, text: 'Cari de poulet fermier, riz, grains, rougail', text_en: 'Free-range chicken cari, rice, grains, tomato rougail', price: '14', note: 'Plat du jour', note_en: 'Dish of the day' },
  hours: 'Dernier service à 21h30', hours_en: 'Last orders at 9:30pm',
  hoursWeek: [0,1,2,3,4,5].map(function () { return { o: true, s: [['11:30', '14:30'], ['18:30', '22:00']] }; }).concat([{ o: false, s: [] }]),
  address: '12 rue de la Gare, 97400 Saint-Denis', instagram: '@lefournilcreole', facebook: '',
  wifi_ssid: 'FOURNIL-GUEST', wifi_pass: 'bonappetit974',
  cover: '../img/resto-fond.jpg',
  phone: '0262 00 00 00',
  wifi: '',
  reviewUrl: 'https://www.google.com/maps',
  updated: null,
  mode: 'solo',
  theme: 'standard',
  orderOn: true,
  promo: { on: true, cat: 'Boissons', pct: 20, label: 'Happy hour : -20 % sur toutes les boissons', label_en: 'Happy hour: 20% off all drinks' },
  categories: [
    { name: 'Entrées', en: 'Starters', items: [
      { nom: 'Salade de chouchou et crevettes', en: 'Chouchou and prawn salad', desc: 'Vinaigrette citron vert, coriandre', descEn: 'Lime dressing, coriander', prix: '9', all: 'Crustacés', dispo: true },
      { nom: 'Accras de morue', en: 'Accras (cod fritters)', desc: 'Sauce pimentée maison', descEn: 'Homemade chilli sauce', prix: '8', all: 'Poisson, gluten', dispo: true },
      { nom: 'Samoussas de légumes', en: 'Vegetable samosas', desc: 'Trio, chutney de mangue', descEn: 'Trio, mango chutney', prix: '7', all: 'Gluten', dispo: true } ] },
    { name: 'Plats', en: 'Mains', items: [
      { nom: 'Cari poulet', en: 'Chicken cari', desc: 'Riz, grains, rougail tomate', descEn: 'Rice, grains, tomato rougail', prix: '16', all: '', choix: 'Piquant : Doux, Moyen, Fort', choixEn: 'Spiciness : Mild, Medium, Hot', supp: 'Portion de riz en plus +2', suppEn: 'Extra rice +2', dispo: true },
      { nom: 'Rougail saucisses', en: 'Sausage rougail', desc: 'Riz, brèdes, piment du jardin', descEn: 'Rice, brèdes, garden chilli', prix: '15', all: '', supp: 'Œuf +1; Piment maison +0,5', suppEn: 'Egg +1; Homemade chilli +0,5', dispo: true },
      { nom: 'Poisson du jour grillé', en: 'Grilled fish of the day', desc: 'Légumes péï, beurre blanc vanille', descEn: 'Local vegetables, vanilla beurre blanc', prix: '21', choix: 'Accompagnement : Riz, Légumes péï, Frites', choixEn: 'Side : Rice, Local vegetables, Fries', all: 'Poisson, lait', dispo: true },
      { nom: 'Burger créole', en: 'Creole burger', desc: 'Bœuf local, bacon, sauce chouchou', descEn: 'Local beef, bacon, chouchou sauce', prix: '17', all: 'Gluten, œuf, lait', dispo: false } ] },
    { name: 'Desserts', en: 'Desserts', items: [
      { nom: 'Gâteau patate douce', en: 'Sweet potato cake', desc: 'Crème anglaise vanille Bourbon', descEn: 'Bourbon vanilla custard', prix: '7', all: 'Gluten, œuf, lait', dispo: true },
      { nom: 'Salade de fruits frais', en: 'Fresh fruit salad', desc: 'Ananas Victoria, litchi, mangue', descEn: 'Victoria pineapple, lychee, mango', prix: '6', all: '', dispo: true } ] },
    { name: 'Boissons', en: 'Drinks', items: [
      { nom: 'Jus de fruits pressés', en: 'Fresh juice', desc: '', prix: '4', all: '', choix: 'Parfum : Ananas, Mangue, Litchi, Orange', choixEn: 'Flavour : Pineapple, Mango, Lychee, Orange', dispo: true },
      { nom: 'Bière Dodo', en: 'Dodo beer', desc: '33 cl', prix: '4,5', all: 'Gluten', dispo: true },
      { nom: 'Rhum arrangé', en: 'Rhum arrangé (infused rum)', desc: 'Selon la maison', descEn: 'House selection', prix: '6', all: '', dispo: true } ] }
  ],
  stats: { scans: [34, 41, 38, 52, 77, 95, 61], days: ['Lun','Mar','Mer','Jeu','Ven','Sam','Dim'] }
};
function demoLoad() {
  try { var s = localStorage.getItem(DEMO_KEY); if (s) return demoMigrate(JSON.parse(s)); } catch (e) {}
  return JSON.parse(JSON.stringify(DEMO_DEFAULT));
}
// Complète une ancienne version enregistrée avec les champs ajoutés depuis (anglais, options, promo...)
function demoMigrate(d) {
  var def = DEMO_DEFAULT;
  ['tagline_en', 'title_en', 'hours_en'].forEach(function (k) { if (!d[k] && def[k] !== undefined && d[k.replace('_en', '')] === def[k.replace('_en', '')]) d[k] = def[k]; });
  if (d.mode === undefined) d.mode = def.mode;
  // Horaires jour par jour, contact et WiFi séparés (ajoutés après la première version de la démo)
  if (!d.hoursWeek) { d.hoursWeek = JSON.parse(JSON.stringify(def.hoursWeek)); d.hours = def.hours; d.hours_en = def.hours_en; }
  ['address', 'instagram', 'facebook'].forEach(function (k) { if (d[k] === undefined) d[k] = def[k]; });
  if (d.wifi_ssid === undefined) { d.wifi_ssid = def.wifi_ssid; d.wifi_pass = def.wifi_pass; d.wifi = ''; }
  if (!d.theme) d.theme = 'standard';
  if (d.orderOn === undefined) d.orderOn = def.orderOn;
  if (d.promo === undefined) d.promo = JSON.parse(JSON.stringify(def.promo));
  else if (!d.promo.label_en && d.promo.label === def.promo.label) d.promo.label_en = def.promo.label_en;
  if (d.special) ['text_en', 'note_en'].forEach(function (k) { if (!d.special[k] && d.special[k.replace('_en', '')] === def.special[k.replace('_en', '')]) d.special[k] = def.special[k]; });
  (d.categories || []).forEach(function (c) {
    def.categories.forEach(function (dc) {
      if (dc.name !== c.name) return;
      if (!c.en) c.en = dc.en;
      (c.items || []).forEach(function (it) {
        dc.items.forEach(function (di) {
          if (di.nom !== it.nom) return;
          ['choix', 'supp'].forEach(function (k) { if (it[k] === undefined && di[k] !== undefined) it[k] = di[k]; });
          ['en', 'descEn', 'choixEn', 'suppEn'].forEach(function (k) { if (!it[k] && di[k] && it[k.replace('En', '').replace(/^en$/, 'nom')] === di[k.replace('En', '').replace(/^en$/, 'nom')]) it[k] = di[k]; });
        });
      });
    });
  });
  // Mots créoles (cari, rougail, chouchou...) : remplace les anciennes traductions enregistrées
  var FIX = {"Chayote and prawn salad": "Chouchou and prawn salad", "Cod fritters": "Accras (cod fritters)", "Chicken curry": "Chicken cari", "Rice, beans, tomato rougail": "Rice, grains, tomato rougail", "Rice, greens, garden chilli": "Rice, brèdes, garden chilli", "Local beef, bacon, chayote sauce": "Local beef, bacon, chouchou sauce", "Infused rum": "Rhum arrangé (infused rum)", "Free-range chicken curry, rice, beans, tomato rougail": "Free-range chicken cari, rice, grains, tomato rougail"};
  function fx(o, k) { if (o && typeof o[k] === 'string' && FIX[o[k]]) o[k] = FIX[o[k]]; }
  if (d.special) fx(d.special, 'text_en');
  (d.categories || []).forEach(function (c) { (c.items || []).forEach(function (it) { fx(it, 'en'); fx(it, 'descEn'); }); });
  return d;
}
function demoSave(d) { try { localStorage.setItem(DEMO_KEY, JSON.stringify(d)); } catch (e) {} }
function demoReset() { try { localStorage.removeItem(DEMO_KEY); localStorage.removeItem(ORD_KEY); } catch (e) {} }
function esc(v) { return String(v == null ? '' : v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;'); }

// ===== Commande à table (démo : stockée dans le navigateur ; en vrai, envoyée à la caisse) =====
var ORD_KEY = 'qrguide_demo_orders_v1';
function pnum(s) { var n = parseFloat(String(s == null ? '' : s).replace(',', '.').replace(/[^\d.\-]/g, '')); return isNaN(n) ? 0 : n; }
function fmt(n) { n = Math.round(n * 100) / 100; return (n % 1 === 0 ? String(n) : n.toFixed(2).replace('.', ',')) + '\u00a0€'; }
function ordLoad() { try { var s = localStorage.getItem(ORD_KEY); if (s) return JSON.parse(s); } catch (e) {} return { seq: 0, tabs: [] }; }
function ordSave(o) { try { localStorage.setItem(ORD_KEY, JSON.stringify(o)); } catch (e) {} }
function pad3(n) { return ('00' + n).slice(-3); }
// "Cuisson : Saignant, À point" -> { label, choices[] }
function parseChoix(s) {
  if (!s || s.indexOf(':') < 0) return null;
  var i = s.indexOf(':'), c = s.slice(i + 1).split(',').map(function (x) { return x.trim(); }).filter(Boolean);
  return c.length ? { label: s.slice(0, i).trim(), choices: c } : null;
}
// "Œuf +1; Fromage +1,5" -> [{n, p}]
function parseSupp(s) {
  return (s || '').split(';').map(function (x) {
    var m = x.trim().match(/^(.*?)\s*\+\s*([\d.,]+)\s*€?$/);
    return m ? { n: m[1].trim(), p: pnum(m[2]) } : null;
  }).filter(function (x) { return x && x.n; });
}
function openTab(o, table) { for (var i = 0; i < o.tabs.length; i++) if (o.tabs[i].table === String(table) && o.tabs[i].status === 'open') return o.tabs[i]; return null; }
function tabDue(t) { return t.orders.reduce(function (a, x) { return a + x.total; }, 0); }
// Même note tant qu'elle n'est pas payée ; une fois payée, la commande suivante ouvre une nouvelle note
function placeOrder(table, lines, total) {
  var o = ordLoad(), t = openTab(o, table), joined = !!t;
  if (!t) { t = { id: 'T' + Date.now(), table: String(table), status: 'open', created: new Date().toISOString(), orders: [] }; o.tabs.push(t); }
  o.seq++;
  t.orders.push({ no: o.seq, time: new Date().toISOString(), lines: lines, total: total, served: false });
  ordSave(o);
  return { no: o.seq, joined: joined, due: tabDue(t) };
}

// La vente à table dépend uniquement du mode choisi (Carte seule / Avec caisse)
function canOrder(d) { return d.mode !== 'solo'; }

// Traduction automatique des allergènes courants
var ALL_EN = { 'gluten': 'Gluten', 'lait': 'Milk', 'œuf': 'Egg', 'oeuf': 'Egg', 'œufs': 'Eggs', 'poisson': 'Fish', 'crustacés': 'Shellfish', 'crustaces': 'Shellfish', 'arachides': 'Peanuts', 'soja': 'Soy', 'fruits à coque': 'Tree nuts', 'céleri': 'Celery', 'moutarde': 'Mustard', 'sésame': 'Sesame', 'sulfites': 'Sulphites', 'lupin': 'Lupin', 'mollusques': 'Molluscs' };
function allEn(a) { var k = String(a).trim().toLowerCase(); return ALL_EN[k] || String(a).trim(); }
