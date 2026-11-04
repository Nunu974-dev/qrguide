#!/bin/bash
# Déploiement FTP vers Hostinger.
# Les identifiants sont lus dans .env.deploy (ignoré par git, jamais commité).
# Modèle : .env.deploy.example

cd "$(dirname "$0")" || exit 1

if [ ! -f .env.deploy ]; then
  echo "❌ Fichier .env.deploy manquant (voir .env.deploy.example)"; exit 1
fi
# Lecture littérale (sans interprétation shell : #, $, !, & sont acceptés tels quels)
getv() { grep -m1 "^$1[[:space:]]*=" .env.deploy | sed -E "s/^$1[[:space:]]*=[[:space:]]*//" | tr -d '\r' | sed -E "s/^(['\"])(.*)\1\$/\2/"; }
FTP_HOST=$(getv FTP_HOST); FTP_USER=$(getv FTP_USER); FTP_PASS=$(getv FTP_PASS)
if [ -z "$FTP_HOST" ] || [ -z "$FTP_USER" ] || [ -z "$FTP_PASS" ]; then
  echo "❌ FTP_HOST, FTP_USER et FTP_PASS doivent être définis dans .env.deploy"; exit 1
fi
# Échappement pour lftp (guillemets doubles)
ESC_PASS=$(printf '%s' "$FTP_PASS" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g')

echo "🚀 Upload des fichiers modifiés sur Hostinger..."

lftp -e "
set ftp:ssl-allow no;
open $FTP_HOST;
user \"$FTP_USER\" \"$ESC_PASS\";

# Upload seulement les fichiers HTML, CSS, JS, PHP
mput -O . *.html;
mput -O . *.css;
mput -O . *.js;
mput -O . *.php;
mput -O . *.json;

# Upload dossiers importants
mirror --reverse --verbose --only-newer --exclude .git --exclude .vscode --exclude .DS_Store img;
mirror --reverse --verbose --only-newer --exclude-glob img/* --exclude-glob PHPMailer/* --exclude .git --exclude .vscode --exclude .DS_Store --exclude node_modules js;
mirror --reverse --verbose --only-newer --exclude-glob img/* --exclude-glob PHPMailer/* --exclude .git --exclude .vscode --exclude .DS_Store pages;
mirror --reverse --verbose --only-newer --exclude-glob img/* --exclude-glob PHPMailer/* --exclude .git --exclude .vscode --exclude .DS_Store demo-guide;
mirror --reverse --verbose --only-newer --exclude-glob img/* --exclude-glob PHPMailer/* --exclude .git --exclude .vscode --exclude .DS_Store data;
mirror --reverse --verbose --only-newer --exclude .git --exclude .vscode --exclude .DS_Store demo-resto;

bye
"

echo "✅ Upload terminé !"
