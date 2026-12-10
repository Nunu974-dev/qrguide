// ===== Panneau admin : comptes clients et services =====
// Dépend de : firebase, auth, db, firebaseConfig (firebase-config.js), SERVICES et computeServices (js/services.js)
let accUsers = [];
let accResto = {};
let accActivity = {};
const accEsc = v => String(v ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

function accFormServices() {
    document.getElementById('nc-services').innerHTML = Object.keys(SERVICES).map(k =>
        `<label><input type="checkbox" class="nc-svc" value="${k}" ${k === 'logements' ? 'checked' : ''}> ${SERVICES[k].icon} ${SERVICES[k].label}</label>`).join('');
}

function accRandomPassword() {
    const a = new Uint32Array(5); crypto.getRandomValues(a);
    return 'Qg!' + Array.from(a).map(n => n.toString(36)).join('') + 'Zx9';
}

// Recherche d'établissement dans la base officielle (API publique recherche-entreprises.api.gouv.fr), par nom ou SIRET/SIREN
let accCoTimer = null, accCoList = [];
function accCompanySearch() {
    clearTimeout(accCoTimer);
    const q = document.getElementById('nc-search').value.trim(), box = document.getElementById('nc-results');
    if (q.length < 3) { box.style.display = 'none'; return; }
    accCoTimer = setTimeout(async () => {
        box.style.display = 'block'; box.innerHTML = '<div style="padding:12px;color:#888;">Recherche…</div>';
        try {
            const r = await fetch('https://recherche-entreprises.api.gouv.fr/search?per_page=8&q=' + encodeURIComponent(q.replace(/\s/g, '').match(/^\d{9,14}$/) ? q.replace(/\s/g, '') : q));
            if (!r.ok) throw new Error('HTTP ' + r.status);
            const d = await r.json();
            accCoList = [];
            (d.results || []).forEach(c => {
                const ets = (c.matching_etablissements && c.matching_etablissements.length ? c.matching_etablissements : [c.siege]).filter(Boolean).slice(0, 3);
                ets.forEach(e => accCoList.push({
                    name: (e.nom_commercial || (e.liste_enseignes || [])[0] || c.nom_complet || '').toString(),
                    legal: c.nom_complet || '', siret: e.siret || '', address: e.adresse || [e.code_postal, e.libelle_commune].filter(Boolean).join(' '),
                    open: e.etat_administratif !== 'F'
                }));
            });
            box.innerHTML = accCoList.length ? accCoList.map((c, i) => `<div onclick="accCompanyPick(${i})" style="padding:10px 12px;border-bottom:1px solid #eee;cursor:pointer;">
                <b>${accEsc(c.name)}</b>${c.open ? '' : ' <span style="color:#c0392b;font-size:.8rem;">(fermé)</span>'}<br>
                <small style="color:#666;">SIRET ${accEsc(c.siret)} · ${accEsc(c.address)}${c.legal && c.legal !== c.name ? '<br>' + accEsc(c.legal) : ''}</small></div>`).join('')
                : '<div style="padding:12px;color:#888;">Aucun résultat. Saisissez les informations à la main ci-dessous.</div>';
        } catch (e) {
            box.innerHTML = '<div style="padding:12px;color:#c0392b;">Recherche indisponible : saisissez les informations à la main.</div>';
        }
    }, 350);
}
function accCompanyPick(i) {
    const c = accCoList[i]; if (!c) return;
    document.getElementById('nc-company').value = c.name;
    document.getElementById('nc-siret').value = c.siret;
    document.getElementById('nc-address').value = c.address;
    document.getElementById('nc-search').value = '';
    document.getElementById('nc-results').style.display = 'none';
}

// Panneau « nouveau client » : replié, il s'ouvre avec le bouton « Ajouter un client »
function accToggleNew(force) {
    const card = document.getElementById('nc-card'), btn = document.getElementById('nc-toggle');
    const open = typeof force === 'boolean' ? force : card.style.display === 'none';
    card.style.display = open ? '' : 'none';
    btn.textContent = open ? '✕ Fermer' : '➕ Ajouter un client';
    if (open) { card.scrollIntoView({ behavior: 'smooth', block: 'start' }); const f = document.getElementById('nc-search'); if (f) f.focus(); }
}

// Ouvre un compte client : l'administrateur reste connecté, le client reçoit un e-mail pour choisir son mot de passe
async function accCreate() {
    const msg = document.getElementById('nc-msg'), btn = document.getElementById('nc-btn');
    const first = document.getElementById('nc-first').value.trim(), last = document.getElementById('nc-last').value.trim();
    const email = document.getElementById('nc-email').value.trim().toLowerCase(), phone = document.getElementById('nc-phone').value.trim();
    const plan = document.getElementById('nc-plan').value;
    const company = document.getElementById('nc-company').value.trim(), address = document.getElementById('nc-address').value.trim();
    const siret = document.getElementById('nc-siret').value.replace(/\s/g, '');
    const services = {}; Object.keys(SERVICES).forEach(k => { services[k] = false; });
    document.querySelectorAll('.nc-svc').forEach(c => { services[c.value] = c.checked; });
    const fail = t => { msg.style.color = '#c0392b'; msg.textContent = t; btn.disabled = false; };
    if (!first || !last || !/^\S+@\S+\.\S+$/.test(email)) return fail('Indiquez le prénom, le nom et un e-mail valide.');
    if (!company) return fail('Indiquez le nom de l\'établissement (recherche par nom ou SIRET).');
    if (siret && !/^\d{14}$/.test(siret)) return fail('Le SIRET doit comporter 14 chiffres.');
    btn.disabled = true; msg.style.color = '#777'; msg.textContent = 'Création du compte…';
    const sec = firebase.initializeApp(firebaseConfig, 'sec-' + Date.now());
    try {
        const secAuth = sec.auth(); secAuth.languageCode = 'fr';
        const cred = await secAuth.createUserWithEmailAndPassword(email, accRandomPassword());
        const uid = cred.user.uid;
        await sec.firestore().collection('users').doc(uid).set({
            email, firstname: first, lastname: last, displayName: first + ' ' + last, phone, company, siret, address,
            role: 'client', plan, status: 'active', createdBy: auth.currentUser.uid,
            createdAt: firebase.firestore.FieldValue.serverTimestamp()
        });
        await db.collection('users').doc(uid).update({ services });
        await secAuth.signOut();
        const how = await accSendMail(uid, email, 'invite').catch(() => 'erreur');
        msg.style.color = '#2ecc71';
        msg.textContent = '✓ Compte créé. Un e-mail d\'invitation a été envoyé à ' + email + (how === 'firebase' ? ' (modèle standard Firebase, car : ' + accLastMailError + ')' : '') + '.';
        ['nc-search', 'nc-company', 'nc-siret', 'nc-address', 'nc-first', 'nc-last', 'nc-email', 'nc-phone'].forEach(i => { document.getElementById(i).value = ''; });
        accFormServices();
        await accLoad();
        setTimeout(() => { if (document.getElementById('nc-msg').textContent.startsWith('✓')) { accToggleNew(false); document.getElementById('nc-msg').textContent = ''; } }, 5000);
    } catch (e) {
        console.error(e);
        fail(e.code === 'auth/email-already-in-use' ? 'Cet e-mail a déjà un compte : retrouvez-le dans la liste ci-dessous pour gérer ses services.'
            : e.code === 'auth/invalid-email' ? 'Adresse e-mail invalide.'
            : 'Erreur : ' + (e.message || e.code));
    } finally {
        btn.disabled = false;
        try { await sec.delete(); } catch (e) {}
    }
}

async function accLoad() {
    const list = document.getElementById('adm-list');
    list.innerHTML = '<p style="color:#888;">Chargement…</p>';
    try {
        const snap = await db.collection('users').get();
        accUsers = [];
        snap.forEach(d => accUsers.push(Object.assign({ id: d.id }, d.data())));
        // Comptes sans droits enregistrés : on regarde s'ils ont déjà une carte restaurant (accès historique)
        await Promise.all(accUsers.filter(u => !u.services && u.role !== 'admin').map(async u => {
            try { u._hasResto = (await db.collection('restaurants').doc(u.id).get()).exists; } catch (e) { u._hasResto = false; }
        }));
        try { accResto = {}; (await db.collection('restaurants').get()).forEach(d => { accResto[d.id] = d.data(); }); } catch (e) { accResto = {}; }
        // Nombre de guides logements réellement créés par chaque client
        await Promise.all(accUsers.filter(u => u.role !== 'admin').map(async u => {
            try { u._nbGuides = (await db.collection('users').doc(u.id).collection('logements').get()).size; } catch (e) { u._nbGuides = 0; }
        }));
        accUsers.sort((a, b) => String(a.displayName || a.email || '').localeCompare(String(b.displayName || b.email || '')));
        accRender();
        accLoadActivity();
        accSyncBilling();
    } catch (e) {
        list.innerHTML = '<p style="color:#c0392b;">Impossible de charger les comptes : ' + accEsc(e.message) + '</p>';
    }
}

// État réel des prélèvements (SEPA validé ou en attente, carte…) : lu chez Stripe par le serveur, en arrière-plan, à chaque ouverture
async function accSyncBilling() {
    try {
        const token = await auth.currentUser.getIdToken();
        const r = await fetch(ACC_BACKEND + '/admin/billing-sync-all', { method: 'POST', headers: { Authorization: 'Bearer ' + token } });
        if (!r.ok) return;
        const map = (await r.json()).users || {};
        accUsers.forEach(u => { if (map[u.id]) Object.assign(u, map[u.id]); });
        if (typeof allUsers !== 'undefined') allUsers.forEach(u => { const m = map[u.uid || u.id]; if (m) Object.assign(u, m); });
        if (typeof updateDashboardStats === 'function' && typeof allUsers !== 'undefined' && allUsers.length) updateDashboardStats();
        accRender();
    } catch (e) { console.warn('Synchronisation des prélèvements indisponible', e); }
}

// Dernières connexions (via le serveur, en arrière-plan : n'empêche pas l'affichage de la liste)
async function accLoadActivity() {
    try {
        const token = await auth.currentUser.getIdToken();
        const r = await fetch(ACC_BACKEND + '/admin/auth-activity', { method: 'POST', headers: { Authorization: 'Bearer ' + token } });
        if (!r.ok) return;
        accActivity = (await r.json()).users || {};
        accRender();
    } catch (e) { console.warn('Activité des comptes indisponible', e); }
}
// Pastilles « invitation envoyée » et « dernière connexion »
function accActivityTags(u) {
    const d = t => new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) + ' à ' + new Date(t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    const inv = u.lastInviteAt && u.lastInviteAt.toDate ? u.lastInviteAt.toDate().getTime() : null;
    let html = inv ? '<span class="adm-tag" title="Dernier e-mail envoyé au client : ' + accEsc(u.lastInviteKind || '') + '">✉️ ' + accEsc(u.lastInviteKind || 'E-mail') + ' envoyé le ' + d(inv) + '</span>' : '';
    const a = accActivity[u.id];
    if (a) {
        if (a.lastSignIn && inv && a.lastSignIn < inv) html += ' <span class="adm-tag">🟡 Pas reconnecté depuis l\'envoi (dernière connexion le ' + d(a.lastSignIn) + ')</span>';
        else if (a.lastSignIn) html += ' <span class="adm-tag ok">🟢 Dernière connexion le ' + d(a.lastSignIn) + '</span>';
        else if (inv && Date.now() - inv > 3 * 864e5) html += ' <span class="adm-tag warn">🟠 Jamais connecté, ' + Math.floor((Date.now() - inv) / 864e5) + ' j après l\'envoi : à relancer</span>';
        else html += ' <span class="adm-tag">⚪ Jamais connecté</span>';
    }
    return html;
}

const ACC_PLANS = { offert: 'Offert', mensuel: 'Mensuel', annuel: 'Annuel' };
const ACC_STATUS = { active: 'Actif', suspendu: 'Suspendu' };

function accRender() {
    const q = (document.getElementById('adm-search').value || '').toLowerCase().trim();
    const f = document.getElementById('adm-filter').value;
    const val = id => (document.getElementById(id) || {}).value || 'all';
    const showSpecial = !!(document.getElementById('adm-showspecial') || {}).checked;
    const isCompany = u => !!(u.company || u.siret);
    const etat = u => {
        if (u.status === 'suspendu') return 'suspendu';
        if (u.billingStatus === 'impaye') return 'impaye';
        if (u.plan === 'offert' || !u.plan) return 'actif';
        return u.stripeSubscriptionId && u.billingStatus === 'active' ? 'actif' : 'attente';
    };
    const rows = accUsers.filter(u => {
        if (!showSpecial && (u.role === 'admin' || u.isDemo)) return false;
        if (val('adm-type') === 'entreprise' && !isCompany(u)) return false;
        if (val('adm-type') === 'particulier' && isCompany(u)) return false;
        if (val('adm-etat') !== 'all' && etat(u) !== val('adm-etat')) return false;
        if (q && !(String(u.displayName || '') + ' ' + String(u.email || '') + ' ' + String(u.company || '') + ' ' + String(u.siret || '')).toLowerCase().includes(q)) return false;
        if (f === 'suspendu') return u.status === 'suspendu';
        if (f && f !== 'all') return grantedServices(u, u._hasResto)[f];
        return true;
    });
    if (val('adm-sort') === 'recent') rows.sort((a, b) => ((b.createdAt && b.createdAt.toMillis ? b.createdAt.toMillis() : 0) - (a.createdAt && a.createdAt.toMillis ? a.createdAt.toMillis() : 0)));
    else rows.sort((a, b) => String(a.company || a.displayName || a.email || '').localeCompare(String(b.company || b.displayName || b.email || ''), 'fr'));
    const nouveaux = accUsers.filter(u => u.billingSince && u.billingSince.toDate && (Date.now() - u.billingSince.toDate().getTime()) < 14 * 864e5);
    document.getElementById('adm-count').textContent = rows.length + ' compte(s) affiché(s) sur ' + accUsers.length + (showSpecial ? '' : ' (comptes démo et admin masqués)') + (nouveaux.length ? ' · 🆕 ' + nouveaux.length + ' prélèvement(s) enregistré(s) ces 14 derniers jours : ' + nouveaux.map(u => u.company || u.displayName).join(', ') : '');
    const eur = n => n.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
    const btn = (cls, js, label, title) => `<button type="button" class="cl-btn ${cls || ''}" onclick="${js}" title="${accEsc(title || '')}">${label}</button>`;
    document.getElementById('adm-list').innerHTML = rows.map(u => {
        const sv = grantedServices(u, u._hasResto), legacy = !u.services && u.role !== 'admin', isAdm = u.role === 'admin';
        const created = u.createdAt && u.createdAt.toDate ? u.createdAt.toDate().toLocaleDateString('fr-FR') : '';
        const bs = u.billingStatus, qty = accQty(u), real = accReal(u);
        const since = u.billingSince && u.billingSince.toDate ? u.billingSince.toDate() : null;
        const fresh = since && (Date.now() - since.getTime()) < 14 * 864e5;
        const payant = ['mensuel', 'annuel'].includes(u.plan);
        const hasSub = !!u.stripeSubscriptionId && bs !== 'resilie' && bs !== 'introuvable';
        const year = u.plan === 'annuel';
        const std = year ? 98.90 : 9.89, custom = Number(u.unitPrice) > 0 ? Number(u.unitPrice) : 0;
        const unit = custom || std;
        const per = year ? 'par an' : 'par mois';
        const name = accEsc(u.company || u.displayName || '(sans nom)');

        // ---- Bloc « Ce qu'il paye » : calculé automatiquement à partir des réglages ----
        const lines = [];
        if (sv.logements) lines.push(['🏠', 'Guides logements créés', real.guides + ' / ' + qty.guides + ' disponibles']);
        if (sv.restaurant) lines.push(['🍽️', 'Restaurants créés', real.resto + ' / ' + qty.resto + ' disponibles']);
        if (sv.voitures) lines.push(['🚗', 'Sites de location de voitures', qty.voit]);
        let pay;
        if (isAdm) pay = '<div class="cl-muted">Administrateur</div>';
        else if (u.isDemo) pay = lines.map(l => `<div class="cl-line"><span>${l[0]} ${l[1]}</span><b>${l[2]}</b></div>`).join('') + '<div class="cl-total">🎬 Compte de démonstration : rien à payer</div>';
        else if (!payant) pay = lines.map(l => `<div class="cl-line"><span>${l[0]} ${l[1]}</span><b>${l[2]}</b></div>`).join('') + '<div class="cl-total">Accès offert : 0 €</div>';
        else {
            pay = lines.map(l => `<div class="cl-line"><span>${l[0]} ${l[1]}</span><b>${l[2]}</b></div>`).join('')
                + `<div class="cl-total">${real.total} QR Guide créé${real.total > 1 ? 's' : ''} × ${eur(unit)} = <b>${eur(real.total * unit)} HT</b> ${per}</div>`;
            if (bs === 'introuvable') pay += '<div class="cl-alert">⚠️ Abonnement introuvable chez Stripe (créé en mode test ?)</div>';
            if (!hasSub) pay += '<div class="cl-alert">⚠️ Prélèvement non configuré : rien n\'est encore payé</div>' + btn('primary', `accPayLink('${u.id}',this)`, '💳 Envoyer le lien de prélèvement', 'Le client enregistre son IBAN ou sa carte');
            else {
                const mth = u.billedMethodLabel ? ' · ' + accEsc(u.billedMethodLabel) : '';
                if (bs === 'impaye') pay += '<div class="cl-alert">⚠️ Dernier prélèvement refusé' + mth + '</div>';
                else if (bs === 'en_attente') pay += '<div class="cl-wait">⏳ Prélèvement en attente de validation' + (u.billedMethod === 'sepa_debit' ? ' (SEPA : quelques jours ouvrés)' : '') + mth + '</div>';
                else if (bs === 'active') pay += '<div class="cl-ok">✓ Prélèvement actif' + mth + (fresh ? ' · enregistré le ' + since.toLocaleDateString('fr-FR') : '') + '</div>';
                else pay += '<div class="cl-wait">Abonnement enregistré, état en cours de vérification chez Stripe…' + mth + '</div>';
                if (hasSub && u.billedUnit && Math.abs(u.billedUnit - unit) > 0.004) pay += `<div class="cl-alert">⚠️ Stripe prélève ${eur(u.billedUnit)} par QR Guide au lieu de ${eur(unit)}</div>` + btn('primary', `accSyncQty('${u.id}')`, '🔄 Appliquer le prix et la quantité', 'Met à jour l\'abonnement Stripe (ajustement au prorata)');
                else if (u.billedQty && u.billedQty !== real.billed) pay += `<div class="cl-alert">⚠️ Stripe prélève ${u.billedQty} QR Guide (${eur(u.billedQty * unit)}) au lieu de ${real.billed} (${eur(real.billed * unit)})</div>` + btn('primary', `accSyncQty('${u.id}')`, '🔄 Appliquer le nouveau montant', 'Met à jour l\'abonnement Stripe (ajustement au prorata)');
            }
        }

        // ---- Option « menu à imprimer » : offerte 3 mois après la création du compte, puis 2 € HT/mois ----
        const printBlock = (isAdm || !sv.restaurant) ? '' : (() => {
            const po = !!(u.printOption && u.printOption.active);
            let until = null; if (u.createdAt && u.createdAt.toDate) { until = new Date(u.createdAt.toDate()); until.setMonth(until.getMonth() + 3); }
            const d = until ? until.toLocaleDateString('fr-FR') : '';
            const st = po ? '<b style="color:#1e7a45">✓ activée ' + (u.printOption.free ? '(offerte, sans facturation)' : '(2 € HT/mois)') + '</b>'
                : !until ? '<b>offerte (date de création inconnue)</b>'
                : Date.now() < until.getTime() ? '<b style="color:#1e7a45">🎁 offerte jusqu\'au ' + d + '</b>'
                : '<b style="color:#c0392b">🔒 verrouillée depuis le ' + d + '</b>';
            const open = accResto[u.id] ? `<a class="cl-btn" href="../menu-print.html?id=${u.id}" target="_blank" rel="noopener">🖨️ Ouvrir le menu à imprimer</a>` : '<span class="cl-muted">Menu pas encore créé</span>';
            return `<div class="cl-line"><span>🖨️ Menu à imprimer</span>${st}</div><div class="cl-act-tags" style="margin-bottom:6px">${open}${po ? btn('', `accPrintOptionRemove('${u.id}')`, '✖ Retirer l\'option', 'Supprime la ligne à 2 € de l\'abonnement Stripe du client (le cas échéant) et verrouille de nouveau le menu à imprimer') : btn('primary', `accPrintOptionSet('${u.id}','billed')`, '✅ Activer (2 € HT/mois)', 'Ajoute une ligne à 2 € HT par mois à l\'abonnement Stripe du client (24 € par an si abonnement annuel), sans prorata') + btn('', `accPrintOptionSet('${u.id}','free')`, '🎁 Offrir', 'Active l\'option sans aucune facturation')}</div>`;
        })();

        // ---- Bloc « Activité » : ce qu'il consomme ----
        const activity = isAdm ? '' : `<div class="cl-line"><span>Compte créé</span><b>${created || '—'}</b></div>${printBlock}<div class="cl-act-tags">${accActivityTags(u) || '<span class="adm-tag">Pas encore d\'information de connexion</span>'}</div>`;

        // ---- Réglages (repliés) ----
        const settings = isAdm ? '' : `
            <div class="cl-set-grid">
                <div><h6>Services</h6><div class="adm-svc">${Object.keys(SERVICES).map(k => `<label><input type="checkbox" ${sv[k] ? 'checked' : ''} onchange="accToggle('${u.id}','${k}',this)"> ${SERVICES[k].icon} ${SERVICES[k].label}</label>`).join('')}</div></div>
                <div><h6>Formule et statut</h6>
                    <select onchange="accSet('${u.id}','plan',this.value)" title="Formule">${Object.keys(ACC_PLANS).map(p => `<option value="${p}" ${u.plan === p ? 'selected' : ''}>${ACC_PLANS[p]}</option>`).join('')}${u.plan && !ACC_PLANS[u.plan] ? `<option selected>${accEsc(u.plan)}</option>` : ''}</select>
                    <select onchange="accSet('${u.id}','status',this.value)" title="Statut" class="st-${u.status === 'suspendu' ? 'off' : 'on'}">${Object.keys(ACC_STATUS).map(s => `<option value="${s}" ${(u.status || 'active') === s ? 'selected' : ''}>${ACC_STATUS[s]}</option>`).join('')}</select></div>
                <div><h6>Prix par QR Guide (HT)</h6><label class="adm-max" title="Prix de lancement ou tarif négocié. Vide = tarif standard (9,89 € par mois, 98,90 € par an)"><input type="number" step="0.01" min="0" style="width:90px" placeholder="${std.toLocaleString('fr-FR')}" value="${custom || ''}" onchange="accSetPrice('${u.id}',this)"> € ${per}</label>${custom ? '<div class="cl-muted" style="margin-top:4px">🚀 Prix spécial (standard : ' + std.toLocaleString('fr-FR') + ' €)</div>' : ''}</div>
                <div><h6>Frais de création et personnalisation du menu digital QRGuide (HT)</h6><label class="adm-max" title="Frais uniques ajoutés au lien de prélèvement (première facture). Vide = aucun frais"><input type="number" step="0.01" min="0" style="width:90px" placeholder="0" value="${Number(u.setupFee) > 0 ? Number(u.setupFee) : ''}" onchange="accSetSetupFee('${u.id}',this)"> € une seule fois</label>${Number(u.setupFee) > 0 ? '<div class="cl-muted" style="margin-top:4px">Ajoutés au prochain lien de prélèvement</div>' : ''}</div>
                <div><h6>Disponibles pour ce client (max)</h6>
                    ${sv.logements ? `<label class="adm-max">Guides logements <input type="number" min="1" max="99" value="${qty.guides}" onchange="accSet('${u.id}','maxLogements',Math.max(1,Math.min(99,parseInt(this.value,10)||5)))"></label>` : ''}
                    ${sv.restaurant ? `<label class="adm-max">Restaurants <input type="number" min="1" max="99" value="${qty.resto}" onchange="accSetQty('${u.id}','maxRestaurants',this)"></label>` : ''}
                    ${sv.voitures ? `<label class="adm-max">Sites voitures <input type="number" min="1" max="99" value="${qty.voit}" onchange="accSetQty('${u.id}','maxVoitures',this)"></label>` : ''}</div>
                ${sv.restaurant ? `<div><h6>Site de commande du client</h6><div class="cl-muted" style="margin-bottom:6px">Le QR code envoie directement vers son propre site (laisser vide = carte QR Guide)</div>${Array.from({ length: qty.resto }, (_, i) => { const rid = i === 0 ? u.id : u.id + '__' + (i + 1); return `<label class="adm-max">${qty.resto > 1 ? 'Restaurant n°' + (i + 1) : 'Adresse'} <input type="url" placeholder="https://sonsite.fr/commande" style="width:230px" value="${accEsc((accResto[rid] || {}).externalUrl || '')}" onchange="accSetExternal('${rid}',this)"></label>`; }).join('')}</div>
                <div><h6>Caisse JORDERS©</h6>${Array.from({ length: qty.resto }, (_, i) => { const rid = i === 0 ? u.id : u.id + '__' + (i + 1); const jo = (accResto[rid] || {}).jorders || ''; return `<label class="adm-max">${qty.resto > 1 ? 'Restaurant n°' + (i + 1) : 'Identifiant'} <input type="text" placeholder="identifiant" style="width:150px" value="${accEsc(jo)}" onchange="accSetJorders('${rid}',this)"></label>${jo ? btn('', `accTablesQR('${rid}')`, '🍽️ QR des tables', 'Planche de QR codes à imprimer, un par table') : ''}`; }).join('')}</div>` : ''}
            </div>`;

        // ---- Actions (repliées) ----
        const actions = isAdm ? '' : [
            btn('', `accResetMail('${u.id}')`, '✉️ Renvoyer l\'accès (mot de passe)', 'Envoie au client un e-mail pour choisir un nouveau mot de passe'),
            btn('', `accChangeEmail('${u.id}')`, '✏️ Changer l\'e-mail', 'Changer l\'adresse e-mail de connexion'),
            hasSub && u.plan === 'mensuel' ? btn('', `accBillingDay('${u.id}')`, '📅 Jour de prélèvement', 'Choisir le jour du mois où le client est prélevé') : '',
            payant && (hasSub && bs === 'impaye') ? btn('', `accPayLink('${u.id}',this)`, '💳 Nouveau lien de prélèvement', '') : '',
            u.isDemo ? btn('', `accMakeDemo('${u.id}', false)`, '🎬 Retirer le statut démo', '') : btn('', `accMakeDemo('${u.id}', true)`, '🎬 Transformer en compte démo', 'Accès offert, tous les services, aucun prélèvement : pour présenter le produit aux clients'),
            btn('danger', `accClose('${u.id}')`, '🗑️ Clôturer / supprimer', 'Résilier l\'abonnement et fermer le compte, ou le supprimer définitivement')
        ].join('');

        return `<div class="adm-row cl${u.status === 'suspendu' ? ' off' : ''}">
            <div class="cl-head">
                <div class="cl-id"><b>${name}${isAdm ? ' · admin' : ''}</b><small>${u.company ? accEsc(u.displayName || '') + ' · ' : ''}${accEsc(u.email || '')}${u.phone ? ' · ' + accEsc(u.phone) : ''}${u.siret ? '<br>SIRET ' + accEsc(u.siret) : ''}</small></div>
                <div>${u.isDemo ? '<span class="adm-tag" style="background:#e8e0ff;color:#4a2fb0">🎬 Démo</span> ' : ''}${u.status === 'suspendu' ? '<span class="adm-tag warn">Suspendu</span>' : '<span class="adm-tag ok">Actif</span>'} ${payant ? `<span class="adm-tag">${ACC_PLANS[u.plan]}</span>` : (isAdm ? '' : '<span class="adm-tag">Offert</span>')}</div>
            </div>
            ${isAdm ? '' : `<div class="cl-cols">
                <div class="cl-box"><h5>💶 Ce qu'il paye</h5>${pay}</div>
                <div class="cl-box"><h5>📈 Activité</h5>${activity}</div>
            </div>
            <details class="cl-fold"><summary>⚙️ Réglages</summary>${settings}</details>
            <details class="cl-fold"><summary>🛠️ Actions</summary><div class="cl-actions">${actions}</div></details>`}
            <div class="adm-state ${legacy ? 'legacy' : ''}" id="adm-st-${u.id}">${isAdm ? '' : (legacy ? 'Accès historique' : '')}</div>
        </div>`;
    }).join('') || '<p style="color:#888;">Aucun compte trouvé.</p>';
}

// Envoie l'e-mail (aux couleurs de QR Guide, depuis le serveur) ; à défaut, retombe sur l'e-mail standard de Firebase
let accLastMailError = '';
async function accSendMail(uid, email, kind) {
    try {
        const token = await auth.currentUser.getIdToken();
        const r = await fetch(ACC_BACKEND + '/admin/send-invite', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ uid, kind }) });
        if (!r.ok) { let m = ''; try { m = (await r.json()).error; } catch (x) {} throw new Error(m || 'HTTP ' + r.status); }
        return 'qrguide';
    } catch (e) {
        console.error('Envoi QR Guide impossible, e-mail Firebase à la place :', e);
        accLastMailError = e.message;
        try { auth.languageCode = 'fr'; await auth.sendPasswordResetEmail(email); }
        catch (e2) { throw new Error('serveur QR Guide : ' + e.message + ' ; Firebase : ' + (e2.code || e2.message)); }
        return 'firebase';
    }
}

