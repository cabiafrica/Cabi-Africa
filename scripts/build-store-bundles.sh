#!/bin/bash
# ==============================================================================
# CABI AFRICA - PRODUCTION GOOGLE PLAY APP BUNDLE (.AAB) BUILDER
# ==============================================================================

set -e

PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUTPUT_DIR="$PROJECT_ROOT/dist/mobile/bundles"
DEBUG_INFO_DIR="$PROJECT_ROOT/dist/mobile/debug-info"
mkdir -p "$OUTPUT_DIR" "$DEBUG_INFO_DIR/passenger" "$DEBUG_INFO_DIR/driver"

# Locate Flutter
if command -v flutter &> /dev/null; then
    FLUTTER_CMD="flutter"
elif [ -f "$HOME/Developer/flutter/bin/flutter" ]; then
    FLUTTER_CMD="$HOME/Developer/flutter/bin/flutter"
elif [ -f "/Users/user/Developer/flutter/bin/flutter" ]; then
    FLUTTER_CMD="/Users/user/Developer/flutter/bin/flutter"
else
    echo "❌ Flutter not found in PATH or ~/Developer/flutter/bin/flutter"
    exit 1
fi

export PATH="$PATH:/Users/user/Developer/flutter/bin"
if [ -d "/Users/user/cabi-tools/jdk-17/Contents/Home" ]; then
    export JAVA_HOME="/Users/user/cabi-tools/jdk-17/Contents/Home"
elif [ -d "/Applications/Android Studio.app/Contents/jbr/Contents/Home" ]; then
    export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"
fi

# Load GOOGLE_MAPS_API_KEY from root .env if present (without printing)
if [ -z "$GOOGLE_MAPS_API_KEY" ] && [ -f "$PROJECT_ROOT/.env" ]; then
    MAPS_VAL=$(grep -E '^GOOGLE_MAPS_API_KEY=' "$PROJECT_ROOT/.env" | head -n1 | cut -d= -f2- | tr -d '"' | tr -d "'")
    if [ -n "$MAPS_VAL" ] && [[ "$MAPS_VAL" != REPLACE_WITH* ]] && [[ "$MAPS_VAL" != your-* ]]; then
        export GOOGLE_MAPS_API_KEY="$MAPS_VAL"
    fi
fi

PASSENGER_VER=$(grep -E '^version:' "$PROJECT_ROOT/mobile/passenger_app/pubspec.yaml" | awk '{print $2}' | cut -d+ -f1)
DRIVER_VER=$(grep -E '^version:' "$PROJECT_ROOT/mobile/driver_app/pubspec.yaml" | awk '{print $2}' | cut -d+ -f1)

BUILD_FLAGS="--release --obfuscate --dart-define=IS_PRODUCTION=true --no-tree-shake-icons --android-skip-build-dependency-validation"
if [ -n "$GOOGLE_MAPS_API_KEY" ]; then
    BUILD_FLAGS="$BUILD_FLAGS --dart-define=GOOGLE_MAPS_API_KEY=$GOOGLE_MAPS_API_KEY"
fi

echo "============================================================"
echo "   🚀 CABI AFRICA - COMPILING PLAY STORE APP BUNDLES (.AAB) "
echo "============================================================"
echo "Flutter Binary: $FLUTTER_CMD"
echo "Java Home: $JAVA_HOME"
echo "Passenger Version: v$PASSENGER_VER | Driver Version: v$DRIVER_VER"
echo ""

# ------------------------------------------------------------------------------
# 1. BUILD CABI GO (PASSENGER APP)
# ------------------------------------------------------------------------------
echo "📦 [1/2] Building CABI Go (Passenger App) [africa.cabi.passenger]..."
cd "$PROJECT_ROOT/mobile/passenger_app"
$FLUTTER_CMD pub get
$FLUTTER_CMD build appbundle $BUILD_FLAGS --split-debug-info="$DEBUG_INFO_DIR/passenger"

PASSENGER_AAB="$PROJECT_ROOT/mobile/passenger_app/build/app/outputs/bundle/release/app-release.aab"
if [ -f "$PASSENGER_AAB" ]; then
    cp "$PASSENGER_AAB" "$OUTPUT_DIR/Cabi-Go-Passenger-v${PASSENGER_VER}.aab"
    echo "✅ CABI Go Bundle Ready: $OUTPUT_DIR/Cabi-Go-Passenger-v${PASSENGER_VER}.aab"
else
    echo "❌ CABI Go AAB build failed to produce expected output."
    exit 1
fi

echo ""
# ------------------------------------------------------------------------------
# 2. BUILD CABI DRIVE (DRIVER APP)
# ------------------------------------------------------------------------------
echo "📦 [2/2] Building CABI Drive (Driver App) [africa.cabi.driver]..."
cd "$PROJECT_ROOT/mobile/driver_app"
$FLUTTER_CMD pub get
$FLUTTER_CMD build appbundle $BUILD_FLAGS --split-debug-info="$DEBUG_INFO_DIR/driver"

DRIVER_AAB="$PROJECT_ROOT/mobile/driver_app/build/app/outputs/bundle/release/app-release.aab"
if [ -f "$DRIVER_AAB" ]; then
    cp "$DRIVER_AAB" "$OUTPUT_DIR/Cabi-Drive-v${DRIVER_VER}.aab"
    echo "✅ CABI Drive Bundle Ready: $OUTPUT_DIR/Cabi-Drive-v${DRIVER_VER}.aab"
else
    echo "❌ CABI Drive AAB build failed to produce expected output."
    exit 1
fi

echo ""
# Generate SHA256 Checksums
cd "$OUTPUT_DIR"
shasum -a 256 *.aab > SHA256SUMS
cat SHA256SUMS

echo ""
echo "============================================================"
echo "🎉 ALL PLAY STORE BUNDLES COMPILED SUCCESSFULLY!"
echo "============================================================"
echo "Files ready for Google Play Console upload:"
ls -lh "$OUTPUT_DIR"
echo "============================================================"
