"""Shuhrat, 2026-12-04: a seller edits a product (name, section, unit, price, photo, video) and removes it; the stall's
photo in the profile; photo/video uploads give a clear answer for every format and survive an R2 failure."""
import asyncio
import json
import urllib.error
import urllib.request
import uuid

PNG = (b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06\x00\x00\x00\x1f\x15\xc4\x89"
       b"\x00\x00\x00\rIDATx\x9cc\xf8\x0f\x00\x00\x01\x01\x00\x05\x18\xd8N\x00\x00\x00\x00IEND\xaeB`\x82")


def upload(api, headers, filename, content_type, data):
    boundary = uuid.uuid4().hex
    body = (f"--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{filename}\"\r\n"
            f"Content-Type: {content_type}\r\n\r\n").encode() + data + f"\r\n--{boundary}--\r\n".encode()
    req = urllib.request.Request(api.base + "/seller/upload-media", data=body, method="POST",
                                 headers={**headers, "Content-Type": f"multipart/form-data; boundary={boundary}"})
    try:
        with urllib.request.urlopen(req) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")


def mine(api, seller):
    return {p["id"]: p for p in api("GET", "/seller/my-store", headers=seller)[1]["products"]}


def test_edit_and_remove_a_product(api, ok, sellers):
    stall = sellers[1]
    c, r = api("POST", "/seller/stores/me/products", {"name_uz": "Tort Napoleon", "category_slug": "meat", "price": 90000,
                                                       "unit": "dona", "min_weight": 1, "step_weight": 1}, stall)
    ok(c == 200, f"added: {c}")
    pid = r["product"]["id"]

    c, u = upload(api, stall, "tort.png", "image/png", PNG)
    ok(c == 200 and u["url"].endswith(".png"), f"a PNG photo goes in: {c} {u}")
    c, e = api("PATCH", f"/seller/products/{pid}", {"name_uz": "Tort «Napoleon»", "category_slug": "confectionery",
                                                     "unit": "kg", "price": 120000, "image_url": u["url"]}, stall)
    p = e.get("product", {})
    ok(c == 200 and p["name_uz"] == "Tort «Napoleon»" and p["category_slug"] == "confectionery" and p["unit"] == "kg"
       and p["price"] == 120000 and p["image_url"] == u["url"], f"name, section, unit, price and photo changed: {c} {e}")

    c, e = api("PATCH", f"/seller/products/{pid}", {"video_url": "/uploads/abc.mp4"}, stall)
    ok(c == 200 and e["product"]["video_url"] == "/uploads/abc.mp4", "a video is put on")
    c, e = api("PATCH", f"/seller/products/{pid}", {"video_url": ""}, stall)
    ok(c == 200 and not e["product"]["video_url"], "and taken off again")

    c, e = api("PATCH", f"/seller/products/{pid}", {"image_url": "data:image/jpeg;base64," + "A" * 300}, stall)
    ok(c == 400 and "Rasm yuklanmadi" in e["detail"], f"a picture pasted in as text: a clear message, not a 422: {c}")
    ok(api("PATCH", f"/seller/products/{pid}", {"category_slug": "nope"}, stall)[0] == 400, "an unknown section is refused")
    ok(api("PATCH", f"/seller/products/{pid}", {"price": 1}, sellers[0])[0] == 404, "another stall cannot edit it")

    ok(any(x["id"] == pid for x in api("GET", "/products")[1]), "on the shop before removing")
    ok(api("DELETE", f"/seller/products/{pid}", None, sellers[0])[0] == 404, "another stall cannot remove it")
    ok(api("DELETE", f"/seller/products/{pid}", None, stall)[0] == 200, "the seller removes it")
    ok(all(x["id"] != pid for x in api("GET", "/products")[1]), "gone from the shop")
    ok(pid not in mine(api, stall), "and from the cabinet")
    ok(api("PATCH", f"/seller/products/{pid}/availability", {"is_available": True}, stall)[0] == 404, "and cannot come back by a toggle")


def test_uploads_answer_clearly(api, ok, sellers):
    stall = sellers[1]
    ok(upload(api, stall, "a.jpg", "image/jpeg", b"\xff\xd8\xff" + b"0" * 100)[0] == 200, "JPG: fine")
    ok(upload(api, stall, "v.mov", "video/quicktime", b"\x00" * 200)[0] == 200, "an iPhone video (MOV): fine")
    ok(upload(api, stall, "v.mp4", "video/mp4", b"\x00" * 200)[0] == 200, "MP4: fine")
    c, e = upload(api, stall, "IMG_1.HEIC", "image/heic", b"\x00" * 200)
    ok(c == 415 and "JPG" in e["detail"], f"HEIC: says to send a JPG: {c}")
    c, e = upload(api, stall, "doc.pdf", "application/pdf", b"%PDF")
    ok(c == 415 and "MP4" in e["detail"], f"a PDF: «only photo or video»: {c}")
    ok(upload(api, stall, "e.jpg", "image/jpeg", b"")[0] == 400, "an empty file: «choose again»")
    c, e = upload(api, stall, "big.mp4", "video/mp4", b"\x00" * (14 * 1024 * 1024 + 10))
    ok(c == 413 and "14 MB" in e["detail"], f"too big: says the limit: {c}")


def test_stall_photo_in_the_profile(api, ok, sellers):
    stall = sellers[2]
    c, r = api("PATCH", "/seller/stores/me", {"avatar_url": "/uploads/stall.jpg"}, stall)
    ok(c == 200 and r["store"]["avatar_url"] == "/uploads/stall.jpg", f"the stall's photo is set: {c}")
    ok(api("PATCH", "/seller/stores/me", {"avatar_url": "data:image/png;base64,xx"}, stall)[0] == 400, "not a pasted picture")


def test_r2_failure_keeps_the_photo(monkeypatch):
    from app.services import storage

    async def broken(*a, **k):
        raise RuntimeError("R2 is down")

    class Db:
        added = []
        def add(self, x): self.added.append(x)
        async def commit(self): pass

    monkeypatch.setattr(storage, "R2_ENABLED", True)
    monkeypatch.setattr(storage, "put_r2", broken)
    db = Db()
    url = asyncio.run(storage.save_media(db, "x.jpg", "image/jpeg", b"123"))
    assert url == "/uploads/x.jpg" and db.added and db.added[0].data == b"123"
