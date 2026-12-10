/* Menus QR Guide : anglais, espagnol et allemand par traduction automatique Google à partir du français (sauf les mots que le restaurateur a traduits ou laissés tels quels à la main).
 * Choisir 🇬🇧 / 🇪🇸 / 🇩🇪 recharge la page avec le cookie « googtrans » : le widget Google traduit alors la carte affichée en français. */
var QGT = (function () {
    var QP = new URLSearchParams(location.search), L = QP.get('lang');
    var auto = (L === 'en' || L === 'es' || L === 'de') ? L : '';
    function setCookie(v) { document.cookie = 'googtrans=' + v + '; path=/'; document.cookie = 'googtrans=' + v + '; path=/; domain=' + location.hostname; }
    // Roue d'attente + « Please wait » pendant le changement de langue (affichée dès le clic, puis jusqu'à la fin de la traduction)
    function loader() {
        if (document.getElementById('qgl')) return;
        var st = document.createElement('style');
        st.textContent = '#qgl{position:fixed;inset:0;z-index:99999;background:rgba(18,18,18,.82);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;color:#fff;font:600 1.15rem Inter,Arial,sans-serif;text-align:center;padding:20px}#qgl small{font-weight:400;font-size:.9rem;opacity:.8}#qgl i{width:54px;height:54px;border:5px solid rgba(255,255,255,.25);border-top-color:#d4af37;border-radius:50%;animation:qgs .9s linear infinite}@keyframes qgs{to{transform:rotate(360deg)}}';
        var d = document.createElement('div'); d.id = 'qgl'; d.setAttribute('translate', 'no');
        d.innerHTML = '<i></i><div>Please wait…<br><small>Loading your language</small></div>';
        document.documentElement.appendChild(st); document.documentElement.appendChild(d);
    }
    function unload() { var d = document.getElementById('qgl'); if (d) d.remove(); }
    if (auto) {
        loader();
        var t0 = Date.now(), done = function () { setTimeout(unload, Math.max(0, 700 - (Date.now() - t0))); };
        new MutationObserver(function (m, ob) { if (/translated-(ltr|rtl)/.test(document.documentElement.className)) { ob.disconnect(); done(); } }).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
        setTimeout(unload, 12000);
    }
    window.addEventListener('pageshow', function (e) { if (e.persisted && !auto) unload(); });
    function go(l) {
        loader();
        if (l === 'en' || l === 'es' || l === 'de') setCookie('/fr/' + l); else setCookie('/fr/fr');
        var u = new URL(location.href); u.searchParams.set('lang', l); location.href = u.toString();
    }
    function start() {
        if (!auto) return;
        ['fr', 'en', 'es', 'de'].forEach(function (k) { var b = document.getElementById('l-' + k); if (b) b.className = k === auto ? 'on' : ''; });
        document.documentElement.lang = auto;
        setCookie('/fr/' + auto);
        var st = document.createElement('style');
        st.textContent = 'body{top:0!important}.skiptranslate>iframe,.goog-te-banner-frame,#goog-gt-tt,.goog-tooltip{display:none!important}.goog-text-highlight{background:none!important;box-shadow:none!important}#qgt{display:none}';
        document.head.appendChild(st);
        var d = document.createElement('div'); d.id = 'qgt'; document.body.appendChild(d);
        window.qgtInit = function () { new google.translate.TranslateElement({ pageLanguage: 'fr', includedLanguages: 'en,es,de', autoDisplay: false }, 'qgt'); };
        var s = document.createElement('script'); s.src = 'https://translate.google.com/translate_a/element.js?cb=qgtInit'; document.body.appendChild(s);
    }
    return { auto: auto, go: go, start: start };
})();
