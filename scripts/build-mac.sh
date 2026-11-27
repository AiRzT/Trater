#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PROJECT="$ROOT_DIR/src/LanTransfer.Native/LanTransfer.Native.csproj"
ARCH="${1:-osx-arm64}" # osx-arm64 (Apple Silicon) or osx-x64 (Intel)
SELF_CONTAINED="${2:-true}"

echo "1/4 Building frontend bundle -> src/LanTransfer.Native/wwwroot ..."
cd "$ROOT_DIR/frontend"
if [ ! -d "node_modules" ]; then
  npm install
fi
npm run build

echo "2/4 Publishing native macOS ($ARCH) binary ..."
PUBLISH_DIR="$ROOT_DIR/release/$ARCH-raw"
rm -rf "$PUBLISH_DIR"
dotnet publish "$PROJECT" \
  -c Release \
  -r "$ARCH" \
  --self-contained "$SELF_CONTAINED" \
  -o "$PUBLISH_DIR"
find "$PUBLISH_DIR" -name "*.pdb" -delete || true
VERSION="$(dotnet msbuild "$PROJECT" -nologo -getProperty:Version)"

echo "3/4 Packaging Trater.app bundle ..."
APP_DIR="$ROOT_DIR/release/Trater.app"
rm -rf "$APP_DIR"
mkdir -p "$APP_DIR/Contents/MacOS" "$APP_DIR/Contents/Resources"
cp -R "$PUBLISH_DIR/"* "$APP_DIR/Contents/MacOS/"
chmod +x "$APP_DIR/Contents/MacOS/Trater"

# Generate native macOS .icns icon from app.png when sips + iconutil are available
PNG_SRC="$ROOT_DIR/src/LanTransfer.Native/Assets/app.png"
if [ -f "$PNG_SRC" ] && command -v sips >/dev/null 2>&1 && command -v iconutil >/dev/null 2>&1; then
  ICONSET="$ROOT_DIR/release/Trater.iconset"
  rm -rf "$ICONSET"
  mkdir -p "$ICONSET"
  for sz in 16 32 128 256 512; do
    sips -z $sz $sz "$PNG_SRC" --out "$ICONSET/icon_${sz}x${sz}.png" >/dev/null
    sz2=$((sz * 2))
    sips -z $sz2 $sz2 "$PNG_SRC" --out "$ICONSET/icon_${sz}x${sz}@2x.png" >/dev/null
  done
  iconutil -c icns "$ICONSET" -o "$APP_DIR/Contents/Resources/Trater.icns"
  rm -rf "$ICONSET"
fi

cat > "$APP_DIR/Contents/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key>
  <string>Trater</string>
  <key>CFBundleDisplayName</key>
  <string>Trater</string>
  <key>CFBundleIdentifier</key>
  <string>com.trater.app</string>
  <key>CFBundleVersion</key>
  <string>$VERSION</string>
  <key>CFBundleShortVersionString</key>
  <string>$VERSION</string>
  <key>CFBundleExecutable</key>
  <string>Trater</string>
  <key>CFBundleIconFile</key>
  <string>Trater</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>NSHighResolutionCapable</key>
  <true/>
</dict>
</plist>
EOF
codesign --force --deep --sign - "$APP_DIR"

echo "4/4 Creating macOS DMG installer ..."
DMG_STAGE="$ROOT_DIR/release/dmg-stage-$ARCH"
DMG_OUT="$ROOT_DIR/release/Trater-$VERSION-$ARCH.dmg"
rm -rf "$DMG_STAGE" "$DMG_OUT"
mkdir -p "$DMG_STAGE"
cp -R "$APP_DIR" "$DMG_STAGE/"
ln -s /Applications "$DMG_STAGE/Applications"

hdiutil create \
  -volname "Trater" \
  -srcfolder "$DMG_STAGE" \
  -ov \
  -format UDZO \
  "$DMG_OUT"

rm -rf "$DMG_STAGE"
echo "Done! macOS DMG installer ready at: $DMG_OUT"