// Renvoie au client un e-mail pour choisir (ou changer) son mot de passe ; sert aussi de nouvelle invitation
async function accResetMail(uid) {
    const u = accUsers.find(x => x.id === uid), st = document.getElementById('adm-st-' + uid);
    if (!u || !u.email) return;
    if (!confirm('Envoyer à ' + u.email + ' un e-mail pour choisir son mot de passe ?')) return;
    st.className = 'adm-state'; st.textContent = 'Envoi…';
    try {
        const how = await accSendMail(uid, u.email, 'reset');
        st.textContent = '✓ E-mail envoyé à ' + u.email + (how === 'firebase' ? ' (modèle standard Firebase, car : ' + accLastMailError + ')' : '');
    } catch (e) {
        st.className = 'adm-state err'; st.textContent = 'Envoi impossible — ' + (e.message || e.code); console.error(e);
    }
}

// Change l'e-mail de connexion (via le serveur) puis envoie au client un e-mail pour choisir son mot de passe
async function accChangeEmail(uid) {
    const u = accUsers.find(x => x.id === uid), st = document.getElementById('adm-st-' + uid);
    if (!u) return;
    const v = prompt('Nouvelle adresse e-mail de connexion pour ' + (u.company || u.displayName || u.email) + ' :', u.email || '');
    if (v === null) return;
    const email = v.trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(email)) { alert('Adresse e-mail invalide.'); return; }
    if (email === (u.email || '').toLowerCase()) return;
    st.className = 'adm-state'; st.textContent = 'Changement en cours… (le serveur peut mettre 30 s à se réveiller)';
    try {
        const token = await auth.currentUser.getIdToken();
        const r = await fetch(ACC_BACKEND + '/admin/update-email', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ uid, email }) });
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || 'Erreur ' + r.status);
        u.email = email;
        try { await accSendMail(uid, email, 'invite'); } catch (e) { console.error(e); }
        accRender();
        const e2 = document.getElementById('adm-st-' + uid); if (e2) e2.textContent = '✓ E-mail changé. Un e-mail de mot de passe a été envoyé à ' + email;
    } catch (e) {
        st.className = 'adm-state err'; st.textContent = 'Changement impossible : ' + e.message; console.error(e);
    }
}

