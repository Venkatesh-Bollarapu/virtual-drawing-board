"""HTTP API for the drawing board, so the website can use it.   Run:  python board_server.py   then open http://localhost:8000

The website only shows the camera and the drawing. ALL the hand tracking and drawing runs here, in Python, with the
same code as the desktop app (board_engine.py): MediaPipe Hands finds the hand, gestures.py decides what the hand is
doing, lowlight.py brightens dark pictures, and OpenCV draws the lines. Every visitor gets a private board that
lives only in memory; nothing is saved on the server.
"""
import argparse
import base64
import json
import os
import threading
import time
import zlib
from pathlib import Path

import cv2
import mediapipe as mp
import numpy as np
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from fastapi.staticfiles import StaticFiles

import gestures
import lowlight
from board_engine import DrawingBoard

ROOT = Path(__file__).resolve().parent
WEB_DIST = ROOT / "web" / "dist"
MODEL_PATH = os.environ.get("BOARD_MODEL", "")      # optional learned gesture model, e.g. models/gesture_model.npz
WIDTH, HEIGHT = 640, 480                            # the size the website sends; also what the desktop app uses
# 0 = lite hand model (about twice as fast, fine for the web studio); 1 = full model. Set BOARD_MODEL_COMPLEXITY=1 on a faster server.
MODEL_COMPLEXITY = int(os.environ.get("BOARD_MODEL_COMPLEXITY", "0"))
MAX_BOARDS = int(os.environ.get("MAX_BOARDS", "2"))   # every board holds its own MediaPipe model (about 85 MB): keep memory small
IDLE_SECONDS = 180
MAX_SIDE = 1280
LOCK = threading.RLock()                            # MediaPipe is not thread safe
READY = threading.Event()
BOARDS = {}                                         # client id -> {"board", "seen", "ver"}
LAB_LEVELS = (1.0, 0.5, 0.3, 0.15, 0.08)
LAB_VARIANTS = [{"id": "none", "label": "No boost"}, {"id": "gentle", "label": "Gentle boost"}, {"id": "full", "label": "Strong boost"}]

_model = None
_shared = None          # one MediaPipe Hands for single pictures (lab and hand check), shared by everybody


def shared_hands():
    global _shared
    if _shared is None:
        _shared = mp.solutions.hands.Hands(static_image_mode=True, max_num_hands=1, min_detection_confidence=0.7)
    return _shared


def gesture_model():
    global _model
    if MODEL_PATH and _model is None:
        _model = gestures.NumpyMLP(MODEL_PATH)
    return _model


def decode(data):
    img = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)
    if img is None:
        raise HTTPException(400, "That file could not be read as an image.")
    h, w = img.shape[:2]
    if max(h, w) > MAX_SIDE:
        s = MAX_SIDE / max(h, w)
        img = cv2.resize(img, (int(w * s), int(h * s)), interpolation=cv2.INTER_AREA)
    return img


def png_b64(img):
    ok, buf = cv2.imencode(".png", img, [cv2.IMWRITE_PNG_COMPRESSION, 1])
    return "data:image/png;base64," + base64.b64encode(buf.tobytes()).decode()


def board_png(board, box=None):
    """The drawing (or just the box x0,y0,x1,y1 of it) as a transparent PNG: only the lines are opaque, so the page can lay it
    over the camera. The colour bar is not part of it: the page paints that itself."""
    if box is not None:
        x0, y0, x1, y1 = box
        board = board[y0:y1, x0:x1]
    rgba = cv2.cvtColor(board, cv2.COLOR_BGR2BGRA)
    rgba[:, :, 3] = 0
    rgba[board.any(axis=2), 3] = 255
    ok, buf = cv2.imencode(".png", rgba, [cv2.IMWRITE_PNG_COMPRESSION, 1])
    return "data:image/png;base64," + base64.b64encode(buf.tobytes()).decode()


def board_payload(entry, ver=""):
    """What the page needs to show the board. `ver` is the version the page already has. The reply says how to bring it up to
    date: kind "none" (nothing changed), "delta" (only the small box `rect` changed) or "full" (the whole drawing).
    `base` is the version a "delta" must be applied on top of, so the page can tell if it missed a step."""
    b = entry["board"]
    version = f"{b.token}-{b.rev}"
    base = ver
    if ver == version:
        kind, png, rect = "none", None, None
    elif ver and ver == entry.get("sent") and not b.dirty_all:
        box = None
        if b.dirty is not None:
            x0, y0, x1, y1 = b.dirty
            box = (max(0, int(x0)), max(0, int(y0)), min(WIDTH, int(x1) + 1), min(HEIGHT, int(y1) + 1))
        if box is None or box[2] <= box[0] or box[3] <= box[1]:
            kind, png, rect = "none", None, None
        else:
            kind, png, rect = "delta", board_png(b.board, box), box
    else:
        kind, png, rect, base = "full", board_png(b.board), None, ""
    if kind != "none" or ver != version:
        b.dirty, b.dirty_all = None, False                  # the page is now told about everything up to this version
        entry["sent"] = version
    return {"ver": version, "base": base, "kind": kind, "board": png, "rect": rect, "slot": b.slot, "brush": b.brush,
            "barHeight": b.bar_h, "width": WIDTH, "height": HEIGHT, "canUndo": bool(b.history)}


