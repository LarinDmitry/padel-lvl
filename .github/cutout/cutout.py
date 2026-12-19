"""Вирізання фону з фото гравців для картки (ідея 7, issue #7).

Бере з бази чергу (public.cutout_queue): гравці, у яких вирізаного фото ще немає або воно зроблене зі старого аватара.
Джерело — оригінал із приватного бакета card-src (≥1000 px) або, для старих гравців, аватар 400×400.
Фон прибирає rembg з моделлю isnet-general-use (працює на процесорі, без сторонніх сервісів і токенів).
Результат — WebP із прозорим фоном у публічному бакеті cutouts/<player_id>/…; оригінал після цього видаляється.

Репозиторій публічний, тож у лог пишемо лише кількість — без id, посилань і текстів помилок.
Потрібні змінні оточення: SUPABASE_URL, SUPABASE_SECRET_KEY (окремий secret key `github_cutout`).
"""

import io
import os
import sys
import uuid

import requests
from PIL import Image
from rembg import new_session, remove

URL = os.environ["SUPABASE_URL"].rstrip("/")
KEY = os.environ["SUPABASE_SECRET_KEY"]
HEADERS = {"apikey": KEY, "Authorization": f"Bearer {KEY}"}
MAX_SIDE = 1100  # на картці фігура займає ~660×800 px; запас на масштаб
TIMEOUT = 60


def rpc(name: str, args: dict):
    r = requests.post(f"{URL}/rest/v1/rpc/{name}", json=args, headers=HEADERS, timeout=TIMEOUT)
    r.raise_for_status()
    return r.json() if r.content else None


def storage_delete(bucket: str, paths: list[str]) -> None:
    if not paths:
        return
    r = requests.delete(f"{URL}/storage/v1/object/{bucket}", json={"prefixes": paths}, headers=HEADERS, timeout=TIMEOUT)
    r.raise_for_status()


def download(kind: str, source: str) -> bytes:
    if kind == "src":
        r = requests.get(f"{URL}/storage/v1/object/card-src/{source}", headers=HEADERS, timeout=TIMEOUT)
    else:
        r = requests.get(source, timeout=TIMEOUT)
    r.raise_for_status()
    return r.content


def cut(session, raw: bytes) -> bytes:
    img = Image.open(io.BytesIO(raw))
    img.load()
    img = img.convert("RGB")
    out = remove(img, session=session, post_process_mask=True)
    alpha = out.getchannel("A").point(lambda v: 255 if v > 12 else 0)
    box = alpha.getbbox()
    if not box:
        raise ValueError("на фото не знайдено людини")
    out = out.crop(box)
    if max(out.size) > MAX_SIDE:
        out.thumbnail((MAX_SIDE, MAX_SIDE), Image.LANCZOS)
    buf = io.BytesIO()
    out.save(buf, "WEBP", quality=82, method=6)
    return buf.getvalue()


def upload(player_id: str, data: bytes) -> str:
    path = f"{player_id}/{uuid.uuid4().hex}.webp"
    r = requests.post(
        f"{URL}/storage/v1/object/cutouts/{path}",
        data=data,
        headers={**HEADERS, "Content-Type": "image/webp", "Cache-Control": "max-age=31536000", "x-upsert": "false"},
        timeout=TIMEOUT,
    )
    r.raise_for_status()
    return f"{URL}/storage/v1/object/public/cutouts/{path}"


def main() -> int:
    queue = rpc("cutout_queue", {"p_limit": 200}) or []
    print(f"У черзі: {len(queue)}")
    ok = failed = 0
    session = new_session("isnet-general-use") if queue else None
    marker = "/storage/v1/object/public/cutouts/"
    for job in queue:
        player_id, kind, source, photo_url = job["player_id"], job["kind"], job["source"], job["photo_url"]
        src_path = source if kind == "src" else None
        try:
            cutout_url = upload(player_id, cut(session, download(kind, source)))
            old = rpc("cutout_done", {"p_player": player_id, "p_photo_url": photo_url, "p_src_path": src_path,
                                      "p_cutout_url": cutout_url, "p_error": None})
            if old and marker in old:
                storage_delete("cutouts", [old.split(marker, 1)[1]])
            if src_path:
                storage_delete("card-src", [src_path])
            ok += 1
        except Exception as e:  # noqa: BLE001 — одна невдача не зупиняє чергу
            failed += 1
            try:
                rpc("cutout_done", {"p_player": player_id, "p_photo_url": photo_url, "p_src_path": src_path,
                                    "p_cutout_url": None, "p_error": f"{type(e).__name__}: {e}"[:500]})
            except Exception:  # noqa: BLE001
                pass
    trash = rpc("card_src_trash_take", {"p_limit": 200}) or []
    storage_delete("card-src", trash)
    print(f"Готово: {ok}, не вдалося: {failed}, видалено старих оригіналів: {len(trash)}")
    return 1 if failed and not ok else 0


if __name__ == "__main__":
    sys.exit(main())
