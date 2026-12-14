#!/bin/sh
# Renders event-art.html into the App Store in-app event images (JPEG, no
# alpha): event-card.jpg 16:9 and event-details.jpg 9:16, at 2x by default
# (3840x2160 / 2160x3840, Apple's maximum). SCALE=1 renders a quick preview.
# Needs Google Chrome and mobile/node_modules (Space Grotesk).
set -e
cd "$(dirname "$0")"
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
SCALE="${SCALE:-2}"
PROFILE=$(mktemp -d)
shot() { # name, layout, width, height
    "$CHROME" --headless=new --disable-gpu --hide-scrollbars --allow-file-access-from-files \
        --user-data-dir="$PROFILE" --force-device-scale-factor="$SCALE" --window-size="$3,$4" \
        --virtual-time-budget=4000 --screenshot="$PWD/$1.png" "file://$PWD/event-art.html#$2" >/dev/null 2>&1
    sips -s format jpeg -s formatOptions 92 "$1.png" --out "$1.jpg" >/dev/null
    rm "$1.png"
}
shot event-card card 1920 1080
shot event-details details 1080 1920
rm -rf "$PROFILE"
sips -g pixelWidth -g pixelHeight event-card.jpg event-details.jpg
