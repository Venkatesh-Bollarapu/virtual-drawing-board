"""Drawing-board engine: one camera frame in -> annotated frame out.

The desktop app (gesture_drawing_board.py) and the web app (app.py) both use this class, so they behave the same.
"""
import time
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


class DrawingBoard:
    """Settings (alpha, lowlight_mode, flip, model) can be changed at any time."""

    def __init__(self, width=640, height=480, alpha=0.5, lowlight_mode="auto", model=None,
                 det_conf=0.7, flip=True):
        if not hasattr(mp, "solutions"):
            raise RuntimeError("This project needs mediapipe==0.10.21 (newer versions removed mp.solutions). "
                               "Run: pip install -r requirements.txt")
        self.width, self.height = int(width), int(height)
        self.alpha, self.lowlight_mode, self.flip, self.model = alpha, lowlight_mode, flip, model
        self.hands = mp.solutions.hands.Hands(max_num_hands=1, min_detection_confidence=det_conf,
                                              min_tracking_confidence=det_conf)
        self.bar_h = int(0.2 * self.height)
        self.bars = load_bars(self.width, self.bar_h)
        self.board = np.zeros((self.height, self.width, 3), dtype=np.uint8)
        self.slot, self.brush, self.prev = 0, 6, None
        self._fps, self._last = 0.0, time.time()

    # ---- gesture -> action -------------------------------------------------------------------------
    def classify(self, pts):
        if self.model is None:
            return gestures.rule_classify(pts)
        label, prob = self.model.predict(gestures.features(pts))
        return label if prob >= MIN_MODEL_CONFIDENCE else "none"

    def process(self, frame_bgr, draw_landmarks=True):
        frame = frame_bgr
        if frame.shape[1] != self.width or frame.shape[0] != self.height:
            frame = cv2.resize(frame, (self.width, self.height))
        if self.flip:
            frame = cv2.flip(frame, 1)  # mirror view so left/right feels natural
        frame, boosted = lowlight.auto_enhance(frame, self.lowlight_mode)

        results = self.hands.process(cv2.cvtColor(frame, cv2.COLOR_BGR2RGB))
        view = frame.copy()
        gesture, tip, found = "none", None, False
        w, h = self.width, self.height

        if results.multi_hand_landmarks:
            found = True
            hand = results.multi_hand_landmarks[0]
            if draw_landmarks:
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
                else:
                    sx = int(self.prev[0] + (tip[0] - self.prev[0]) * self.alpha)
                    sy = int(self.prev[1] + (tip[1] - self.prev[1]) * self.alpha)
                    cv2.line(self.board, self.prev, (sx, sy), SLOT_COLORS[self.slot], self.brush)
                    self.prev = (sx, sy)
            elif gesture == "erase":
                cv2.circle(self.board, tip, 30, (0, 0, 0), -1)
                self.prev = None
            else:                                        # pause / none / finger inside the colour bar
                self.prev = None
        else:
            self.prev = None

        mask = self.board.any(axis=2)
        view[mask] = self.board[mask]
        view[:self.bar_h] = self.bars[self.slot]
        board_view = self.board.copy()
        board_view[:self.bar_h] = self.bars[self.slot]
        if tip is not None:
            cv2.circle(view, tip, 6, (255, 255, 255), 2)

        now = time.time()
        self._fps = 0.9 * self._fps + 0.1 / max(now - self._last, 1e-6)
        self._last = now
        status = f"{gesture} | brush {self.brush} | {self._fps:.0f} FPS" + (" | LOW-LIGHT BOOST" if boosted else "")
        cv2.putText(view, status, (10, self.bar_h + 25), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0, 255, 0), 2)
        return FrameResult(view, board_view, gesture, found, boosted, self._fps)

    # ---- helpers -------------------------------------------------------------------------------------
    def clear(self):
        self.board[:] = 0
        self.prev = None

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
