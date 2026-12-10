/* Menus QR Guide : anglais, espagnol et allemand par traduction automatique Google à partir du français (sauf les mots que le restaurateur a traduits ou laissés tels quels à la main).
 * Choisir 🇬🇧 / 🇪🇸 / 🇩🇪 recharge la page avec le cookie « googtrans » : le widget Google traduit alors la carte affichée en français. */
var QGT = (function () {
    var QP = new URLSearchParams(location.search), L = QP.get('lang');
    var auto = (L === 'en' || L === 'es' || L === 'de') ? L : '';
    function setCookie(v) { document.cookie = 'googtrans=' + v + '; path=/'; document.cookie = 'googtrans=' + v + '; path=/; domain=' + location.hostname; }
    function go(l) {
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
