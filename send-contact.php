<?php
// Les formulaires du site et des tableaux de bord (demande de rappel, supports, caisse JORDERS©…) passent par ce fichier.
// Il délègue maintenant à l'envoi SMTP authentifié (boîte contact@qrguide.fr, signé DKIM par Hostinger) :
// l'ancien envoi par mail() PHP n'était ni authentifié ni signé, et finissait en spam ou classé comme usurpation.
// Même format de requête (nom, email, telephone, sujet, message) : rien à changer dans les pages.
require __DIR__ . '/send-contact-smtp.php';