// Clôture (abonnement résilié + compte bloqué) ou suppression définitive d'un client
async function accClose(uid) {
    const u = accUsers.find(x => x.id === uid), st = document.getElementById('adm-st-' + uid);
    if (!u) return;
    const nom = u.company || u.displayName || u.email;
    const v = prompt('Que faire de « ' + nom + ' » ?\n\n1 = Clôturer : abonnement Stripe résilié, compte suspendu et connexion bloquée (données conservées, réversible)\n2 = Supprimer définitivement : abonnement résilié + compte et données effacés (irréversible)\n\nTapez 1 ou 2 :', '1');
    if (v === null) return;
    const mode = v.trim() === '2' ? 'delete' : v.trim() === '1' ? 'close' : null;
    if (!mode) { alert('Tapez 1 ou 2.'); return; }
    if (mode === 'delete') {
        const t = prompt('SUPPRESSION DÉFINITIVE de ' + nom + '.\nTapez SUPPRIMER pour confirmer :');
        if (t !== 'SUPPRIMER') return;
    } else if (!confirm('Clôturer le compte de ' + nom + ' et résilier son abonnement ?')) return;
    st.className = 'adm-state'; st.textContent = 'En cours… (le serveur peut mettre 30 s à se réveiller)';
    try {
        const token = await auth.currentUser.getIdToken();
        const r = await fetch(ACC_BACKEND + '/admin/close-account', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ uid, mode }) });
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || 'Erreur ' + r.status);
        st.textContent = '✓ ' + j.done.join(' ; ');
        if (mode === 'delete') { accUsers = accUsers.filter(x => x.id !== uid); setTimeout(() => { if (typeof accRender === 'function') accRender(); }, 1500); }
    } catch (e) {
        st.className = 'adm-state err'; st.textContent = 'Impossible : ' + e.message; console.error(e);
    }
}

