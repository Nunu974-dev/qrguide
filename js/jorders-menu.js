/* QR Guide × JORDERS© : la carte vient de la caisse JORDERS©, la commande à table y est envoyée.
 * Utilisé par menu.html quand le restaurant a un identifiant JORDERS© (restaurants/{uid}.jorders, posé par l'administrateur).
 * Les prix sont recalculés par la caisse : le téléphone n'envoie que des identifiants.
 * Renvoie false (carte simple) si la commande par QR n'est pas activée dans JORDERS© (Administration › Tables & QR).
 */
const JordersMenu = (() => {
    const SB = 'https://rswpahmyojgjqxmlpwrq.supabase.co', KEY = 'sb_publishable_YtomoEk6CYIyJkNLJtYanA_3mBCV8VB';
    const esc = v => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
    const eur = c => (c / 100).toFixed(2).replace('.', ',') + ' €';
    const rpc = async (fn, body) => {
        const r = await fetch(SB + '/rest/v1/rpc/' + fn, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: KEY, Authorization: 'Bearer ' + KEY }, body: JSON.stringify(body) });
        const j = await r.json();
        if (!r.ok) throw new Error(j.message || 'Erreur');
        return j;
    };
    const CSS = `
    .jm-tabs{position:sticky;top:0;background:#fffaf0;display:flex;gap:8px;overflow-x:auto;padding:12px 0;z-index:10}
    .jm-tabs button{white-space:nowrap;border:1px solid #f0e6d0;background:#fff;border-radius:20px;padding:7px 14px;font:600 .85rem Inter,sans-serif;cursor:pointer}
    .jm-tabs button.on{background:#1a1a1a;color:#ffd200;border-color:#1a1a1a}
    .jm-p{display:flex;justify-content:space-between;gap:12px;padding:13px 0;border-bottom:1px solid #f0e6d0;cursor:pointer}
    .jm-p .n{font-weight:600}.jm-p .d{color:#777;font-size:.88rem;margin-top:2px}.jm-p b{white-space:nowrap}
    .jm-promo{background:#e8f8ee;border:1px solid #9bdcb4;color:#1e7a45;border-radius:12px;padding:10px 14px;font-weight:700;font-size:.9rem;margin:12px 0 0;text-align:center}
    .jm-img{width:76px;height:76px;object-fit:cover;border-radius:12px;flex:none}
    .jm-note{background:#fff3e0;border:1px solid #ef8a17;color:#7a4a00;border-radius:10px;padding:10px 12px;margin:8px 0;font-size:.88rem;font-weight:600}
    .jm-add{width:34px;height:34px;border-radius:50%;border:0;background:linear-gradient(135deg,#f7971e,#ffd200);font-size:1.3rem;font-weight:800;cursor:pointer;margin-left:10px}
    .jm-tbl{display:inline-block;margin-top:10px;background:rgba(255,255,255,.18);color:#fff;border-radius:20px;padding:5px 14px;font-weight:700;font-size:.85rem}
    .jm-bar{position:fixed;left:12px;right:12px;bottom:12px;max-width:616px;margin:auto;background:#1a1a1a;color:#ffd200;border-radius:16px;padding:15px 18px;display:flex;justify-content:space-between;font-weight:700;cursor:pointer;z-index:20}
    .jm-bg{position:fixed;inset:0;background:rgba(0,0,0,.5);display:flex;align-items:flex-end;justify-content:center;z-index:40}
    .jm-sheet{background:#fff;width:100%;max-width:640px;max-height:90vh;overflow:auto;border-radius:22px 22px 0 0;padding:20px 18px 24px;position:relative}
    .jm-sheet h3{margin:0 0 4px}.jm-sheet .hint{color:#777;font-size:.88rem}
    .jm-x{position:absolute;right:14px;top:14px;border:0;background:#eee;border-radius:50%;width:32px;height:32px;cursor:pointer}
    .jm-g{margin:14px 0;padding:12px;border:1px solid #f0e6d0;border-radius:12px}
    .jm-g label{display:flex;justify-content:space-between;gap:10px;padding:6px 0;cursor:pointer}
    .jm-g small{font-weight:400;color:#c0392b}
    .jm-in{width:100%;border:1px solid #f0e6d0;border-radius:10px;padding:10px;font:inherit;margin-top:8px}
    .jm-q{display:flex;align-items:center;justify-content:center;gap:18px;margin:14px 0}
    .jm-q button{width:40px;height:40px;border-radius:50%;border:1px solid #f0e6d0;background:#fff;font-size:1.3rem;cursor:pointer}
    .jm-big{display:block;width:100%;border:0;border-radius:14px;padding:15px;font:800 1rem Inter,sans-serif;cursor:pointer;background:linear-gradient(135deg,#f7971e,#ffd200);color:#1a1a1a;margin-top:10px}
    .jm-big.ghost{background:#fff;border:1px solid #f0e6d0}.jm-big:disabled{opacity:.5}
    .jm-err{color:#c0392b;font-size:.85rem;min-height:1.2em;margin-top:6px}
    .jm-l{display:flex;justify-content:space-between;gap:10px;padding:10px 0;border-bottom:1px solid #f0e6d0}
    .jm-l small{display:block;color:#777}
    .jm-ok{text-align:center}.jm-ok .num{font-size:2.6rem;font-weight:800;background:#1a1a1a;color:#ffd200;border-radius:16px;padding:10px;margin:12px 0}
    `;

    async function mount({ el, slug, table, onTitle, onRestaurant }) {
        let menu;
        try { menu = await rpc('public_menu', { p_slug: slug }); } catch (e) { return false; }
        if (!menu || !menu.categories) return false;   // commande par QR non activée : l'appelant affiche la carte simple
        const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
        const tableWord = menu.restaurant.table_word || 'Table';
        onRestaurant && onRestaurant(menu.restaurant);
        let cats = menu.categories.filter(c => c.products.length);
        // « À la une » : produits mis en avant dans l'onglet QR Guide de la caisse, en premier
        if (menu.featured && Array.isArray(menu.featured.product_ids)) {
            const all = cats.flatMap(c => c.products), feat = menu.featured.product_ids.map(id => all.find(p => p.id === id)).filter(Boolean);
            if (feat.length) cats = [{ id: '__feat', name: '⭐ ' + menu.featured.title, products: feat }, ...cats];
        }
        const promoHtml = menu.promo && menu.promo.text ? '<div class="jm-promo">🏷️ ' + esc(menu.promo.text) + '</div>' : '';
        let cat = cats[0] && cats[0].id, cart = [];
        if (table) onTitle && onTitle('<span class="jm-tbl">🍽️ ' + esc(tableWord) + ' ' + esc(table) + '</span>');

        const from = p => (p.variants.length > 1 ? 'dès ' : '') + eur(Math.min(...p.variants.map(v => v.price_cents)));
        const draw = () => {
            el.innerHTML = promoHtml + '<div class="jm-tabs">' + cats.map(c => `<button data-c="${c.id}" class="${c.id === cat ? 'on' : ''}">${esc(c.name)}</button>`).join('') + '</div>' +
                ((cats.find(c => c.id === cat) || { products: [] }).products.map(p => `<div class="jm-p" data-p="${p.id}"><div style="flex:1;min-width:0"><div class="n">${esc(p.name)}</div>${p.description ? `<div class="d">${esc(p.description)}</div>` : ''}</div>${/^https:\/\//.test(p.image_url || '') ? `<img class="jm-img" loading="lazy" alt="" src="${esc(p.image_url)}">` : ''}<div style="display:flex;align-items:center"><b>${from(p)}</b><button class="jm-add" aria-label="Ajouter">+</button></div></div>`).join('') || '<p>Aucun produit.</p>') +
                '<div style="height:90px"></div>';
            el.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { cat = b.dataset.c; draw(); window.scrollTo(0, 0); });
            el.querySelectorAll('[data-p]').forEach(d => d.onclick = () => product(d.dataset.p));
            bar();
        };
        const barEl = document.createElement('div'); barEl.className = 'jm-bar'; barEl.hidden = true; document.body.appendChild(barEl);
        const bar = () => {
            const n = cart.reduce((a, l) => a + l.qty, 0), t = cart.reduce((a, l) => a + l.total, 0);
            barEl.hidden = !n; barEl.innerHTML = `<span>🛒 Ma commande (${n})</span><span>${eur(t)}</span>`; barEl.onclick = openCart;
        };
        const bg = document.createElement('div'); bg.className = 'jm-bg'; bg.hidden = true; document.body.appendChild(bg);
        const sheet = h => { bg.innerHTML = '<div class="jm-sheet"><button class="jm-x" aria-label="Fermer">✕</button>' + h + '</div>'; bg.hidden = false; bg.querySelector('.jm-x').onclick = close; };
        const close = () => { bg.hidden = true; bar(); };
        bg.onclick = e => { if (e.target === bg) close(); };

        function product(id) {
            const p = cats.flatMap(c => c.products).find(x => x.id === id); if (!p) return;
            const s = { v: p.variants[0], opts: {}, rem: {}, q: 1, note: '' };
            const price = (o) => (o.variant_prices && o.variant_prices[s.v.name] != null) ? o.variant_prices[s.v.name] : o.price_cents;
            const unit = () => {
                let u = s.v.price_cents;
                p.groups.forEach(g => { let left = g.included_count || 0; g.options.filter(o => s.opts[o.id]).forEach(o => { u += Math.max(1 - left, 0) * price(o); left = Math.max(left - 1, 0); }); });
                return u;
            };
            const cnt = g => g.options.filter(o => s.opts[o.id]).length;
            const view = () => {
                let h = `<h3>${esc(p.name)}</h3><div class="hint">${esc(p.description || '')}</div>`;
                if (p.variants.length > 1) h += '<div class="jm-g"><b>Taille</b>' + p.variants.map(v => `<label><span><input type="radio" name="v" value="${v.id}" ${v.id === s.v.id ? 'checked' : ''}> ${esc(v.name)}</span><span>${eur(v.price_cents)}</span></label>`).join('') + '</div>';
                p.groups.forEach(g => {
                    if (!g.options.length) return;
                    const single = g.max_select === 1;
                    h += `<div class="jm-g"><b>${esc(g.name)} <small>${g.min_select > 0 ? 'obligatoire' : ''}</small></b>` + g.options.map(o => `<label><span><input type="${single ? 'radio' : 'checkbox'}" name="g${g.id}" data-g="${g.id}" data-o="${o.id}" ${s.opts[o.id] ? 'checked' : ''}> ${esc(o.name)}</span>${price(o) > 0 ? `<span>+${eur(price(o))}</span>` : ''}</label>`).join('') + '</div>';
                });
                if (p.ingredients.length) h += '<div class="jm-g"><b>Retirer</b>' + p.ingredients.map((i, k) => `<label><span><input type="checkbox" data-r="${k}" ${s.rem[i] ? 'checked' : ''}> Sans ${esc(i)}</span></label>`).join('') + '</div>';
                h += `<input class="jm-in" id="jm-n" maxlength="200" placeholder="Précision (sans oignon, bien cuit…)" value="${esc(s.note)}"><div class="jm-q"><button id="jm-m">−</button><b>${s.q}</b><button id="jm-pl">+</button></div><div class="jm-err" id="jm-e"></div><button class="jm-big" id="jm-a">Ajouter · ${eur(unit() * s.q)}</button>`;
                sheet(h);
                const keepNote = () => { s.note = bg.querySelector('#jm-n').value; };
                bg.querySelectorAll('[name=v]').forEach(i => i.onchange = () => { keepNote(); s.v = p.variants.find(v => v.id === i.value); view(); });
                bg.querySelectorAll('[data-o]').forEach(i => i.onchange = () => {
                    keepNote();
                    const g = p.groups.find(x => x.id === i.dataset.g);
                    if (g.max_select === 1) { g.options.forEach(o => delete s.opts[o.id]); s.opts[i.dataset.o] = 1; }
                    else if (i.checked) { if (g.max_select && cnt(g) >= g.max_select) { i.checked = false; bg.querySelector('#jm-e').textContent = g.name + ' : ' + g.max_select + ' maximum'; return; } s.opts[i.dataset.o] = 1; }
                    else delete s.opts[i.dataset.o];
                    view();
                });
                bg.querySelectorAll('[data-r]').forEach(i => i.onchange = () => { const n = p.ingredients[+i.dataset.r]; if (i.checked) s.rem[n] = 1; else delete s.rem[n]; });
                bg.querySelector('#jm-m').onclick = () => { keepNote(); if (s.q > 1) { s.q--; view(); } };
                bg.querySelector('#jm-pl').onclick = () => { keepNote(); if (s.q < 20) { s.q++; view(); } };
                bg.querySelector('#jm-a').onclick = () => {
                    keepNote();
                    const bad = p.groups.find(g => cnt(g) < g.min_select);
                    if (bad) { bg.querySelector('#jm-e').textContent = bad.name + ' : faites votre choix'; return; }
                    const names = [], oids = [];
                    p.groups.forEach(g => g.options.forEach(o => { if (s.opts[o.id]) { names.push('+ ' + o.name); oids.push(o.id); } }));
                    const rem = Object.keys(s.rem); rem.forEach(r => names.push('SANS ' + r));
                    cart.push({ p, v: s.v, oids, rem, qty: s.q, note: s.note.trim(), names, total: unit() * s.q, label: p.name + (p.variants.length > 1 ? ' ' + s.v.name : '') });
                    close();
                };
            };
            view();
        }

        function openCart() {
            const t = cart.reduce((a, l) => a + l.total, 0);
            let h = `<h3>Ma commande${table ? ' · ' + esc(tableWord) + ' ' + esc(table) : ''}</h3>` + cart.map((l, i) => `<div class="jm-l"><div style="flex:1"><b>${l.qty} × ${esc(l.label)}</b>${l.names.length ? `<small>${esc(l.names.join(', '))}</small>` : ''}${l.note ? `<small>» ${esc(l.note)}</small>` : ''}</div><div>${eur(l.total)}</div><div data-x="${i}" style="cursor:pointer;padding-left:10px">✕</div></div>`).join('');
            h += `<div style="display:flex;justify-content:space-between;font-weight:800;font-size:1.1rem;margin-top:12px"><span>Total</span><span>${eur(t)}</span></div>`;
            if (!table) h += `<input class="jm-in" id="jm-t" maxlength="20" placeholder="Numéro de table *">`;
            h += '<input class="jm-in" id="jm-nm" maxlength="40" placeholder="Votre prénom (facultatif)"><textarea class="jm-in" id="jm-nt" rows="2" maxlength="300" placeholder="Une remarque pour la cuisine ? (facultatif)"></textarea>';
            h += '<p class="hint">Le paiement se fait au restaurant.</p><div class="jm-err" id="jm-e"></div><button class="jm-big" id="jm-s">Envoyer ma commande</button><button class="jm-big ghost" id="jm-b">Continuer mes choix</button>';
            sheet(h);
            bg.querySelectorAll('[data-x]').forEach(x => x.onclick = () => { cart.splice(+x.dataset.x, 1); cart.length ? openCart() : close(); });
            bg.querySelector('#jm-b').onclick = close;
            bg.querySelector('#jm-s').onclick = async () => {
                const tb = table || (bg.querySelector('#jm-t') || {}).value.trim();
                const err = bg.querySelector('#jm-e'), btn = bg.querySelector('#jm-s');
                if (!tb) { err.textContent = 'Indiquez votre numéro de table'; return; }
                btn.disabled = true; err.textContent = '';
                const items = cart.map(l => ({ product_id: l.p.id, variant_id: l.v.id, quantity: l.qty, option_ids: l.oids, removed: l.rem, notes: l.note }));
                try {
                    const r = await rpc('table_order_submit', { p_slug: slug, p_table: tb, p_items: items, p_name: bg.querySelector('#jm-nm').value, p_notes: bg.querySelector('#jm-nt').value });
                    cart = [];
                    sheet(`<div class="jm-ok"><div style="font-size:2.4rem">✅</div><h3>Commande envoyée !</h3><div class="num">N° ${esc(r.number)}</div><b>${esc(tableWord)} ${esc(tb)}</b><p class="hint">Elle arrive en cuisine. Le paiement se fait au restaurant.</p><button class="jm-big" id="jm-o">Commander autre chose</button></div>`);
                    bg.querySelector('#jm-o').onclick = close;
                } catch (e) { btn.disabled = false; err.textContent = e.message; }
            };
        }
        draw();

        // Mise à jour automatique : un produit mis en rupture dans la caisse disparaît de la carte déjà ouverte
        // (toutes les 45 s, et au retour sur la page) ; il est aussi retiré du panier avec un message.
        let busy = false;
        const refresh = async () => {
            if (busy || document.hidden || !bg.hidden) return;   // pas pendant qu'une fenêtre (produit, panier) est ouverte
            busy = true;
            try {
                const m = await rpc('public_menu', { p_slug: slug });
                if (!m || !m.categories) return;
                cats = m.categories.filter(c => c.products.length);
                const ids = new Set(cats.flatMap(c => c.products.map(p => p.id)));
                const removed = cart.filter(l => !ids.has(l.p.id));
                cart = cart.filter(l => ids.has(l.p.id));
                if (!cats.some(c => c.id === cat)) cat = cats[0] && cats[0].id;
                draw();
                if (removed.length) el.insertAdjacentHTML('afterbegin', '<div class="jm-note">Plus disponible, retiré de votre commande : ' + removed.map(l => esc(l.label)).join(', ') + '</div>');
            } catch (e) { /* hors ligne : on garde la carte affichée */ } finally { busy = false; }
        };
        setInterval(refresh, 45000);
        document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
        return true;
    }
    return { mount };
})();
