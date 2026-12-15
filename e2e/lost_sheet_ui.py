"""A lost QR sheet in the Bozorkom panel (Shuhrat, 2026-12-15): the stall's row has «🔄 Yangi varaq», the new sheet is
bound, the old one is cancelled, and the panel says whether the owner got it in Telegram — here the owner never opened
the bot, so an amber «hand the sheet over yourself». The same for «Yangi PIN». Screenshots: phone and desktop."""
import asyncio, base64, json, sys, urllib.request, websockets
S = sys.argv[1]
B = "http://127.0.0.1:8099"


def ok(cond, msg):
    print(("PASS " if cond else "FAIL ") + msg, flush=True)


def api(method, path, body=None, headers=None):
    req = urllib.request.Request(B + path, data=json.dumps(body).encode() if body is not None else None,
                                 headers={"Content-Type": "application/json", **(headers or {})}, method=method)
    with urllib.request.urlopen(req) as r:
        return json.loads(r.read())


async def main():
    admin = api("POST", "/api/admin/login", {"pin": "909090"})
    h = {"x-admin-token": admin["token"]}
    k1, k2 = api("POST", "/api/admin/kits", {"count": 2}, h)["kits"]
    cat = api("GET", "/api/stores/categories")[0]["slug"]
    reg = api("POST", "/api/admin/kits/register", {"name_uz": "Karomat do'koni", "stall_number": "D-28", "owner_name": "Karomat",
                                                   "owner_phone": "+998 93 514-00-14", "category_slug": cat, "kit": k1["code"]}, h)
    sid = reg["store_id"]

    t = [x for x in json.loads(urllib.request.urlopen("http://127.0.0.1:9333/json").read()) if x["type"] == "page"][0]
    async with websockets.connect(t["webSocketDebuggerUrl"], max_size=None, ping_interval=None) as ws:
        n = [0]

        async def cmd(m, p={}):
            n[0] += 1; i = n[0]; await ws.send(json.dumps({"id": i, "method": m, "params": p}))
            while True:
                r = json.loads(await ws.recv())
                if r.get("id") == i: return r

        async def js(e): return (await cmd("Runtime.evaluate", {"expression": e, "awaitPromise": True, "returnByValue": True}))["result"].get("result", {}).get("value")

        async def shot(name):
            r = await cmd("Page.captureScreenshot", {"format": "png"})
            open(f"{S}/lostsheet_{name}.png", "wb").write(base64.b64decode(r["result"]["data"]))

        async def size(w, h):
            await cmd("Emulation.setDeviceMetricsOverride", {"width": w, "height": h, "deviceScaleFactor": 1, "mobile": w < 600})

        set_value = """(sel, v) => { const el = document.querySelector(sel); const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
            Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v); el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); }"""
        row = f"[...document.querySelectorAll('[data-testid=store-kit]')].find(p=>p.innerText.includes('{k1['code']}'))"

        async def open_stalls():
            await js("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Rastalar').click()"); await asyncio.sleep(1.2)

        await cmd("Page.enable"); await cmd("Runtime.enable")
        for w, hgt in ((390, 844), (1440, 900)):
            await size(w, hgt)
            await cmd("Page.navigate", {"url": f"{B}/?lang=uz"}); await asyncio.sleep(1.5)
            await js(f"localStorage.setItem('admin_session', {json.dumps(json.dumps({'token': admin['token'], 'role': 'admin'}))})")
            await cmd("Page.navigate", {"url": f"{B}/?lang=uz&tab=admin"}); await asyncio.sleep(2.5)
            await open_stalls()
            if w == 390:
                ok(await js(f"!!{row}"), f"the stall shows its sheet {k1['code']}")
                ok(await js(f"!!{row}.parentElement.querySelector('[data-testid=store-kit-replace]')"), "next to it: «🔄 Yangi varaq»")
                size_ok = await js(f"(()=>{{const r={row}.parentElement.querySelector('[data-testid=store-kit-replace]').getBoundingClientRect();return r.height>=36}})()")
                ok(size_ok, "the button is big enough to tap")
                await js(f"{row}.scrollIntoView({{block:'center'}})"); await asyncio.sleep(0.4)
                await shot("row_390")

                # the lost sheet: a new one for the same stall
                await js(f"{row}.parentElement.querySelector('[data-testid=store-kit-replace]').click()"); await asyncio.sleep(1.5)
                picked = await js("document.querySelector('[data-testid=kit-bind] select').value")
                ok(picked == str(sid), f"«📄 QR varaqlar» opens with the stall already chosen ({picked})")
                await js(f"({set_value})('[data-testid=kit-bind] [data-testid=kit-code]', '{k2['code']}')"); await asyncio.sleep(1.2)
                await js("document.querySelector('[data-testid=kit-bind] button[type=submit]').click()"); await asyncio.sleep(1.5)
                note = await js("(document.querySelector('[data-testid=admin-notice]')||{}).innerText||''")
                ok("biriktirildi" in note and "botga kirmagan" in note and k1["code"] in note,
                   f"the panel says: linked, the old sheet cancelled, not sent — hand it over: {note}")
                amber = await js("getComputedStyle(document.querySelector('[data-testid=admin-notice]')).backgroundColor")
                ok(amber == "rgb(255, 251, 235)", f"«not sent» is amber, not «done» green ({amber})")
                await shot("bound_390")
                kits = {k["code"]: k["status"] for k in api("GET", "/api/admin/kits", headers=h)["kits"]}
                ok(kits.get(k1["code"]) == "revoked" and kits.get(k2["code"]) == "bound", f"old sheet cancelled, new one bound ({kits})")

                # a new PIN, set while scrolled down to the stall: the notice is still in sight
                await open_stalls()
                await js("window.prompt = () => '482916'")
                # the stall's own card: the smallest block holding both its name and a «Yangi PIN» button
                await js("""(()=>{const b=[...document.querySelectorAll('button')].filter(b=>/Yangi PIN/.test(b.innerText))
                    .find(b=>{let c=b.parentElement;while(c&&!/Karomat do'koni/.test(c.innerText))c=c.parentElement;return c&&c.querySelectorAll('button').length<8});
                    b.scrollIntoView({block:'center'});b.click()})()""")
                await asyncio.sleep(1.2)
                note = await js("(document.querySelector('[data-testid=admin-notice]')||{}).innerText||''")
                ok("PIN o'zgartirildi" in note and "botga kirmagan" in note, f"new PIN: changed, not sent — tell it yourself: {note}")
                seen = await js("(()=>{const r=document.querySelector('[data-testid=admin-notice]').getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight})()")
                ok(seen, "the notice is on screen while scrolled down to the stall")
                await shot("pin_390")
            else:
                await js(f"[...document.querySelectorAll('[data-testid=store-kit]')].find(p=>p.innerText.includes('{k2['code']}')).scrollIntoView({{block:'center'}})")
                await asyncio.sleep(0.4)
                await shot("row_1440")
                ok(await js(f"!![...document.querySelectorAll('[data-testid=store-kit]')].find(p=>p.innerText.includes('{k2['code']}'))"),
                   "desktop: the stall now shows the new sheet")


asyncio.run(main())
