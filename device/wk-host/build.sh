#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
OUT="$PWD/out"
rm -rf "$OUT"
APP="$OUT/Payload/ContinuumWK.app"
mkdir -p "$APP"
cp Info.plist "$APP/Info.plist"
SDK="$(xcrun --sdk iphoneos --show-sdk-path)"
xcrun --sdk iphoneos swiftc -parse-as-library -swift-version 5 -O -target arm64-apple-ios16.0 -sdk "$SDK" Host.swift -framework UIKit -framework WebKit -o "$APP/ContinuumWK"
plutil -lint "$APP/Info.plist"
xcrun vtool -show-build "$APP/ContinuumWK"
# Ad-hoc signature only; device installation requires an authorized signing/install method.
codesign --force --sign - "$APP"
codesign --verify --strict "$APP"
(cd "$OUT" && zip -qr ContinuumWK-0.0.3.ipa Payload)
unzip -t "$OUT/ContinuumWK-0.0.3.ipa"
