"""Drawing-board engine: one camera frame in -> annotated frame out.

The desktop app (gesture_drawing_board.py) and the web server (board_server.py) both use this class, so they behave the same.
"""
import os
import time
import zlib
from dataclasses import dataclass
from pathlib import Path

import cv2
import mediapipe as mp
import numpy as np

import gestures
import lowlight

ROOT = Path(__file__).resolve().parent
ASSETS = ROOT / "assets"
SLOT_NAMES = ["blue", "pink", "green", "eraser"]
SLOT_COLORS = [(255, 0, 0), (203, 192, 255), (0, 255, 0), (0, 0, 0)]  # BGR; black = eraser
MIN_MODEL_CONFIDENCE = 0.6
UNDO_STEPS = 30


def load_bars(width, bar_height):
    bars = []
    for name in SLOT_NAMES:
        img = cv2.imread(str(ASSETS / f"{name}.png"))
        if img is None:
            raise FileNotFoundError(f"Missing {ASSETS / (name + '.png')}")
        bars.append(cv2.resize(img, (width, bar_height)))
    return bars


@dataclass
class FrameResult:
    view: np.ndarray         # camera + drawing + colour bar + status text
    board_view: np.ndarray   # drawing + colour bar only
    gesture: str
    hand_found: bool
    boosted: bool            # True when the low-light boost was applied to this frame
    fps: float
    points: object = None    # the 21 hand landmarks as (x, y) pixels in the mirrored frame, or None
    tip: object = None       # index fingertip (x, y), or None


