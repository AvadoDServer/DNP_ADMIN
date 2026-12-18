#!/bin/sh
# Checks which web pages may use the box's services through the Admin's nginx
# (build/nginx.conf, admin-locations.conf): pages on the Admin's own addresses
# and programs (no Origin header) get through, every other page gets 403, and
# a file from IPFS never runs as a page of the Admin. Runs the real config in
# the image's own base; the box's services are stubs in the same nginx.
# Usage: sh build/test-nginx-origin.sh   (needs Docker and openssl)
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
IMG=$(sed -n 's/^FROM .*\(nginx:[^ ]*\).*/\1/p' "$HERE/Dockerfile")
NAME=admin-nginx-origin-test
TMP=$(mktemp -d)
cleanup() { docker rm -f $NAME >/dev/null 2>&1 || true; docker network rm $NAME >/dev/null 2>&1 || true; rm -rf "$TMP"; }
trap cleanup EXIT
cleanup; mkdir -p "$TMP/https.d" "$TMP/certs" "$TMP/www"

openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj "/CN=*.my.ava.do" -keyout "$TMP/certs/my.ava.do.key" -out "$TMP/certs/my.ava.do.crt" 2>/dev/null
cp "$HERE/https.conf.template" "$TMP/https.d/admin-https.conf"
echo "the Admin" > "$TMP/www/index.html"
cat > "$TMP/https.d/stubs.conf" <<'STUBS'
server { listen 8080; location / { default_type text/html; return 200 "service origin=[$http_origin]"; } }
server { listen 9090; location / { default_type application/json; return 200 "service"; } }
server { listen 5001; location / { return 200 "service origin=[$http_origin]"; } }
server { listen 80; server_name care.my.ava.do; location / { default_type application/json; return 200 "service"; } }
STUBS

# "<expected> <method> <url> <Host> <Origin, - = none>"
cat > "$TMP/cases" <<'CASES'
200 GET http://127.0.0.1/ws my.ava.do http://my.ava.do
200 GET http://127.0.0.1/ws admin.my.ava.do http://admin.my.ava.do
200 GET https://127.0.0.1/ws admin.my.ava.do https://admin.my.ava.do
200 GET https://127.0.0.1/ws my.ava.do https://my.ava.do
200 GET https://127.0.0.1/ws 172.33.1.9 https://172.33.1.9
200 GET http://127.0.0.1/ws 172.33.1.9 http://172.33.1.9
200 GET http://127.0.0.1/ws my.dappnode http://my.dappnode
200 GET http://127.0.0.1/ws admin.dappnode http://admin.dappnode
200 GET http://127.0.0.1/ws my.avado http://my.avado
200 GET http://127.0.0.1/ws my.admin.dnp.dappnode.eth http://my.admin.dnp.dappnode.eth
200 GET http://127.0.0.1/ws my.ava.do -
200 GET https://127.0.0.1/ws admin.my.ava.do -
200 GET http://127.0.0.1/ws DAppNodeCore-admin.dnp.dappnode.eth -
403 GET http://127.0.0.1/ws my.ava.do https://attacker.example
403 GET https://127.0.0.1/ws admin.my.ava.do https://attacker.example
403 GET https://127.0.0.1/ws admin.my.ava.do null
403 GET https://127.0.0.1/ws admin.my.ava.do https://admin.my.ava.do.attacker.example
403 GET https://127.0.0.1/ws admin.my.ava.do https://attacker.example/admin.my.ava.do
403 GET https://127.0.0.1/ws admin.my.ava.do https://adminXmy.ava.do
403 GET https://127.0.0.1/ws admin.my.ava.do https://evil-admin.my.ava.do
403 GET https://127.0.0.1/ws admin.my.ava.do http://ipfs.my.ava.do:8080
403 GET https://127.0.0.1/ws admin.my.ava.do https://my.ava.do:8443
403 GET https://127.0.0.1/ws admin.my.ava.do http://my.avadopackage.com
403 GET https://127.0.0.1/ws admin.my.ava.do http://172.33.1.90
403 GET http://127.0.0.1/ws attacker.example http://attacker.example
200 GET http://127.0.0.1/metrics-api/query?query=up my.ava.do -
200 GET https://127.0.0.1/metrics-api/query?query=up admin.my.ava.do -
200 GET http://127.0.0.1/metrics-api/query?query=up 172.33.1.9 -
200 GET http://127.0.0.1/metrics-api/query?query=up DAppNodeCore-admin.dnp.dappnode.eth -
403 GET http://127.0.0.1/metrics-api/query?query=up my.ava.do https://attacker.example
403 GET http://127.0.0.1/metrics-api/query?query=up attacker.example -
404 GET http://127.0.0.1/metrics-api/admin my.ava.do -
200 GET http://127.0.0.1/care-api/status my.ava.do -
403 GET http://127.0.0.1/care-api/status my.ava.do https://attacker.example
403 GET http://127.0.0.1/care-api/status attacker.example -
200 GET https://127.0.0.1/ipfs/QmStore admin.my.ava.do -
403 GET https://127.0.0.1/ipfs/QmStore admin.my.ava.do https://attacker.example
403 GET http://127.0.0.1/ipfs/QmStore attacker.example -
200 POST https://127.0.0.1/ipfs-api/swarm/connect?arg=x admin.my.ava.do https://admin.my.ava.do
403 POST https://127.0.0.1/ipfs-api/swarm/connect?arg=x admin.my.ava.do https://attacker.example
403 POST https://127.0.0.1/ipfs-api/swarm/connect?arg=x admin.my.ava.do null
403 GET https://127.0.0.1/ipfs-api/swarm/connect?arg=x admin.my.ava.do -
200 GET http://127.0.0.1/ my.ava.do -
200 GET https://127.0.0.1/ admin.my.ava.do -
200 GET http://127.0.0.1/ some-other-name.example -
302 GET http://127.0.0.1/ my.avadopackage.com -
302 GET http://127.0.0.1/ admin.avadopackage.com -
200 GET http://127.0.0.1/ my.avadopackage.com.attacker.example -
CASES
cat > "$TMP/run.sh" <<'RUN'
fail=0
while read -r want method url host origin; do
  if [ "$origin" = - ]; then set --; else set -- -H "Origin: $origin"; fi
  case "$url" in */ws) set -- "$@" -H "Upgrade: websocket" -H "Connection: Upgrade" ;; esac
  got=$(curl -sk --http1.1 -m 10 -o /dev/null -w '%{http_code}' -X "$method" -H "Host: $host" "$@" "$url")
  [ "$got" = "$want" ] && r=PASS || { r=FAIL; fail=1; }
  echo "$r $got (want $want) $method $url Host=$host Origin=$origin"