// Change le jour du mois du prélèvement (abonnement mensuel déjà enregistré)
async function accBillingDay(uid) {
    const u = accUsers.find(x => x.id === uid), st = document.getElementById('adm-st-' + uid);
    const v = prompt('Quel jour du mois prélever ' + (u.company || u.displayName || '') + ' ? (1 à 28)\n\nLe prochain prélèvement est décalé à ce jour (sans prorata), puis tous les mois ce même jour.', '5');
    if (v === null) return;
    const day = parseInt(v, 10);
    if (!(day >= 1 && day <= 28)) { alert('Indiquez un jour entre 1 et 28.'); return; }
    st.className = 'adm-state'; st.textContent = 'Changement en cours… (le serveur peut mettre 30 s à se réveiller)';
    try {
        const token = await auth.currentUser.getIdToken();
        const r = await fetch(ACC_BACKEND + '/admin/billing-day', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ uid, day }) });
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || 'Erreur ' + r.status);
        st.textContent = '✓ Prochain prélèvement le ' + new Date(j.nextBilling * 1000).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) + ', puis le ' + day + ' de chaque mois';
    } catch (e) {
        st.className = 'adm-state err'; st.textContent = 'Changement impossible : ' + e.message; console.error(e);
    }
}

// Active l'option « menu à imprimer » pour un client : facturée (ligne Stripe) ou offerte
async function accPrintOptionSet(uid, mode) {
    const u = accUsers.find(x => x.id === uid), st = document.getElementById('adm-st-' + uid), nom = u.company || u.displayName || '';
    if (!confirm(mode === 'free' ? 'Offrir l\'option « menu à imprimer » à ' + nom + ' ?\n\nAucune facturation.' : 'Activer l\'option « menu à imprimer » pour ' + nom + ' ?\n\nUne ligne à 2 € HT par mois (24 € HT par an si abonnement annuel) est ajoutée à son abonnement Stripe, sans prorata, dès la prochaine échéance.')) return;
    st.className = 'adm-state'; st.textContent = 'Activation en cours… (le serveur peut mettre 30 s à se réveiller)';
    try {
        const token = await auth.currentUser.getIdToken();
        const r = await fetch(ACC_BACKEND + '/admin/print-option-set', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ uid, mode }) });
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || 'Erreur ' + r.status);
        u.printOption = { active: true, free: mode === 'free' }; accRender();
        const st2 = document.getElementById('adm-st-' + uid); if (st2) { st2.className = 'adm-state ok'; st2.textContent = '✓ Option activée' + (mode === 'free' ? ' (offerte)' : ' (2 € HT/mois ajoutés à l\'abonnement Stripe)'); }
    } catch (e) {
        st.className = 'adm-state err'; st.textContent = 'Activation impossible : ' + e.message; console.error(e);
    }
}

