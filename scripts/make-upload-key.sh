#!/bin/bash
# Makes the Google Play upload key, once. Run it yourself: the key and its password are yours to keep.
# Nothing secret is printed. The password is written only to android/keystore.properties, which git ignores.
set -euo pipefail
umask 077

KEY="${1:-$HOME/followthru-upload.jks}"
PROPS="$(cd "$(dirname "$0")/.." && pwd)/android/keystore.properties"

for file in "$KEY" "$PROPS"; do
  if [ -e "$file" ]; then
    echo "$file is already there, so nothing was changed." >&2
    exit 1
  fi
done

PASSWORD="$(openssl rand -hex 24)"
export PASSWORD
keytool -genkeypair -keystore "$KEY" -alias followthru -keyalg RSA -keysize 2048 -validity 10000 \
  -storepass:env PASSWORD -keypass:env PASSWORD -dname "CN=FollowThru" 2>/dev/null

cat > "$PROPS" <<PROPERTIES
storeFile=$KEY
storePassword=$PASSWORD
keyAlias=followthru
keyPassword=$PASSWORD
PROPERTIES

echo "Done. Back up both files somewhere safe, such as your password manager:"
echo "  $KEY"
echo "  $PROPS"
