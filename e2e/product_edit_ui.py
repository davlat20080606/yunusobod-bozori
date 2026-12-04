import asyncio, json, urllib.request, websockets, base64, sys, hmac, hashlib, time, zlib, struct, os
from urllib.parse import urlencode
S=sys.argv[1]; B="http://127.0.0.1:8099"; TOKEN="123456:TESTtokenTESTtokenTESTtokenTESTtok"
def init_data(uid, first):
    f={"auth_date":str(int(time.time())),"user":json.dumps({"id":uid,"first_name":first},separators=(",",":")),"query_id":"AA"}
    chk="\n".join(f"{k}={v}" for k,v in sorted(f.items())); sec=hmac.new(b"WebAppData",TOKEN.encode(),hashlib.sha256).digest()
    f["hash"]=hmac.new(sec,chk.encode(),hashlib.sha256).hexdigest(); return urlencode(f)
FAKE="""(initData) => { const WebApp = { platform: 'ios', initData, initDataUnsafe: {}, version: '8.0', isVersionAtLeast: () => true,
  ready(){}, expand(){}, onEvent(){}, offEvent(){}, setHeaderColor(){}, setBackgroundColor(){}, HapticFeedback: { impactOccurred(){}, notificationOccurred(){}, selectionChanged(){} },
  BackButton: { show(){}, hide(){}, onClick(){}, offClick(){} }, MainButton: { show(){}, hide(){}, setText(){}, onClick(){}, offClick(){} } };
  const TG = {}; Object.defineProperty(TG, 'WebApp', { value: WebApp, writable: false, enumerable: true });
  Object.defineProperty(window, 'Telegram', { value: TG, writable: false }); }"""
def get(path): return json.loads(urllib.request.urlopen(B+path).read())
def owner_signs_in_once():
    req=urllib.request.Request(B+"/api/seller/login",method="POST",data=json.dumps({"phone_or_slug":"+998 93 222-33-44","pin":"2222"}).encode(),
                               headers={"Content-Type":"application/json","x-telegram-init-data":init_data(1001,"Karen")})
    urllib.request.urlopen(req).read()
def big_png(path, w=3000, h=2000):
    """A camera-sized photo: the cabinet must shrink it to a JPEG before uploading."""
    row = b"\x00" + bytes([200, 120, 40]) * w
    raw = zlib.compress(row * h, 9)
    def chunk(t, d): return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
    open(path, "wb").write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", raw) + chunk(b"IEND", b""))
def ok(cond, msg): print(("PASS " if cond else "FAIL ") + msg, flush=True)