// Retire l'option « menu à imprimer » (ligne à 2 € de l'abonnement Stripe) : le client retrouve le verrou
async function accPrintOptionRemove(uid) {
    const u = accUsers.find(x => x.id === uid), st = document.getElementById('adm-st-' + uid);
    if (!confirm('Retirer l\'option « menu à imprimer » de ' + (u.company || u.displayName || '') + ' ?\n\nLa ligne à 2 € est supprimée de son abonnement Stripe (sans remboursement ni prorata) et le menu à imprimer est de nouveau verrouillé.')) return;
    st.className = 'adm-state'; st.textContent = 'Retrait en cours… (le serveur peut mettre 30 s à se réveiller)';
    try {
        const token = await auth.currentUser.getIdToken();
        const r = await fetch(ACC_BACKEND + '/admin/print-option-remove', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ uid }) });
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || 'Erreur ' + r.status);
        delete u.printOption; accRender();
        const st2 = document.getElementById('adm-st-' + uid); if (st2) { st2.className = 'adm-state ok'; st2.textContent = '✓ Option retirée' + (j.stripeRemoved ? ' (ligne supprimée dans Stripe)' : ' (ligne déjà absente de Stripe)'); }
    } catch (e) {
        st.className = 'adm-state err'; st.textContent = 'Retrait impossible : ' + e.message; console.error(e);
    }
}

