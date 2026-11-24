// ===== Panneau admin : comptes clients et services =====
// Dépend de : firebase, auth, db, firebaseConfig (firebase-config.js), SERVICES et computeServices (js/services.js)
let accUsers = [];
const accEsc = v => String(v ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

function accFormServices() {
    document.getElementById('nc-services').innerHTML = Object.keys(SERVICES).map(k =>
        `<label><input type="checkbox" class="nc-svc" value="${k}" ${k === 'logements' ? 'checked' : ''}> ${SERVICES[k].icon} ${SERVICES[k].label}</label>`).join('');
}

function accRandomPassword() {
    const a = new Uint32Array(5); crypto.getRandomValues(a);
    return 'Qg!' + Array.from(a).map(n => n.toString(36)).join('') + 'Zx9';
}

// Ouvre un compte client : l'administrateur reste connecté, le client reçoit un e-mail pour choisir son mot de passe
async function accCreate() {
    const msg = document.getElementById('nc-msg'), btn = document.getElementById('nc-btn');
    const first = document.getElementById('nc-first').value.trim(), last = document.getElementById('nc-last').value.trim();
    const email = document.getElementById('nc-email').value.trim().toLowerCase(), phone = document.getElementById('nc-phone').value.trim();
    const plan = document.getElementById('nc-plan').value;
    const services = { logements: false, restaurant: false };
    document.querySelectorAll('.nc-svc').forEach(c => { services[c.value] = c.checked; });
    const fail = t => { msg.style.color = '#c0392b'; msg.textContent = t; btn.disabled = false; };
    if (!first || !last || !/^\S+@\S+\.\S+$/.test(email)) return fail('Indiquez le prénom, le nom et un e-mail valide.');
    btn.disabled = true; msg.style.color = '#777'; msg.textContent = 'Création du compte…';
    const sec = firebase.initializeApp(firebaseConfig, 'sec-' + Date.now());
    try {
        const secAuth = sec.auth(); secAuth.languageCode = 'fr';
        const cred = await secAuth.createUserWithEmailAndPassword(email, accRandomPassword());
        const uid = cred.user.uid;
        await sec.firestore().collection('users').doc(uid).set({
            email, firstname: first, lastname: last, displayName: first + ' ' + last, phone,
            role: 'client', plan, status: 'active', createdBy: auth.currentUser.uid,
            createdAt: firebase.firestore.FieldValue.serverTimestamp()
        });
        await db.collection('users').doc(uid).update({ services });
        await secAuth.sendPasswordResetEmail(email);
        await secAuth.signOut();
        msg.style.color = '#2ecc71';
        msg.textContent = '✓ Compte créé. Un e-mail d\'invitation a été envoyé à ' + email + '.';
        ['nc-first', 'nc-last', 'nc-email', 'nc-phone'].forEach(i => { document.getElementById(i).value = ''; });
        accFormServices();
        await accLoad();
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
        accUsers.sort((a, b) => String(a.displayName || a.email || '').localeCompare(String(b.displayName || b.email || '')));
        accRender();
    } catch (e) {
        list.innerHTML = '<p style="color:#c0392b;">Impossible de charger les comptes : ' + accEsc(e.message) + '</p>';
    }
}

function accRender() {
    const q = (document.getElementById('adm-search').value || '').toLowerCase().trim();
    const rows = accUsers.filter(u => !q || (String(u.displayName || '') + ' ' + String(u.email || '')).toLowerCase().includes(q));
    document.getElementById('adm-count').textContent = rows.length + ' compte(s)';
    document.getElementById('adm-list').innerHTML = rows.map(u => {
        const sv = computeServices(u, u._hasResto), legacy = !u.services && u.role !== 'admin', isAdm = u.role === 'admin';
        return `<div class="adm-row">
            <div><b>${accEsc(u.displayName || '(sans nom)')}${isAdm ? ' · admin' : ''}</b><small>${accEsc(u.email || '')}${u.plan ? ' · ' + accEsc(u.plan) : ''}</small></div>
            <div class="adm-svc">${Object.keys(SERVICES).map(k => `<label><input type="checkbox" ${sv[k] ? 'checked' : ''} ${isAdm ? 'disabled' : ''} onchange="accToggle('${u.id}','${k}',this)"> ${SERVICES[k].icon} ${SERVICES[k].label}</label>`).join('')}</div>
            <div class="adm-state ${legacy ? 'legacy' : ''}" id="adm-st-${u.id}">${isAdm ? 'Accès total' : (legacy ? 'Accès historique' : '')}</div>
        </div>`;
    }).join('') || '<p style="color:#888;">Aucun compte trouvé.</p>';
}

async function accToggle(uid, key, input) {
    const u = accUsers.find(x => x.id === uid), st = document.getElementById('adm-st-' + uid);
    const next = Object.assign({}, computeServices(u, u._hasResto), { [key]: input.checked });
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
        try { const sv = computeServices(u, u._hasResto); await db.collection('users').doc(u.id).update({ services: sv }); u.services = sv; ok++; } catch (e) { console.error(e); }
    }
    alert(ok + ' compte(s) initialisé(s).');
    accRender();
}

document.addEventListener('DOMContentLoaded', accFormServices);