class DrawingBoard:
    """Settings (alpha, lowlight_mode, flip, model) can be changed at any time."""

    def __init__(self, width=640, height=480, alpha=0.5, lowlight_mode="auto", model=None,
                 det_conf=0.7, flip=True, lowlight_method="full", model_complexity=1):
        if not hasattr(mp, "solutions"):
            raise RuntimeError("This project needs mediapipe==0.10.21 (newer versions removed mp.solutions). "
                               "Run: pip install -r requirements.txt")
        self.width, self.height = int(width), int(height)
        self.alpha, self.lowlight_mode, self.flip, self.model = alpha, lowlight_mode, flip, model
        self.lowlight_method = lowlight_method
        # model_complexity 1 = full hand model (desktop); 0 = lite model, about twice as fast (used on the free web server)
        self.hands = mp.solutions.hands.Hands(max_num_hands=1, min_detection_confidence=det_conf,
                                              min_tracking_confidence=det_conf, model_complexity=model_complexity)
        self.bar_h = int(0.2 * self.height)
        self.bars = load_bars(self.width, self.bar_h)
        self.board = np.zeros((self.height, self.width, 3), dtype=np.uint8)
        self.slot, self.brush, self.prev = 0, 6, None
        self.pen_prev = None                      # last mouse position while the button is held
        self.token = os.urandom(3).hex()          # tells one board from another (and from an older run of the server)
        self.rev = 0                              # goes up whenever the ink changes
        self.dirty, self.dirty_all = None, True   # box around what changed since the web page was last told
        self.history = []                         # compressed copies of the board before each stroke (for undo)
        self._snap = None                         # copy taken when a stroke starts; kept only if the stroke draws something
        self._last_gesture = "none"
        self._fps, self._last = 0.0, time.time()

    # ---- undo --------------------------------------------------------------------------------------
    def _pack(self):
        return zlib.compress(self.board.tobytes(), 1)          # a mostly empty board packs to a few KB

    def _begin(self):
        """A stroke or erase sweep is about to start: remember the board as it is now."""
        self._snap = self._pack()

    def _mark(self, a, b, r):
        """Remember the box around a line from a to b that is about to be drawn with half-width r."""
        r = int(r) + 2
        x0, y0, x1, y1 = min(a[0], b[0]) - r, min(a[1], b[1]) - r, max(a[0], b[0]) + r, max(a[1], b[1]) + r
        d = self.dirty
        self.dirty = (x0, y0, x1, y1) if d is None else (min(d[0], x0), min(d[1], y0), max(d[2], x1), max(d[3], y1))

    def _touch(self):
        """Ink is about to change: the remembered board becomes one undo step."""
        self.rev += 1
        if self._snap is not None:
            self.history.append(self._snap)
            del self.history[:-UNDO_STEPS]
            self._snap = None

    def undo(self):
        """Go back one stroke. Returns False when there is nothing to undo."""
        self.prev = self.pen_prev = self._snap = None
        if not self.history:
            return False
        self.rev += 1
        self.dirty_all = True
        raw = self.history.pop()
        self.board = np.frombuffer(zlib.decompress(raw), np.uint8).reshape(self.height, self.width, 3).copy()
        return True

    # ---- mouse / touch (same board, same colours, same eraser) ---------------------------------------
    def pen_down(self, x, y):
        """The mouse button went down at (x, y). Ignored inside the colour bar."""
        if y < self.bar_h:
            self.pen_prev = None
            return
        self._begin()
        self.pen_prev = (int(x), int(y))
        self._pen_mark(self.pen_prev, self.pen_prev)

    def pen_move(self, x, y):
        if self.pen_prev is None:
            return
        pt = (int(x), int(y))
        self._pen_mark(self.pen_prev, pt)
        self.pen_prev = pt

    def pen_up(self):
        self.pen_prev = None
        self._snap = None

    def _pen_mark(self, a, b):
        self._touch()
        self._mark(a, b, self.brush * 1.5 + 1)
        if self.slot == len(SLOT_NAMES) - 1:                     # eraser: a fat black line = rubbing out
            cv2.line(self.board, a, b, (0, 0, 0), int(self.brush * 3))
        else:
            cv2.line(self.board, a, b, SLOT_COLORS[self.slot], self.brush)

    # ---- gesture -> action -------------------------------------------------------------------------
    def classify(self, pts):
        if self.model is None:
            return gestures.rule_classify(pts)
        label, prob = self.model.predict(gestures.features(pts))
        return label if prob >= MIN_MODEL_CONFIDENCE else "none"

    def process(self, frame_bgr, draw_landmarks=True, render=True):
        """render=False skips building the picture to show (the web server only needs the gesture and the points)."""
        frame = frame_bgr
        if frame.shape[1] != self.width or frame.shape[0] != self.height:
            frame = cv2.resize(frame, (self.width, self.height))
        if self.flip:
            frame = cv2.flip(frame, 1)  # mirror view so left/right feels natural
        frame, boosted = lowlight.auto_enhance(frame, self.lowlight_mode, method=self.lowlight_method)

        results = self.hands.process(cv2.cvtColor(frame, cv2.COLOR_BGR2RGB))
        view = frame.copy() if render else None
        gesture, tip, found = "none", None, False
        w, h = self.width, self.height

        if results.multi_hand_landmarks:
            found = True
            hand = results.multi_hand_landmarks[0]
            if draw_landmarks and render:
                mp.solutions.drawing_utils.draw_landmarks(view, hand, mp.solutions.hands.HAND_CONNECTIONS)
            pts = gestures.landmarks_to_points(hand.landmark, w, h)
            gesture = self.classify(pts)
            tip = (int(pts[gestures.INDEX_TIP][0]), int(pts[gestures.INDEX_TIP][1]))

            if gesture == "select":                      # pinch over the colour bar to pick a colour
                if tip[1] < self.bar_h:
                    self.slot = min(int(tip[0] / w * len(SLOT_NAMES)), len(SLOT_NAMES) - 1)
                self.prev = None
            elif gesture == "resize":                    # open hand: thumb-to-little distance sets brush size
                d = float(np.linalg.norm(pts[gestures.THUMB_TIP] - pts[gestures.LITTLE_TIP]))
                self.brush = int(np.interp(d, [40, 200], [2, 25]))
                self.prev = None
            elif gesture == "draw" and tip[1] > self.bar_h:   # index finger up: draw with smoothing
                if self.prev is None:
                    self.prev = tip
                    self._begin()
                else:
                    self._touch()
                    sx = int(self.prev[0] + (tip[0] - self.prev[0]) * self.alpha)
                    sy = int(self.prev[1] + (tip[1] - self.prev[1]) * self.alpha)
                    self._mark(self.prev, (sx, sy), self.brush)
                    cv2.line(self.board, self.prev, (sx, sy), SLOT_COLORS[self.slot], self.brush)
                    self.prev = (sx, sy)
            elif gesture == "erase":
                if self._last_gesture != "erase":
                    self._begin()
                self._touch()
                self._mark(tip, tip, 30)
                cv2.circle(self.board, tip, 30, (0, 0, 0), -1)
                self.prev = None
            else:                                        # pause / none / finger inside the colour bar
                self.prev = None
        else:
            self.prev = None

        self._last_gesture = gesture
        now = time.time()
        self._fps = 0.9 * self._fps + 0.1 / max(now - self._last, 1e-6)
        self._last = now
        board_view = None
        if render:
            mask = self.board.any(axis=2)
            view[mask] = self.board[mask]
            view[:self.bar_h] = self.bars[self.slot]
            board_view = self.make_board_view()
            if tip is not None:
                cv2.circle(view, tip, 6, (255, 255, 255), 2)
            status = f"{gesture} | brush {self.brush} | {self._fps:.0f} FPS" + (" | LOW-LIGHT BOOST" if boosted else "")
            cv2.putText(view, status, (10, self.bar_h + 25), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0, 255, 0), 2)
        points = [(int(x), int(y)) for x, y in pts] if found else None
        return FrameResult(view, board_view, gesture, found, boosted, self._fps, points, tip)

    # ---- helpers -------------------------------------------------------------------------------------
    def make_board_view(self):
        """The drawing with the colour bar on top (no camera picture)."""
        out = self.board.copy()
        out[:self.bar_h] = self.bars[self.slot]
        return out

    def clear(self):
        """Wipe the board. Undo brings it back."""
        if self.board.any():
            self._begin()
            self._touch()
        self.board[:] = 0
        self.rev += 1
        self.dirty_all = True
        self.prev = self.pen_prev = None

    def has_ink(self):
        return bool(self.board.any())

    def drawing_image(self):
        """The drawing on a white background (BGR), ready to save."""
        out = np.full_like(self.board, 255)
        mask = self.board.any(axis=2)
        out[mask] = self.board[mask]
        return out

    def close(self):
        self.hands.close()