// Lien Stripe où le client enregistre son IBAN (prélèvement SEPA) ou sa carte ; l'abonnement se lie ensuite tout seul au compte
const ACC_BACKEND = 'https://qrguide-backend.onrender.com';
async function accPayLink(uid, btn) {
    const u = accUsers.find(x => x.id === uid), st = document.getElementById('adm-st-' + uid);
    if (!u || !['mensuel', 'annuel'].includes(u.plan)) { alert('Choisissez d\'abord la formule Mensuel ou Annuel.'); return; }
    const send = confirm('Envoyer le lien de prélèvement par e-mail à ' + u.email + ' ?\n\nOK = envoi automatique au client\nAnnuler = copier seulement le lien');
    let billingDay = '';
    if (u.plan === 'mensuel') {
        const d = prompt('Jour de prélèvement chaque mois (1 à 28) ?\n\nLaissez vide : prélèvement à la même date que l\'inscription.\nExemple : 5 → le 5 de chaque mois (le début de période est facturé au prorata).', '');
        if (d === null) return;
        billingDay = String(parseInt(d, 10) >= 1 && parseInt(d, 10) <= 28 ? parseInt(d, 10) : '');
    }
    const old = btn.textContent; btn.disabled = true; btn.textContent = 'Création du lien… (le serveur peut mettre 30 s à se réveiller)';
    try {
        const token = await auth.currentUser.getIdToken();
        const r = await fetch(ACC_BACKEND + '/admin/subscription-link', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ uid, plan: u.plan, send, billingDay }) });
        const j = await r.json();
        if (!r.ok || !j.url) throw new Error(j.error || 'Erreur ' + r.status);
        try { await navigator.clipboard.writeText(j.url); } catch (e) {}
        const subj = 'Votre abonnement QR Guide', body = 'Bonjour ' + (u.firstname || '') + ',\n\nPour activer votre abonnement QR Guide (' + (u.plan === 'annuel' ? 'formule annuelle' : '9,89 € HT / mois par QR Guide') + '), enregistrez votre moyen de paiement (prélèvement SEPA ou carte) sur ce lien sécurisé Stripe :\n' + j.url + '\n\nCordialement,\nClub Marketing — QR Guide';
        st.className = 'adm-state'; st.innerHTML = (j.sent ? '✓ Lien envoyé par e-mail à ' + accEsc(j.email) + ' (et copié). ' : '✓ Lien copié. ') + '<a href="mailto:' + encodeURIComponent(u.email) + '?subject=' + encodeURIComponent(subj) + '&body=' + encodeURIComponent(body) + '">Envoyer par e-mail au client</a>';
    } catch (e) {
        st.className = 'adm-state err'; st.textContent = 'Lien impossible : ' + e.message; console.error(e);
    } finally { btn.disabled = false; btn.textContent = old; }
}

// Nombre de QR Guide du client (guides + restaurants + sites de location) : base de la facturation (1 abonnement = 1 QR Guide)
// Ce que le client a réellement créé (c'est ce qui est facturé) : guides logements, restaurants, + sites voitures réglés
function accReal(u) {
    const sv = grantedServices(u, u._hasResto);
    const guides = sv.logements ? (u._nbGuides || 0) : 0;
    const restos = sv.restaurant ? Object.keys(accResto).filter(id => (id === u.id || id.startsWith(u.id + '__')) && Object.keys(accResto[id] || {}).some(k => k !== 'jorders')).length : 0;
    const voit = sv.voitures ? accQty(u).voit : 0;
    return { guides, resto: restos, voit, total: guides + restos + voit, billed: Math.max(1, guides + restos + voit) };
}
function accQty(u) {
    const sv = grantedServices(u, u._hasResto);
    const n = v => { const x = Math.floor(Number(v)); return x > 0 ? x : 1; };
    const guides = sv.logements ? (Number(u.maxLogements) > 0 ? n(u.maxLogements) : 5) : 0;
    const resto = n(u.maxRestaurants), voit = n(u.maxVoitures);
    return { guides, resto, voit, total: Math.max(1, guides + (sv.restaurant ? resto : 0) + (sv.voitures ? voit : 0)) };
}
async function accSetPrice(uid, input) {
    const u = accUsers.find(x => x.id === uid), st = document.getElementById('adm-st-' + uid);
    const v = parseFloat(String(input.value).replace(',', '.'));
    const val = v > 0 ? Math.round(v * 100) / 100 : null;
    st.className = 'adm-state'; st.textContent = 'Enregistrement…';
    try {
        await db.collection('users').doc(uid).update({ unitPrice: val === null ? firebase.firestore.FieldValue.delete() : val });
        if (val === null) delete u.unitPrice; else u.unitPrice = val;
        accRender();
        const s2 = document.getElementById('adm-st-' + uid); if (s2) s2.textContent = val === null ? '✓ Tarif standard' : '✓ Prix spécial enregistré : ' + val.toLocaleString('fr-FR') + ' € HT';
    } catch (e) { st.className = 'adm-state err'; st.textContent = 'Erreur : ' + e.message; console.error(e); }
}
async function accSetSetupFee(uid, input) {
    const u = accUsers.find(x => x.id === uid), st = document.getElementById('adm-st-' + uid);
    const v = parseFloat(String(input.value).replace(',', '.'));
    const val = v > 0 ? Math.round(v * 100) / 100 : null;
    st.className = 'adm-state'; st.textContent = 'Enregistrement…';
    try {
        await db.collection('users').doc(uid).update({ setupFee: val === null ? firebase.firestore.FieldValue.delete() : val });
        if (val === null) delete u.setupFee; else u.setupFee = val;
        accRender();
        const s2 = document.getElementById('adm-st-' + uid); if (s2) s2.textContent = val === null ? '✓ Aucun frais de création' : '✓ Frais de création enregistrés : ' + val.toLocaleString('fr-FR') + ' € HT (ajoutés au prochain lien de prélèvement)';
    } catch (e) { st.className = 'adm-state err'; st.textContent = 'Erreur : ' + e.message; console.error(e); }
}
async function accSetQty(uid, field, input) {
    const v = Math.max(1, Math.min(99, parseInt(input.value, 10) || 1));
    input.value = v;
    await accSet(uid, field, v);
    accRender();
}
async function accShowBilling(uid) {
    const u = accUsers.find(x => x.id === uid), st = document.getElementById('adm-st-' + uid);
    st.className = 'adm-state'; st.textContent = 'Lecture de Stripe… (le serveur peut mettre 30 s à se réveiller)';
    try {
        const token = await auth.currentUser.getIdToken();
        const r = await fetch(ACC_BACKEND + '/admin/billing-current', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ uid }) });
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || 'Erreur ' + r.status);
        const eur = n => n.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
        const q = accReal(u).billed;
        st.textContent = 'Stripe prélève ' + j.quantity + ' × ' + eur(j.unit) + ' = ' + eur(j.totalHT) + ' HT ' + (j.interval === 'year' ? 'par an' : 'par mois')
            + ' (statut : ' + j.status + (j.nextInvoice ? ', prochain prélèvement le ' + new Date(j.nextInvoice * 1000).toLocaleDateString('fr-FR') : '') + ')'
            + (j.quantity !== q ? ' ⚠️ ' + q + ' QR Guide dans le dashboard : cliquez sur « Mettre à jour le prélèvement »' : ' ✓ conforme au dashboard');
    } catch (e) {
        st.className = 'adm-state err'; st.textContent = 'Lecture impossible : ' + e.message;
    }
}
async function accSyncQty(uid) {
    const u = accUsers.find(x => x.id === uid), st = document.getElementById('adm-st-' + uid);
    const q = accReal(u); q.total = q.billed;
    if (!confirm('Passer l\'abonnement de ' + (u.company || u.displayName || u.email) + ' à ' + q.total + ' QR Guide ?\n\nLe prélèvement sera de ' + q.total + ' × ' + (Number(u.unitPrice) > 0 ? Number(u.unitPrice).toLocaleString('fr-FR') : (u.plan === 'annuel' ? '98,90' : '9,89')) + ' € HT (+ TVA).')) return;
    st.className = 'adm-state'; st.textContent = 'Mise à jour… (le serveur peut mettre 30 s à se réveiller)';
    try {
        const token = await auth.currentUser.getIdToken();
        const r = await fetch(ACC_BACKEND + '/admin/sync-quantity', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ uid, quantity: q.total }) });
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || 'Erreur ' + r.status);
        if (j.snapshot) Object.assign(u, j.snapshot);
        accRender();
        const s3 = document.getElementById('adm-st-' + uid); if (s3) { s3.className = 'adm-state'; s3.textContent = '✓ Stripe prélève maintenant ' + j.quantity + ' × ' + j.unit.toLocaleString('fr-FR', { minimumFractionDigits: 2 }) + ' € = ' + j.monthlyHT.toLocaleString('fr-FR', { minimumFractionDigits: 2 }) + ' € HT' + (u.plan === 'annuel' ? ' par an' : ' par mois'); }
        return;
        st.textContent = '✓ Abonnement à ' + j.quantity + ' QR Guide, soit ' + j.monthlyHT.toLocaleString('fr-FR') + ' € HT' + (u.plan === 'annuel' ? ' par an' : ' par mois');
    } catch (e) {
        st.className = 'adm-state err'; st.textContent = 'Mise à jour impossible : ' + e.message; console.error(e);
    }
}

