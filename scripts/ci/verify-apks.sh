#!/usr/bin/env bash
# Check that the built APKs are real, installable packages, not just files.
# Usage: verify-apks.sh <app.apk> <androidTest.apk>   (needs ANDROID_HOME)
set -euo pipefail

app=$1
tests=$2
tools="$ANDROID_HOME/build-tools/${BUILD_TOOLS:-35.0.0}"
package=com.arungastudio.homelink.debug

fail() { echo "::error title=Invalid APK::$1"; exit 1; }

# On Windows apksigner is a .bat file.
signer="$tools/apksigner"
[ -f "$signer" ] || signer="$tools/apksigner.bat"

for apk in "$app" "$tests"; do
  [ -s "$apk" ] || fail "$apk is missing or empty"
  "$tools/zipalign" -c 4 "$apk" || fail "$apk is not aligned"
  "$signer" verify --min-sdk-version 26 "$apk" || fail "$apk has no valid signature"
  files=$("$tools/aapt" list "$apk")
  grep -q '^classes.dex' <<<"$files" || fail "$apk contains no code"
done

badging=$("$tools/aapt2" dump badging "$app")
grep -q "^package: name='$package'" <<<"$badging" || fail "the app has the wrong package name"
grep -q "^launchable-activity:" <<<"$badging" || fail "the app has no launcher activity"
grep -E "^(package|minSdkVersion|sdkVersion|targetSdkVersion|launchable-activity):" <<<"$badging"

manifest=$("$tools/aapt2" dump xmltree --file AndroidManifest.xml "$tests")
grep -q "targetPackage.*\"$package\"" <<<"$manifest" || fail "the test APK does not target $package"
grep -q "AndroidJUnitRunner" <<<"$manifest" || fail "the test APK has no test runner"

sha256sum "$app" "$tests"
echo "Both APKs are valid."
