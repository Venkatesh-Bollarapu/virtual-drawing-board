"""Virtual drawing board controlled by hand gestures (OpenCV + MediaPipe).

Run:  python gesture_drawing_board.py
Keys: q quit | c clear | u undo | s save the drawing to drawings/
(The browser version lives in the web/ folder.)
"""
import argparse
from datetime import datetime
from pathlib import Path

import cv2

import gestures
from board_engine import DrawingBoard

ROOT = Path(__file__).resolve().parent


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


def main():
    args = parse_args()
    model = gestures.NumpyMLP(args.model) if args.model else None

    cap = cv2.VideoCapture(args.camera)
    ok, frame = cap.read()
    if not ok:
        raise SystemExit("Could not read from the camera. Is it in use by another app?")
    h, w = frame.shape[:2]
    board = DrawingBoard(w, h, alpha=args.alpha, lowlight_mode=args.lowlight, model=model,
                         det_conf=args.det_conf, flip=not args.no_flip)
    (ROOT / "drawings").mkdir(exist_ok=True)

    while cap.isOpened():
        ok, frame = cap.read()
        if not ok:
            break
        result = board.process(frame)
        cv2.imshow("camera + drawing", result.view)
        cv2.imshow("board", result.board_view)
        key = cv2.waitKey(1) & 0xFF
        if key == ord("q"):
            break
        if key == ord("c"):
            board.clear()
        if key == ord("u"):
            board.undo()
        if key == ord("s"):
            path = ROOT / "drawings" / f"drawing_{datetime.now():%Y%m%d_%H%M%S}.png"
            cv2.imwrite(str(path), board.drawing_image())
            print("saved", path)

    cap.release()
    board.close()
    cv2.destroyAllWindows()


if __name__ == "__main__":
    main()
