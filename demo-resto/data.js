// Données de la démo restaurant (stockées dans le navigateur, aucune base de données)
var DEMO_KEY = 'qrguide_demo_resto_v1';
var DEMO_DEFAULT = {
  name: 'Le Fournil Créole',
  tagline: 'Cuisine réunionnaise & produits locaux',
  title: 'Menu de la semaine',
  special: { on: true, text: 'Cari de poulet fermier, riz, grains, rougail', price: '14', note: 'Plat du jour' },
  hours: 'Midi 11h30–14h30 · Soir 18h30–22h · Fermé le dimanche',
  cover: '../img/resto-fond.jpg',
  phone: '0262 00 00 00',
  wifi: 'FOURNIL-GUEST / bonappetit974',
  reviewUrl: 'https://www.google.com/maps',
  updated: null,
  mode: 'jorders',
  orderOn: true,
  promo: { on: true, cat: 'Boissons', pct: 20, label: 'Happy hour : -20 % sur toutes les boissons' },
  categories: [
    { name: 'Entrées', en: 'Starters', items: [
      { nom: 'Salade de chouchou et crevettes', en: 'Chayote and prawn salad', desc: 'Vinaigrette citron vert, coriandre', prix: '9', all: 'Crustacés', dispo: true },
      { nom: 'Accras de morue', en: 'Cod fritters', desc: 'Sauce pimentée maison', prix: '8', all: 'Poisson, gluten', dispo: true },
      { nom: 'Samoussas de légumes', en: 'Vegetable samosas', desc: 'Trio, chutney de mangue', prix: '7', all: 'Gluten', dispo: true } ] },
    { name: 'Plats', en: 'Mains', items: [
      { nom: 'Cari poulet', en: 'Chicken curry', desc: 'Riz, grains, rougail tomate', prix: '16', all: '', choix: 'Piquant : Doux, Moyen, Fort', supp: 'Portion de riz en plus +2', dispo: true },
      { nom: 'Rougail saucisses', en: 'Sausage rougail', desc: 'Riz, brèdes, piment du jardin', prix: '15', all: '', supp: 'Œuf +1; Piment maison +0,5', dispo: true },
      { nom: 'Poisson du jour grillé', en: 'Grilled fish of the day', desc: 'Légumes péï, beurre blanc vanille', prix: '21', choix: 'Accompagnement : Riz, Légumes péï, Frites', all: 'Poisson, lait', dispo: true },
      { nom: 'Burger créole', en: 'Creole burger', desc: 'Bœuf local, bacon, sauce chouchou', prix: '17', all: 'Gluten, œuf, lait', dispo: false } ] },
    { name: 'Desserts', en: 'Desserts', items: [
      { nom: 'Gâteau patate douce', en: 'Sweet potato cake', desc: 'Crème anglaise vanille Bourbon', prix: '7', all: 'Gluten, œuf, lait', dispo: true },
      { nom: 'Salade de fruits frais', en: 'Fresh fruit salad', desc: 'Ananas Victoria, litchi, mangue', prix: '6', all: '', dispo: true } ] },
    { name: 'Boissons', en: 'Drinks', items: [
      { nom: 'Jus de fruits pressés', en: 'Fresh juice', desc: '', prix: '4', all: '', choix: 'Parfum : Ananas, Mangue, Litchi, Orange', dispo: true },
      { nom: 'Bière Dodo', en: 'Dodo beer', desc: '33 cl', prix: '4,5', all: 'Gluten', dispo: true },
      { nom: 'Rhum arrangé', en: 'Infused rum', desc: 'Selon la maison', prix: '6', all: '', dispo: true } ] }
  ],
  stats: { scans: [34, 41, 38, 52, 77, 95, 61], days: ['Lun','Mar','Mer','Jeu','Ven','Sam','Dim'] }
};
function demoLoad() {
  try { var s = localStorage.getItem(DEMO_KEY); if (s) return JSON.parse(s); } catch (e) {}
  return JSON.parse(JSON.stringify(DEMO_DEFAULT));
}
function demoSave(d) { try { localStorage.setItem(DEMO_KEY, JSON.stringify(d)); } catch (e) {} }
function demoReset() { try { localStorage.removeItem(DEMO_KEY); localStorage.removeItem(ORD_KEY); } catch (e) {} }
function esc(v) { return String(v == null ? '' : v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;'); }

// ===== Commande à table (démo : stockée dans le navigateur ; en vrai, envoyée à la caisse) =====
var ORD_KEY = 'qrguide_demo_orders_v1';
function pnum(s) { var n = parseFloat(String(s == null ? '' : s).replace(',', '.').replace(/[^\d.\-]/g, '')); return isNaN(n) ? 0 : n; }
function fmt(n) { n = Math.round(n * 100) / 100; return (n % 1 === 0 ? String(n) : n.toFixed(2).replace('.', ',')) + ' €'; }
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

function canOrder(d) { return d.mode !== 'solo' && d.orderOn !== false; }