def client_board(cid, lowlight_mode="auto", alpha=0.5):
    """The private board of one visitor. Old boards are closed so memory stays small."""
    cid = (cid or "default")[:64]
    now = time.time()
    for k in [k for k, v in BOARDS.items() if now - v["seen"] > IDLE_SECONDS]:
        BOARDS.pop(k)["board"].close()
    if cid not in BOARDS:
        while len(BOARDS) >= MAX_BOARDS:                                   # make room: close the one unused the longest
            oldest = min(BOARDS, key=lambda k: BOARDS[k]["seen"])
            BOARDS.pop(oldest)["board"].close()
        BOARDS[cid] = {"board": DrawingBoard(WIDTH, HEIGHT, alpha=alpha, lowlight_mode=lowlight_mode, model=gesture_model(),
                                       model_complexity=MODEL_COMPLEXITY),
                       "seen": now, "sent": None}
    entry = BOARDS[cid]
    entry["seen"] = now
    return entry


def warm_up():
    """Load MediaPipe at start-up, so the first pictures are not slow (on a small free server this takes a while)."""
    try:
        with LOCK:
            b = DrawingBoard(WIDTH, HEIGHT, model_complexity=MODEL_COMPLEXITY)
            b.process(np.zeros((HEIGHT, WIDTH, 3), np.uint8))
            b.close()
    except Exception as exc:  # noqa: BLE001 - never stop the server because of the warm-up
        print("warm-up failed:", exc)
    finally:
        READY.set()


app = FastAPI(title="Gesture drawing board API (Python)")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


@app.middleware("http")
async def private_network(request, call_next):
    """Lets a website opened from the internet (e.g. GitHub Pages) talk to this server on your own computer."""
    resp = await call_next(request)
    resp.headers["Access-Control-Allow-Private-Network"] = "true"
    return resp


@app.on_event("startup")
def start_warm_up():
    threading.Thread(target=warm_up, daemon=True).start()


@app.get("/api/health")
def health():
    return {"ok": True, "engine": "python", "opencv": cv2.__version__, "mediapipe": mp.__version__,
            "ready": READY.is_set(), "boards": len(BOARDS), "model": bool(MODEL_PATH)}


@app.post("/api/frame")
def frame(image: UploadFile = File(...), client: str = Form("default"), lowlight_mode: str = Form("auto"),
          alpha: float = Form(0.5), ver: str = Form(""), slot: int = Form(-1), brush: int = Form(-1),
          lowlight_method: str = Form("full")):
    """One camera picture in -> what the board decided out. `board` (the drawing as a transparent PNG) is only
    sent when it changed since the version `ver` the website already has."""
    img = decode(image.file.read())
    if lowlight_mode not in ("auto", "on", "off"):
        raise HTTPException(400, "lowlight_mode must be auto, on or off.")
    if lowlight_method not in ("gentle", "full"):
        raise HTTPException(400, "lowlight_method must be gentle or full.")
    t0 = time.time()
    with LOCK:
        entry = client_board(client, lowlight_mode, alpha)
        b = entry["board"]
        b.lowlight_mode, b.alpha, b.lowlight_method = lowlight_mode, float(np.clip(alpha, 0.05, 1.0)), lowlight_method
        if 0 <= slot < 4:                                   # the person picked a colour with the mouse
            b.slot = slot
        if 2 <= brush <= 40:
            b.brush = brush
        r = b.process(img, draw_landmarks=False, render=False)
        out = board_payload(entry, ver)
        out.update({"gesture": r.gesture, "handFound": r.hand_found, "boosted": r.boosted,
                    "points": r.points, "tip": r.tip, "brightness": round(lowlight.mean_brightness(img), 1),
                    "ms": round((time.time() - t0) * 1000)})
    return out


@app.post("/api/detect")
def detect(image: UploadFile = File(...)):
    """Is a hand visible in this single picture? (used by the low-light lab before it records)"""
    img = decode(image.file.read())
    with LOCK:
        res = shared_hands().process(cv2.cvtColor(cv2.resize(img, (WIDTH, HEIGHT)), cv2.COLOR_BGR2RGB))
    if not res.multi_hand_landmarks:
        return {"handFound": False, "points": None}
    pts = gestures.landmarks_to_points(res.multi_hand_landmarks[0].landmark, WIDTH, HEIGHT)
    return {"handFound": True, "points": [[int(x), int(y)] for x, y in pts]}


