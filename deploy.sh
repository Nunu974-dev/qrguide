#!/bin/bash
# Déploiement FTP vers Hostinger : n'envoie QUE les fichiers modifiés depuis le dernier déploiement.
# Les identifiants sont lus dans .env.deploy (ignoré par git, jamais commité). Modèle : .env.deploy.example
#
# Usage :  ./deploy.sh          fichiers modifiés depuis le dernier déploiement (commits + modifications en cours)
#          ./deploy.sh --all    renvoie tout (premier déploiement, ou en cas de doute)
#          ./deploy.sh --dry    affiche la liste des fichiers sans rien envoyer
#
# Le dernier commit déployé est mémorisé dans .last-deploy (ignoré par git).

cd "$(dirname "$0")" || exit 1

MODE=diff; DRY=0
for a in "$@"; do case "$a" in --all) MODE=all ;; --dry) DRY=1 ;; esac; done

if [ ! -f .env.deploy ]; then
  echo "❌ Fichier .env.deploy manquant (voir .env.deploy.example)"; exit 1
fi
# Lecture littérale (sans interprétation shell : #, $, !, & sont acceptés tels quels)
getv() { grep -m1 "^$1[[:space:]]*=" .env.deploy | sed -E "s/^$1[[:space:]]*=[[:space:]]*//" | tr -d '\r' | sed -E "s/^(['\"])(.*)\1\$/\2/"; }
FTP_HOST=$(getv FTP_HOST); FTP_USER=$(getv FTP_USER); FTP_PASS=$(getv FTP_PASS)
if [ -z "$FTP_HOST" ] || [ -z "$FTP_USER" ] || [ -z "$FTP_PASS" ]; then
  echo "❌ FTP_HOST, FTP_USER et FTP_PASS doivent être définis dans .env.deploy"; exit 1
fi

# Ce qui a le droit d'être publié (le reste : .md, sauvegardes, node_modules, .env… n'est jamais envoyé)
wanted() {
  case "$1" in
    .*|*/.*|node_modules/*|*/node_modules/*|sauvegardes/*|PHPMailer/*|"dossier sans titre"/*) return 1 ;;
    deploy.sh|server.js|*.md|*.sh|*.backup*|*-backup.html|*.iphone) return 1 ;;
    */*) case "$1" in img/*|js/*|pages/*|demo-guide/*|data/*|demo-resto/*) return 0 ;; *) return 1 ;; esac ;;
    *.html|*.css|*.js|*.php|*.json) return 0 ;;
    *) return 1 ;;
  esac
}

HEAD_SHA=$(git rev-parse HEAD)
LAST=$(cat .last-deploy 2>/dev/null)
if [ "$MODE" = all ] || [ -z "$LAST" ] || ! git cat-file -e "$LAST^{commit}" 2>/dev/null; then
  [ "$MODE" != all ] && echo "ℹ️  Aucun déploiement précédent connu : envoi complet."
  CANDIDATES=$(git -c core.quotepath=false ls-files; git -c core.quotepath=false ls-files -o --exclude-standard)
else
  CANDIDATES=$( { git -c core.quotepath=false diff --name-only --diff-filter=ACMR "$LAST" HEAD
                  git -c core.quotepath=false diff --name-only --diff-filter=ACMR HEAD
                  git -c core.quotepath=false ls-files -o --exclude-standard; } )
fi

FILES=()
while IFS= read -r f; do
  [ -n "$f" ] && [ -f "$f" ] && wanted "$f" && FILES+=("$f")
done < <(printf '%s\n' "$CANDIDATES" | sort -u)

if [ ${#FILES[@]} -eq 0 ]; then echo "✅ Rien à envoyer : le site est à jour."; exit 0; fi
echo "📦 ${#FILES[@]} fichier(s) à envoyer :"; printf '   %s\n' "${FILES[@]}"
[ "$DRY" = 1 ] && exit 0

# Script lftp dans un fichier temporaire protégé (le mot de passe n'apparaît pas dans la liste des processus)
esc() { printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g'; }
SCRIPT=$(mktemp); LOG=$(mktemp); chmod 600 "$SCRIPT"; trap 'rm -f "$SCRIPT" "$LOG"' EXIT
{
  echo 'set ftp:ssl-allow no'
  echo 'set cmd:fail-exit yes'
  echo "open $FTP_HOST"
  echo "user \"$(esc "$FTP_USER")\" \"$(esc "$FTP_PASS")\""
  for f in "${FILES[@]}"; do
    d=$(dirname "$f")
    [ "$d" != "." ] && echo "mkdir -p -f \"$(esc "$d")\""
    echo "put -O \"$(esc "$d")\" \"$(esc "$f")\""
  done
  echo 'bye'
} > "$SCRIPT"

echo "🚀 Envoi sur Hostinger..."
lftp -f "$SCRIPT" > "$LOG" 2>&1; RC=$?
cat "$LOG"
OK=1
[ "$RC" -ne 0 ] && OK=0
grep -qiE "fail|error|denied|incorrect|not connected" "$LOG" && OK=0
if [ "$OK" = 1 ]; then
  echo "$HEAD_SHA" > .last-deploy
  echo "✅ Terminé : ${#FILES[@]} fichier(s) envoyé(s)."
else
  echo "❌ Des erreurs ont eu lieu : .last-deploy n'a pas été mis à jour, relancez après correction."; exit 1
fi
