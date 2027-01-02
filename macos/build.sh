#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
WORK=$(mktemp -d "${TMPDIR:-/tmp}/skillXBuild.XXXXXXXX")
echo "BUILD_DIR=$WORK"
PY="${PYTHON:-python3}"
mkdir -p "$WORK/app.iconset" "$WORK/src" "$WORK/disk"
cp *.py labels.tsv package.json "$WORK/src/"
cp -R adapter public data licenses "$WORK/src/"
mkdir "$WORK/src/macos"
cp macos/update-public.pem "$WORK/src/macos/"
swiftc -O -module-cache-path "$WORK/cache" macos/Upgrade.swift -o "$WORK/skillXUpgrade"
cp macos/INSTALL.txt "$WORK/disk/安装说明.txt"
swiftc -module-cache-path "$WORK/cache" macos/icon.swift -o "$WORK/icon"
"$WORK/icon" "$WORK/app.iconset"
iconutil -c icns "$WORK/app.iconset" -o "$WORK/skillX.icns"
(
 cd "$WORK/src"
 "$PY" -m PyInstaller --windowed --onedir --name skillX --osx-bundle-identifier local.skillx.desktop --icon "$WORK/skillX.icns" \
  --add-data 'package.json:.' --add-data 'macos/update-public.pem:macos' --add-data 'labels.tsv:.' --add-data 'adapter/zh:adapter/zh' --add-data 'public:public' --add-data 'data:data' --add-data 'licenses:licenses' \
  --add-data 'adapter/LICENSE:adapter' --log-level WARN desktop.py
)
APP="$WORK/disk/skillX.app"
ditto "$WORK/src/dist/skillX.app" "$APP"
mkdir -p "$APP/Contents/Helpers"
cp "$WORK/skillXUpgrade" "$APP/Contents/Helpers/"
codesign --force --sign - "$APP/Contents/Helpers/skillXUpgrade"
INFO="$APP/Contents/Info.plist"
/usr/libexec/PlistBuddy -c "Set :CFBundleShortVersionString 0.10.0" "$INFO"
/usr/libexec/PlistBuddy -c "Add :CFBundleVersion string 11" "$INFO"
/usr/libexec/PlistBuddy -c "Set :NSHighResolutionCapable true" "$INFO" || true
/usr/libexec/PlistBuddy -c "Add :LSMinimumSystemVersion string 15.0" "$INFO" || true
codesign --force --deep --sign - "$APP"
codesign --verify --deep --strict "$APP"
ln -s /Applications "$WORK/disk/Applications"
if [ "${BUILD_ONLY:-}" != "1" ]; then
 hdiutil create -ov -volname 'skillX 0.10.0' -srcfolder "$WORK/disk" -format UDZO "$WORK/skillX.dmg"
 hdiutil verify "$WORK/skillX.dmg"
 cp "$WORK/skillX.dmg" skillX-0.10.0-macOS-arm64.dmg
fi