// Modification d'un champ d'abonnement (formule ou statut)
async function accSet(uid, field, value) {
    const u = accUsers.find(x => x.id === uid), st = document.getElementById('adm-st-' + uid);
    const prev = u[field];
    st.className = 'adm-state'; st.textContent = 'Enregistrement…';
    try {
        await db.collection('users').doc(uid).update({ [field]: value });
        u[field] = value;
        st.textContent = '✓ Enregistré';
        if (field === 'status') accRender();
        setTimeout(() => { const e = document.getElementById('adm-st-' + uid); if (e && e.textContent === '✓ Enregistré') e.textContent = ''; }, 2500);
    } catch (e) {
        u[field] = prev; accRender();
        const e2 = document.getElementById('adm-st-' + uid); if (e2) { e2.className = 'adm-state err'; e2.textContent = 'Erreur : droits Firebase ?'; }
        console.error(e);
    }
}

// Compte de démonstration : accès offert, tous les services, jamais facturé ni compté dans les statistiques
async function accMakeDemo(uid, on) {
    const u = accUsers.find(x => x.id === uid), st = document.getElementById('adm-st-' + uid);
    if (on && u.stripeSubscriptionId && u.billingStatus !== 'resilie') { alert('Ce compte a un prélèvement Stripe actif : clôturez-le d\'abord pour éviter de facturer un compte de démo.'); return; }
    if (!confirm(on ? 'Transformer ce compte en compte de démo ?\n\nAccès offert, tous les services activés, aucun prélèvement.' : 'Retirer le statut démo de ce compte ?')) return;
    st.className = 'adm-state'; st.textContent = 'Enregistrement…';
    try {
        const upd = on ? { isDemo: true, plan: 'offert', status: 'active', services: Object.keys(SERVICES).reduce((o, k) => (o[k] = true, o), {}) } : { isDemo: false };
        await db.collection('users').doc(uid).update(upd);
        Object.assign(u, upd); accRender();
    } catch (e) {
        st.className = 'adm-state err'; st.textContent = 'Erreur : ' + e.message; console.error(e);
    }
}

// Identifiant JORDERS© d'un restaurant (menu.html lit la carte et envoie les commandes à la caisse correspondante)
async function accSetJorders(uid, input) {
    const v = input.value.trim().toLowerCase(), st = document.getElementById('adm-st-' + uid.split('__')[0]);
    if (v && !/^[a-z0-9][a-z0-9-]{2,38}$/.test(v)) { st.className = 'adm-state err'; st.textContent = 'Identifiant invalide (lettres minuscules, chiffres, tirets)'; return; }
    if (!v && !accResto[uid]) return;
    st.className = 'adm-state'; st.textContent = 'Enregistrement…';
    try {
        await db.collection('restaurants').doc(uid).set({ jorders: v || firebase.firestore.FieldValue.delete() }, { merge: true });
        accResto[uid] = Object.assign({}, accResto[uid], v ? { jorders: v } : {});
        if (!v) delete accResto[uid].jorders;
        input.value = v;
        st.textContent = v ? '✓ Relié à la caisse « ' + v + ' »' : '✓ Liaison retirée';
        setTimeout(() => { const e = document.getElementById('adm-st-' + uid.split('__')[0]); if (e && e.textContent.startsWith('✓')) e.textContent = ''; }, 3500);
    } catch (e) {
        st.className = 'adm-state err'; st.textContent = 'Erreur : règles Firestore à publier ?'; console.error(e);
    }
}

// Site de commande propre au client : le QR code (menu.html?id=...) y redirige directement
async function accSetExternal(uid, input) {
    const v = input.value.trim(), st = document.getElementById('adm-st-' + uid.split('__')[0]);
    if (v && !/^https?:\/\/\S+\.\S+$/i.test(v)) { st.className = 'adm-state err'; st.textContent = 'Adresse invalide : elle doit commencer par https://'; return; }
    if (!v && !(accResto[uid] || {}).externalUrl) return;
    st.className = 'adm-state'; st.textContent = 'Enregistrement…';
    try {
        await db.collection('restaurants').doc(uid).set({ externalUrl: v || firebase.firestore.FieldValue.delete() }, { merge: true });
        accResto[uid] = Object.assign({}, accResto[uid]);
        if (v) accResto[uid].externalUrl = v; else delete accResto[uid].externalUrl;
        st.textContent = v ? '✓ Le QR code redirige maintenant vers ' + v : '✓ Redirection retirée : la carte QR Guide s\'affiche';
    } catch (e) {
        st.className = 'adm-state err'; st.textContent = 'Erreur : règles Firestore à publier ?'; console.error(e);
    }
}

