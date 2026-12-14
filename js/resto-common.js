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


    // Option « menu à imprimer » : offerte 3 mois à partir de la création du compte, puis payante (2 € HT / mois). L'admin y a toujours accès.
    function printAccess(u, au) {
        u = u || {};
        if (u.role === 'admin') return { ok: true, state: 'admin' };
        if (u.printOption && u.printOption.active) return { ok: true, state: 'paid' };
        const c = u.createdAt && u.createdAt.toDate ? u.createdAt.toDate() : (au && au.metadata && au.metadata.creationTime ? new Date(au.metadata.creationTime) : null);
        if (!c || isNaN(c)) return { ok: true, state: 'free', until: null };
        const until = new Date(c); until.setMonth(until.getMonth() + 3);
        return Date.now() < until.getTime() ? { ok: true, state: 'free', until } : { ok: false, state: 'locked', until };
    }
    const str = v => (typeof v === 'string' ? v : (v == null ? '' : String(v)));

    // ===== Allergènes : liste modifiable par le restaurateur ; chaque ingrédient qui en contient un reçoit une étoile (*) sur la carte =====
    const ALG_DEFAULT = [
        ['Gluten', 'pain, blé, farine, pâte, pâtes, pané, panure, burger, crêpe, gaufre, tartine, brioche, biscuit, croûton, semoule, tenders, gâteau, tarte, wrap'],
        ['Crustacés', 'crevette, gambas, crabe, homard, langoustine, langouste, écrevisse'],
        ['Œufs', 'œuf, oeuf, mayonnaise, mayo, meringue, aïoli, tiramisu'],
        ['Poissons', 'poisson, thon, saumon, hoki, morue, cabillaud, anchois, sardine, espadon'],
        ['Arachides', 'cacahuète, arachide'],
        ['Soja', 'soja, tofu, edamame'],
        ['Lait', 'lait, crème, fromage, parmesan, cheddar, brie, mozzarella, beurre, chantilly, yaourt, glace, béchamel, gruyère, emmental, chèvre, roquefort, nutella, chocolat blanc, crémeux, cheese, latte, cappuccino'],
        ['Fruits à coque', 'noisette, amande, noix, pistache, pécan, cajou, nutella, praliné'],
        ['Céleri', 'céleri'],
        ['Moutarde', 'moutarde, vinaigrette'],
        ['Sésame', 'sésame, tahini'],
        ['Sulfites', 'vin, vinaigre'],
        ['Lupin', 'lupin'],
        ['Mollusques', 'moule, huître, calmar, poulpe, escargot, coquillage, saint-jacques']
    ].map(a => ({ name: a[0], kw: a[1] }));
    const algDefault = () => ALG_DEFAULT.map(a => ({ name: a.name, kw: a.kw }));
    // une lettre = un caractère, sans accent ni majuscule (l'index reste le même que dans le texte d'origine)
    const flat = t => Array.from(String(t)).map(c => { const l = c.toLowerCase(); if (l === 'œ') return 'o'; if (l === 'æ') return 'a'; const b = l.normalize('NFD').charAt(0); return b || l; }).join('');
    const isLetter = c => /[a-z0-9]/.test(c || '');
    // Texte HTML avec une étoile après chaque mot-ingrédient allergène ; `found` (Set) reçoit les allergènes rencontrés
    function starText(text, list, found) {
        const t = String(text == null ? '' : text), n = flat(t), stars = new Set();
        (list || []).forEach(a => {
            String(a.kw || '').split(',').map(k => flat(k.trim())).filter(k => k.length >= 3).forEach(k => {
                let i = 0;
                while ((i = n.indexOf(k, i)) !== -1) {
                    if (!isLetter(n[i - 1])) { let e = i + k.length; while (isLetter(n[e])) e++; stars.add(e); if (found) found.add(a.name); }
                    i += k.length;
                }
            });
        });
        let out = '', last = 0;
        Array.from(stars).sort((x, y) => x - y).forEach(e => { out += esc(t.slice(last, e)) + '<span class="astar">*</span>'; last = e; });
        return out + esc(t.slice(last));
    }

    // Complète un document Firestore (ancien ou nouveau format) avec toutes les valeurs par défaut.
    // L'ancien format (special en texte simple, allergènes dans "allergenes") est converti sans perte.
    function normalize(raw) {
        const r = raw || {};
        const sp = r.special;
        const special = (sp && typeof sp === 'object')
            ? { on: !!sp.on, note: sp.note == null ? 'Plat du jour' : str(sp.note), note_en: str(sp.note_en), text: str(sp.text), text_en: str(sp.text_en), price: str(sp.price) }
            : { on: !!str(sp).trim(), note: 'Plat du jour', note_en: '', text: str(sp), text_en: '', price: '' };
        const pr = r.promo && typeof r.promo === 'object' ? r.promo : {};
        let updated = null;
        if (r.updatedAt && typeof r.updatedAt.toDate === 'function') updated = r.updatedAt.toDate().toISOString();
        else if (typeof r.updated === 'string') updated = r.updated;
        return {
            name: str(r.name), tagline: str(r.tagline), tagline_en: str(r.tagline_en),
            title: str(r.title), title_en: str(r.title_en),
            special,
            hours: str(r.hours), hours_en: str(r.hours_en), hoursWeek: normWeek(r.hoursWeek),
            phone: str(r.phone), wifi: str(r.wifi), wifi_ssid: str(r.wifi_ssid), wifi_pass: str(r.wifi_pass),
            address: str(r.address), instagram: str(r.instagram), facebook: str(r.facebook),
            cover: str(r.cover), reviewUrl: str(r.reviewUrl), tip: str(r.tip), tip_en: str(r.tip_en),
            theme: THEMES.includes(r.theme) ? r.theme : 'standard',
            promo: { on: !!pr.on, cat: str(pr.cat), items: Array.isArray(pr.items) ? pr.items.map(str) : [], type: pr.type === 'eur' ? 'eur' : 'pct', eur: str(pr.eur), pct: pnum(pr.pct) || 20, label: str(pr.label), label_en: str(pr.label_en) },
            jorders: JORDERS_RE.test(r.jorders || '') ? r.jorders : '',
            jordersOn: r.jordersOn !== false,
            logo: str(r.logo),
            colors: { c1: /^#[0-9a-f]{6}$/i.test(r.colors && r.colors.c1) ? r.colors.c1 : '', c2: /^#[0-9a-f]{6}$/i.test(r.colors && r.colors.c2) ? r.colors.c2 : '' },
            tabsMode: ['scroll', 'wrap', 'menu'].includes(r.tabsMode) ? r.tabsMode : 'scroll',
            allergens: { on: !!(r.allergens && r.allergens.on), list: (r.allergens && Array.isArray(r.allergens.list)) ? r.allergens.list.map(a => ({ name: str(a && a.name), kw: str(a && a.kw) })) : algDefault() },
            updated,
            categories: (Array.isArray(r.categories) ? r.categories : []).map(c => ({
                name: str(c && c.name), en: str(c && c.en), es: str(c && c.es), de: str(c && c.de), hide: !!(c && c.hide),
                items: (Array.isArray(c && c.items) ? c.items : []).map(i => ({
                    nom: str(i.nom), photo: str(i.photo), thumb: str(i.thumb), en: str(i.en), es: str(i.es), de: str(i.de), desc: str(i.desc), descEn: str(i.descEn), descEs: str(i.descEs), descDe: str(i.descDe), prix: str(i.prix),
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
            ownerUid: String(uid).split('__')[0],
            name: d.name, tagline: d.tagline, tagline_en: d.tagline_en, title: d.title, title_en: d.title_en,
            special: d.special, hours: d.hours, hours_en: d.hours_en, hoursWeek: normWeek(d.hoursWeek).map(x => ({ o: x.o, s: x.s.map(p => ({ a: p[0], b: p[1] })) })), phone: d.phone, wifi: d.wifi,
            wifi_ssid: d.wifi_ssid, wifi_pass: d.wifi_pass, address: d.address, instagram: d.instagram, facebook: d.facebook,
            cover: d.cover, reviewUrl: d.reviewUrl, tip: d.tip, tip_en: d.tip_en, theme: d.theme, promo: d.promo, jordersOn: d.jordersOn, allergens: d.allergens, tabsMode: d.tabsMode, logo: d.logo, colors: d.colors,
            categories: d.categories.map(c => ({
                name: c.name, en: c.en, es: c.es, de: c.de, hide: c.hide,
                items: c.items.filter(i => (i.nom || '').trim()).map(i => ({
                    nom: i.nom.trim(), photo: i.photo, thumb: i.thumb, en: i.en, es: i.es, de: i.de, desc: i.desc, descEn: i.descEn, descEs: i.descEs, descDe: i.descDe, prix: i.prix, all: i.all,
                    choix: i.choix, choixEn: i.choixEn, supp: i.supp, suppEn: i.suppEn, dispo: i.dispo, hide: i.hide
                }))
            }))
        }));
        return o;
    }


    // ===================== Horaires jour par jour (plusieurs créneaux : midi, soir…) =====================
    // hoursWeek : 7 jours (lundi → dimanche) { o: ouvert, s: [["12:00","14:30"], ["19:00","22:30"]] }
    const DAYS_FR = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
    const DAYS_EN = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
    const SHORT_FR = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
    const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
    const emptyWeek = () => Array.from({ length: 7 }, () => ({ o: false, s: [] }));
    function normWeek(w) {
        const out = emptyWeek();
        if (!Array.isArray(w)) return out;
        for (let i = 0; i < 7; i++) {
            const d = w[i] || {};
            // créneaux : [début, fin] en mémoire ; {a, b} dans Firestore (qui refuse les tableaux imbriqués)
            out[i].s = (Array.isArray(d.s) ? d.s : []).map(x => Array.isArray(x) ? [x[0], x[1]] : (x && typeof x === 'object' ? [x.a, x.b] : [])).filter(x => TIME_RE.test(x[0]) && TIME_RE.test(x[1]));
            out[i].o = !!d.o && out[i].s.length > 0;
        }
        return out;
    }
    const hasHours = w => Array.isArray(w) && w.some(d => d.o && d.s.length);
    const mins = t => parseInt(t.slice(0, 2), 10) * 60 + parseInt(t.slice(3), 10);
    function fmtT(t, lang) {
        const h = parseInt(t.slice(0, 2), 10), m = t.slice(3);
        if (lang === 'en') return ((h % 12) || 12) + (m === '00' ? '' : ':' + m) + (h < 12 ? 'am' : 'pm');
        return h + 'h' + (m === '00' ? '' : m);
    }
    const slotsText = (d, lang) => d.o && d.s.length ? d.s.map(x => fmtT(x[0], lang) + ' – ' + fmtT(x[1], lang)).join('  ·  ') : (lang === 'en' ? 'Closed' : 'Fermé');
    // Ouvert maintenant ? Sinon : prochaine ouverture
    function openStatus(w, lang, now) {
        if (!hasHours(w)) return null;
        now = now || new Date();
        const di = (now.getDay() + 6) % 7, cur = now.getHours() * 60 + now.getMinutes(), en = lang === 'en';
        const today = w[di];
        if (today.o) for (const [a, b] of today.s) {
            const s = mins(a), e = mins(b);
            if (e > s ? (cur >= s && cur < e) : cur >= s) return { open: true, text: (en ? 'Open · until ' : 'Ouvert · jusqu\'à ') + fmtT(b, lang) };
        }
        if (today.o) for (const [a] of today.s) if (mins(a) > cur) return { open: false, text: (en ? 'Closed · opens at ' : 'Fermé · ouvre à ') + fmtT(a, lang) };
        for (let k = 1; k <= 7; k++) {
            const d = w[(di + k) % 7];
            if (d.o && d.s.length) return { open: false, text: (en ? 'Closed · opens ' : 'Fermé · ouvre ') + (k === 1 ? (en ? 'tomorrow' : 'demain') : (en ? DAYS_EN : DAYS_FR)[(di + k) % 7].toLowerCase()) + (en ? ' at ' : ' à ') + fmtT(d.s[0][0], lang) };
        }
        return { open: false, text: en ? 'Closed' : 'Fermé' };
    }


    // Horaires résumés pour le papier : « Lun–Sam : 11h30–14h30 · 18h30–22h », jours identiques regroupés ; renvoie une liste de lignes
    function hoursSummary(w, lang) {
        if (!hasHours(w)) return [];
        const en = lang === 'en', names = en ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] : SHORT_FR;
        const key = d => (d.o && d.s.length ? d.s.map(x => fmtT(x[0], lang) + '–' + fmtT(x[1], lang)).join(' · ') : '');
        const groups = [];
        w.forEach((d, i) => {
            const k = key(d); if (!k) return;
            const last = groups[groups.length - 1];
            if (last && last.k === k && last.end === i - 1) last.end = i; else groups.push({ k, start: i, end: i });
        });
        const lines = groups.map(g => (g.start === g.end ? names[g.start] : names[g.start] + '–' + names[g.end]) + ' : ' + g.k);
        const closed = w.map((d, i) => (d.o && d.s.length ? null : names[i])).filter(Boolean);
        if (closed.length) lines.push((en ? 'Closed: ' : 'Fermé : ') + closed.join(', '));
        return lines;
    }

    // ===================== Bas de page du menu : horaires, contact, WiFi =====================
    const socialUrl = (v, base) => { v = String(v || '').trim(); if (!v) return ''; if (/^https?:\/\//i.test(v)) return v; return base + v.replace(/^@/, '').replace(/^\/+/, ''); };
    const copyText = (btn, text) => {
        const done = () => { const o = btn.dataset.o || btn.textContent; btn.dataset.o = o; btn.textContent = '✓ ' + (document.documentElement.lang === 'en' ? 'Copied' : 'Copié'); setTimeout(() => { btn.textContent = o; }, 1800); };
        (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(done).catch(() => { prompt('', text); });
    };
    function infoHtml(d, lang) {
        const en = lang === 'en', days = en ? DAYS_EN : DAYS_FR, parts = [];
        const st = openStatus(d.hoursWeek, lang);
        const note = en && d.hours_en ? d.hours_en : d.hours;
        if (hasHours(d.hoursWeek)) {
            const ti = (new Date().getDay() + 6) % 7;
            parts.push('<div class="rcard"><h3>🕒 ' + (en ? 'Opening hours' : 'Horaires') + (st ? ' <span class="ropen' + (st.open ? '' : ' off') + '"><i></i>' + esc(st.text) + '</span>' : '') + '</h3>' +
                d.hoursWeek.map((x, i) => '<div class="hrow' + (i === ti ? ' today' : '') + (x.o ? '' : ' closed') + '"><span>' + days[i] + '</span><span>' + esc(slotsText(x, lang)) + '</span></div>').join('') +
                (note ? '<p class="hnote">' + esc(note) + '</p>' : '') + '</div>');
        } else if (note) parts.push('<div class="rcard"><h3>🕒 ' + (en ? 'Opening hours' : 'Horaires') + '</h3><p class="hnote" style="margin:0">' + esc(note) + '</p></div>');
        const acts = [];
        if (d.phone) acts.push('<a class="ract" href="tel:' + esc(d.phone.replace(/[^\d+]/g, '')) + '">📞 ' + (en ? 'Call' : 'Appeler') + '</a>');
        if (d.address) acts.push('<a class="ract alt" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(d.address) + '">📍 ' + (en ? 'Directions' : 'Itinéraire') + '</a>');
        const ig = socialUrl(d.instagram, 'https://instagram.com/'), fb = socialUrl(d.facebook, 'https://facebook.com/');
        if (ig) acts.push('<a class="ract alt" target="_blank" rel="noopener" href="' + esc(ig) + '">📷 Instagram</a>');
        if (fb) acts.push('<a class="ract alt" target="_blank" rel="noopener" href="' + esc(fb) + '">👍 Facebook</a>');
        if (acts.length || d.address) {
            parts.push('<div class="rcard">' + (d.address ? '<h3>📍 ' + (en ? 'Find us' : 'Nous trouver') + '</h3><p class="hnote" style="margin:0 0 12px;font-size:.92rem;color:var(--ink)">' + esc(d.address) + '</p>' : '<h3>📞 Contact</h3>') +
                '<div class="racts">' + acts.join('') + '</div>' + (d.phone ? '<p class="hnote" style="margin:10px 0 0;text-align:center">' + esc(d.phone) + '</p>' : '') + '</div>');
        }
        const tip = en && d.tip_en ? d.tip_en : d.tip;
        if (tip) parts.push('<div class="rcard"><h3>💡 ' + (en ? 'Tip' : 'Tips') + '</h3><p class="hnote" style="margin:0;font-size:.92rem;color:var(--ink);white-space:pre-line">' + esc(tip) + '</p></div>');
        if (d.wifi_ssid || d.wifi_pass) {
            parts.push('<div class="rcard wifi"><div><h3 style="margin:0 0 6px">📶 WiFi</h3>' + (d.wifi_ssid ? '<small>' + (en ? 'Network' : 'Réseau') + '</small><b>' + esc(d.wifi_ssid) + '</b>' : '') +
                (d.wifi_pass ? '<small style="margin-top:6px">' + (en ? 'Password' : 'Mot de passe') + '</small><b>' + esc(d.wifi_pass) + '</b>' : '') + '</div>' +
                (d.wifi_pass ? '<button class="rcopy" type="button" onclick="RC.copy(this,' + esc(JSON.stringify(d.wifi_pass)).replace(/'/g, '&#39;') + ')">' + (en ? 'Copy' : 'Copier') + '</button>' : '') + '</div>');
        } else if (d.wifi) parts.push('<div class="rcard"><h3>📶 WiFi</h3><p class="hnote" style="margin:0;color:var(--ink)">' + esc(d.wifi) + '</p></div>');
        return parts.length ? '<div class="rinfo">' + parts.join('') + '</div>' : '';
    }
    const INFO_CSS = `
.rinfo{margin-top:30px;display:grid;gap:12px}
.rcard{background:var(--paper);border:1px solid var(--line);border-radius:16px;padding:16px 18px}
.rcard h3{margin:0 0 10px;font-family:var(--ff);font-size:.9rem;font-weight:700;text-transform:uppercase;letter-spacing:.07em;color:var(--h2);display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.ropen{display:inline-flex;align-items:center;gap:6px;font-family:Inter,sans-serif;font-weight:700;font-size:.74rem;text-transform:none;letter-spacing:0;border-radius:999px;padding:4px 10px;background:#e3f6ea;color:#17683a}
.ropen.off{background:#fbe6e3;color:#a8352a}
.ropen i{width:7px;height:7px;border-radius:50%;background:currentColor;display:inline-block}
.hrow{display:flex;justify-content:space-between;gap:14px;padding:8px 10px;margin:0 -10px;border-radius:8px;font-size:.9rem;color:var(--ink)}
.hrow span:last-child{text-align:right}
.hrow.closed{color:var(--muted)}
.hrow.today{background:var(--warm);font-weight:700}
.hnote{margin:10px 0 0;font-size:.82rem;color:var(--muted);line-height:1.5}
.racts{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.racts>*:last-child:nth-child(odd){grid-column:1/-1}
.ract{display:flex;align-items:center;justify-content:center;gap:8px;padding:13px 10px;border-radius:12px;background:var(--on-bg);color:var(--on-fg)!important;text-decoration:none;font-weight:700;font-size:.9rem;border:1px solid var(--on-bg)}
.ract.alt{background:var(--paper);color:var(--ink)!important;border-color:var(--line)}
.rcard.wifi{display:flex;justify-content:space-between;align-items:center;gap:12px}
.wifi small{display:block;color:var(--muted);font-size:.74rem}
.wifi b{font-size:1rem;color:var(--ink);word-break:break-all}
.rcopy{flex:none;border:1px solid var(--line);background:var(--paper);color:var(--ink);border-radius:999px;padding:9px 16px;font-weight:700;font-size:.82rem;cursor:pointer;font-family:inherit}
`;

    // ===================== Éditeur d'horaires (pastilles par jour, créneaux midi / soir) =====================
    const HED_CSS = `
.hed .hrw{display:flex;gap:10px;align-items:flex-start;padding:10px 0;border-bottom:1px solid #eceef1}
.hed .hrw:last-of-type{border:0}
.hed .pas{flex:none;width:64px;border:2px solid #d9dce1;background:#f4f5f7;color:#777;border-radius:999px;padding:7px 0;font-weight:800;font-size:.82rem;cursor:pointer;font-family:inherit}
.hed .pas.on{background:#2ecc71;border-color:#2ecc71;color:#fff}
.hed .slots{display:flex;gap:6px 14px;flex-wrap:wrap;margin-bottom:6px}
.hed .sl{display:flex;gap:6px;align-items:center;flex-wrap:nowrap}
.hed .sl input[type=time]{border:1px solid #d9dce1;border-radius:8px;padding:7px 8px;font-family:inherit;font-size:.9rem;width:auto}
.hed .sl button,.hed .qa button,.hed .tools button{border:1px solid #d9dce1;background:#fff;border-radius:999px;padding:5px 11px;font-size:.78rem;font-weight:600;cursor:pointer;font-family:inherit;color:#333}
.hed .sl .x{background:#fdecea;border-color:#f5c6cb;color:#c0392b;padding:5px 9px}
.hed .qa{display:flex;gap:6px;flex-wrap:wrap}
.hed .closedtxt{color:#999;font-size:.85rem;padding-top:8px}
.hed .tools{margin-top:10px}
`;
    function hoursEditor(el, d) {
        d.hoursWeek = normWeek(d.hoursWeek);
        const w = () => d.hoursWeek;
        const draw = () => {
            el.classList.add('hed');
            el.innerHTML = w().map((x, i) => '<div class="hrw"><button type="button" class="pas' + (x.o ? ' on' : '') + '" data-t="' + i + '" title="' + DAYS_FR[i] + '">' + SHORT_FR[i] + '</button><div style="flex:1;min-width:0">' +
                (x.o ? '<div class="slots">' + x.s.map((s, k) => '<div class="sl"><input type="time" value="' + s[0] + '" data-i="' + i + '" data-k="' + k + '" data-e="0"> – <input type="time" value="' + s[1] + '" data-i="' + i + '" data-k="' + k + '" data-e="1"><button type="button" class="x" data-rm="' + i + ':' + k + '" title="Supprimer ce créneau">✕</button></div>').join('') + '</div>' +
                    '<div class="qa"><button type="button" data-add="' + i + ':12:00:14:30">☀️ + Midi</button><button type="button" data-add="' + i + ':19:00:22:30">🌙 + Soir</button><button type="button" data-add="' + i + ':09:00:12:00">+ Autre créneau</button><button type="button" data-cp="' + i + '">⧉ Copier sur tous les jours</button></div>'
                    : '<div class="closedtxt">Fermé — cliquez sur la pastille pour ouvrir ce jour</div>') + '</div></div>').join('') +
                '<div class="tools"><button type="button" data-all="1">☀️🌙 Midi + soir tous les jours</button> <button type="button" data-all="0">Tout fermer</button></div>';
        };
        const sort = i => w()[i].s.sort((a, b) => a[0].localeCompare(b[0]));
        el.addEventListener('click', e => {
            const b = e.target.closest('button'); if (!b) return;
            if (b.dataset.t != null) { const x = w()[+b.dataset.t]; x.o = !x.o; if (x.o && !x.s.length) x.s = [['12:00', '14:30'], ['19:00', '22:30']]; draw(); }
            else if (b.dataset.add) { const [i, a1, a2, b1, b2] = b.dataset.add.split(':'); const x = w()[+i]; x.s.push([a1 + ':' + a2, b1 + ':' + b2]); sort(+i); draw(); }
            else if (b.dataset.rm) { const [i, k] = b.dataset.rm.split(':'); const x = w()[+i]; x.s.splice(+k, 1); if (!x.s.length) x.o = false; draw(); }
            else if (b.dataset.cp) { const src = w()[+b.dataset.cp]; w().forEach((x, i) => { x.o = true; x.s = src.s.map(s => s.slice()); }); draw(); }
            else if (b.dataset.all) { if (b.dataset.all === '1') w().forEach(x => { x.o = true; x.s = [['12:00', '14:30'], ['19:00', '22:30']]; }); else w().forEach(x => { x.o = false; x.s = []; }); draw(); }
        });
        el.addEventListener('change', e => {
            const t = e.target; if (t.dataset.i == null) return;
            if (!TIME_RE.test(t.value)) return;
            w()[+t.dataset.i].s[+t.dataset.k][+t.dataset.e] = t.value;
        });
        draw();
    }

    // ===================== Images : redimensionnement avant envoi (photo de fond) =====================
    function resizeImage(file, maxW, quality, mime) {
        return new Promise((resolve, reject) => {
            if (!file || !/^image\//.test(file.type)) { reject(new Error('Choisissez une image (JPG ou PNG).')); return; }
            const img = new Image(), url = URL.createObjectURL(file);
            img.onload = () => {
                const k = Math.min(1, (maxW || 1600) / img.width), c = document.createElement('canvas');
                c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
                c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
                URL.revokeObjectURL(url);
                c.toBlob(b => b ? resolve(b) : reject(new Error('Image illisible.')), mime === 'image/png' ? 'image/png' : 'image/jpeg', quality || 0.82);
            };
            img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Image illisible.')); };
            img.src = url;
        });
    }
    const blobToDataUrl = b => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(b); });

    // ===================== Mise en avant (plat du jour, glace du moment, pâtisserie…) =====================
    const SPECIAL_PRESETS = [
        { fr: 'Plat du jour', en: 'Dish of the day' }, { fr: 'Suggestion du chef', en: "Chef's suggestion" }, { fr: 'Formule du midi', en: 'Lunch deal' },
        { fr: 'Glace du moment', en: 'Ice cream of the moment' }, { fr: 'Parfum du jour', en: 'Flavour of the day' }, { fr: 'Pâtisserie du jour', en: 'Pastry of the day' },
        { fr: 'Dessert du jour', en: 'Dessert of the day' }, { fr: 'Coup de cœur', en: 'Our favourite' }, { fr: 'Nouveauté', en: 'New' }, { fr: 'Offre du moment', en: 'Special offer' }
    ];

    // Injecte les styles du bas de page (menu public) et de l'éditeur d'horaires (tableaux de bord)
    function injectCss(css) { const s = document.createElement('style'); s.textContent = css; document.head.appendChild(s); }


    // ===================== Carte de présentation du restaurant (espace client, onglet « Mon Restaurant ») =====================
    const HOME_CSS = `
.rh{background:#fff;border-radius:18px;overflow:hidden;box-shadow:0 6px 28px rgba(0,0,0,.09);border:1px solid #eee}
.rh-cover{position:relative;min-height:230px;background:#1a1a1a center/cover no-repeat;color:#fff;display:flex;align-items:flex-end}
.rh-cover:before{content:'';position:absolute;inset:0;background:linear-gradient(180deg,rgba(0,0,0,.25) 0%,rgba(0,0,0,.75) 100%)}
.rh-id{position:relative;padding:22px 26px;width:100%}
.rh-pills{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px}
.rh-pill{display:inline-flex;align-items:center;gap:6px;font-weight:700;font-size:.78rem;border-radius:999px;padding:5px 12px;background:rgba(255,255,255,.2);color:#fff;backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px)}
.rh-pill.ok{background:#2ecc71}.rh-pill.warn{background:#f39c12}.rh-pill.off{background:rgba(231,76,60,.9)}
.rh-id h2{margin:0;font-size:2rem;line-height:1.15;color:#fff;text-shadow:0 2px 12px rgba(0,0,0,.6)}
.rh-id p{margin:6px 0 0;opacity:.95;font-size:1rem;text-shadow:0 2px 10px rgba(0,0,0,.6)}
.rh-body{display:grid;grid-template-columns:1fr 250px;gap:26px;padding:24px 26px 28px}
.rh-tiles{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}
.rh-tile{background:#f7f8fa;border-radius:14px;padding:14px 14px 12px;min-width:0}
.rh-tile i{font-style:normal;font-size:1.3rem}
.rh-tile b{display:block;font-size:1.25rem;margin:6px 0 2px;color:#1a1a1a;overflow-wrap:anywhere}
.rh-tile span{display:block;font-size:.78rem;color:#6b7280;line-height:1.35}
.rh-tile.wide{grid-column:1/-1}
.rh-actions{display:flex;gap:10px;flex-wrap:wrap;margin-top:18px}
.rh-actions .rh-main{flex:1 1 58%;display:block;text-align:center;text-decoration:none;font-size:1.05rem;padding:14px 22px;border-radius:12px;font-weight:700;background:linear-gradient(135deg,#f7971e,#ffd200);color:#1a1a1a}
.rh-qr{text-align:center;background:#f7f8fa;border-radius:16px;padding:18px 14px}
.rh-qr img{width:100%;max-width:190px;border-radius:10px;background:#fff;padding:8px}
.rh-qr small{display:block;color:#6b7280;font-size:.78rem;margin:8px 0 12px;line-height:1.4}
.rh-qr .rh-url{word-break:break-all;color:#444;font-size:.72rem;margin:8px 0 4px}
.rh-qr button{display:block;width:100%;margin-top:8px}
.rh-empty{padding:6px 0 0;color:#555;line-height:1.55}
@media(max-width:820px){.rh-body{grid-template-columns:1fr}.rh-tiles{grid-template-columns:1fr 1fr}.rh-id h2{font-size:1.6rem}}
`;
    // d : données normalisées ; st : { published, scansWeek, scansToday } ; renvoie le HTML de la carte
    function homeCardHtml(d, uid, st) {
        const url = menuUrl(uid), jo = caisseOn(d), status = openStatus(d.hoursWeek, 'fr');
        const nbCats = d.categories.filter(c => c.items.length).length, nbItems = d.categories.reduce((a, c) => a + c.items.length, 0);
        const bg = /^https?:\/\//.test(d.cover) ? d.cover : 'img/resto-fond.jpg';
        const when = d.updated ? new Date(d.updated).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
        const sp = d.special && d.special.on && d.special.text ? d.special : null;
        const th = { standard: 'Standard', luxe: 'Luxe', classique: 'Classique' }[d.theme] || 'Standard';
        const tile = (ic, v, l, cls) => '<div class="rh-tile' + (cls ? ' ' + cls : '') + '"><i>' + ic + '</i><b>' + v + '</b><span>' + l + '</span></div>';
        const pills = '<div class="rh-pills">' + (st.published ? '<span class="rh-pill ok">✓ Menu publié</span>' : '<span class="rh-pill warn">Pas encore publié</span>') +
            (jo ? '<span class="rh-pill">🔗 Caisse JORDERS©</span>' : '') +
            (status ? '<span class="rh-pill ' + (status.open ? 'ok' : 'off') + '">' + esc(status.text) + '</span>' : '') + '</div>';
        const tiles = st.published ? '<div class="rh-tiles">' +
            tile('📱', st.scansWeek == null ? '–' : st.scansWeek, st.scansToday == null ? 'scans cette semaine' : 'scans cette semaine<br>dont ' + st.scansToday + ' aujourd\'hui') +
            tile('📋', jo ? 'JORDERS©' : nbItems + ' plat' + (nbItems > 1 ? 's' : ''), jo ? 'Carte et commandes gérées par votre caisse' : nbCats + ' catégorie' + (nbCats > 1 ? 's' : '') + ' au menu') +
            tile('🎨', th, 'Design du menu') +
            tile('🕒', hasHours(d.hoursWeek) ? d.hoursWeek.filter(x => x.o).length + ' j / 7' : '–', hasHours(d.hoursWeek) ? 'jours d\'ouverture renseignés' : 'Horaires à renseigner') +
            tile('✏️', when || '–', 'Dernière mise à jour') +
            tile('🛎️', jo ? 'Commande à table' : 'Carte seule', jo ? 'Les clients commandent depuis leur table' : 'Menu à consulter, sans commande') +
            (sp ? tile('⭐', esc(sp.text), esc(sp.note || 'Mise en avant') + (sp.price ? ' · ' + esc(sp.price) + ' €' : ''), 'wide') : '') + '</div>'
            : '<p class="rh-empty">Votre menu n\'est pas encore en ligne. Ouvrez votre tableau de bord, remplissez votre carte puis cliquez sur <b>Publier</b> : votre QR code affichera aussitôt votre menu.</p>';
        return '<div class="rh"><div class="rh-cover" style="background-image:url(\'' + esc(bg).replace(/'/g, '%27') + '\')"><div class="rh-id">' + pills +
            '<h2>' + esc(d.name || (st.n > 1 ? 'Restaurant ' + st.n : 'Mon restaurant')) + '</h2>' + (d.tagline ? '<p>' + esc(d.tagline) + '</p>' : '') + '</div></div>' +
            '<div class="rh-body"><div>' + tiles + '<div class="rh-actions"><a class="rh-main" href="mon-restaurant.html' + (st.n > 1 ? '?r=' + st.n : '') + '">' + (st.published ? '📋 Modifier mon menu' : '✨ Créer mon menu') + '</a>' +
            (st.published ? '<button class="btn btn-secondary" onclick="window.open(restoUrl(\'' + esc(uid) + '\'),\'_blank\')">👁️ Voir mon menu</button>' : '') + '</div></div>' +
            '<div class="rh-qr"><img id="resto-qr-' + esc(uid) + '" alt="QR code du menu" src="' + qrImg(url, 300) + '"><div class="rh-url">' + esc(url) + '</div>' +
            '<small>Ce QR code ne change jamais : modifiez votre menu autant que vous voulez.</small>' +
            '<button class="btn btn-secondary" onclick="restoDownloadQR(\'' + esc(uid) + '\')">📥 Télécharger le QR code</button><button class="btn btn-secondary" onclick="copyToClipboard(restoUrl(\'' + esc(uid) + '\'))">📋 Copier le lien</button></div></div></div>';
    }
    // Scans des 7 derniers jours (lecture par le propriétaire) ; null si indisponible
    async function scansStats(db, uid) {
        try {
            const id = x => x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
            const days = Array.from({ length: 7 }, (_, i) => { const x = new Date(); x.setDate(x.getDate() - i); return id(x); });
            const snaps = await Promise.all(days.map(k => db.collection('restaurants').doc(uid).collection('scans').doc(k).get()));
            const v = snaps.map(x => x.exists ? (x.data().n || 0) : 0);
            return { week: v.reduce((a, b) => a + b, 0), today: v[0] };
        } catch (e) { return null; }
    }

    const menuUrl = uid => 'https://qrguide.fr/menu.html?id=' + encodeURIComponent(uid);
    const qrImg = (url, size) => 'https://api.qrserver.com/v1/create-qr-code/?size=' + (size || 300) + 'x' + (size || 300) + '&data=' + encodeURIComponent(url);

    return { esc, pnum, fmt, allEn, printAccess, starText, algDefault, normalize, caisseOn, serialize, menuUrl, qrImg, THEMES, JORDERS_RE,
        DAYS_FR, DAYS_EN, SHORT_FR, normWeek, emptyWeek, hasHours, openStatus, hoursSummary, infoHtml, INFO_CSS, HED_CSS, hoursEditor, copy: copyText,
        resizeImage, blobToDataUrl, SPECIAL_PRESETS, injectCss, HOME_CSS, homeCardHtml, scansStats };
})();
