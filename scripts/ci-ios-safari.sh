#!/usr/bin/env bash
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && ${RUNNER_OS:-} == macOS && ${RUNNER_TEMP:-} == /* ]] || { echo 'Only disposable hosted macOS CI may start this fixture'; exit 2; }
source "${BASH_SOURCE[0]%/*}/ci-ios-pg17.sh"
tmp=$(mktemp -d "$RUNNER_TEMP/logbook-ios.XXXXXX")
sim= pg= driver=
cleanup(){
  [[ -z "$driver" ]] || kill "$driver" 2>/dev/null || true
  [[ -z "$sim" ]] || { xcrun simctl shutdown "$sim" >/dev/null 2>&1 || true; xcrun simctl delete "$sim" >/dev/null 2>&1 || true; }
  local pg_cleanup=0
  [[ -z "$pg" || ! -s "$tmp/pg/postmaster.pid" ]] || "$pg/pg_ctl" -D "$tmp/pg" -m fast -w stop >/dev/null 2>&1 || pg_cleanup=1
  # Attempt exact read-only mount cleanup independently. Never remove a still-mounted path.
  pg17_unmount || { echo "Native PG17 test mount detach failed"; return 1; }
  rm -rf "$tmp"
  return "$pg_cleanup"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
echo 'Setup: exact public portal HTML (read only)'
curl -fsSL --max-time 20 --retry 1 https://devilbats80224-pixel.github.io/LYWU/ -o "$tmp/portal.html"
# Fail fast on the actual current portal card before any expensive hosted setup.
node --input-type=module -e 'import{readFileSync}from"node:fs";import{extractMachinePortalCard}from"./test/machine-portal-card.mjs";extractMachinePortalCard(readFileSync(process.argv[1],"utf8"));console.log("Exact current machine portal card preflight PASS")' "$tmp/portal.html"

# The official Intel pool is a host-capacity alternative only. Keep the
# same current Xcode and native iOS/iPhone simulator runtime, fail closed.
[[ "$(uname -m)" == x86_64 ]]
[[ "$(sw_vers -productVersion)" == 26.* ]]
xcode_version="$(xcodebuild -version)"
printf '%s\n' "$xcode_version"
grep -qx 'Xcode 26.6' <<<"$xcode_version"
grep -qx 'Build version 17F113' <<<"$xcode_version"
runtime=$(xcrun simctl list runtimes --json | node --input-type=module -e '
 let s="";for await(const p of process.stdin)s+=p;
 const ios=JSON.parse(s).runtimes.filter(x=>x.isAvailable===true&&x.identifier==="com.apple.CoreSimulator.SimRuntime.iOS-26-5"&&x.version==="26.5");
 if(ios.length!==1)throw Error("Required installed iOS 26.5 runtime unavailable; no fallback or desktop Safari");
 console.log(ios[0].identifier);')
xcrun simctl list devicetypes --json | node --input-type=module -e '
 let s="";for await(const p of process.stdin)s+=p;
 const devices=JSON.parse(s).devicetypes.filter(x=>x.identifier==="com.apple.CoreSimulator.SimDeviceType.iPhone-17");
 if(devices.length!==1)throw Error("Required iPhone 17 simulator device type unavailable");'
printf 'Attested native host x86_64, Xcode 26.6 build 17F113, runtime %s, iPhone 17.\n' "$runtime"

echo 'Setup: synthetic, loopback-only PostgreSQL 17'
pg17_prepare "$tmp"
pg="$PG17_BIN"
"$pg/postgres" --version | grep -E '^postgres \(PostgreSQL\) 17\.12'
"$pg/initdb" -D "$tmp/pg" -U logbook_ci --auth=trust --no-instructions > "$tmp/pg-init.log"
"$pg/pg_ctl" -D "$tmp/pg" -l "$tmp/pg.log" -o '-h 127.0.0.1 -p 55173 -k /tmp' -w start >/dev/null
"$pg/createdb" -h 127.0.0.1 -p 55173 -U logbook_ci logbook_ci

echo 'Setup: unique iPhone Simulator with a fixture CA'
sim=$(xcrun simctl create 'Logbook CI iPhone' com.apple.CoreSimulator.SimDeviceType.iPhone-17 "$runtime")
[[ "$sim" =~ ^[0-9A-F-]{36}$ ]]
xcrun simctl bootstatus "$sim" -b
cat >"$tmp/tls.cfg" <<'CONF'
[req]
prompt=no
distinguished_name=dn
[dn]
CN=Disposable Logbook CI Root
[ca]
basicConstraints=critical,CA:TRUE
keyUsage=critical,keyCertSign,cRLSign
[leaf]
basicConstraints=critical,CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
subjectAltName=IP:127.0.0.1,DNS:localhost
CONF
umask 077
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -sha256 -config "$tmp/tls.cfg" -extensions ca -keyout "$tmp/ca.key" -out "$tmp/ca.pem" 2>"$tmp/ca.log"
openssl req -new -newkey rsa:2048 -nodes -subj '/CN=localhost' -keyout "$tmp/server.key" -out "$tmp/server.csr" 2>"$tmp/req.log"
openssl x509 -req -days 1 -sha256 -in "$tmp/server.csr" -CA "$tmp/ca.pem" -CAkey "$tmp/ca.key" -CAcreateserial -extfile "$tmp/tls.cfg" -extensions leaf -out "$tmp/server.pem" 2>"$tmp/sign.log"
xcrun simctl keychain "$sim" add-root-cert "$tmp/ca.pem"

echo 'Setup: Apple Safari WebDriver (iOS Simulator only)'
# The WebDriver daemon can start before Mobile Safari publishes its inspector
# app. Launch the browser explicitly on this same disposable simulator.
xcrun simctl spawn "$sim" launchctl print system >/dev/null
xcrun simctl launch "$sim" com.apple.mobilesafari
sudo /usr/bin/safaridriver --enable
/usr/bin/safaridriver -p 4467 >"$tmp/safari-driver.log" 2>&1 &
driver=$!
for attempt in {1..30}; do
  if curl --silent --fail --max-time 1 http://127.0.0.1:4467/status >/dev/null; then break; fi
  kill -0 "$driver"; sleep 1
done
curl --silent --fail --max-time 2 http://127.0.0.1:4467/status >/dev/null
export LOGBOOK_TEST_DATABASE_URL=postgres://logbook_ci@127.0.0.1:55173/logbook_ci
export LOGBOOK_CI_IOS_UDID="$sim" LOGBOOK_CI_IOS_FIXTURE="$tmp" NODE_EXTRA_CA_CERTS="$tmp/ca.pem"

"$pg/psql" -h 127.0.0.1 -p 55173 -U logbook_ci -d logbook_ci -Atc 'SHOW server_version' | grep -E '^17\.12([[:space:]].*)?$'
node test/native-ios-intel-qualification.mjs
