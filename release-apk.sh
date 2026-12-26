#!/bin/sh
# Builds the signed, distributable KanakX APK into release/.
#   ./release-apk.sh            -> uses the version already in app/build.gradle
#   ./release-apk.sh 1.1 2      -> sets versionName 1.1, versionCode 2, then builds
set -e
cd "$(dirname "$0")"

export PATH="$HOME/.nvm/versions/node/v22.23.2/bin:$PATH"
export JAVA_HOME="${JAVA_HOME:-/Applications/Android Studio.app/Contents/jbr/Contents/Home}"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"

GRADLE_FILE=android/app/build.gradle

if [ -n "$1" ]; then
  NAME="$1"
  CODE="${2:?give a versionCode too, e.g. ./release-apk.sh 1.1 2}"
  sed -i '' "s/versionName \".*\"/versionName \"$NAME\"/" "$GRADLE_FILE"
  sed -i '' "s/versionCode [0-9]*/versionCode $CODE/" "$GRADLE_FILE"
  echo "Version set to $NAME (code $CODE)"
fi

VERSION=$(grep -o 'versionName "[^"]*"' "$GRADLE_FILE" | head -1 | cut -d'"' -f2)

echo "Building web bundle…"
npx ng build --configuration production
npx cap sync android

echo "Building signed APK…"
(cd android && ./gradlew assembleRelease -q --console=plain)

mkdir -p release
cp android/app/build/outputs/apk/release/app-release.apk "release/KanakX-$VERSION.apk"
echo ""
echo "Done: release/KanakX-$VERSION.apk"
ls -lh "release/KanakX-$VERSION.apk"
