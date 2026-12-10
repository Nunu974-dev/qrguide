// ===================================================
// 🚀 QRGUIDE - Backend Stripe (comme Cinnad'moun)
// ===================================================

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);
const admin = require('firebase-admin');
const nodemailer = require('nodemailer');

const app = express();
const PORT = process.env.PORT || 3000;

// ===========================
// Configuration Firebase Admin
// ===========================
if (process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON) {
    // Option 1: JSON complet (recommandé pour Render)
    const serviceAccount = JSON.parse(process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON);
    admin.initializeApp({
        credential: admin.credential.cert(serviceAccount)
    });
    console.log('✅ Firebase Admin initialisé (JSON)');
} else if (process.env.FIREBASE_PROJECT_ID) {
    // Option 2: Variables séparées
    let privateKey = process.env.FIREBASE_PRIVATE_KEY || '';
    
    // Nettoyer la clé : enlever guillemets et remplacer \n
    privateKey = privateKey.replace(/^["']|["']$/g, ''); // Enlève guillemets début/fin
    privateKey = privateKey.replace(/\\n/g, '\n'); // Convertit \n en vrais retours
    
    admin.initializeApp({
        credential: admin.credential.cert({
            projectId: process.env.FIREBASE_PROJECT_ID,
            clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
            privateKey: privateKey
        })
    });
    console.log('✅ Firebase Admin initialisé');
}
const firestore = admin.firestore();

// ===========================
// Configuration Nodemailer (SMTP Hostinger)
// ===========================
const transporter = nodemailer.createTransport({
    host: 'smtp.hostinger.com',
    port: 587, // TLS au lieu de SSL (plus compatible avec Render)
    secure: false, // false pour port 587
    requireTLS: true,
    auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS
    },
    connectionTimeout: 10000, // 10 secondes
    greetingTimeout: 5000,
    socketTimeout: 10000
});

console.log('✅ Nodemailer configuré avec SMTP Hostinger');

// ===========================
// Price IDs Stripe (abonnements)
// ===========================
const STRIPE_PRICE_IDS = {
    mensuel: process.env.STRIPE_PRICE_MENSUEL || 'price_1SfjUQIuJcG0yZsyQmc6oFBE',
    annuel: process.env.STRIPE_PRICE_ANNUEL || 'price_1SfjVAIuJcG0yZsyaL4WutuC'
};

// ===========================
// Envoi des e-mails : Render bloque l'accès direct au SMTP ; on passe par le relais PHP de l'hébergement du site
// (relay-mail.php, jeton signé avec le mot de passe SMTP). Si le relais échoue, on tente le SMTP direct.
// ===========================
async function deliverMail(opts) {
    const crypto = require('crypto');
    try {
        const ts = Math.floor(Date.now() / 1000);
        const subject = opts.subject || '';
        const sig = crypto.createHmac('sha256', process.env.SMTP_PASS || '').update(ts + '|' + opts.to + '|' + subject).digest('hex');
        const fromName = (String(opts.from || '').match(/^"?([^"<]+?)"?\s*</) || [])[1] || 'QR Guide';
        const r = await fetch(process.env.MAIL_RELAY_URL || 'https://qrguide.fr/relay-mail.php', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ to: opts.to, subject, html: opts.html, text: opts.text, fromName, ts, sig }),
            signal: AbortSignal.timeout(20000)
        });
        const j = await r.json().catch(() => ({}));
        if (r.ok && j.ok) return;
        throw new Error('relais: ' + (j.error || 'HTTP ' + r.status));
    } catch (e) {
        console.error('⚠️ Relais e-mail impossible, essai SMTP direct :', e.message);
        try { return await transporter.sendMail(opts); }
        catch (e2) { throw new Error('relais e-mail : ' + e.message + ' ; SMTP direct : ' + e2.message); }
    }
}

