<?php
// Relais d'envoi pour le serveur Stripe/Firebase (Render) : Render ne peut pas joindre le SMTP directement.
// Le message est envoyé d'ici (SMTP authentifié de la boîte du domaine, signé DKIM), comme send-contact-smtp.php.
// Appel signé : jeton = HMAC-SHA256(horodatage . destinataire . objet, mot de passe SMTP), valable 5 minutes.
use PHPMailer\PHPMailer\PHPMailer;
require __DIR__ . '/PHPMailer/src/Exception.php';
require __DIR__ . '/PHPMailer/src/PHPMailer.php';
require __DIR__ . '/PHPMailer/src/SMTP.php';

header('Content-Type: application/json');
if ($_SERVER['REQUEST_METHOD'] !== 'POST') { http_response_code(405); echo json_encode(['ok' => false]); exit; }
$config = require __DIR__ . '/email-config.php';
$d = json_decode(file_get_contents('php://input'), true) ?: [];

$to = isset($d['to']) ? filter_var($d['to'], FILTER_SANITIZE_EMAIL) : '';
$subject = isset($d['subject']) ? (string)$d['subject'] : '';
$ts = isset($d['ts']) ? (int)$d['ts'] : 0;
$sig = isset($d['sig']) ? (string)$d['sig'] : '';
$expected = hash_hmac('sha256', $ts . '|' . $to . '|' . $subject, $config['smtp_pass']);
if (!$to || !filter_var($to, FILTER_VALIDATE_EMAIL) || abs(time() - $ts) > 300 || !hash_equals($expected, $sig)) {
    http_response_code(403); echo json_encode(['ok' => false, 'error' => 'Signature invalide']); exit;
}
try {
    $mail = new PHPMailer(true);
    $mail->isSMTP();
    $mail->Host = $config['smtp_host'];
    $mail->SMTPAuth = true;
    $mail->Username = $config['smtp_user'];
    $mail->Password = $config['smtp_pass'];
    $mail->SMTPSecure = PHPMailer::ENCRYPTION_STARTTLS;
    $mail->Port = $config['smtp_port'];
    $mail->CharSet = 'UTF-8';
    $fromName = isset($d['fromName']) && $d['fromName'] !== '' ? strip_tags((string)$d['fromName']) : 'QR Guide';
    $mail->setFrom($config['from_email'], $fromName);
    $mail->addReplyTo($config['from_email'], $fromName);
    $mail->addAddress($to);
    $mail->Subject = $subject;
    if (!empty($d['html'])) { $mail->isHTML(true); $mail->Body = (string)$d['html']; $mail->AltBody = isset($d['text']) ? (string)$d['text'] : ''; }
    else { $mail->Body = isset($d['text']) ? (string)$d['text'] : ''; }
    $mail->send();
    echo json_encode(['ok' => true]);
} catch (Exception $e) {
    http_response_code(500); echo json_encode(['ok' => false, 'error' => $mail->ErrorInfo]);
}
