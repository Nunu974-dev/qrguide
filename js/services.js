// ===== Services QR Guide : liste et droits effectifs (partagé entre l'espace client et le panneau admin) =====
// Services proposés. Pour en ajouter un : une entrée ici + un onglet "tab-<clé>" dans la page.
const SERVICES = {
    logements: {
        icon: '🏠', label: 'Guides logements & hôtels',
        title: 'Le guide numérique de votre logement',
        lead: 'Offrez à vos voyageurs un guide interactif, accessible en un scan.',
        points: ['Un guide complet : arrivée, Wi‑Fi, règlement, bons plans', 'Un QR code unique, valable à vie', 'Mise à jour en un clic, avis des voyageurs'],
        demo: 'demo-guide/index.html',
        img: 'img/svc-logements.jpg', imgAlt: 'Guide numérique d\'un hôtel affiché sur un smartphone'
    },
    restaurant: {
        icon: '🍽️', label: 'Restaurant',
        title: 'Menu digital et commande à table',
        lead: 'Votre carte toujours à jour, et vos clients commandent depuis leur table.',
        points: ['Carte en français et en anglais, plat du jour, promotions', 'Commande à table envoyée à votre caisse', 'QR codes par table, affiches, chevalets et stickers'],
        demo: 'demo-resto/admin.html',
        img: 'img/svc-restaurant.jpg', imgAlt: 'QR codes de menu : affiche, chevalet, sticker et écran'
    },
    voitures: {
        icon: '🚗', label: 'Location de voitures',
        title: 'La remise de véhicule simplifiée',
        lead: 'Consignes, état des lieux et informations pratiques accessibles en un scan.',
        points: ['Une remise de clés plus rapide', 'Consignes et informations toujours à jour', 'Un QR code dans le véhicule'],
        demo: 'location-voitures.html',
        img: 'img/svc-voitures.jpg', imgAlt: 'QR code QRguide collé sur le tableau de bord d\'un véhicule',
        soon: true
    }
};

// Droits ACCORDÉS par l'administrateur : admin = tout ; sinon champ "services" ; sinon règle historique
// (logements, + restaurant si une carte existe déjà). Ignore l'état de l'abonnement.
function grantedServices(userData, hasRestoDoc) {
    const keys = Object.keys(SERVICES), out = {};
    if (userData && userData.role === 'admin') { keys.forEach(k => { out[k] = true; }); return out; }
    const sv = userData && userData.services;
    if (sv && typeof sv === 'object') { keys.forEach(k => { out[k] = sv[k] === true; }); return out; }
    keys.forEach(k => { out[k] = (k === 'logements') || (k === 'restaurant' && !!hasRestoDoc); });
    return out;
}

// Droits EFFECTIFS : un compte suspendu n'a accès à aucun service
function computeServices(userData, hasRestoDoc) {
    const g = grantedServices(userData, hasRestoDoc);
    if (userData && userData.role !== 'admin' && userData.status === 'suspendu') Object.keys(g).forEach(k => { g[k] = false; });
    return g;
}