@app.get("/api/board")
def board(client: str = "default", ver: str = ""):
    """The current drawing and colour bar, without sending a camera picture (the page uses this to start up and in mouse mode)."""
    with LOCK:
        return board_payload(client_board(client), ver)


@app.post("/api/tool")
def tool(client: str = Form("default"), slot: int = Form(-1), brush: int = Form(-1), ver: str = Form("")):
    """Pick a colour (0 blue, 1 pink, 2 green, 3 eraser) and/or a brush size with the mouse."""
    with LOCK:
        entry = client_board(client)
        b = entry["board"]
        if 0 <= slot < 4:
            b.slot = slot
        if 2 <= brush <= 40:
            b.brush = brush
        return board_payload(entry, ver)


@app.post("/api/pen")
def pen(client: str = Form("default"), points: str = Form("[]"), start: bool = Form(False), end: bool = Form(False),
        ver: str = Form("")):
    """Drawing with the mouse or a finger on the screen. `points` are board pixels; `start` = the button went down at
    the first point, `end` = it went up after the last one. The lines are drawn here, by OpenCV, on the same board."""
    try:
        pts = [(float(p[0]), float(p[1])) for p in json.loads(points)][:400]
    except (ValueError, TypeError, IndexError) as exc:
        raise HTTPException(400, "points must be a list of [x, y] pairs.") from exc
    with LOCK:
        entry = client_board(client)
        b = entry["board"]
        for i, (x, y) in enumerate(pts):
            x, y = float(np.clip(x, 0, WIDTH - 1)), float(np.clip(y, 0, HEIGHT - 1))
            if start and i == 0:
                b.pen_down(x, y)
            else:
                b.pen_move(x, y)
        if end:
            b.pen_up()
        return board_payload(entry, ver)


@app.post("/api/undo")
def undo(client: str = Form("default"), ver: str = Form("")):
    """Take back the last stroke (or the last Clear)."""
    with LOCK:
        entry = client_board(client)
        done = entry["board"].undo()
        return {**board_payload(entry, ver), "undone": done}


@app.post("/api/clear")
def clear(client: str = Form("default"), ver: str = Form("")):
    with LOCK:
        entry = client_board(client)
        entry["board"].clear()
        return board_payload(entry, ver)


@app.get("/api/save")
def save(client: str = "default"):
    """The drawing on a white background, as a PNG download."""
    with LOCK:
        b = client_board(client)["board"]
        if not b.has_ink():
            raise HTTPException(400, "There is nothing drawn yet.")
        ok, buf = cv2.imencode(".png", b.drawing_image())
    return Response(buf.tobytes(), media_type="image/png", headers={"Content-Disposition": 'attachment; filename="drawing.png"'})


@app.post("/api/lab")
def lab(frames: list[UploadFile] = File(...), noise: float = Form(4.0)):
    """Low-light lab: darken the frames you recorded (with camera-like grain) and count how often MediaPipe still
    finds the hand, without and with the boost. Only frames where a hand is found at full brightness count."""
    imgs = [decode(f.file.read()) for f in frames[:40]]
    rng = np.random.default_rng(0)
    with LOCK:
        hands = shared_hands()

        def found(im):
            return bool(hands.process(cv2.cvtColor(im, cv2.COLOR_BGR2RGB)).multi_hand_landmarks)
        usable = [im for im in imgs if found(im)]
        rows = []
        for level in LAB_LEVELS:
            hits = {"none": 0, "gentle": 0, "full": 0}
            bright = 0.0
            for im in usable:
                dark = im if level >= 1.0 else lowlight.darken(im, level, noise, rng)
                bright += lowlight.mean_brightness(dark)
                hits["none"] += found(dark)
                for method in ("gentle", "full"):
                    hits[method] += found(lowlight.auto_enhance(dark, "auto", method=method)[0])
            n = len(usable)
            rows.append({"level": level, "n": n, "brightness": bright / n if n else 0.0,
                         "rates": {k: (v / n if n else 0.0) for k, v in hits.items()}})
    return {"rows": rows, "variants": LAB_VARIANTS, "framesCaptured": len(imgs), "framesUsable": len(usable)}


# the built website (if present) is served from the same address, so one command starts everything
if WEB_DIST.exists():
    app.mount("/", StaticFiles(directory=WEB_DIST, html=True), name="web")


def main():
    ap = argparse.ArgumentParser(description="Gesture drawing board as a web API")
    ap.add_argument("--host", default="127.0.0.1", help="use 0.0.0.0 to let other computers on your network connect")
    ap.add_argument("--port", type=int, default=8000)
    args = ap.parse_args()
    import uvicorn
    print(f"Drawing board server: http://{args.host}:{args.port}")
    uvicorn.run(app, host=args.host, port=args.port, log_level="warning")


if __name__ == "__main__":
    main()
