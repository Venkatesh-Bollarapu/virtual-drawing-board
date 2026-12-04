"""Record your own hand-gesture samples to train a gesture classifier.

Run:  python collect_gestures.py
Keys: 0-5 choose gesture | SPACE start/stop recording | q quit
Each time you press SPACE to start, a new 'session' id is stored. train_gesture_model.py keeps whole sessions
together when splitting train/validation, so validation accuracy is honest (frames from one recording are
nearly identical and would otherwise leak between train and validation).

Tips: record at least 3 separate sessions per gesture, move your hand around, change distance and tilt,
and record some sessions in dim light too (--lowlight auto).
"""
import argparse
import csv
import time
from pathlib import Path

import cv2
import mediapipe as mp
import numpy as np

import gestures
import lowlight

ROOT = Path(__file__).resolve().parent
CSV_PATH = ROOT / "data" / "gestures.csv"
SAMPLE_EVERY = 0.1  # seconds between saved samples (about 10 per second)


def existing_counts():
    counts = {g: 0 for g in gestures.GESTURES}
    if CSV_PATH.exists():
        with open(CSV_PATH, newline="") as f:
            for row in csv.DictReader(f):
                counts[row["label"]] = counts.get(row["label"], 0) + 1
    return counts


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--camera", type=int, default=0)
    ap.add_argument("--lowlight", choices=["auto", "on", "off"], default="auto")
    ap.add_argument("--no-flip", action="store_true")
    args = ap.parse_args()
    if not hasattr(mp, "solutions"):
        raise SystemExit("Needs mediapipe==0.10.21 - run: pip install -r requirements.txt")

    CSV_PATH.parent.mkdir(exist_ok=True)
    new_file = not CSV_PATH.exists() or CSV_PATH.stat().st_size == 0
    out = open(CSV_PATH, "a", newline="")
    writer = csv.writer(out)
    if new_file:
        writer.writerow(["session", "label"] + [f"f{i}" for i in range(42)])

    counts = existing_counts()
    mp_hands, mp_draw = mp.solutions.hands, mp.solutions.drawing_utils
    hands = mp_hands.Hands(max_num_hands=1, min_detection_confidence=0.6, min_tracking_confidence=0.6)
    cap = cv2.VideoCapture(args.camera)
    current, recording, session, last_saved = 1, False, 0, 0.0

    while cap.isOpened():
        ok, frame = cap.read()
        if not ok:
            break
        if not args.no_flip:
            frame = cv2.flip(frame, 1)
        frame, _ = lowlight.auto_enhance(frame, args.lowlight)
        h, w = frame.shape[:2]
        res = hands.process(cv2.cvtColor(frame, cv2.COLOR_BGR2RGB))
        if res.multi_hand_landmarks:
            hand = res.multi_hand_landmarks[0]
            mp_draw.draw_landmarks(frame, hand, mp_hands.HAND_CONNECTIONS)
            now = time.time()
            if recording and now - last_saved >= SAMPLE_EVERY:
                pts = gestures.landmarks_to_points(hand.landmark, w, h)
                label = gestures.GESTURES[current]
                writer.writerow([session, label] + [f"{v:.5f}" for v in gestures.features(pts)])
                counts[label] = counts.get(label, 0) + 1
                last_saved = now

        label = gestures.GESTURES[current]
        color = (0, 0, 255) if recording else (0, 255, 0)
        cv2.putText(frame, f"[{current}] {label}  {'RECORDING' if recording else 'paused'}  samples: {counts.get(label, 0)}",
                    (10, 30), cv2.FONT_HERSHEY_SIMPLEX, 0.7, color, 2)
        cv2.putText(frame, "0-5 gesture | SPACE record | q quit", (10, h - 12),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.55, (255, 255, 255), 1)
        cv2.imshow("collect gestures", frame)

        key = cv2.waitKey(1) & 0xFF
        if key == ord("q"):
            break
        if key == ord(" "):
            recording = not recording
            if recording:
                session = int(time.time())
        if ord("0") <= key <= ord("5"):
            current, recording = key - ord("0"), False

    out.close()
    cap.release()
    hands.close()
    cv2.destroyAllWindows()
    print("samples per gesture:", counts)


if __name__ == "__main__":
    main()
