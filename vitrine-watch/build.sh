#!/bin/sh
# Builds Vitrine for the Venu 2 (bin/vitrine.prg): two players, one watch,
# nothing to fetch.
#
#   sh build.sh          # bin/vitrine.prg
#   sh build.sh run      # and start it in the simulator
#   sh build.sh test     # run the unit tests in the simulator
#
# Needs the Connect IQ SDK (monkeyc on PATH, or CIQ_SDK pointing at it; else
# the SDK Manager's current one) with the venu2 device files, and a developer
# key (DEVELOPER_KEY, default ../maia-watch/developer_key.der, the same key
# as Maïa's apps; see the top of ../maia-watch/build.sh to make one).
# The vase pictures are made by `node art/build-art.cjs`.
set -eu
cd "$(dirname "$0")"
DEVICE=${DEVICE:-venu2}
KEY=$(realpath "${DEVELOPER_KEY:-../maia-watch/developer_key.der}")
if [ -n "${CIQ_SDK:-}" ]; then BIN=$CIQ_SDK/bin/
elif command -v monkeyc >/dev/null; then BIN=
else BIN=$(cat ~/.Garmin/ConnectIQ/current-sdk.cfg)bin/
fi

mkdir -p bin
case "${1:-}" in
  test)
    "${BIN}monkeyc" -f monkey.jungle -d "$DEVICE" -y "$KEY" -o bin/vitrine-test.prg -t -l 2
    pgrep -f "bin/simulator" >/dev/null || { "${BIN}connectiq" >/dev/null 2>&1 & sleep 5; }
    exec "${BIN}monkeydo" bin/vitrine-test.prg "$DEVICE" -t ;;
esac
"${BIN}monkeyc" -f monkey.jungle -d "$DEVICE" -y "$KEY" -o bin/vitrine.prg -r -l 2
echo "Built bin/vitrine.prg for $DEVICE"

case "${1:-}" in
  run)
    pgrep -f "bin/simulator" >/dev/null || { "${BIN}connectiq" >/dev/null 2>&1 & sleep 5; }
    "${BIN}monkeydo" bin/vitrine.prg "$DEVICE" ;;
esac