async def main():
    """Shuhrat, 2026-12-04: the seller edits a product (name, section, photo, video) and removes it; uploads explain errors."""
    owner_signs_in_once()
    photo = os.path.join(S, "camera_photo.png"); big_png(photo)
    junk = os.path.join(S, "notes.txt"); open(junk, "w").write("hello")
    t=[x for x in json.loads(urllib.request.urlopen("http://127.0.0.1:9333/json").read()) if x["type"]=="page"][0]
    async with websockets.connect(t["webSocketDebuggerUrl"], max_size=None, ping_interval=None) as ws:
        n=[0]; errs=[]
        async def cmd(m,p={}):
            n[0]+=1;i=n[0];await ws.send(json.dumps({"id":i,"method":m,"params":p}))
            while True:
                r=json.loads(await ws.recv())
                if r.get("id")==i: return r
                if r.get("method")=="Runtime.exceptionThrown": errs.append(r["params"]["exceptionDetails"].get("exception",{}).get("description","")[:200])
        async def js(e): return (await cmd("Runtime.evaluate",{"expression":e,"awaitPromise":True,"returnByValue":True}))["result"].get("result",{}).get("value")
        async def shot(name):
            r=await cmd("Page.captureScreenshot",{"format":"png"}); open(f"{S}/{name}","wb").write(base64.b64decode(r["result"]["data"]))
        async def pick(selector, path):
            doc=(await cmd("DOM.getDocument",{"depth":-1,"pierce":True}))["result"]["root"]["nodeId"]
            node=(await cmd("DOM.querySelector",{"nodeId":doc,"selector":selector}))["result"]["nodeId"]
            await cmd("DOM.setFileInputFiles",{"nodeId":node,"files":[path]})
        setv = """(sel, v) => { const el = document.querySelector(sel); const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
          Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v); el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); }"""
        await cmd("Page.enable"); await cmd("Runtime.enable"); await cmd("DOM.enable")
        await cmd("Page.addScriptToEvaluateOnNewDocument",{"source":f"({FAKE})({json.dumps(init_data(1001,'Karen'))})"})
        await cmd("Emulation.setDeviceMetricsOverride",{"width":390,"height":844,"deviceScaleFactor":1,"mobile":True})
        await cmd("Page.navigate",{"url":B+"/?lang=uz&tab=seller_cabinet"}); await asyncio.sleep(6)

        edits = await js("document.querySelectorAll('[data-testid=edit-product]').length")
        ok(edits > 0, f"every product has «Tahrirlash» ({edits})")
        pid_name = await js("document.querySelector('[data-testid=edit-product]').parentElement.querySelector('h4').innerText")
        await js("document.querySelector('[data-testid=edit-product]').click()"); await asyncio.sleep(1)
        title = await js("[...document.querySelectorAll('h3')].map(h=>h.innerText).find(t=>/tahrirlash/i.test(t))||''")
        ok(bool(title), f"the form opens as «Mahsulotni tahrirlash»: {title}")
        name_now = await js("document.querySelector('form input[type=text]').value")
        ok(name_now == pid_name, f"filled with the product's name: {name_now}")

        await js(f"({setv})('form input[type=text]', 'Shokoladli tort')")
        await js(f"({setv})('[data-testid=product-category]', 'sweets')")
        await pick("form input[type=file][accept='video/*']", junk); await asyncio.sleep(1.5)
        err = await js("(document.querySelector('[data-testid=media-error]')||{}).innerText||''")
        ok("Faqat rasm" in err, f"a text file as video: a clear sentence, not a crash: {err[:70]}")
        await pick("form input[type=file][accept='image/*']", photo); await asyncio.sleep(4)
        src = await js("document.querySelector('form img').getAttribute('src')") or ""
        ok(src.startswith("/uploads/") and src.endswith(".jpg"), f"a 3000×2000 PNG went up shrunk to a JPEG: {src}")
        ok(not await js("!!document.querySelector('[data-testid=media-error]')"), "and the old error is gone")
        await shot("product_edit_390.png")
        w = await js("document.documentElement.scrollWidth"); ok(w <= 391, f"the form fits the phone ({w})")
        await js("[...document.querySelectorAll('form button[type=submit]')].pop().click()"); await asyncio.sleep(2.5)

        prods = get("/api/products")
        cake = next((p for p in prods if p["name_uz"] == "Shokoladli tort"), None)
        ok(bool(cake) and cake["category_slug"] == "sweets" and cake["image_url"] == src, f"saved: name, section «Shirinliklar», photo: {cake and (cake['category_slug'], cake['image_url'])}")
        if src.startswith("/uploads/"):
            size = len(urllib.request.urlopen(B + src).read())
            ok(size < 600_000, f"the stored photo is small ({size // 1024} KB)")

        await js("window.confirm = () => true")
        await js("[...document.querySelectorAll('[data-testid=edit-product]')].find(b=>b.parentElement.innerText.includes('Shokoladli tort')).click()"); await asyncio.sleep(1)
        await js("document.querySelector('[data-testid=delete-product]').click()"); await asyncio.sleep(2.5)
        ok(all(p["name_uz"] != "Shokoladli tort" for p in get("/api/products")), "«O'chirish»: gone from the shop")
        left = await js("[...document.querySelectorAll('[data-testid=edit-product]')].filter(b=>b.parentElement.innerText.includes('Shokoladli tort')).length")
        ok(left == 0, "and from the cabinet's product list")
        toast = await js("document.body.innerText.includes(\"«Shokoladli tort» o'chirildi\")")
        ok(toast, "the seller sees «… o'chirildi»")
        await shot("product_deleted_390.png")
        ok(not errs, f"no js errors {errs}")
asyncio.run(main())