// Fonction pour envoyer email via Nodemailer
async function sendConfirmationEmail(customerEmail, customerName, plan, plaques, total, plaqueFormat, propertyCount, propertyType, message, tempPassword = null, isNewUser = true, plaqueExterieur = false) {
    const planText = plan === 'mensuel' ? 'Mensuelle (9,89€ HT/mois par logement)' : 'Annuelle (98,90€ HT/an par logement, 2 mois offerts)';
    
    // Détails complets des plaques avec dimensions et prix
    let plaquesText = 'Aucune';
    if (plaques > 0) {
        const formatUpper = plaqueFormat.toUpperCase();
        const dimensions = plaqueFormat === 'a5' ? '14.8 × 21 cm' : '21 × 29.7 cm';
        const pricePerPlaque = (plaqueFormat === 'a5' ? PRICES.plaqueA5 : PRICES.plaqueA4) + (plaqueExterieur ? PRICES.plaqueExterieur : 0);
        const totalPlaques = plaques * pricePerPlaque;
        plaquesText = `${plaques} × ${formatUpper} (${dimensions}) ${plaqueExterieur ? 'extérieur aludibon' : 'intérieur autocollant'} : ${totalPlaques.toFixed(2).replace('.', ',')} €`;
    }
    
    const propertyText = propertyCount ? `${propertyCount} logement${propertyCount > 1 ? 's' : ''}${propertyType ? ' (' + propertyType + ')' : ''}` : 'Non spécifié';
    
    const titleText = isNewUser ? 'Bienvenue chez QRGUIDE !' : 'Abonnement renouvelé !';
    const messageText = isNewUser 
        ? 'Votre compte a été créé avec succès.' 
        : 'Votre abonnement a été mis à jour.';
    
    const nb = Math.max(1, parseInt(propertyCount) || 1);
    const unit = plan === 'mensuel' ? PRICES.mensuel : PRICES.annuel;
    const fmt = n => (Math.round(n * 100) / 100).toFixed(2).replace('.', ',') + ' €';
    const abonnementLine = plan === 'mensuel'
        ? `${nb} × ${fmt(unit)} HT par mois`
        : `${nb} × ${fmt(unit)} HT par an (2 mois offerts)`;
    const planLabel = plan === 'mensuel' ? 'Abonnement mensuel, sans engagement' : 'Abonnement annuel (2 mois offerts)';
    const totalNum = parseFloat(String(total).replace(',', '.')) || 0;
    const esc = t => String(t || '').replace(/[&<>"]/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]));
    const row = (label, value) => `<tr>
        <td style="padding:14px 0;border-bottom:1px solid #eeeeee;font-size:17px;color:#555555;" bgcolor="#ffffff">${label}</td>
        <td align="right" style="padding:14px 0 14px 12px;border-bottom:1px solid #eeeeee;font-size:17px;color:#111111;font-weight:bold;" bgcolor="#ffffff">${value}</td>
    </tr>`;

    const loginUrl = 'https://qrguide.fr/login.html' + (tempPassword ? '#e=' + encodeURIComponent(customerEmail) + '&p=' + encodeURIComponent(tempPassword) : '#e=' + encodeURIComponent(customerEmail));
    const htmlContent = `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light only">
<meta name="supported-color-schemes" content="light only">
<style>:root{color-scheme:light only;supported-color-schemes:light only;} body,table,td,div,p,a{background-color:#ffffff;} </style>
</head>
<body bgcolor="#ffffff" style="margin:0;padding:0;background-color:#ffffff;font-family:Arial,Helvetica,sans-serif;color:#222222;">
<table width="100%" cellpadding="0" cellspacing="0" bgcolor="#ffffff" style="background-color:#ffffff;">
<tr><td align="center" bgcolor="#ffffff" style="padding:24px 12px;background-color:#ffffff;">
<table width="600" cellpadding="0" cellspacing="0" bgcolor="#ffffff" style="max-width:600px;width:100%;background-color:#ffffff;">
  <tr><td bgcolor="#ffffff" style="padding:8px 8px 20px;border-bottom:4px solid #d4af37;background-color:#ffffff;">
    <img src="https://qrguide.fr/img/logo-email.png" width="200" alt="QR Guide" style="display:block;border:0;height:auto;">
  </td></tr>
  <tr><td bgcolor="#ffffff" style="padding:28px 8px 8px;background-color:#ffffff;">
    <h1 style="margin:0 0 8px;font-size:28px;line-height:1.3;color:#111111;">${titleText}</h1>
    <p style="margin:0 0 22px;font-size:18px;color:#555555;">${messageText}</p>
    <p style="margin:0 0 16px;font-size:18px;line-height:1.6;color:#222222;">Bonjour <strong>${esc(customerName)}</strong>,</p>
    <p style="margin:0 0 26px;font-size:18px;line-height:1.6;color:#222222;">Merci pour votre commande ! Votre paiement a bien été enregistré et votre compte est actif.</p>

    <h2 style="margin:0 0 6px;font-size:20px;color:#111111;">Récapitulatif de votre commande</h2>
    <table width="100%" cellpadding="0" cellspacing="0" bgcolor="#ffffff" style="background-color:#ffffff;border-top:2px solid #d4af37;">
      ${row('Formule', planLabel)}
      ${row('Logements', esc(propertyText))}
      ${row('Abonnement', abonnementLine)}
      ${row('Pack création (une seule fois)', fmt(PRICES.packCreation) + ' HT')}
      ${row('Autocollants / plaques QR', esc(plaquesText))}
      ${message ? row('Commentaire', '<em style="font-weight:normal;">' + esc(message) + '</em>') : ''}
    </table>
    <table width="100%" cellpadding="0" cellspacing="0" bgcolor="#fbf6e6" style="background-color:#fbf6e6;border:2px solid #d4af37;margin-top:18px;">
      <tr><td bgcolor="#fbf6e6" style="padding:16px 18px;background-color:#fbf6e6;">
        <div style="font-size:16px;color:#555555;margin-bottom:4px;">Total payé aujourd'hui (HT, hors livraison des plaques)</div>
        <div style="font-size:30px;font-weight:bold;color:#111111;">${fmt(totalNum)}</div>
      </td></tr>
    </table>
    ${plaques > 0 ? '<p style="margin:14px 0 0;font-size:16px;line-height:1.6;color:#555555;">Livraison des plaques : nous vous recontactons pour confirmer votre adresse et le prix de la livraison.</p>' : ''}

    ${tempPassword ? `
    <table width="100%" cellpadding="0" cellspacing="0" bgcolor="#fff8e1" style="background-color:#fff8e1;border:2px solid #d4af37;margin-top:28px;">
      <tr><td bgcolor="#fff8e1" style="padding:20px;background-color:#fff8e1;">
        <h2 style="margin:0 0 12px;font-size:20px;color:#111111;">🔐 Vos identifiants de connexion</h2>
        <p style="margin:0 0 8px;font-size:17px;color:#222222;"><strong>Email :</strong> ${esc(customerEmail)}</p>
        <p style="margin:0 0 8px;font-size:17px;color:#222222;"><strong>Mot de passe temporaire :</strong></p>
        <div style="background-color:#ffffff;border:1px solid #d4af37;padding:12px;font-family:'Courier New',monospace;font-size:22px;font-weight:bold;color:#111111;text-align:center;letter-spacing:2px;">${tempPassword}</div>
        <p style="margin:12px 0 0;font-size:15px;color:#555555;">Changez ce mot de passe dès votre première connexion.</p>
      </td></tr>
    </table>` : ''}

    <p style="text-align:center;margin:30px 0;"><a href="${loginUrl}" style="background-color:#d4af37;color:#1a1a1a;text-decoration:none;padding:16px 36px;font-size:18px;font-weight:bold;display:inline-block;border-radius:10px;">Se connecter</a></p>

    <h2 style="margin:0 0 10px;font-size:20px;color:#111111;">Prochaines étapes</h2>
    <ol style="margin:0 0 20px;padding-left:22px;font-size:17px;line-height:1.8;color:#222222;">
      <li><strong>Cliquez sur « Se connecter »</strong> : vos identifiants sont déjà remplis</li>
      <li><strong>Créez votre guide</strong> dans l'onglet « Mes Logements » (équipements, Wi-Fi, recommandations…)</li>
      <li><strong>Notre équipe vérifie</strong> votre guide sous 24 h</li>
      <li><strong>Vous recevez votre lien et votre QR code</strong> à imprimer</li>
    </ol>
    <p style="margin:0 0 8px;font-size:17px;line-height:1.6;color:#222222;">Votre abonnement vous donne droit à <strong>${nb} logement${nb > 1 ? 's' : ''}</strong>. Vous modifiez vos guides à tout moment depuis votre espace.</p>
    <p style="margin:0 0 24px;font-size:17px;line-height:1.6;color:#222222;">Une question ? Répondez simplement à cet e-mail ou écrivez-nous à <a href="mailto:contact@qrguide.fr" style="color:#9a7b1c;">contact@qrguide.fr</a>.</p>
  </td></tr>
  <tr><td bgcolor="#f3f3f3" style="padding:20px 18px;background-color:#f3f3f3;border-top:1px solid #dddddd;font-size:14px;line-height:1.7;color:#555555;">
    <strong style="color:#111111;">QR Guide</strong>, service édité par <strong style="color:#111111;">EURL Club Marketing</strong><br>
    Capital 1 000 € · SIRET 919 489 021 00015 · RCS Saint-Pierre<br>
    <a href="mailto:contact@qrguide.fr" style="color:#9a7b1c;">contact@qrguide.fr</a> · 06 92 63 03 64 · <a href="https://qrguide.fr" style="color:#9a7b1c;">qrguide.fr</a>
  </td></tr>
</table>
</td></tr></table>
</body>
</html>`;

    const mailOptions = {
        from: '"QRGUIDE" <noreply@qrguide.fr>',
        to: customerEmail,
        subject: tempPassword ? '🎉 Bienvenue sur QRGUIDE - Vos identifiants' : '✅ Confirmation de paiement QRGUIDE',
        html: htmlContent
    };

    try {
        await deliverMail(mailOptions);
        console.log('📧 Email envoyé via SMTP Hostinger à:', customerEmail);
        return true;
    } catch (error) {
        console.error('❌ Erreur Nodemailer:', error.message);
        return false;
    }
}

// Fonction pour notifier l'admin d'un nouvel achat
async function sendAdminNotification(customerEmail, customerName, plan, plaques, total, plaqueFormat, propertyCount, propertyType, message) {
    const planText = plan === 'mensuel' ? 'Mensuel (9,89€ HT/mois par logement)' : 'Annuel (98,90€ HT/an par logement, 2 mois offerts)';
    
    // Détails plaques avec format et prix
    let plaquesDetails = 'Aucune';
    if (plaques > 0) {
        const formatUpper = plaqueFormat.toUpperCase();
        const dimensions = plaqueFormat === 'a5' ? '14.8 × 21 cm' : '21 × 29.7 cm';
        const pricePerPlaque = plaqueFormat === 'a5' ? PRICES.plaqueA5 : PRICES.plaqueA4;
        const totalPlaques = plaques * pricePerPlaque;
        plaquesDetails = `${plaques} × ${formatUpper} (${dimensions}) = ${totalPlaques}€`;
    }
    
    const propertyDetails = propertyCount ? `${propertyCount} logement${propertyCount > 1 ? 's' : ''}${propertyType ? ' - Type: ' + propertyType : ''}` : 'Non spécifié';
    
    const htmlContent = `
<!DOCTYPE html>
<html>
<head>
    <meta charset="UTF-8">
</head>
<body style="font-family: Arial, sans-serif; background-color: #f8f9fa; margin: 0; padding: 20px;">
    <div style="max-width: 600px; margin: 0 auto; background: white; border-radius: 8px; padding: 30px;">
        <h2 style="color: #C7A961; margin-top: 0;">🎉 Nouvelle vente QRGUIDE !</h2>
        
        <div style="background: #f8f9fa; padding: 20px; border-radius: 8px; margin: 20px 0;">
            <p style="margin: 0 0 10px;"><strong>👤 Client :</strong> ${customerName}</p>
            <p style="margin: 0 0 10px;"><strong>📧 Email :</strong> ${customerEmail}</p>
            <p style="margin: 0 0 10px;"><strong>📋 Formule :</strong> ${planText}</p>
            <p style="margin: 0 0 10px;"><strong>🏠 Logements :</strong> ${propertyDetails}</p>
            <p style="margin: 0 0 10px;"><strong>🏷️ Plaques QR :</strong> ${plaquesDetails}</p>
            ${message ? `<p style="margin: 10px 0; padding: 10px; background: #fff; border-left: 3px solid #C7A961;"><strong>💬 Message client :</strong><br><em>"${message}"</em></p>` : ''}
            <p style="margin: 15px 0 0 0;"><strong style="font-size: 20px; color: #C7A961;">💰 Total : ${total}€</strong></p>
        </div>
        
        <p style="color: #666; font-size: 14px;">
            L'utilisateur a été créé automatiquement dans Firebase et a reçu ses identifiants par email.
        </p>
    </div>
</body>
</html>
    `;

    const mailOptions = {
        from: '"QRGUIDE System" <noreply@qrguide.fr>',
        to: 'contact@qrguide.fr',
        subject: `💰 Nouvelle vente ${plan} - ${customerName}`,
        html: htmlContent
    };

    try {
        await deliverMail(mailOptions);
        console.log('📧 Notification admin envoyée');
        return true;
    } catch (error) {
        console.error('❌ Erreur notification admin:', error.message);
        return false;
    }
}

// Template email de confirmation (pour référence - utilisé dans EmailJS dashboard)
const getConfirmationEmailTemplate = () => `
<!DOCTYPE html>
<html>
<head>
    <meta charset="UTF-8">
    <style>
        body { font-family: 'Inter', -apple-system, sans-serif; line-height: 1.6; color: #333; margin: 0; padding: 0; }
        .container { max-width: 600px; margin: 0 auto; background: #ffffff; }
        .header { background: linear-gradient(135deg, #C7A961 0%, #B89544 100%); padding: 40px 20px; text-align: center; }
        .header img { max-width: 200px; height: auto; }
        .content { padding: 40px 30px; }
        .success-icon { text-align: center; font-size: 60px; margin: 20px 0; }
        h1 { color: #C7A961; margin: 0 0 10px; }
        .info-box { background: #f8f9fa; border-left: 4px solid #C7A961; padding: 20px; margin: 20px 0; border-radius: 5px; }
        .steps { margin: 30px 0; }
        .step { padding: 15px; margin: 10px 0; background: #ffffff; border: 1px solid #e9ecef; border-radius: 8px; }
        .step-number { display: inline-block; width: 30px; height: 30px; background: #C7A961; color: white; border-radius: 50%; text-align: center; line-height: 30px; font-weight: bold; margin-right: 10px; }
        .footer { background: #f8f9fa; padding: 30px; text-align: center; color: #666; font-size: 14px; }
        .button { display: inline-block; background: #C7A961; color: white; padding: 15px 30px; text-decoration: none; border-radius: 8px; margin: 20px 0; font-weight: 600; }
    </style>
</head>
<body>
    <div class="container">
        <div class="header">
            <img src="https://qrguide.fr/img/logo_blanc.png" alt="QRGUIDE">
        </div>
        
        <div class="content">
            <div class="success-icon">🎉</div>
            <h1 style="text-align: center;">Paiement confirmé !</h1>
            <p style="text-align: center; font-size: 18px; color: #666;">Merci ${customerName} pour votre confiance</p>
            
            <div class="info-box">
                <strong>📋 Récapitulatif de votre commande :</strong><br><br>
                <strong>Formule :</strong> ${plan === 'mensuel' ? 'Mensuelle (9,89€ HT/mois par logement)' : 'Annuelle (98,90€ HT/an par logement, 2 mois offerts)'}<br>
                ${plaques > 0 ? `<strong>Plaques QR :</strong> ${plaques} plaque${plaques > 1 ? 's' : ''}<br>` : ''}
                <strong>Pack Création :</strong> 35€ HT<br><br>
                <strong style="font-size: 20px; color: #C7A961;">Total payé : ${total}€</strong>
            </div>
            
            <div class="steps">
                <h2 style="color: #C7A961;">Prochaines étapes :</h2>
                
                <div class="step">
                    <span class="step-number">1</span>
                    <strong>Connexion immédiate</strong><br>
                    Connectez-vous avec vos identifiants pour créer votre guide
                </div>
                
                <div class="step">
                    <span class="step-number">2</span>
                    <strong>Création de votre guide</strong><br>
                    Remplissez les informations et publiez instantanément
                </div>
                
                <div class="step">
                    <span class="step-number">3</span>
                    <strong>Livraison plaques (si commandées)</strong><br>
                    Nous vous recontactons pour la livraison de vos plaques QR (frais calculés selon votre adresse), puis réception sous 2 à 3 semaines
                </div>
            </div>
            
            <p style="text-align: center;">
                <strong>Des questions ?</strong><br>
                📧 <a href="mailto:contact@qrguide.fr" style="color: #C7A961;">contact@qrguide.fr</a><br>
                📞 <a href="tel:0692630364" style="color: #C7A961;">06 92 63 03 64</a>
            </p>
        </div>
        
        <div class="footer">
            <p><strong>QRGUIDE.FR</strong> - Le guide numérique nouvelle génération</p>
            <p>© 2025 QRGUIDE.FR - Tous droits réservés</p>
        </div>
    </div>
</body>
</html>

Créez ce template dans EmailJS avec les variables :
- {{to_email}}
- {{customer_name}}
- {{plan}}
- {{plaques}}
- {{total}}
`;

// ===========================
// Middleware CORS (avant tout)
// ===========================
app.use(cors());

// ===========================
// Middleware JSON avec EXCEPTION pour webhook
// La clé : sauvegarder rawBody AVANT parsing
// ===========================
app.use(
    express.json({
        verify: (req, res, buf) => {
            // Sauvegarder le raw body pour le webhook
            if (req.originalUrl === '/webhook') {
                req.rawBody = buf.toString('utf8');
            }
        }
    })
);

// ===========================
// Route de base (health check)
// ===========================
app.get('/', (req, res) => {
    res.json({ 
        status: 'QRGUIDE Backend prêt ✅',
        version: '1.0.0',
        mail: 'relais',
        endpoints: ['/create-checkout-session']
    });
});

// ===========================
// PRIX QRGUIDE
// ===========================
const PRICES = {
    packCreation: 35,  // Pack Création obligatoire
    mensuel: 9.89,      // Abonnement mensuel, HT par logement
    annuel: 98.90,      // Abonnement annuel, HT par logement (2 mois offerts)
    plaqueExterieur: 10, // Supplément aludibon (extérieur), par plaque
    plaqueA4: 58.90,       // Prix plaque QR format A4
    plaqueA5: 52.90        // Prix plaque QR format A5
};

// ===========================
// Créer une session de paiement Stripe (ABONNEMENT RÉCURRENT)
// ===========================
app.post('/create-checkout-session', async (req, res) => {
    try {
        const { 
            plan,           // 'mensuel' ou 'annuel'
            plaqueQty,      // Nombre de plaques QR (0, 1, 2...)
            customerInfo,   // Infos client (nom, email, téléphone)
            successUrl,     // URL de retour après paiement
            cancelUrl       // URL si annulation
        } = req.body;

        if (!plan || !['mensuel', 'annuel'].includes(plan)) {
            return res.status(400).json({ error: 'Plan invalide. Choisissez "mensuel" ou "annuel".' });
        }

        // ===========================
        // Pack Création + Plaques (paiement unique)
        // ===========================
        let setupFeeAmount = PRICES.packCreation; // 35€
        const plaques = parseInt(plaqueQty) || 0;
        const plaqueFormat = req.body.plaqueFormat || 'a4'; // A4 ou A5
        const plaqueExterieur = req.body.plaqueExterieur === true; // aludibon (+10€)
        const nbLogements = Math.min(5, Math.max(1, parseInt(customerInfo && customerInfo.propertyCount) || 1));
        
        if (plaques > 0) {
            // Utiliser le bon prix selon le format (+10€ si extérieur)
            const pricePerPlaque = (plaqueFormat === 'a5' ? PRICES.plaqueA5 : PRICES.plaqueA4) + (plaqueExterieur ? PRICES.plaqueExterieur : 0);
            setupFeeAmount += pricePerPlaque * plaques;
            console.log(`📦 ${plaques} plaque(s) ${plaqueFormat.toUpperCase()} × ${pricePerPlaque}€ = ${pricePerPlaque * plaques}€`);
        }

        // ===========================
        // Line items : Abonnement + Frais uniques
        // ===========================
        const line_items = [
            // 1. Abonnement récurrent (9,89€ HT/mois ou 98,90€ HT/an, par logement)
            {
                price_data: {
                    currency: 'eur',
                    product_data: { name: plan === 'mensuel' ? 'Abonnement QR Guide mensuel (HT, par logement)' : 'Abonnement QR Guide annuel (HT, par logement, 2 mois offerts)' },
                    unit_amount: Math.round((plan === 'mensuel' ? PRICES.mensuel : PRICES.annuel) * 100),
                    recurring: { interval: plan === 'mensuel' ? 'month' : 'year' }
                },
                quantity: nbLogements
            },
            // 2. Pack Création + Plaques (paiement unique)
            {
                price_data: {
                    currency: 'eur',
                    product_data: {
                        name: 'Pack Création QRGUIDE' + (plaques > 0 ? ` + ${plaques} autocollant(s)/plaque(s) QR${plaqueExterieur ? ' (extérieur, aludibon)' : ''}` : ''),
                        description: 'Paiement unique (non récurrent)'
                    },
                    unit_amount: Math.round(setupFeeAmount * 100)
                },
                quantity: 1
            }
        ];

        // Calcul total premier paiement
        const abonnementPrice = plan === 'mensuel' ? PRICES.mensuel : PRICES.annuel;
        const totalAmount = Math.round((setupFeeAmount + abonnementPrice * nbLogements) * 100) / 100;

        // ===========================
        // Créer la session Stripe en mode SUBSCRIPTION
        // ===========================
        const session = await stripe.checkout.sessions.create({
            payment_method_types: ['card'],
            mode: 'subscription',  // ← MODE ABONNEMENT RÉCURRENT
            
            customer_email: customerInfo.email,
            line_items: line_items,
            
            success_url: successUrl,
            cancel_url: cancelUrl,
            
            // Métadonnées
            metadata: {
                plan: plan,
                plaqueQty: plaques.toString(),
                plaqueFormat: req.body.plaqueFormat || 'a4',
                plaqueExterieur: plaqueExterieur ? 'oui' : 'non',
                firstName: customerInfo.firstName,
                lastName: customerInfo.lastName,
                customerPhone: customerInfo.phone,
                postalCode: customerInfo.postalCode || '',
                propertyType: customerInfo.propertyType || '',
                propertyCount: String(nbLogements),
                message: customerInfo.message || '',
                totalAmount: totalAmount.toString()
            }
        });

        // ===========================
        // Log pour debug (optionnel)
        // ===========================
        console.log('✅ Session Stripe créée:', {
            sessionId: session.id,
            plan: plan,
            plaques: plaques,
            montant: totalAmount + '€',
            email: customerInfo.email
        });

        // Retourner l'ID de session au frontend
        res.json({ 
            sessionId: session.id,
            amount: totalAmount
        });

    } catch (error) {
        console.error('❌ Erreur création session Stripe:', error);
        res.status(500).json({ 
            error: error.message || 'Erreur lors de la création de la session de paiement'
        });
    }
});

// ===========================
// Lien de prélèvement (SEPA ou carte) pour un client créé dans l'admin — réservé aux administrateurs
// ===========================
// Photo de l'abonnement chez Stripe : quantité, prix, rythme, moyen de paiement (SEPA / carte) et état réel du prélèvement
async function stripeSnapshot(subId) {
    const sub = await stripe.subscriptions.retrieve(subId, { expand: ['default_payment_method', 'latest_invoice.payment_intent'] });
    const item = mainItem(sub);
    const inv = sub.latest_invoice && typeof sub.latest_invoice === 'object' ? sub.latest_invoice : null;
    const pi = inv && inv.payment_intent && typeof inv.payment_intent === 'object' ? inv.payment_intent : null;
    let pm = sub.default_payment_method && typeof sub.default_payment_method === 'object' ? sub.default_payment_method : null;
    if (!pm && pi && pi.payment_method) { try { pm = typeof pi.payment_method === 'object' ? pi.payment_method : await stripe.paymentMethods.retrieve(pi.payment_method); } catch (e) {} }
    let method = '', methodLabel = '';
    if (pm) {
        method = pm.type;
        if (pm.type === 'sepa_debit') methodLabel = 'SEPA •••• ' + ((pm.sepa_debit && pm.sepa_debit.last4) || '');
        else if (pm.type === 'card') methodLabel = 'Carte ' + ((pm.card && pm.card.brand) || '') + ' •••• ' + ((pm.card && pm.card.last4) || '');
        else methodLabel = pm.type;
    }
    let status;
    if (sub.status === 'canceled') status = 'resilie';
    else if (sub.status === 'past_due' || sub.status === 'unpaid') status = 'impaye';
    else if (inv && inv.status === 'paid') status = 'active';
    else if (pi && pi.status === 'processing') status = 'en_attente';
    else if (sub.status === 'active' && !inv) status = 'active';
    else status = 'en_attente';
    return {
        billedQty: item.quantity || 1, billedUnit: item.price.unit_amount / 100,
        billedInterval: item.price.recurring ? item.price.recurring.interval : 'month',
        billedMethod: method, billedMethodLabel: methodLabel, billingStatus: status
    };
}

// Mémorise dans Firestore ce que Stripe prélève réellement : affiché dans l'admin sans interroger Stripe
async function saveBilling(uid, sub) {
    try {
        if (!uid || !sub || !sub.id) return;
        const snap = await stripeSnapshot(sub.id);
        await admin.firestore().collection('users').doc(uid).set(Object.assign(snap, { billedAt: admin.firestore.FieldValue.serverTimestamp() }), { merge: true });
    } catch (e) { console.error('⚠️ saveBilling:', e.message); }
}

// Admin : met à jour d'un coup la photo Stripe de tous les clients abonnés (appelé automatiquement à l'ouverture de l'admin)
app.post('/admin/billing-sync-all', async (req, res) => {
    try {
        const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
        if (!token) return res.status(401).json({ error: 'Non connecté' });
        const decoded = await admin.auth().verifyIdToken(token);
        const fs = admin.firestore();
        const me = await fs.collection('users').doc(decoded.uid).get();
        if (!me.exists || me.data().role !== 'admin') return res.status(403).json({ error: 'Réservé aux administrateurs' });
        const users = await fs.collection('users').where('stripeSubscriptionId', '>', '').get();
        const out = {};
        for (const d of users.docs.slice(0, 300)) {
            try {
                const snap = await stripeSnapshot(d.data().stripeSubscriptionId);
                await d.ref.set(Object.assign({}, snap, { billedAt: admin.firestore.FieldValue.serverTimestamp() }), { merge: true });
                out[d.id] = snap;
            } catch (e) {
                const gone = e.code === 'resource_missing' || /No such subscription/i.test(e.message);
                if (gone) { await d.ref.set({ billingStatus: 'introuvable' }, { merge: true }); out[d.id] = { billingStatus: 'introuvable' }; }
                else console.error('⚠️ billing-sync', d.id, e.message);
            }
        }
        res.json({ users: out });
    } catch (e) {
        console.error('❌ billing-sync-all:', e.message);
        res.status(500).json({ error: e.message });
    }
});

// Nombre de QR Guide facturés à un client : guides + restaurants + sites de location (9,89 € HT par mois ou 98,90 € HT par an chacun)
function billedQuantity(c) {
    const n = v => { const x = Math.floor(Number(v)); return x > 0 ? x : 1; };
    const sv = c.services && typeof c.services === 'object' ? c.services : { logements: true };
    const guides = sv.logements ? (Number(c.maxLogements) > 0 ? n(c.maxLogements) : 3) : 0;
    return Math.max(1, guides + (sv.restaurant ? n(c.maxRestaurants) : 0) + (sv.voitures ? n(c.maxVoitures) : 0));
}

// Nombre réellement facturé : guides créés + restaurants créés + sites voitures réglés (minimum 1, exigé par Stripe)
async function billedQuantityReal(uid, c) {
    const fs = admin.firestore();
    const sv = c.services && typeof c.services === 'object' ? c.services : { logements: true };
    let guides = 0, restos = 0;
    if (sv.logements) guides = (await fs.collection('users').doc(uid).collection('logements').get()).size;
    if (sv.restaurant) {
        const all = await fs.collection('restaurants').get();
        all.forEach(d => { if ((d.id === uid || d.id.startsWith(uid + '__')) && Object.keys(d.data()).some(k => k !== 'jorders')) restos++; });
    }
    const voit = sv.voitures ? Math.max(1, Math.floor(Number(c.maxVoitures)) || 1) : 0;
    return Math.max(1, guides + restos + voit);
}

app.post('/admin/subscription-link', async (req, res) => {
    try {
        const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
        if (!token) return res.status(401).json({ error: 'Non connecté' });
        const decoded = await admin.auth().verifyIdToken(token);
        const fs = admin.firestore();
        const me = await fs.collection('users').doc(decoded.uid).get();
        if (!me.exists || me.data().role !== 'admin') return res.status(403).json({ error: 'Réservé aux administrateurs' });

        const { uid, plan } = req.body || {};
        if (!uid || !['mensuel', 'annuel'].includes(plan)) return res.status(400).json({ error: 'Client ou formule invalide (mensuel / annuel)' });
        const cu = await fs.collection('users').doc(uid).get();
        if (!cu.exists) return res.status(404).json({ error: 'Client introuvable' });
        const c = cu.data();

        const params = {
            mode: 'subscription',
            payment_method_types: (process.env.STRIPE_METHODS || 'sepa_debit,card').split(','),
            customer_email: c.email,
            client_reference_id: uid,
            line_items: [{
                price_data: {
                    currency: 'eur',
                    product_data: { name: plan === 'annuel' ? 'Abonnement QR Guide annuel (HT, par QR Guide)' : 'Abonnement QR Guide mensuel (HT, par QR Guide)' },
                    unit_amount: Math.round((Number(c.unitPrice) > 0 ? Number(c.unitPrice) : (plan === 'annuel' ? PRICES.annuel : PRICES.mensuel)) * 100),
                    recurring: { interval: plan === 'annuel' ? 'year' : 'month' }
                },
                quantity: await billedQuantityReal(uid, c)
            }],
            metadata: { source: 'admin', uid, plan },
            subscription_data: { metadata: { source: 'admin', uid, plan } },
            success_url: 'https://qrguide.fr/success.html?prelevement=ok',
            cancel_url: 'https://qrguide.fr/'
        };
        // Frais uniques de création et personnalisation du menu digital (montant choisi par client dans l'admin) : ajoutés à la première facture
        const setupFee = Number(c.setupFee) > 0 ? Math.round(Number(c.setupFee) * 100) : 0;
        if (setupFee) params.line_items.push({
            price_data: { currency: 'eur', product_data: { name: 'Création et personnalisation du menu digital QRGuide (frais uniques, HT)' }, unit_amount: setupFee },
            quantity: 1
        });
        if (process.env.STRIPE_TAX_RATE) params.line_items.forEach(li => { li.tax_rates = [process.env.STRIPE_TAX_RATE]; });
        // Jour de prélèvement fixe (1 à 28) : le premier prélèvement couvre le début de période (au prorata), puis tous les mois ce jour-là
        const day = parseInt((req.body || {}).billingDay, 10);
        if (day >= 1 && day <= 28) {
            const now = new Date();
            let anchor = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), day, 6, 0, 0));
            if (anchor.getTime() <= Date.now() + 2 * 86400000) anchor = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, day, 6, 0, 0));
            params.subscription_data.billing_cycle_anchor = Math.floor(anchor.getTime() / 1000);
            params.subscription_data.proration_behavior = 'create_prorations';
        }
        const session = await stripe.checkout.sessions.create(params);
        let sent = false;
        if ((req.body || {}).send) {
            const hello = c.firstname ? 'Bonjour ' + c.firstname + ',' : 'Bonjour,';
            const offre = plan === 'annuel' ? 'la formule annuelle (98,90 € HT par an et par QR Guide)' : 'la formule mensuelle (9,89 € HT par mois et par QR Guide)';
            const html = `<!DOCTYPE html><html lang="fr"><body style="margin:0;background:#f4f4f6;font-family:Arial,Helvetica,sans-serif;color:#222;">
<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px;">
<table width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-radius:14px;overflow:hidden;border:1px solid #e8e2cf;">
<tr><td style="background:#ffffff;padding:26px 28px 18px;border-bottom:4px solid #d4af37;"><img src="https://qrguide.fr/img/logo-email.png" width="190" alt="QRguide.fr" style="display:block;border:0;height:auto;"></td></tr>
<tr><td style="padding:28px;line-height:1.6;font-size:15px;">
<p style="margin:0 0 14px;">${hello}</p>
<p style="margin:0 0 14px;">Pour activer votre abonnement QR Guide, ${offre}, enregistrez votre moyen de paiement : prélèvement SEPA (IBAN) ou carte bancaire. ${setupFee ? 'Ce premier paiement inclut les frais uniques de création et personnalisation de votre menu digital QRGuide (' + (setupFee / 100).toLocaleString('fr-FR') + ' € HT). ' : ''}Le paiement est sécurisé par Stripe.</p>
<p style="text-align:center;margin:26px 0;"><a href="${session.url}" style="background:#d4af37;color:#1a1a1a;text-decoration:none;padding:14px 28px;border-radius:10px;font-weight:700;display:inline-block;">Enregistrer mon moyen de paiement</a></p>
<p style="margin:0 0 14px;font-size:13px;color:#666;">Le prélèvement est ensuite automatique et vous pouvez demander l'arrêt à tout moment. Si le bouton ne fonctionne pas, copiez cette adresse dans votre navigateur :<br><span style="word-break:break-all;">${session.url}</span></p>
<p style="margin:0;">Une question ? Répondez simplement à cet e-mail.<br><b>L'équipe QR Guide</b></p>
</td></tr>
<tr><td style="background:#1a1a1a;padding:16px 28px;font-size:12px;color:#bbb;">EURL Club Marketing · <a href="https://qrguide.fr" style="color:#d4af37;text-decoration:none;">qrguide.fr</a></td></tr>
</table></td></tr></table></body></html>`;
            await deliverMail({
                from: '"QR Guide" <' + process.env.SMTP_USER + '>', replyTo: process.env.SMTP_USER, to: c.email,
                subject: 'QR Guide : activez votre abonnement', html,
                text: hello + '\n\nPour activer votre abonnement QR Guide (' + offre + '), enregistrez votre moyen de paiement ici : ' + session.url + '\n\nL\'équipe QR Guide'
            });
            sent = true;
            await cu.ref.set({ lastInviteAt: admin.firestore.FieldValue.serverTimestamp(), lastInviteKind: 'lien de prélèvement' }, { merge: true });
        }
        res.json({ url: session.url, email: c.email, sent });
    } catch (e) {
        console.error('❌ subscription-link:', e.message);
        res.status(500).json({ error: e.message });
    }
});

