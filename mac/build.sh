#!/bin/sh
# Builds Demli.app into build/. Needs only Apple's command line tools. Usage: mac/build.sh [--universal]
set -eu
cd "$(dirname "$0")/.."
version=$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' package.json); app=build/Demli.app
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
archs=$(uname -m); [ "${1:-}" = --universal ] && archs="arm64 x86_64"
bins=""; for a in $archs; do swiftc -O -swift-version 5 -target "$a-apple-macos13.0" mac/Sessions.swift mac/Terminal.swift mac/main.swift -o "build/Demli-$a"; bins="$bins build/Demli-$a"; done
lipo -create $bins -output "$app/Contents/MacOS/Demli"
rsync -a --delete --exclude '*.jpg' --exclude demo-*.mp4 web/ "$app/Contents/Resources/web/"
[ -f mac/Demli.icns ] && cp mac/Demli.icns "$app/Contents/Resources/"
ask="Demli selects the terminal tab a session runs in when you click its glass."
say() { mkdir -p "$app/Contents/Resources/$1.lproj"; echo "NSAppleEventsUsageDescription = \"$2\";" > "$app/Contents/Resources/$1.lproj/InfoPlist.strings"; }
say en "$ask"; say tr "Bir bardağa tıkladığında Demli, sohbetin çalıştığı terminal sekmesini seçer."
cat > "$app/Contents/Info.plist" <<P
<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>CFBundleIdentifier</key><string>io.github.axelabc00.demli</string><key>CFBundleName</key><string>Demli</string><key>CFBundleExecutable</key><string>Demli</string><key>CFBundlePackageType</key><string>APPL</string><key>CFBundleShortVersionString</key><string>$version</string><key>CFBundleVersion</key><string>$version</string><key>CFBundleIconFile</key><string>Demli</string><key>LSMinimumSystemVersion</key><string>13.0</string><key>LSUIElement</key><true/><key>CFBundleDevelopmentRegion</key><string>en</string><key>NSAppleEventsUsageDescription</key><string>$ask</string><key>NSHighResolutionCapable</key><true/></dict></plist>
P
codesign --force --sign - "$app"
echo "$app $version ($archs)"
