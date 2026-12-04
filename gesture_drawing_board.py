"""Virtual drawing board controlled by hand gestures (OpenCV + MediaPipe).

Run:  python gesture_drawing_board.py
Keys: q quit | c clear | s save the drawing to drawings/
"""
import argparse
import time
from datetime import datetime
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


def parse_args():
    p = argparse.ArgumentParser(description="Gesture-controlled virtual drawing board")
    p.add_argument("--camera", type=int, default=0)
    p.add_argument("--lowlight", choices=["auto", "on", "off"], default="auto",
                   help="brighten dark frames before hand detection (default: auto)")
    p.add_argument("--model", default=None, help="optional learned gesture model, e.g. models/gesture_model.npz")
    p.add_argument("--alpha", type=float, default=0.5, help="stroke smoothing 0-1 (lower = smoother but laggier)")
    p.add_argument("--det-conf", type=float, default=0.7, help="MediaPipe detection/tracking confidence")
    p.add_argument("--no-flip", action="store_true", help="do not mirror the camera image")
    return p.parse_args()


def load_bars(width, bar_height):
    bars = []
    for name in SLOT_NAMES:
        img = cv2.imread(str(ASSETS / f"{name}.png"))
        if img is None:
            raise FileNotFoundError(f"Missing {ASSETS / (name + '.png')}")
        bars.append(cv2.resize(img, (width, bar_height)))
    return bars


def main():
    args = parse_args()
    if not hasattr(mp, "solutions"):
        raise SystemExit("This project needs mediapipe==0.10.21 (newer versions removed mp.solutions). "
                         "Run: pip install -r requirements.txt")

    model = gestures.NumpyMLP(args.model) if args.model else None

    def classify(pts):
        if model is None:
            return gestures.rule_classify(pts)
        label, prob = model.predict(gestures.features(pts))
        return label if prob >= MIN_MODEL_CONFIDENCE else "none"

    mp_hands, mp_draw = mp.solutions.hands, mp.solutions.drawing_utils
    hands = mp_hands.Hands(max_num_hands=1,
                           min_detection_confidence=args.det_conf,
                           min_tracking_confidence=args.det_conf)

    cap = cv2.VideoCapture(args.camera)
    ok, frame = cap.read()
    if not ok:
        raise SystemExit("Could not read from the camera. Is it in use by another app?")
    h, w = frame.shape[:2]
    bar_h = int(0.2 * h)
    bars = load_bars(w, bar_h)
    board = np.zeros_like(frame)

    slot, brush, prev = 0, 6, None
    fps, last = 0.0, time.time()
    (ROOT / "drawings").mkdir(exist_ok=True)

    while cap.isOpened():
        ok, frame = cap.read()
        if not ok:
            break
        if not args.no_flip:
            frame = cv2.flip(frame, 1)  # mirror view so left/right feels natural

        frame, boosted = lowlight.auto_enhance(frame, args.lowlight)
        results = hands.process(cv2.cvtColor(frame, cv2.COLOR_BGR2RGB))
        view = frame.copy()
        gesture, tip = "none", None

        if results.multi_hand_landmarks:
            hand = results.multi_hand_landmarks[0]
            mp_draw.draw_landmarks(view, hand, mp_hands.HAND_CONNECTIONS)
            pts = gestures.landmarks_to_points(hand.landmark, w, h)
            gesture = classify(pts)
            tip = (int(pts[gestures.INDEX_TIP][0]), int(pts[gestures.INDEX_TIP][1]))

            if gesture == "select":                      # pinch over the colour bar to pick a colour
                if tip[1] < bar_h:
                    slot = min(int(tip[0] / w * len(SLOT_NAMES)), len(SLOT_NAMES) - 1)
                prev = None
            elif gesture == "resize":                    # open hand: thumb-to-little distance sets brush size
                d = float(np.linalg.norm(pts[gestures.THUMB_TIP] - pts[gestures.LITTLE_TIP]))
                brush = int(np.interp(d, [40, 200], [2, 25]))
                prev = None
            elif gesture == "draw" and tip[1] > bar_h:   # index finger up: draw with smoothing
                if prev is None:
                    prev = tip
                else:
                    sx = int(prev[0] + (tip[0] - prev[0]) * args.alpha)
                    sy = int(prev[1] + (tip[1] - prev[1]) * args.alpha)
                    cv2.line(board, prev, (sx, sy), SLOT_COLORS[slot], brush)
                    prev = (sx, sy)
            elif gesture == "erase":
                cv2.circle(board, tip, 30, (0, 0, 0), -1)
                prev = None
            else:                                        # pause / none / finger inside the colour bar
                prev = None
        else:
            prev = None

        # combine camera, drawing and colour bar
        mask = board.any(axis=2)
        view[mask] = board[mask]
        view[:bar_h] = bars[slot]
        board_view = board.copy()
        board_view[:bar_h] = bars[slot]
        if tip is not None:
            cv2.circle(view, tip, 6, (255, 255, 255), 2)

        now = time.time()
        fps = 0.9 * fps + 0.1 / max(now - last, 1e-6)
        last = now
        status = f"{gesture} | brush {brush} | {fps:.0f} FPS" + (" | LOW-LIGHT BOOST" if boosted else "")
        cv2.putText(view, status, (10, bar_h + 25), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0, 255, 0), 2)

        cv2.imshow("camera + drawing", view)
        cv2.imshow("board", board_view)
        key = cv2.waitKey(1) & 0xFF
        if key == ord("q"):
            break
        if key == ord("c"):
            board[:] = 0
        if key == ord("s"):
            out = np.full_like(board, 255)
            out[mask] = board[mask]
            path = ROOT / "drawings" / f"drawing_{datetime.now():%Y%m%d_%H%M%S}.png"
            cv2.imwrite(str(path), out)
            print("saved", path)

    cap.release()
    hands.close()
    cv2.destroyAllWindows()


if __name__ == "__main__":
    main()
