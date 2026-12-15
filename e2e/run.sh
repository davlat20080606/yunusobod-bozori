#!/bin/bash
# Browser tests: the real site in headless Chrome, as a phone inside Telegram (Telegram itself is faked).
# Every suite gets a fresh demo database. Needs Google Chrome; run from anywhere:  bash e2e/run.sh
# Screenshots and logs go to e2e/.run/
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; BE="$ROOT/backend"; S="$ROOT/e2e/.run"; PY="${PYTHON:-python3}"
CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
FAKE_TOKEN=123456:TESTtokenTESTtokenTESTtokenTESTtok
mkdir -p "$S"
(cd "$ROOT/frontend" && npm run build > "$S/build.log" 2>&1) || { echo "frontend build failed, see $S/build.log"; exit 1; }

stop() { pkill -f "uvicorn .*--port 8099"; pkill -f "remote-debugging-port=9333"; sleep 1; }
server() { # $1 suite name: fresh database, real app with a fake bot
  rm -f "$S/$1.db" "$S/sent.log"; touch "$S/sent.log"
  (cd "$BE" && PYTHONPATH=".:tests" SENT_LOG="$S/sent.log" BOT_MODE=webhook TELEGRAM_BOT_TOKEN=$FAKE_TOKEN \
    DATABASE_URL="sqlite+aiosqlite:///$S/$1.db" ADMIN_PIN=909090 FOUNDER_PIN=717171 PARTNER_PIN=727272 TERMS_ENABLED="${TERMS_ENABLED:-0}" nohup "$PY" -m uvicorn fake_bot_app:app --port 8099 > "$S/$1.log" 2>&1 &)
  for _ in $(seq 60); do curl -sf http://127.0.0.1:8099/api/health > /dev/null && { relax_limits; return; }; sleep 0.5; done
  echo "server did not start, see $S/$1.log"; exit 1
}
relax_limits() { # the journeys place many orders from one test phone; the limits have their own API tests
  local token; token=$(curl -s -X POST http://127.0.0.1:8099/api/admin/login -H 'Content-Type: application/json' -d '{"pin":"909090"}' | sed 's/.*"token":"\([^"]*\)".*/\1/')
  curl -s -o /dev/null -X PUT http://127.0.0.1:8099/api/admin/settings -H 'Content-Type: application/json' -H "x-admin-token: $token" \
    -d '{"max_open_orders":20,"new_customer_max_open":20,"new_customer_max_total":100000000,"orders_per_10_min":1000,"self_pickup_only":false}'
}
chrome() { rm -rf "$S/chrome"; "$CHROME" --headless=new --remote-debugging-port=9333 --user-data-dir="$S/chrome" --no-first-run about:blank > /dev/null 2>&1 & sleep 3
  [ "${RULES_FRESH:-0}" = 1 ] || "$PY" "$E/rules_accepted.py"; }
report() { # $1 name, $2 output with PASS/FAIL lines
  p=$(grep -c "^PASS" "$2"); f=$(grep -c "^FAIL" "$2")
  printf "%-42s %3d / %-3d %s\n" "$1" "$p" "$((p+f))" "$( [ "$f" -eq 0 ] && [ "$p" -gt 0 ] && echo OK || echo "<-- FAIL" )"
  grep "^FAIL" "$2" | sed 's/^/      /'
  [ "$f" -eq 0 ] && [ "$p" -gt 0 ] || FAILED=1
}
FAILED=0; E="$ROOT/e2e"

stop; server journey; chrome; "$PY" "$E/journey.py" "$S" > "$S/journey.txt" 2>&1
report "Full journey, 3 ways of getting it" "$S/journey.txt"

stop; server live; chrome; "$PY" "$E/live_batching.py" "$S" > "$S/live.txt" 2>&1
report "Instant status (SSE) + batching" "$S/live.txt"

stop; server team; chrome; "$PY" "$E/stall_team_ui.py" "$S" > "$S/team.raw" 2>&1
sed 's/^cabinet opened without PIN: True/PASS cabinet opens without PIN/; s/^cabinet opened without PIN: False/FAIL cabinet opens without PIN/; s/^QR shown: True/PASS QR code shown/; s/^QR shown: False/FAIL QR code shown/' "$S/team.raw" > "$S/team.txt"
report "Stall team screen" "$S/team.txt"

stop; server geo; chrome; "$PY" "$E/location.py" "$S" > "$S/geo.raw" 2>&1
awk '/Mac Telegram\] map opened: Telegram asked for location 0/{print "PASS Mac: map opens without asking"} /Mac Telegram\] «my location» button on the map: False/{print "PASS Mac: no location button"} /iPhone.*map opened: Telegram asked for location 0/{print "PASS iPhone: map opens without asking"} /iPhone.*settings opened: 1/{print "PASS iPhone: «Allow location» opens settings"}' "$S/geo.raw" > "$S/geo.txt"
[ "$(grep -c PASS "$S/geo.txt")" -eq 4 ] || echo "FAIL location checks (see $S/geo.raw)" >> "$S/geo.txt"
report "Location on Mac and iPhone" "$S/geo.txt"

stop; server guard; chrome; "$PY" "$E/customer_guard_ui.py" "$S" > "$S/guard.txt" 2>&1
report "Blocking a customer (Bozorkom + shop)" "$S/guard.txt"

stop; server stock; chrome; "$PY" "$E/stock_ui.py" "$S" > "$S/stock.txt" 2>&1
report "Counted stock (seller + shop)" "$S/stock.txt"

stop; server noshow; chrome; "$PY" "$E/no_show_ui.py" "$S" > "$S/noshow.txt" 2>&1
report "No-show (aravachi + customer + seller)" "$S/noshow.txt"

stop; server taxi; chrome; "$PY" "$E/taxi_control_ui.py" "$S" > "$S/taxi.txt" 2>&1
report "Taxi control (driver + customer + Bozorkom)" "$S/taxi.txt"

stop; server sim; chrome; "$PY" "$E/taxi_live_sim.py" "$S" > "$S/sim.txt" 2>&1
report "Simulated taxi moving on the customer map" "$S/sim.txt"

stop; server phones; chrome; "$PY" "$E/phones.py" "$S" > "$S/phones.txt" 2>&1
report "All phone sizes + language on the home screen" "$S/phones.txt"

stop; server porter_search; chrome; "$PY" "$E/porter_search_ui.py" "$S" > "$S/porter_search.txt" 2>&1
report "Aravachi search: 7-minute countdown, wait / self pickup / cancel; stalls in two columns" "$S/porter_search.txt"
stop; server search; chrome; "$PY" "$E/search_ui.py" "$S" > "$S/search.txt" 2>&1
report "Search: a seller's new product shows up without reopening; uz/ru, stalls, nothing found" "$S/search.txt"

stop; server pattachi; chrome; "$PY" "$E/pattachi_admin_ui.py" "$S" > "$S/pattachi.txt" 2>&1
report "Patta off by default (bozorkom); when on: only the bozorkom adds pattachi" "$S/pattachi.txt"

stop; server stallqr; chrome; "$PY" "$E/stall_qr_ui.py" "$S" > "$S/stallqr.txt" 2>&1
report "Stall QR: printable poster in the seller cabinet" "$S/stallqr.txt"

stop; server sellercard; chrome; "$PY" "$E/seller_card_ui.py" "$S" > "$S/sellercard.txt" 2>&1
report "Payment: cash or card; phones and cards of seller, porter, taxi in the order" "$S/sellercard.txt"

stop; server monitor; chrome; "$PY" "$E/monitor_ui.py" "$S" > "$S/monitor.txt" 2>&1
report "Founders' monitoring: partner PIN, view only, day/week/month, feed, system" "$S/monitor.txt"

stop; server nasiya; chrome; "$PY" "$E/nasiya_ui.py" "$S" > "$S/nasiya.txt" 2>&1
report "📒 Nasiya daftari: write, buyer confirms, remind, part payment, new date, history, from an order, 320 px" "$S/nasiya.txt"

stop; TERMS_ENABLED=1 server terms; RULES_FRESH=1 chrome; "$PY" "$E/terms_ui.py" "$S" > "$S/terms.txt" 2>&1
report "Platform rules (when switched on): «DIQQAT!» once, full rules page, footer link" "$S/terms.txt"

stop; server termsoff; RULES_FRESH=1 chrome; "$PY" "$E/terms_off_ui.py" "$S" > "$S/termsoff.txt" 2>&1
report "Rules off until the payment gateway: no «DIQQAT!», no footer link, no rules page" "$S/termsoff.txt"

stop; server analytics; chrome; "$PY" "$E/analytics_ui.py" "$S" > "$S/analytics.txt" 2>&1
report "Analytics + CSV + backup state (Bozorkom)" "$S/analytics.txt"

stop; server prepilot; chrome; "$PY" "$E/pre_pilot_ui.py" "$S" > "$S/prepilot.txt" 2>&1
report "Pilot rules (self pickup, phone, switch)" "$S/prepilot.txt"

stop; server kits; chrome; "$PY" "$E/kits_ui.py" "$S" > "$S/kits.txt" 2>&1
report "📄 QR sheets: make, print two per A4, register a stall on the spot, fix a wrong phone" "$S/kits.txt"

stop; server lostsheet; chrome; "$PY" "$E/lost_sheet_ui.py" "$S" > "$S/lostsheet.txt" 2>&1
report "📄 A lost sheet: «🔄 Yangi varaq», the old one cancelled, the panel says if Telegram got it; the same for a new PIN" "$S/lostsheet.txt"

stop; server helperphone; chrome; "$PY" "$E/helper_phone_ui.py" "$S" > "$S/helperphone.txt" 2>&1
report "📱 The owner adds a helper by phone in the cabinet, no QR" "$S/helperphone.txt"

stop; server productedit; chrome; "$PY" "$E/product_edit_ui.py" "$S" > "$S/productedit.txt" 2>&1
report "✏️ The seller edits a product (name, section, photo shrunk to JPEG), bad file explained, removes it" "$S/productedit.txt"

stop; server clients; chrome; "$PY" "$E/clients_ui.py" "$S" > "$S/clients.txt" 2>&1
report "👥 Mijozlarim: list, personal invite QR, stall invite QR, nasiya picks a customer" "$S/clients.txt"

"$PY" "$E/language_kept.py" > "$S/persist.raw" 2>&1
awk '/lang=ru \| Юнус/{c++} /lang=en \| Yunusobod Farmers/{e++} END{print (c==3?"PASS":"FAIL")" Russian kept after reopening ("c"/3)"; print (e==2?"PASS":"FAIL")" English kept after reopening ("e"/2)"}' "$S/persist.raw" > "$S/persist.txt"
report "Language is remembered" "$S/persist.txt"

stop; server lang; chrome; "$PY" "$E/translation_sweep.py" "$S" ru,en > "$S/lang.txt" 2>&1
echo "Translation sweep (Uzbek text left on ru/en screens, see $S/lang.txt):"; tail -1 "$S/lang.txt" | sed 's/^/   /'
stop
exit $FAILED
