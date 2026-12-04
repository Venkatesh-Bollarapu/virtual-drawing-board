"""Measure how much the low-light boost helps hand detection.

You give it a short clip (or a folder of images) recorded in NORMAL light with your hand visible in every frame.
The script darkens each frame to several brightness levels (simulating a dim room, with sensor-like noise) and
reports the % of frames where MediaPipe still finds the hand - without and with the low-light boost.

Run:  python eval_lowlight.py --source my_hand_clip.mp4
      python eval_lowlight.py --source my_hand_photos/ --factors 1 0.5 0.3 0.15
Outputs: results/lowlight_hands.csv, results/lowlight_hands.md, results/lowlight_hands.png

Note: it counts a frame as 'detected' when a hand is found; it cannot check the landmarks are right. Also record a
real dim-room clip with your phone and pass it with --factors 1 to confirm the simulated result.
"""
import argparse
import csv
from pathlib import Path

import cv2
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import mediapipe as mp
import numpy as np

import lowlight

ROOT = Path(__file__).resolve().parent
VIDEO_EXT = {".mp4", ".avi", ".mov", ".mkv", ".webm"}
IMAGE_EXT = {".jpg", ".jpeg", ".png", ".bmp"}


def load_frames(source, max_frames):
    p = Path(source)
    if p.is_dir():
        files = sorted(f for f in p.iterdir() if f.suffix.lower() in IMAGE_EXT)
        frames = [cv2.imread(str(f)) for f in files[:max_frames]]
    elif p.suffix.lower() in IMAGE_EXT:
        frames = [cv2.imread(str(p))]
    else:
        cap = cv2.VideoCapture(str(p))
        total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
        picks = set(np.linspace(0, max(total - 1, 0), min(max_frames, max(total, 1))).astype(int).tolist())
        frames, i = [], 0
        while True:
            ok, fr = cap.read()
            if not ok:
                break
            if i in picks:
                frames.append(fr)
            i += 1
        cap.release()
    frames = [f for f in frames if f is not None]
    if not frames:
        raise SystemExit(f"No frames could be read from {source}")
    return frames


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--source", required=True, help="video file, image file, or folder of images")
    ap.add_argument("--max-frames", type=int, default=120)
    ap.add_argument("--factors", type=float, nargs="+", default=[1.0, 0.5, 0.3, 0.15, 0.08],
                    help="brightness multipliers (1.0 = original, 0.1 = very dark)")
    ap.add_argument("--noise", type=float, default=4.0, help="sensor-noise sigma added to darkened frames")
    ap.add_argument("--det-conf", type=float, default=0.7, help="same as the app's detection confidence")
    args = ap.parse_args()

    frames = load_frames(args.source, args.max_frames)
    rng = np.random.default_rng(0)
    hands = mp.solutions.hands.Hands(static_image_mode=True, max_num_hands=1, min_detection_confidence=args.det_conf)

    def found(img):
        return bool(hands.process(cv2.cvtColor(img, cv2.COLOR_BGR2RGB)).multi_hand_landmarks)

    rows = []
    for f in args.factors:
        raw_hits = boost_hits = 0
        bright = []
        for fr in frames:
            dark = lowlight.darken(fr, f, args.noise, rng)
            bright.append(lowlight.mean_brightness(dark))
            raw_hits += found(dark)
            boost_hits += found(lowlight.auto_enhance(dark, 'auto')[0])  # same rule as the app
        n = len(frames)
        rows.append({"brightness_factor": f, "mean_brightness": round(float(np.mean(bright)), 1), "frames": n,
                     "detected_without_boost_%": round(100 * raw_hits / n, 1),
                     "detected_with_boost_%": round(100 * boost_hits / n, 1)})
        print(rows[-1])
    hands.close()

    out = ROOT / "results"
    out.mkdir(exist_ok=True)
    with open(out / "lowlight_hands.csv", "w", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=rows[0].keys())
        w.writeheader()
        w.writerows(rows)
    md = ["| brightness factor | mean brightness (0-255) | frames | detected without boost | detected with boost |",
          "|---|---|---|---|---|"]
    for r in rows:
        md.append(f"| {r['brightness_factor']} | {r['mean_brightness']} | {r['frames']} | "
                  f"{r['detected_without_boost_%']}% | {r['detected_with_boost_%']}% |")
    (out / "lowlight_hands.md").write_text("\n".join(md) + "\n")

    x = np.arange(len(rows))
    plt.figure(figsize=(6.5, 4))
    plt.bar(x - 0.2, [r["detected_without_boost_%"] for r in rows], 0.4, label="without boost")
    plt.bar(x + 0.2, [r["detected_with_boost_%"] for r in rows], 0.4, label="with low-light boost")
    plt.xticks(x, [f"x{r['brightness_factor']}" for r in rows])
    plt.xlabel("brightness (1.0 = original, lower = darker)"); plt.ylabel("frames with hand detected (%)")
    plt.ylim(0, 105); plt.legend(); plt.tight_layout()
    plt.savefig(out / "lowlight_hands.png", dpi=150)
    print("\n" + "\n".join(md))
    print("saved results/lowlight_hands.[csv|md|png]")


if __name__ == "__main__":
    main()