// Planche de QR codes (un par table) d'un restaurant, à imprimer ou envoyer au client
function accTablesQR(uid) {
    const r = accResto[uid] || {}, u = accUsers.find(x => x.id === uid.split('__')[0]) || {};
    const v = prompt('Nombre de tables ? (0 = un seul QR sans numéro de table)', '10');
    if (v === null) return;
    const n = Math.max(0, Math.min(200, parseInt(v, 10) || 0));
    const base = 'https://qrguide.fr/menu.html?id=' + encodeURIComponent(uid);
    const qr = url => 'https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=' + encodeURIComponent(url);
    const items = n === 0 ? [{ url: base, label: 'Notre carte' }] : Array.from({ length: n }, (_, i) => ({ url: base + '&table=' + (i + 1), label: 'Table ' + (i + 1) }));
    const name = accEsc(r.name || u.company || u.displayName || 'Restaurant');
    const w = window.open('', '_blank');
    if (!w) { alert('Autorisez les fenêtres pop-up pour afficher la planche.'); return; }
    w.document.write('<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><title>QR codes - ' + name + '</title><style>body{font-family:Inter,Arial,sans-serif;margin:16px}h1{font-size:1.1rem}.g{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}.c{border:1px dashed #999;border-radius:12px;padding:14px;text-align:center;break-inside:avoid}.c img{width:100%;max-width:200px}.c b{display:block;font-size:1.4rem}.c small{color:#555}@media print{.np{display:none}}</style></head><body><p class="np"><button onclick="print()">🖨️ Imprimer</button></p><h1>' + name + '</h1><div class="g">' +
        items.map(i => '<div class="c"><img src="' + qr(i.url) + '" alt=""><b>' + i.label + '</b><small>Scannez pour commander</small></div>').join('') + '</div></body></html>');
    w.document.close();
}

async function accToggle(uid, key, input) {
    const u = accUsers.find(x => x.id === uid), st = document.getElementById('adm-st-' + uid);
    const next = Object.assign({}, grantedServices(u, u._hasResto), { [key]: input.checked });
    st.className = 'adm-state'; st.textContent = 'Enregistrement…';
    try {
        await db.collection('users').doc(uid).update({ services: next });
        u.services = next;
        st.textContent = '✓ Enregistré';
        setTimeout(() => { if (st.textContent === '✓ Enregistré') st.textContent = ''; }, 2500);
    } catch (e) {
        input.checked = !input.checked;
        st.className = 'adm-state err'; st.textContent = 'Erreur : droits Firebase ?';
        console.error(e);
    }
}

async function accInitLegacy() {
    const todo = accUsers.filter(u => !u.services && u.role !== 'admin');
    if (!todo.length) { alert('Tous les comptes ont déjà leurs droits enregistrés.'); return; }
    if (!confirm('Enregistrer les droits actuels de ' + todo.length + ' compte(s) ? Rien ne change pour eux.')) return;
    let ok = 0;
    for (const u of todo) {
        try { const sv = grantedServices(u, u._hasResto); await db.collection('users').doc(u.id).update({ services: sv }); u.services = sv; ok++; } catch (e) { console.error(e); }
    }
    alert(ok + ' compte(s) initialisé(s).');
    accRender();
}

document.addEventListener('DOMContentLoaded', accFormServices);

// ===== Vues par service et statistiques =====
function accDate(ts) { return ts && ts.toDate ? ts.toDate().toLocaleDateString('fr-FR') : '—'; }

async function accEnsureLoaded() { if (!accUsers.length) await accLoad(); }

// Tableau de bord : une carte par service
async function accServiceStats() {
    const box = document.getElementById('svc-stats');
    if (!box) return;
    await accEnsureLoaded();
    const clients = accUsers.filter(u => u.role !== 'admin');
    const susp = clients.filter(u => u.status === 'suspendu').length;
    box.innerHTML = Object.keys(SERVICES).map(k => {
        const list = clients.filter(u => grantedServices(u, u._hasResto)[k] && u.status !== 'suspendu');
        const by = p => list.filter(u => u.plan === p).length;
        return `<div class="svc-card" onclick="showSection('${k === 'logements' ? 'clients' : 'svc-' + k}')">
            <div class="ic">${SERVICES[k].icon}</div><div><b>${list.length}</b><span>${SERVICES[k].label}</span>
            <small>${by('mensuel')} mensuel · ${by('annuel')} annuel · ${by('offert')} offert</small></div></div>`;
    }).join('') + `<div class="svc-card ${susp ? 'warn' : ''}" onclick="showSection('accounts')"><div class="ic">⏸️</div><div><b>${susp}</b><span>Comptes suspendus</span><small>${clients.length} client(s) au total</small></div></div>`;
}

// Page d'un service : clients abonnés à ce service et leur situation
async function accServiceView(key) {
    const box = document.getElementById('svc-body-' + key);
    if (!box) return;
    box.innerHTML = '<p style="color:#888;">Chargement…</p>';
    await accLoad();
    const list = accUsers.filter(u => u.role !== 'admin' && grantedServices(u, u._hasResto)[key]);
    const active = list.filter(u => u.status !== 'suspendu');
    const head = `<div class="svc-kpis"><div><b>${list.length}</b><span>clients</span></div><div><b>${active.length}</b><span>actifs</span></div><div><b>${list.length - active.length}</b><span>suspendus</span></div></div>`;
    let note = '', cols = '', rowExtra = () => '';
    if (key === 'restaurant') {
        const withMenu = list.filter(u => accResto[u.id]).length;
        note = `<p class="svc-note">${withMenu} client(s) ont déjà publié leur menu.</p>`;
        cols = '<th>Menu</th><th>Plats</th><th>Mis à jour</th><th></th>';
        rowExtra = u => {
            const r = accResto[u.id];
            if (!r) return `<td colspan="4" style="color:#aaa;">Menu pas encore créé<br><a href="../mon-restaurant.html?client=${u.id}" target="_blank" rel="noopener">✏️ Créer la carte</a></td>`;
            const items = (r.categories || []).reduce((n, c) => n + (c.items || []).length, 0);
            return `<td>${accEsc(r.name || '')}</td><td>${items}</td><td>${accDate(r.updatedAt)}</td><td><a href="../mon-restaurant.html?client=${u.id}" target="_blank" rel="noopener"><b>✏️ Modifier la carte</b></a><br><a href="../menu.html?id=${u.id}" target="_blank" rel="noopener">Voir le menu ↗</a><br><a href="../menu-print.html?id=${u.id}" target="_blank" rel="noopener" title="Menu papier imprimable, à proposer en service payant">🖨️ Menu papier ↗</a></td>`;
        };
    } else if (key === 'voitures') {
        note = '<p class="svc-note">Ce service est en préparation : activez-le pour les clients concernés, leur espace sera ouvert à la mise en service.</p>';
    }
    box.innerHTML = head + note + (list.length ? `<div class="svc-tablewrap"><table class="svc-table"><thead><tr><th>Client</th><th>Formule</th><th>Statut</th>${cols}</tr></thead><tbody>${list.map(u =>
        `<tr><td><b>${accEsc(u.displayName || '(sans nom)')}</b><br><small>${accEsc(u.email || '')}</small></td><td>${accEsc(ACC_PLANS[u.plan] || u.plan || '—')}</td><td><span class="adm-tag ${u.status === 'suspendu' ? 'warn' : 'ok'}">${u.status === 'suspendu' ? 'Suspendu' : 'Actif'}</span></td>${rowExtra(u)}</tr>`).join('')}</tbody></table></div>`
        : '<p style="color:#888;">Aucun client n\'a ce service pour le moment. Activez-le depuis « Clients &amp; abonnements ».</p>');
}