// ===========================
// Changer l'e-mail de connexion d'un client — réservé aux administrateurs
// (Firebase ne le permet pas depuis le navigateur : il faut le SDK admin)
// ===========================
app.post('/admin/update-email', async (req, res) => {
    try {
        const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
        if (!token) return res.status(401).json({ error: 'Non connecté' });
        const decoded = await admin.auth().verifyIdToken(token);
        const fs = admin.firestore();
        const me = await fs.collection('users').doc(decoded.uid).get();
        if (!me.exists || me.data().role !== 'admin') return res.status(403).json({ error: 'Réservé aux administrateurs' });

        const uid = (req.body || {}).uid, email = String((req.body || {}).email || '').trim().toLowerCase();
        if (!uid || !/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({ error: 'Adresse e-mail invalide' });
        const target = await fs.collection('users').doc(uid).get();
        if (!target.exists) return res.status(404).json({ error: 'Client introuvable' });
        if (target.data().role === 'admin') return res.status(403).json({ error: 'Le compte administrateur ne se change pas ici' });

        await admin.auth().updateUser(uid, { email, emailVerified: false });
        await fs.collection('users').doc(uid).update({ email });
        // Garde le client Stripe à la même adresse pour les reçus
        const cid = target.data().stripeCustomerId;
        if (cid) { try { await stripe.customers.update(cid, { email }); } catch (e) { console.error('stripe email:', e.message); } }
        res.json({ ok: true, email });
    } catch (e) {
        console.error('❌ update-email:', e.message);
        res.status(e.code === 'auth/email-already-exists' ? 409 : 500).json({ error: e.code === 'auth/email-already-exists' ? 'Cette adresse est déjà utilisée par un autre compte' : e.message });
    }
});

// Lien « choisir mon mot de passe » valable 7 jours (au lieu d'1 h pour le lien Firebase) : jeton signé, utilisable une seule fois
const nodeCrypto = require('crypto');
const INVITE_SECRET = process.env.INVITE_SECRET || nodeCrypto.createHash('sha256').update('invite|' + (process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON || process.env.FIREBASE_PRIVATE_KEY || process.env.SMTP_PASS || 'dev')).digest('hex');
const INVITE_TTL = 7 * 86400000;
function signInviteToken(uid) {
    const body = Buffer.from(JSON.stringify({ u: uid, iat: Date.now(), exp: Date.now() + INVITE_TTL })).toString('base64url');
    return body + '.' + nodeCrypto.createHmac('sha256', INVITE_SECRET).update(body).digest('base64url');
}
function readInviteToken(t) {
    const [body, sig] = String(t || '').split('.');
    if (!body || !sig) return null;
    const good = nodeCrypto.createHmac('sha256', INVITE_SECRET).update(body).digest('base64url');
    if (sig.length !== good.length || !nodeCrypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null;
    try { const o = JSON.parse(Buffer.from(body, 'base64url').toString()); return o && o.u && o.exp ? o : null; } catch (e) { return null; }
}
// Vérifie le jeton : renvoie { ok, uid, user } ou { error }
async function checkInviteToken(t) {
    const o = readInviteToken(t);
    if (!o) return { error: 'Lien invalide.' };
    if (Date.now() > o.exp) return { error: 'Ce lien a expiré (valable 7 jours). Demandez-en un nouveau à contact@qrguide.fr ou via « Mot de passe oublié ».' };
    const snap = await admin.firestore().collection('users').doc(o.u).get();
    if (!snap.exists) return { error: 'Compte introuvable.' };
    const u = snap.data();
    if (u.status === 'suspendu') return { error: 'Ce compte est suspendu. Contactez contact@qrguide.fr.' };
    const set = u.pwSetAt && u.pwSetAt.toMillis ? u.pwSetAt.toMillis() : 0;
    if (set >= o.iat) return { error: 'Ce lien a déjà été utilisé. Connectez-vous, ou utilisez « Mot de passe oublié » si besoin.' };
    return { ok: true, uid: o.u, user: u, ref: snap.ref };
}
const pwTries = new Map();
app.post('/public/invite-check', async (req, res) => {
    try {
        const r = await checkInviteToken((req.body || {}).t);
        if (r.error) return res.status(400).json({ error: r.error });
        res.json({ ok: true, email: r.user.email, company: r.user.company || '', firstname: r.user.firstname || '' });
    } catch (e) { res.status(500).json({ error: 'Erreur serveur, réessayez.' }); }
});
app.post('/public/invite-set-password', async (req, res) => {
    try {
        const ip = req.headers['x-forwarded-for'] || req.ip || '?', now = Date.now();
        const h = pwTries.get(ip) || { t: now, n: 0 }; if (now - h.t > 3600000) { h.t = now; h.n = 0; }
        h.n++; pwTries.set(ip, h);
        if (h.n > 30) return res.status(429).json({ error: 'Trop de tentatives, réessayez plus tard.' });
        const { t, password } = req.body || {};
        if (typeof password !== 'string' || password.length < 8) return res.status(400).json({ error: 'Le mot de passe doit faire au moins 8 caractères.' });
        const r = await checkInviteToken(t);
        if (r.error) return res.status(400).json({ error: r.error });
        await admin.auth().updateUser(r.uid, { password });
        await r.ref.set({ pwSetAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
        res.json({ ok: true, email: r.user.email });
    } catch (e) { console.error('❌ invite-set-password:', e.message); res.status(500).json({ error: 'Erreur serveur, réessayez.' }); }
});

// Envoie l'e-mail de choix de mot de passe (modèle QR Guide) ; c = document users/{uid}
async function sendInviteMail(c, isNew) {
        const link = 'https://qrguide.fr/choisir-mot-de-passe.html?t=' + signInviteToken(c.uid || c.id);
        const hello = c.firstname ? 'Bonjour ' + c.firstname + ',' : 'Bonjour,';
        const esc = t => String(t || '').replace(/[&<>"]/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]));
        const html = `<!DOCTYPE html><html lang="fr"><body style="margin:0;background:#f4f4f6;font-family:Arial,Helvetica,sans-serif;color:#222;">
<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px;">
<table width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-radius:14px;overflow:hidden;border:1px solid #e8e2cf;">
<tr><td style="background:#ffffff;padding:26px 28px 18px;border-bottom:4px solid #d4af37;"><img src="https://qrguide.fr/img/logo-email.png" width="190" alt="QRguide.fr" style="display:block;border:0;height:auto;"></td></tr>
<tr><td style="padding:28px;line-height:1.6;font-size:15px;">
<p style="margin:0 0 14px;">${hello}</p>
<p style="margin:0 0 14px;">${isNew ? 'Votre espace QR Guide' + (c.company ? ' pour <b>' + esc(c.company) + '</b>' : '') + ' est prêt. Pour y accéder, choisissez votre mot de passe en cliquant sur le bouton ci-dessous.' : 'Vous avez demandé à changer le mot de passe de votre espace QR Guide. Cliquez sur le bouton ci-dessous pour en choisir un nouveau.'}</p>
<p style="text-align:center;margin:26px 0;"><a href="${link}" style="background:#d4af37;color:#1a1a1a;text-decoration:none;padding:14px 28px;border-radius:10px;font-weight:700;display:inline-block;">${isNew ? 'Créer mon mot de passe' : 'Choisir un nouveau mot de passe'}</a></p>
<p style="margin:0 0 6px;font-size:13px;color:#666;">Votre identifiant de connexion : <b>${esc(c.email)}</b></p>
<p style="margin:0 0 14px;font-size:13px;color:#666;">Ce lien est personnel et valable 7 jours. Si le bouton ne fonctionne pas, copiez cette adresse dans votre navigateur :<br><span style="word-break:break-all;">${link}</span></p>
<p style="margin:0;">Une question ? Répondez simplement à cet e-mail.<br>À bientôt,<br><b>L'équipe QR Guide</b></p>
</td></tr>
<tr><td style="background:#1a1a1a;padding:16px 28px;font-size:12px;color:#bbb;">EURL Club Marketing · <a href="https://qrguide.fr" style="color:#d4af37;text-decoration:none;">qrguide.fr</a></td></tr>
</table></td></tr></table></body></html>`;
        await deliverMail({
            from: '"QR Guide" <' + process.env.SMTP_USER + '>',
            replyTo: process.env.SMTP_USER,
            to: c.email,
            subject: isNew ? 'Bienvenue sur QR Guide : créez votre mot de passe' : 'QR Guide : choisissez un nouveau mot de passe',
            html,
            text: hello + '\n\n' + (isNew ? 'Votre espace QR Guide est prêt. Choisissez votre mot de passe ici : ' : 'Choisissez un nouveau mot de passe ici : ') + link + '\n\nIdentifiant : ' + c.email + '\n\nL\'équipe QR Guide'
        });
}

// « Mot de passe oublié » de la page de connexion : même e-mail QR Guide ; réponse identique que le compte existe ou non
const forgotHits = new Map();
app.post('/public/forgot-password', async (req, res) => {
    res.json({ ok: true });
    try {
        const email = String((req.body || {}).email || '').trim().toLowerCase();
        if (!/^\S+@\S+\.\S+$/.test(email)) return;
        const now = Date.now(), ip = req.headers['x-forwarded-for'] || req.ip || '?';
        for (const [k, v] of forgotHits) if (now - v.t > 3600000) forgotHits.delete(k);
        for (const key of ['e:' + email, 'i:' + ip]) {
            const h = forgotHits.get(key) || { t: now, n: 0 };
            h.n++; forgotHits.set(key, h);
            if (h.n > (key[0] === 'e' ? 3 : 20)) return;
        }
        const q = await admin.firestore().collection('users').where('email', '==', email).limit(1).get();
        if (q.empty) return;
        const c = q.docs[0].data();
        if (c.role === 'admin') return;
        await sendInviteMail(Object.assign({ uid: q.docs[0].id }, c), false);
    } catch (e) { console.error('❌ forgot-password:', e.message); }
});

// ===========================
// E-mail d'invitation / de mot de passe à l'identité de QR Guide (envoyé depuis la boîte du domaine, pas par Firebase)
// ===========================
app.post('/admin/send-invite', async (req, res) => {
    try {
        const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
        if (!token) return res.status(401).json({ error: 'Non connecté' });
        const decoded = await admin.auth().verifyIdToken(token);
        const fs = admin.firestore();
        const me = await fs.collection('users').doc(decoded.uid).get();
        if (!me.exists || me.data().role !== 'admin') return res.status(403).json({ error: 'Réservé aux administrateurs' });

        const { uid, kind } = req.body || {};
        const snap = await fs.collection('users').doc(uid || '-').get();
        if (!snap.exists) return res.status(404).json({ error: 'Client introuvable' });
        const c = snap.data();
        if (c.role === 'admin') return res.status(403).json({ error: 'Compte administrateur exclu' });

        await sendInviteMail(Object.assign({ uid: snap.id }, c), kind === 'invite');
        await snap.ref.set({ lastInviteAt: admin.firestore.FieldValue.serverTimestamp(), lastInviteKind: kind === 'invite' ? 'invitation' : 'mot de passe' }, { merge: true });
        res.json({ ok: true, email: c.email });
    } catch (e) {
        console.error('❌ send-invite:', e.message);
        res.status(500).json({ error: e.message });
    }
});

// Admin : dernière connexion de chaque compte (Firebase Auth), pour savoir qui a utilisé son invitation
app.post('/admin/auth-activity', async (req, res) => {
    try {
        const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
        if (!token) return res.status(401).json({ error: 'Non connecté' });
        const decoded = await admin.auth().verifyIdToken(token);
        const me = await admin.firestore().collection('users').doc(decoded.uid).get();
        if (!me.exists || me.data().role !== 'admin') return res.status(403).json({ error: 'Réservé aux administrateurs' });
        const out = {};
        let page;
        do {
            const r = await admin.auth().listUsers(1000, page);
            r.users.forEach(u => { out[u.uid] = { lastSignIn: u.metadata.lastSignInTime ? Date.parse(u.metadata.lastSignInTime) : null, created: Date.parse(u.metadata.creationTime) || null, disabled: !!u.disabled }; });
            page = r.pageToken;
        } while (page);
        res.json({ users: out });
    } catch (e) {
        console.error('❌ auth-activity:', e.message);
        res.status(500).json({ error: e.message });
    }
});

// Enveloppe commune des e-mails QR Guide (bandeau logo + filet or, pied sombre)
function brandedMail(inner) {
    return `<!DOCTYPE html><html lang="fr"><body style="margin:0;background:#f4f4f6;font-family:Arial,Helvetica,sans-serif;color:#222;">
<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px;">
<table width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-radius:14px;overflow:hidden;border:1px solid #e8e2cf;">
<tr><td style="background:#ffffff;padding:26px 28px 18px;border-bottom:4px solid #d4af37;"><img src="https://qrguide.fr/img/logo-email.png" width="190" alt="QRguide.fr" style="display:block;border:0;height:auto;"></td></tr>
<tr><td style="padding:28px;line-height:1.6;font-size:15px;">${inner}</td></tr>
<tr><td style="background:#1a1a1a;padding:16px 28px;font-size:12px;color:#bbb;">EURL Club Marketing · <a href="https://qrguide.fr" style="color:#d4af37;text-decoration:none;">qrguide.fr</a></td></tr>
</table></td></tr></table></body></html>`;
}

// Après l'enregistrement du prélèvement d'un client créé dans l'admin : merci + mode d'emploi au client, alerte à l'équipe
async function notifyAdminSubscription(uid, plan, session) {
    const snap = await admin.firestore().collection('users').doc(uid).get();
    if (!snap.exists) return;
    const c = snap.data();
    const esc = t => String(t || '').replace(/[&<>"]/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]));
    const hello = c.firstname ? 'Bonjour ' + esc(c.firstname) + ',' : 'Bonjour,';
    const fmtEur = n => (Math.round(n * 100) / 100).toFixed(2).replace('.', ',');
    const unit = Number(c.unitPrice) > 0 ? Number(c.unitPrice) : (plan === 'annuel' ? PRICES.annuel : PRICES.mensuel);
    const offre = plan === 'annuel' ? 'Formule annuelle : ' + fmtEur(unit) + ' € HT par an et par QR Guide' : 'Formule mensuelle : ' + fmtEur(unit) + ' € HT par mois et par QR Guide';
    const sv = c.services || {};
    const lines = [];
    if (sv.restaurant) lines.push('<b>🍽️ Restaurant</b> : votre carte en ligne (menu consultable par QR code, thèmes, français / anglais), horaires, photo de couverture, plat du jour ou mise en avant, promotions, Wi-Fi et contact, statistiques de scans. Votre QR code reste le même quand vous modifiez la carte.');
    if (sv.logements) lines.push('<b>🏠 Guides logements et hôtels</b> : créez et modifiez les guides numériques de vos hébergements (jusqu\'à ' + (Number(c.maxLogements) > 0 ? Number(c.maxLogements) : 5) + ' guides), partagés à vos voyageurs par QR code.');
    if (sv.voitures) lines.push('<b>🚗 Location de voitures</b> : votre guide pour vos clients de location.');
    if (!lines.length) lines.push('Votre espace est prêt ; vos services seront activés par notre équipe.');
    const li = lines.map(l => '<li style="margin:0 0 10px;">' + l + '</li>').join('');
    const client = brandedMail(`
<p style="margin:0 0 14px;">${hello}</p>
<p style="margin:0 0 14px;"><b>Merci, votre abonnement QR Guide est bien enregistré.</b> Votre moyen de paiement est en place : le règlement se fait désormais automatiquement, sans rien à faire de votre côté.</p>
<table cellpadding="0" cellspacing="0" style="background:#faf6e8;border-left:4px solid #d4af37;border-radius:6px;margin:0 0 18px;width:100%;"><tr><td style="padding:12px 16px;font-size:14px;">
<b>${offre}</b><br>Paiement par prélèvement (ou carte), reçu envoyé par Stripe. Pour un prélèvement SEPA, le premier débit peut intervenir sous quelques jours ouvrés.</td></tr></table>
<p style="margin:0 0 8px;"><b>Ce à quoi vous avez accès :</b></p>
<ul style="margin:0 0 18px;padding-left:20px;font-size:14px;">${li}</ul>
<p style="margin:0 0 8px;"><b>Ce que vous pouvez faire :</b> modifier votre contenu quand vous voulez depuis votre espace, sans nous contacter. <b>Ce qui passe par nous</b> : l'ajout d'un nouveau service, un changement de formule ou d'adresse e-mail, l'arrêt de l'abonnement, un menu papier imprimable ou une plaque QR : répondez simplement à cet e-mail.</p>
<p style="text-align:center;margin:24px 0;"><a href="https://qrguide.fr/login.html" style="background:#d4af37;color:#1a1a1a;text-decoration:none;padding:14px 28px;border-radius:10px;font-weight:700;display:inline-block;">Accéder à mon espace</a></p>
<p style="margin:0 0 14px;font-size:13px;color:#666;">Votre identifiant est <b>${esc(c.email)}</b>. Si vous n'avez pas encore choisi de mot de passe, utilisez « Mot de passe oublié » sur la page de connexion.</p>
<p style="margin:0;">À très bientôt,<br><b>L'équipe QR Guide</b></p>`);
    await deliverMail({ from: '"QR Guide" <' + process.env.SMTP_USER + '>', to: c.email, subject: 'QR Guide : votre abonnement est bien enregistré', html: client,
        text: 'Merci, votre abonnement QR Guide est bien enregistré (' + offre + '). Accédez à votre espace : https://qrguide.fr/login.html' });
    const team = brandedMail(`
<p style="margin:0 0 12px;"><b>💳 Prélèvement enregistré</b></p>
<p style="margin:0 0 6px;">Client : <b>${esc(c.company || c.displayName)}</b> (${esc(c.displayName)})</p>
<p style="margin:0 0 6px;">E-mail : ${esc(c.email)} · Tél : ${esc(c.phone)}</p>
<p style="margin:0 0 6px;">Formule : <b>${offre}</b></p>
<p style="margin:0 0 6px;">Stripe : ${esc(session.customer)} / ${esc(session.subscription)}</p>
<p style="margin:18px 0 0;"><a href="https://qrguide.fr/demo-guide/admin.html" style="color:#8a6d0b;font-weight:700;">Ouvrir l'admin</a></p>`);
    await deliverMail({ from: '"QR Guide" <' + process.env.SMTP_USER + '>', to: 'contact@qrguide.fr', subject: '💳 Prélèvement enregistré : ' + (c.company || c.displayName), html: team,
        text: 'Prélèvement enregistré : ' + (c.company || c.displayName) + ' — ' + offre });
}

// ===========================
// Changer le jour de prélèvement d'un abonnement mensuel — réservé aux administrateurs
// Stripe ne permet pas de fixer une date de cycle : on décale le prochain prélèvement au jour voulu (sans prorata),
// puis les prélèvements suivants tombent ce même jour chaque mois.
// ===========================
app.post('/admin/billing-day', async (req, res) => {
    try {
        const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
        if (!token) return res.status(401).json({ error: 'Non connecté' });
        const decoded = await admin.auth().verifyIdToken(token);
        const fs = admin.firestore();
        const me = await fs.collection('users').doc(decoded.uid).get();
        if (!me.exists || me.data().role !== 'admin') return res.status(403).json({ error: 'Réservé aux administrateurs' });

        const { uid } = req.body || {};
        const day = parseInt((req.body || {}).day, 10);
        if (!(day >= 1 && day <= 28)) return res.status(400).json({ error: 'Jour invalide (1 à 28)' });
        const cu = await fs.collection('users').doc(uid || '-').get();
        if (!cu.exists || !cu.data().stripeSubscriptionId) return res.status(404).json({ error: 'Aucun abonnement Stripe lié à ce client' });

        const sub = await stripe.subscriptions.retrieve(cu.data().stripeSubscriptionId);
        const item = mainItem(sub);
        if (sub.status === 'canceled') return res.status(400).json({ error: 'Abonnement résilié' });
        if (item && item.price && item.price.recurring && item.price.recurring.interval !== 'month') return res.status(400).json({ error: 'Le jour ne se règle que sur un abonnement mensuel' });
        const end = sub.current_period_end || (item && item.current_period_end) || Math.floor(Date.now() / 1000);

        // Prochaine occurrence du jour voulu à partir de la prochaine échéance prévue
        const base = new Date(end * 1000);
        let anchor = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), day, 6, 0, 0));
        while (anchor.getTime() < end * 1000 - 3 * 86400000 || anchor.getTime() <= Date.now() + 86400000) anchor = new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth() + 1, day, 6, 0, 0));
        const ts = Math.floor(anchor.getTime() / 1000);
        await stripe.subscriptions.update(sub.id, { trial_end: ts, proration_behavior: 'none' });
        res.json({ ok: true, nextBilling: ts });
    } catch (e) {
        console.error('❌ billing-day:', e.message);
        res.status(500).json({ error: e.message });
    }
});

// Admin : aligne le montant de l'abonnement Stripe sur le nombre de QR Guide du client (quantité × prix unitaire)
// Admin : ce que Stripe prélève réellement à un client (quantité, prix unitaire, prochaine échéance)
app.post('/admin/billing-current', async (req, res) => {
    try {
        const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
        if (!token) return res.status(401).json({ error: 'Non connecté' });
        const decoded = await admin.auth().verifyIdToken(token);
        const fs = admin.firestore();
        const me = await fs.collection('users').doc(decoded.uid).get();
        if (!me.exists || me.data().role !== 'admin') return res.status(403).json({ error: 'Réservé aux administrateurs' });
        const cu = await fs.collection('users').doc((req.body || {}).uid || '-').get();
        if (!cu.exists || !cu.data().stripeSubscriptionId) return res.status(404).json({ error: 'Aucun abonnement Stripe lié à ce client' });
        const sub = await stripe.subscriptions.retrieve(cu.data().stripeSubscriptionId);
        const item = mainItem(sub);
        const unit = item.price.unit_amount / 100;
        await saveBilling(cu.id, sub);
        const statuts = { active: 'actif', trialing: 'en essai', past_due: 'impayé', canceled: 'résilié', incomplete: 'incomplet', unpaid: 'impayé', paused: 'en pause' };
        res.json({ quantity: item.quantity, unit, totalHT: unit * item.quantity, interval: item.price.recurring && item.price.recurring.interval, status: statuts[sub.status] || sub.status, nextInvoice: sub.current_period_end || (item.current_period_end) || null });
    } catch (e) {
        console.error('❌ billing-current:', e.message);
        res.status(500).json({ error: e.message });
    }
});

app.post('/admin/sync-quantity', async (req, res) => {
    try {
        const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
        if (!token) return res.status(401).json({ error: 'Non connecté' });
        const decoded = await admin.auth().verifyIdToken(token);
        const fs = admin.firestore();
        const me = await fs.collection('users').doc(decoded.uid).get();
        if (!me.exists || me.data().role !== 'admin') return res.status(403).json({ error: 'Réservé aux administrateurs' });

        const { uid } = req.body || {};
        const cu = await fs.collection('users').doc(uid || '-').get();
        if (!cu.exists || !cu.data().stripeSubscriptionId) return res.status(404).json({ error: 'Aucun abonnement Stripe lié à ce client' });
        const quantity = await billedQuantityReal(uid, cu.data());
        const sub = await stripe.subscriptions.retrieve(cu.data().stripeSubscriptionId, { expand: ['latest_invoice'] });
        if (sub.status === 'canceled') return res.status(400).json({ error: 'Abonnement résilié' });
        const item = mainItem(sub);
        // Prix voulu : prix spécial du client, sinon tarif standard (9,89 € par mois / 98,90 € par an)
        const std = item.price.recurring && item.price.recurring.interval === 'year' ? PRICES.annuel : PRICES.mensuel;
        const wanted = Math.round((Number(cu.data().unitPrice) > 0 ? Number(cu.data().unitPrice) : std) * 100);
        // Premier prélèvement pas encore payé (SEPA en attente) : pas de prorata, le prix s'applique simplement
        const unpaid = !sub.latest_invoice || typeof sub.latest_invoice !== 'object' || sub.latest_invoice.status !== 'paid';
        const upd = { quantity, proration_behavior: unpaid ? 'none' : 'create_prorations' };
        if (wanted !== item.price.unit_amount) upd.price_data = { currency: 'eur', product: typeof item.price.product === 'string' ? item.price.product : item.price.product.id, unit_amount: wanted, recurring: { interval: item.price.recurring.interval } };
        await stripe.subscriptionItems.update(item.id, upd);
        const unit = wanted / 100;
        await saveBilling(uid, await stripe.subscriptions.retrieve(cu.data().stripeSubscriptionId));
        const snap = await stripeSnapshot(cu.data().stripeSubscriptionId);
        res.json({ ok: true, quantity, unit, monthlyHT: unit * quantity, snapshot: snap });
    } catch (e) {
        console.error('❌ sync-quantity:', e.message);
        res.status(500).json({ error: e.message });
    }
});

// ===========================
// Admin : clôturer un compte client (résilie l'abonnement Stripe, suspend le compte) ou le supprimer définitivement
// ===========================
app.post('/admin/close-account', async (req, res) => {
    try {
        const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
        if (!token) return res.status(401).json({ error: 'Non connecté' });
        const decoded = await admin.auth().verifyIdToken(token);
        const fs = admin.firestore();
        const me = await fs.collection('users').doc(decoded.uid).get();
        if (!me.exists || me.data().role !== 'admin') return res.status(403).json({ error: 'Réservé aux administrateurs' });

        const { uid, mode } = req.body || {};
        if (!uid || !['close', 'delete'].includes(mode)) return res.status(400).json({ error: 'Requête invalide' });
        if (uid === decoded.uid) return res.status(400).json({ error: 'Vous ne pouvez pas clôturer votre propre compte' });
        const ref = fs.collection('users').doc(uid);
        const snap = await ref.get();
        const c = snap.exists ? snap.data() : {};
        if (c.role === 'admin') return res.status(400).json({ error: 'Compte administrateur protégé' });

        const done = [];
        if (c.stripeSubscriptionId) {
            try {
                const sub = await stripe.subscriptions.retrieve(c.stripeSubscriptionId);
                if (sub.status !== 'canceled') { await stripe.subscriptions.cancel(sub.id); done.push('abonnement Stripe résilié'); }
            } catch (e) { if (e.code !== 'resource_missing') throw new Error('Stripe : ' + e.message); }
        }
        if (mode === 'close') {
            await ref.set({ status: 'suspendu', billingStatus: c.stripeSubscriptionId ? 'resilie' : (c.billingStatus || null), closedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
            try { await admin.auth().updateUser(uid, { disabled: true }); } catch (e) {}
            done.push('compte suspendu et connexion bloquée');
        } else {
            try { const g = await fs.collection('guides').where('userId', '==', uid).get(); for (const d of g.docs) await fs.recursiveDelete(d.ref); } catch (e) {}
            try {
                await fs.recursiveDelete(fs.collection('restaurants').doc(uid));
                for (let n = 2; n <= 99; n++) { const r = fs.collection('restaurants').doc(uid + '__' + n); if (!(await r.get()).exists) { if (n > Number(c.maxRestaurants || 1)) break; continue; } await fs.recursiveDelete(r); }
            } catch (e) {}
            await fs.recursiveDelete(ref);
            try { await admin.auth().deleteUser(uid); } catch (e) { if (e.code !== 'auth/user-not-found') throw e; }
            done.push('compte et données supprimés (les factures restent dans Stripe)');
        }
        console.log('✅ close-account', mode, uid, done.join(', '));
        res.json({ ok: true, done });
    } catch (e) {
        console.error('❌ close-account:', e.message);
        res.status(500).json({ error: e.message });
    }
});

// ===========================
// Espace client : état de l'abonnement (moyen de paiement, prochaine échéance) et portail Stripe
// Le client connecté ne peut lire que SON abonnement (jeton Firebase).
// ===========================
// Ligne principale de l'abonnement (les options ajoutées plus tard, comme le menu à imprimer, portent metadata.qg_option)
function mainItem(sub) {
    const all = (sub && sub.items && sub.items.data) || [];
    return all.find(i => !(i.metadata && i.metadata.qg_option)) || all[0];
}
async function clientBilling(req) {
    const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (!token) { const e = new Error('Non connecté'); e.status = 401; throw e; }
    const decoded = await admin.auth().verifyIdToken(token);
    const snap = await admin.firestore().collection('users').doc(decoded.uid).get();
    return snap.exists ? snap.data() : {};
}
app.post('/billing/info', async (req, res) => {
    try {
        const u = await clientBilling(req);
        if (!u.stripeSubscriptionId) return res.json({ linked: false });
        const sub = await stripe.subscriptions.retrieve(u.stripeSubscriptionId, { expand: ['default_payment_method', 'items.data.price'] });
        let pm = sub.default_payment_method;
        if (!pm && u.stripeCustomerId) {
            const cust = await stripe.customers.retrieve(u.stripeCustomerId, { expand: ['invoice_settings.default_payment_method'] });
            pm = cust.invoice_settings && cust.invoice_settings.default_payment_method;
            if (!pm) { const l = await stripe.paymentMethods.list({ customer: u.stripeCustomerId, limit: 1 }); pm = l.data[0]; }
        }
        let method = null;
        if (pm && pm.type === 'sepa_debit') method = { type: 'sepa', last4: pm.sepa_debit.last4, country: pm.sepa_debit.country, bank: pm.sepa_debit.bank_code || null };
        else if (pm && pm.type === 'card') method = { type: 'card', brand: pm.card.brand, last4: pm.card.last4, exp_month: pm.card.exp_month, exp_year: pm.card.exp_year };
        else if (pm) method = { type: pm.type };
        const item = mainItem(sub);
        const end = sub.current_period_end || (item && item.current_period_end) || null;
        const price = item && item.price;
        let pending = null;
        try {
            const pis = await stripe.paymentIntents.list({ customer: sub.customer, limit: 5 });
            const pi = pis.data.find(x => x.status === 'processing');
            if (pi) pending = { amount: pi.amount / 100, date: pi.created };
        } catch (e) {}
        res.json({
            linked: true, pending, status: sub.status, cancelAtPeriodEnd: !!sub.cancel_at_period_end,
            nextBilling: sub.cancel_at_period_end ? null : end, periodEnd: end,
            quantity: (item && item.quantity) || 1,
            unitAmount: price && price.unit_amount != null ? price.unit_amount / 100 : null,
            amount: price && price.unit_amount != null ? price.unit_amount / 100 * ((item && item.quantity) || 1) : null,
            interval: price && price.recurring ? price.recurring.interval : null,
            method
        });
    } catch (e) {
        console.error('❌ billing/info:', e.message);
        res.status(e.status || 500).json({ error: e.message });
    }
});
app.post('/billing/invoices', async (req, res) => {
    try {
        const u = await clientBilling(req);
        if (!u.stripeCustomerId) return res.json({ invoices: [] });
        const list = await stripe.invoices.list({ customer: u.stripeCustomerId, limit: 24 });
        res.json({ invoices: list.data.filter(i => i.status !== 'draft').map(i => ({
            number: i.number, date: i.status_transitions && i.status_transitions.paid_at ? i.status_transitions.paid_at : i.created,
            total: i.total / 100, tax: (i.total_taxes || []).reduce((a, t) => a + (t.amount || 0), 0) / 100 || (i.tax || 0) / 100,
            status: i.status, pdf: i.invoice_pdf || null, url: i.hosted_invoice_url || null
        })) });
    } catch (e) {
        console.error('❌ billing/invoices:', e.message);
        res.status(e.status || 500).json({ error: e.message });
    }
});
// ===========================
// Option « menu à imprimer » : gratuite 3 mois après la création du compte, ensuite 2 € HT par mois (24 € HT par an
// pour un abonnement annuel), ajoutée à l'abonnement Stripe en cours, sans prorata (facturée dès la prochaine échéance).
// ===========================
// Ajoute la ligne « option menu à imprimer » à l'abonnement Stripe du client (2 € HT/mois, 24 € HT/an si abonnement annuel) et marque l'option active
async function activatePrintOption(uid, u, by) {
    const ref = admin.firestore().collection('users').doc(uid);
    if (u.printOption && u.printOption.active) return { already: true };
    if (!u.stripeSubscriptionId) { const e = new Error('Aucun abonnement payant lié à ce compte : contactez-nous à contact@qrguide.fr pour activer cette option.'); e.status = 400; throw e; }
    const sub = await stripe.subscriptions.retrieve(u.stripeSubscriptionId);
    if (!['active', 'trialing', 'past_due'].includes(sub.status)) { const e = new Error('Votre abonnement n\'est pas actif : contactez-nous à contact@qrguide.fr.'); e.status = 400; throw e; }
    const main = mainItem(sub);
    const interval = main && main.price && main.price.recurring ? main.price.recurring.interval : 'month';
    const cfgRef = admin.firestore().collection('config').doc('print-option');
    const cfg = await cfgRef.get();
    let productId = cfg.exists ? cfg.data().productId : null;
    if (!productId) {
        const prod = await stripe.products.create({ name: 'Option menu à imprimer QR Guide (HT)', metadata: { qg_option: 'print' } });
        productId = prod.id; await cfgRef.set({ productId });
    }
    const item = await stripe.subscriptionItems.create({
        subscription: sub.id, quantity: 1, proration_behavior: 'none', metadata: { qg_option: 'print' },
        price_data: { currency: 'eur', product: productId, unit_amount: interval === 'year' ? 2400 : 200, recurring: { interval } }
    });
    await ref.set({ printOption: { active: true, since: admin.firestore.FieldValue.serverTimestamp(), itemId: item.id, interval, by: by || 'client' } }, { merge: true });
    try {
        await deliverMail({ from: '"QR Guide" <' + process.env.SMTP_USER + '>', to: 'contact@qrguide.fr', subject: '🖨️ Option menu à imprimer activée : ' + (u.company || u.displayName || u.email),
            text: 'L\'option « menu à imprimer » est activée pour ' + (u.company || u.displayName || '') + ' (' + (u.email || '') + ') par ' + (by === 'admin' ? 'l\'administrateur' : 'le client') + ' : ' + (interval === 'year' ? '24 € HT par an' : '2 € HT par mois') + ', ajoutée à son abonnement Stripe ' + sub.id + '.' });
    } catch (e) { console.error('mail option:', e.message); }
    return { ok: true };
}
app.post('/billing/print-option', async (req, res) => {
    try {
        const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
        if (!token) return res.status(401).json({ error: 'Non connecté' });
        const decoded = await admin.auth().verifyIdToken(token);
        const snap = await admin.firestore().collection('users').doc(decoded.uid).get();
        const r = await activatePrintOption(decoded.uid, snap.exists ? snap.data() : {}, 'client');
        res.json({ ok: true, already: !!r.already });
    } catch (e) {
        console.error('❌ billing/print-option:', e.message);
        res.status(e.status || 500).json({ error: e.message });
    }
});
// Admin : active l'option pour un client, facturée (ligne à 2 € dans Stripe) ou offerte (aucune facturation)
app.post('/admin/print-option-set', async (req, res) => {
    try {
        const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
        if (!token) return res.status(401).json({ error: 'Non connecté' });
        const decoded = await admin.auth().verifyIdToken(token);
        const fs = admin.firestore();
        const me = await fs.collection('users').doc(decoded.uid).get();
        if (!me.exists || me.data().role !== 'admin') return res.status(403).json({ error: 'Réservé aux administrateurs' });
        const body = req.body || {}, ref = fs.collection('users').doc(body.uid || '-'), cu = await ref.get();
        if (!cu.exists) return res.status(404).json({ error: 'Client introuvable' });
        if (body.mode === 'free') {
            await ref.set({ printOption: { active: true, free: true, since: admin.firestore.FieldValue.serverTimestamp(), by: 'admin' } }, { merge: true });
            return res.json({ ok: true, mode: 'free' });
        }
        const r = await activatePrintOption(cu.id, cu.data(), 'admin');
        res.json({ ok: true, mode: 'billed', already: !!r.already });
    } catch (e) {
        console.error('❌ print-option-set:', e.message);
        res.status(e.status || 500).json({ error: e.message });
    }
});
app.post('/admin/print-option-remove', async (req, res) => {
    try {
        const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
        if (!token) return res.status(401).json({ error: 'Non connecté' });
        const decoded = await admin.auth().verifyIdToken(token);
        const fs = admin.firestore();
        const me = await fs.collection('users').doc(decoded.uid).get();
        if (!me.exists || me.data().role !== 'admin') return res.status(403).json({ error: 'Réservé aux administrateurs' });
        const ref = fs.collection('users').doc((req.body || {}).uid || '-');
        const cu = await ref.get();
        if (!cu.exists) return res.status(404).json({ error: 'Client introuvable' });
        const po = cu.data().printOption;
        if (!po || !po.active) return res.status(400).json({ error: 'Cette option n\'est pas active pour ce client' });
        let removed = false;
        if (po.itemId) {
            try { await stripe.subscriptionItems.del(po.itemId, { proration_behavior: 'none' }); removed = true; }
            catch (e) { if (!/No such subscription item|resource_missing/i.test(e.message || '')) throw e; }
        }
        await ref.update({ printOption: admin.firestore.FieldValue.delete() });
        res.json({ ok: true, stripeRemoved: removed });
    } catch (e) {
        console.error('❌ print-option-remove:', e.message);
        res.status(e.status || 500).json({ error: e.message });
    }
});
app.post('/billing/portal', async (req, res) => {
    try {
        const u = await clientBilling(req);
        if (!u.stripeCustomerId) return res.status(400).json({ error: 'Aucun abonnement lié à ce compte' });
        const portal = await stripe.billingPortal.sessions.create({ customer: u.stripeCustomerId, return_url: 'https://qrguide.fr/mon-compte.html' });
        res.json({ url: portal.url });
    } catch (e) {
        console.error('❌ billing/portal:', e.message);
        res.status(e.status || 500).json({ error: e.message });
    }
});

// ===========================
// Webhook Stripe - AVEC RAWBODY SAUVEGARDÉ
// ===========================
app.post('/webhook', async (req, res) => {
    const sig = req.headers['stripe-signature'];
    const endpointSecret = process.env.STRIPE_WEBHOOK_SECRET;

    if (!endpointSecret) {
        console.log('⚠️ STRIPE_WEBHOOK_SECRET non configuré');
        return res.sendStatus(200);
    }

    try {
        // Utiliser rawBody sauvegardé par la fonction verify
        const event = stripe.webhooks.constructEvent(
            req.rawBody, // Le raw body sauvegardé
            sig,
            endpointSecret
        );

        console.log('✅ Webhook vérifié:', event.type);

        // Prélèvement mis en place depuis l'admin (compte déjà créé) : on lie seulement l'abonnement au compte
        if (event.type === 'checkout.session.completed' && event.data.object.metadata && event.data.object.metadata.source === 'admin') {
            const s = event.data.object, uid = s.metadata.uid;
            await admin.firestore().collection('users').doc(uid).update({
                plan: s.metadata.plan,
                stripeCustomerId: s.customer,
                stripeSubscriptionId: s.subscription || null,
                billingMethod: 'sepa_ou_carte',
                billingSince: admin.firestore.FieldValue.serverTimestamp()
            });
            console.log('✅ Prélèvement lié au compte', uid);
            if (s.subscription) await saveBilling(uid, await stripe.subscriptions.retrieve(s.subscription));
            try { await notifyAdminSubscription(uid, s.metadata.plan, s); } catch (e) { console.error('⚠️ e-mails prélèvement:', e.message); }
            return res.json({ received: true });
        }
        // Echec de prélèvement / résiliation : visible dans l'admin
        if (event.type === 'invoice.payment_failed' || event.type === 'customer.subscription.deleted') {
            const o = event.data.object, customer = o.customer;
            const q = await admin.firestore().collection('users').where('stripeCustomerId', '==', customer).limit(1).get();
            if (!q.empty) await q.docs[0].ref.update({ billingStatus: event.type === 'invoice.payment_failed' ? 'impaye' : 'resilie' });
            return res.json({ received: true });
        }
        if (event.type === 'invoice.paid') {
            const q = await admin.firestore().collection('users').where('stripeCustomerId', '==', event.data.object.customer).limit(1).get();
            if (!q.empty) {
                await q.docs[0].ref.update({ billingStatus: 'active' });
                if (event.data.object.subscription) await saveBilling(q.docs[0].id, await stripe.subscriptions.retrieve(event.data.object.subscription));
            }
            return res.json({ received: true });
        }

        // Gérer l'événement de paiement réussi
        if (event.type === 'checkout.session.completed') {
            const session = event.data.object;
            
            console.log('💰 Paiement réussi:', {
                email: session.customer_email,
                amount: session.amount_total / 100 + '€',
                plan: session.metadata.plan
            });
            
            // ============================================
            // CRÉER LE COMPTE UTILISATEUR FIREBASE
            // ============================================
            const firstName = session.metadata.firstName || '';
            const lastName = session.metadata.lastName || '';
            const customerName = `${firstName} ${lastName}`.trim() || 'Client';
            const customerEmail = session.customer_email;
            const customerPhone = session.metadata.customerPhone || '';
            const postalCode = session.metadata.postalCode || '';
            const plan = session.metadata.plan;
            const plaques = parseInt(session.metadata.plaqueQty || 0);
            const total = session.metadata.totalAmount;

            let tempPassword = null;
            let userRecord = null;
            let isNewUser = false;

            try {
                // ====================================
                // VÉRIFIER SI L'EMAIL EXISTE DÉJÀ
                // ====================================
                try {
                    userRecord = await admin.auth().getUserByEmail(customerEmail);
                    console.log('⚠️ Compte existant détecté:', userRecord.uid);
                    
                    // Récupérer le mot de passe depuis Firestore (si stocké)
                    const userDoc = await firestore.collection('users').doc(userRecord.uid).get();
                    if (userDoc.exists && userDoc.data().tempPassword) {
                        tempPassword = userDoc.data().tempPassword;
                        console.log('📧 Utilisation du mot de passe existant');
                    } else {
                        // Pas de mot de passe stocké, on envoie juste une notification
                        tempPassword = null;
                        console.log('📧 Compte existant sans mot de passe temporaire');
                    }
                    
                    // Mettre à jour l'abonnement dans Firestore
                    await firestore.collection('users').doc(userRecord.uid).update({
                        plan: plan,
                        stripeCustomerId: session.customer,
                        stripeSubscriptionId: session.subscription || null,
                        updatedAt: admin.firestore.FieldValue.serverTimestamp()
                    });
                    
                    console.log('✅ Abonnement mis à jour pour utilisateur existant');
                    
                } catch (authError) {
                    // L'email n'existe pas → Créer un nouveau compte
                    if (authError.code === 'auth/user-not-found') {
                        isNewUser = true;
                        
                        // Générer un mot de passe temporaire
                        tempPassword = Math.random().toString(36).slice(-8) + 'Aa1!';
                        
                        // Créer l'utilisateur Firebase Auth
                        userRecord = await admin.auth().createUser({
                            email: customerEmail,
                            password: tempPassword,
                            displayName: customerName,
                            emailVerified: false
                        });
                        
                        console.log('✅ Nouvel utilisateur Firebase créé:', userRecord.uid);
                        
                        // Créer le document Firestore
                        await firestore.collection('users').doc(userRecord.uid).set({
                            email: customerEmail,
                            firstname: firstName,
                            lastname: lastName,
                            displayName: customerName,
                            phone: customerPhone,
                            postalCode: postalCode,
                            role: 'client',
                            plan: plan,
                            maxLogements: Math.min(5, Math.max(1, parseInt(session.metadata.propertyCount) || 1)),
                            stripeCustomerId: session.customer,
                            stripeSubscriptionId: session.subscription || null,
                            tempPassword: tempPassword, // Sauvegarder le mot de passe temporaire
                            createdAt: admin.firestore.FieldValue.serverTimestamp(),
                            firstLogin: true
                        });
                        
                        console.log('✅ Document Firestore créé');
                    } else {
                        throw authError; // Autre erreur
                    }
                }
                
            } catch (firebaseError) {
                console.error('❌ Erreur Firebase:', firebaseError.message);
                // Continue quand même pour envoyer l'email
            }

            if (userRecord && session.subscription) await saveBilling(userRecord.uid, await stripe.subscriptions.retrieve(session.subscription));

            // Envoyer email de confirmation au client
            const plaqueFormat = session.metadata.plaqueFormat || 'a4';
            const propertyCount = session.metadata.propertyCount || '1';
            const propertyType = session.metadata.propertyType || '';
            const message = session.metadata.message || '';
            
            await sendConfirmationEmail(
                customerEmail,
                customerName,
                plan,
                plaques,
                total,
                plaqueFormat,
                propertyCount,
                propertyType,
                message,
                tempPassword,
                isNewUser,
                session.metadata.plaqueExterieur === 'oui'
            );
            
            // Envoyer notification à l'admin
            await sendAdminNotification(
                customerEmail,
                customerName,
                plan,
                plaques,
                total,
                plaqueFormat,
                propertyCount,
                propertyType,
                message
            );
            
            console.log(`📧 Emails envoyés (client ${isNewUser ? 'nouveau' : 'existant'} + admin)`);
        }

        res.json({ received: true });
    } catch (error) {
        console.error('❌ Erreur webhook:', error.message);
        res.status(400).send(`Webhook Error: ${error.message}`);
    }
});

// ===========================
// Endpoint: Synchroniser les IDs Stripe dans Firestore
// ===========================
app.post('/sync-stripe-ids', async (req, res) => {
    try {
        const { email, userId } = req.body;
        
        if (!email || !userId) {
            return res.status(400).json({ error: 'Email et userId requis' });
        }
        
        console.log('🔍 Recherche abonnement Stripe pour:', email);
        
        // Chercher le client Stripe par email
        const customers = await stripe.customers.list({
            email: email,
            limit: 1
        });
        
        if (customers.data.length === 0) {
            console.log('⚠️ Aucun client Stripe trouvé pour', email);
            return res.json({ customerId: null, subscriptionId: null });
        }
        
        const customer = customers.data[0];
        console.log('✅ Client Stripe trouvé:', customer.id);
        
        // Récupérer les abonnements du client
        const subscriptions = await stripe.subscriptions.list({
            customer: customer.id,
            status: 'active',
            limit: 1
        });
        
        if (subscriptions.data.length === 0) {
            console.log('⚠️ Aucun abonnement actif pour', customer.id);
            return res.json({ customerId: customer.id, subscriptionId: null });
        }
        
        const subscription = subscriptions.data[0];
        console.log('✅ Abonnement actif trouvé:', subscription.id);
        
        // Mettre à jour Firestore
        await firestore.collection('users').doc(userId).update({
            stripeCustomerId: customer.id,
            stripeSubscriptionId: subscription.id,
            updatedAt: admin.firestore.FieldValue.serverTimestamp()
        });
        
        console.log('✅ Firestore mis à jour avec les IDs Stripe');
        
        res.json({
            customerId: customer.id,
            subscriptionId: subscription.id
        });
        
    } catch (error) {
        console.error('Erreur sync-stripe-ids:', error);
        res.status(500).json({ error: error.message });
    }
});

// ===========================
// Endpoint: Récupérer les informations de paiement
// ===========================
app.post('/get-payment-info', async (req, res) => {
    try {
        const { customerId, subscriptionId } = req.body;
        
        if (!customerId || !subscriptionId) {
            return res.status(400).json({ error: 'Customer ID et Subscription ID requis' });
        }
        
        // Récupérer la subscription Stripe
        const subscription = await stripe.subscriptions.retrieve(subscriptionId);
        
        // Récupérer le payment method
        const paymentMethod = await stripe.paymentMethods.retrieve(
            subscription.default_payment_method
        );
        
        // Préparer les données à renvoyer
        const paymentInfo = {
            card: {
                brand: paymentMethod.card.brand,
                last4: paymentMethod.card.last4,
                exp_month: paymentMethod.card.exp_month,
                exp_year: paymentMethod.card.exp_year
            },
            nextBilling: subscription.current_period_end
        };
        
        res.json(paymentInfo);
    } catch (error) {
        console.error('Erreur get-payment-info:', error);
        res.status(500).json({ error: error.message });
    }
});

// ===========================
// Endpoint: Notifier le gestionnaire d'un nouveau guide créé
// ===========================
app.post('/notify-new-guide', async (req, res) => {
    try {
        const { guideName, guideId, guideUrl, clientEmail, clientName, ville, photoUrl } = req.body;
        
        const adminEmail = process.env.ADMIN_EMAIL || 'contact@qrguide.fr';
        
        const htmlContent = `
<!DOCTYPE html>
<html>
<head>
    <meta charset="UTF-8">
</head>
<body style="margin: 0; padding: 0; font-family: Arial, sans-serif; background-color: #f8f9fa;">
    <table width="100%" cellpadding="0" cellspacing="0" style="background-color: #f8f9fa; padding: 40px 0;">
        <tr>
            <td align="center">
                <table width="600" cellpadding="0" cellspacing="0" style="background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 12px rgba(0,0,0,0.1);">
                    <tr>
                        <td style="background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); padding: 40px; text-align: center;">
                            <img src="https://qrguide.fr/img/logo.png" alt="QRGUIDE" style="height: 100px; margin-bottom: 20px;">
                            <h1 style="color: #ffffff; margin: 0; font-size: 28px;">🎉 Nouveau Guide Créé !</h1>
                            <p style="color: #ffffff; margin: 10px 0 0 0; opacity: 0.9;">Un client vient de créer un guide</p>
                        </td>
                    </tr>
                    <tr>
                        <td style="padding: 40px;">
                            ${photoUrl ? `
                            <div style="text-align: center; margin-bottom: 30px;">
                                <img src="${photoUrl}" alt="Photo du logement" style="max-width: 100%; height: auto; border-radius: 12px; box-shadow: 0 4px 12px rgba(0,0,0,0.1);">
                            </div>
                            ` : ''}
                            
                            <h2 style="color: #d4af37; margin: 0 0 20px 0;">📋 Détails du guide</h2>
                            
                            <table width="100%" cellpadding="10" cellspacing="0" style="border: 2px solid #e9ecef; border-radius: 8px; margin-bottom: 30px;">
                                <tr style="background-color: #f8f9fa;">
                                    <td style="font-weight: 600; color: #333;">🏠 Nom du logement:</td>
                                    <td style="color: #666;">${guideName}</td>
                                </tr>
                                <tr>
                                    <td style="font-weight: 600; color: #333;">📍 Ville:</td>
                                    <td style="color: #666;">${ville || 'Non spécifiée'}</td>
                                </tr>
                                <tr style="background-color: #f8f9fa;">
                                    <td style="font-weight: 600; color: #333;">🔗 ID du guide:</td>
                                    <td style="color: #666; font-family: monospace;">${guideId}</td>
                                </tr>
                                <tr>
                                    <td style="font-weight: 600; color: #333;">👤 Client:</td>
                                    <td style="color: #666;">${clientName}</td>
                                </tr>
                                <tr style="background-color: #f8f9fa;">
                                    <td style="font-weight: 600; color: #333;">📧 Email client:</td>
                                    <td style="color: #666;">${clientEmail}</td>
                                </tr>
                            </table>
                            
                            <div style="text-align: center; margin: 30px 0;">
                                <a href="${guideUrl}" style="display: inline-block; background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: #ffffff; text-decoration: none; padding: 16px 32px; border-radius: 8px; font-weight: 600; font-size: 16px;">
                                    👁️ Voir le guide
                                </a>
                            </div>
                            
                            <div style="background-color: #fffbf0; border-left: 4px solid #d4af37; padding: 16px; border-radius: 8px; margin-top: 30px;">
                                <p style="margin: 0; color: #666; font-size: 14px;">
                                    <strong>URL du guide:</strong><br>
                                    <a href="${guideUrl}" style="color: #d4af37; word-break: break-all;">${guideUrl}</a>
                                </p>
                            </div>
                        </td>
                    </tr>
                    <tr>
                        <td style="background-color: #f8f9fa; padding: 24px; text-align: center; border-top: 1px solid #e9ecef;">
                            <p style="margin: 0; color: #999; font-size: 14px;">
                                <a href="https://qrguide.fr/demo-guide/admin.html" style="color: #667eea; text-decoration: none;">Accéder au Dashboard Admin</a>
                            </p>
                            <p style="margin: 8px 0 0 0; color: #999; font-size: 12px;">
                                © ${new Date().getFullYear()} QRGUIDE.FR - Tous droits réservés
                            </p>
                        </td>
                    </tr>
                </table>
            </td>
        </tr>
    </table>
</body>
</html>`;

        const mailOptions = {
            from: `"QRGUIDE Notifications" <${process.env.SMTP_USER}>`,
            to: adminEmail,
            subject: `🎉 Nouveau guide créé : ${guideName}`,
            html: htmlContent
        };

        await deliverMail(mailOptions);
        console.log('✅ Email envoyé au gestionnaire:', adminEmail);

        res.json({ success: true, message: 'Email envoyé' });
    } catch (error) {
        console.error('Erreur notify-new-guide:', error);
        res.status(500).json({ error: error.message });
    }
});

// ===========================
// Démarrer le serveur
// ===========================
app.listen(PORT, () => {
    console.log(`🚀 QRGUIDE Backend démarré sur le port ${PORT}`);
    console.log(`✅ Stripe configuré avec clé: ${process.env.STRIPE_SECRET_KEY ? '✓ OK' : '❌ MANQUANTE'}`);
});