done < /test/cases
check() { if [ "$2" = "$3" ]; then echo "PASS $1"; else echo "FAIL $1: got '$2', want '$3'"; fail=1; fi; }
# The router gets no Origin: checked here already, and a router with a list
# of its own must not refuse a page this one has let in.
check "no Origin is passed on to the router" "$(curl -sk -H 'Host: admin.my.ava.do' -H 'Origin: https://admin.my.ava.do' https://127.0.0.1/ws)" "service origin=[]"
# A web page stored on IPFS must not run with the Admin's own origin
check "a page from IPFS is sandboxed" "$(curl -skD - -o /dev/null -H 'Host: admin.my.ava.do' https://127.0.0.1/ipfs/QmPage | tr -d '\r' | sed -n 's/^content-security-policy: //Ip')" "sandbox"
check "the old name leads to the new one" "$(curl -sD - -o /dev/null -H 'Host: my.avadopackage.com' 'http://127.0.0.1/?a=b' | tr -d '\r' | sed -n 's/^location: //Ip')" "http://my.ava.do/?a=b"
exit $fail
RUN

docker network create $NAME >/dev/null
docker run -d --name $NAME --network $NAME --network-alias wamp.my.ava.do --network-alias ipfs.my.ava.do --network-alias prometheus.my.ava.do --network-alias care.my.ava.do \
  -v "$HERE/nginx.conf:/etc/nginx/nginx.conf:ro" -v "$HERE/admin-locations.conf:/etc/nginx/admin-locations.conf:ro" \
  -v "$TMP/https.d:/etc/nginx/https.d:ro" -v "$TMP/certs:/etc/nginx/certs:ro" -v "$TMP/www:/usr/www/adminui:ro" -v "$TMP:/test:ro" $IMG >/dev/null
i=0
until docker exec $NAME curl -sko /dev/null https://127.0.0.1/ 2>/dev/null; do
  i=$((i+1)); [ $i -lt 60 ] || { echo "FAIL nginx did not start"; docker logs $NAME 2>&1 | tail -5; exit 1; }
  sleep 0.5
done
docker exec $NAME nginx -t 2>&1 | grep -i warn && { echo "FAIL nginx warns about its config"; exit 1; }
docker exec $NAME sh /test/run.sh
