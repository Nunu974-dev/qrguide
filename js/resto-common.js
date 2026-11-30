/* QR Guide Restaurant : utilitaires et format de données partagés entre menu.html (côté client final)
 * et mon-restaurant.html (tableau de bord du restaurateur). Les données sont dans Firestore : restaurants/{uid}.
 * Le QR code (menu.html?id={uid}) ne change jamais : seules les données derrière évoluent.
 */
const RC = (() => {
    const esc = v => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
    const pnum = s => { const n = parseFloat(String(s == null ? '' : s).replace(',', '.').replace(/[^\d.\-]/g, '')); return isNaN(n) ? 0 : n; };
    const fmt = n => { n = Math.round(n * 100) / 100; return (n % 1 === 0 ? String(n) : n.toFixed(2).replace('.', ',')) + ' €'; };
    const JORDERS_RE = /^[a-z0-9][a-z0-9-]{2,38}$/;
    const THEMES = ['standard', 'luxe', 'classique'];

    // Traduction automatique des allergènes courants
    const ALL_EN = { 'gluten': 'Gluten', 'lait': 'Milk', 'œuf': 'Egg', 'oeuf': 'Egg', 'œufs': 'Eggs', 'oeufs': 'Eggs', 'poisson': 'Fish', 'crustacés': 'Shellfish', 'crustaces': 'Shellfish', 'arachides': 'Peanuts', 'soja': 'Soy', 'fruits à coque': 'Tree nuts', 'céleri': 'Celery', 'celeri': 'Celery', 'moutarde': 'Mustard', 'sésame': 'Sesame', 'sesame': 'Sesame', 'sulfites': 'Sulphites', 'lupin': 'Lupin', 'mollusques': 'Molluscs' };
    const allEn = a => { const k = String(a).trim().toLowerCase(); return ALL_EN[k] || String(a).trim(); };

    const str = v => (typeof v === 'string' ? v : (v == null ? '' : String(v)));

    // Complète un document Firestore (ancien ou nouveau format) avec toutes les valeurs par défaut.
    // L'ancien format (special en texte simple, allergènes dans "allergenes") est converti sans perte.
    function normalize(raw) {
        const r = raw || {};
        const sp = r.special;
        const special = (sp && typeof sp === 'object')
            ? { on: !!sp.on, note: str(sp.note) || 'Plat du jour', note_en: str(sp.note_en), text: str(sp.text), text_en: str(sp.text_en), price: str(sp.price) }
            : { on: !!str(sp).trim(), note: 'Plat du jour', note_en: '', text: str(sp), text_en: '', price: '' };
        const pr = r.promo && typeof r.promo === 'object' ? r.promo : {};
        let updated = null;
        if (r.updatedAt && typeof r.updatedAt.toDate === 'function') updated = r.updatedAt.toDate().toISOString();
        else if (typeof r.updated === 'string') updated = r.updated;
        return {
            name: str(r.name), tagline: str(r.tagline), tagline_en: str(r.tagline_en),
            title: str(r.title), title_en: str(r.title_en),
            special,
            hours: str(r.hours), hours_en: str(r.hours_en), phone: str(r.phone), wifi: str(r.wifi),
            cover: str(r.cover), reviewUrl: str(r.reviewUrl),
            theme: THEMES.includes(r.theme) ? r.theme : 'standard',
            promo: { on: !!pr.on, cat: str(pr.cat), pct: pnum(pr.pct) || 20, label: str(pr.label), label_en: str(pr.label_en) },
            jorders: JORDERS_RE.test(r.jorders || '') ? r.jorders : '',
            jordersOn: r.jordersOn !== false,
            updated,
            categories: (Array.isArray(r.categories) ? r.categories : []).map(c => ({
                name: str(c && c.name), en: str(c && c.en), hide: !!(c && c.hide),
                items: (Array.isArray(c && c.items) ? c.items : []).map(i => ({
                    nom: str(i.nom), en: str(i.en), desc: str(i.desc), descEn: str(i.descEn), prix: str(i.prix),
                    all: str(i.all != null ? i.all : i.allergenes),
                    choix: str(i.choix), choixEn: str(i.choixEn), supp: str(i.supp), suppEn: str(i.suppEn),
                    dispo: i.dispo !== false, hide: !!i.hide
                }))
            }))
        };
    }

    // La carte vient de la caisse JORDERS© seulement si l'administrateur a posé l'identifiant ET que le restaurateur ne l'a pas éteinte
    const caisseOn = d => !!d.jorders && d.jordersOn !== false;

    // Document à enregistrer (sans l'identifiant de caisse, réservé à l'administrateur par les règles Firestore)
    function serialize(d, uid) {
        const o = JSON.parse(JSON.stringify({
            ownerUid: uid,
            name: d.name, tagline: d.tagline, tagline_en: d.tagline_en, title: d.title, title_en: d.title_en,
            special: d.special, hours: d.hours, hours_en: d.hours_en, phone: d.phone, wifi: d.wifi,
            cover: d.cover, reviewUrl: d.reviewUrl, theme: d.theme, promo: d.promo, jordersOn: d.jordersOn,
            categories: d.categories.map(c => ({
                name: c.name, en: c.en, hide: c.hide,
                items: c.items.filter(i => (i.nom || '').trim()).map(i => ({
                    nom: i.nom.trim(), en: i.en, desc: i.desc, descEn: i.descEn, prix: i.prix, all: i.all,
                    choix: i.choix, choixEn: i.choixEn, supp: i.supp, suppEn: i.suppEn, dispo: i.dispo, hide: i.hide
                }))
            }))
        }));
        return o;
    }

    const menuUrl = uid => 'https://qrguide.fr/menu.html?id=' + encodeURIComponent(uid);
    const qrImg = (url, size) => 'https://api.qrserver.com/v1/create-qr-code/?size=' + (size || 300) + 'x' + (size || 300) + '&data=' + encodeURIComponent(url);

    return { esc, pnum, fmt, allEn, normalize, caisseOn, serialize, menuUrl, qrImg, THEMES, JORDERS_RE };
})();
