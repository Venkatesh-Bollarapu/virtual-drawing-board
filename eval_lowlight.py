"""Measure how much the low-light boost helps hand detection.

You give it a short clip (or a folder of images) recorded in NORMAL light with your hand visible in every frame.
The script darkens each frame to several brightness levels (simulating a dim room, with sensor-like noise) and
reports the % of frames where MediaPipe still finds the hand - without and with the low-light boost.

Run:  python eval_lowlight.py --source my_hand_clip.mp4
      python eval_lowlight.py --source my_hand_photos/ --factors 1 0.5 0.3 0.15
Outputs: results/lowlight_hands.csv, results/lowlight_hands.md, results/lowlight_hands.png
(The browser version has the same experiment: open the web studio and use the "Low-light lab" tab.)

Note: it counts a frame as 'detected' when a hand is found; it cannot check the landmarks are right. Also record a
real dim-room clip with your phone and pass it with --factors 1 to confirm the simulated result.
"""
import argparse
import csv
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

from benchmark import load_frames, rows_to_markdown, run_benchmark

ROOT = Path(__file__).resolve().parent


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--source", required=True, help="video file, image file, or folder of images")
    ap.add_argument("--max-frames", type=int, default=120)
    ap.add_argument("--factors", type=float, nargs="+", default=[1.0, 0.5, 0.3, 0.15, 0.08],
                    help="brightness multipliers (1.0 = original, 0.1 = very dark)")
    ap.add_argument("--noise", type=float, default=4.0, help="sensor-noise sigma added to darkened frames")
    ap.add_argument("--det-conf", type=float, default=0.7, help="same as the app's detection confidence")
    args = ap.parse_args()

    try:
        frames = load_frames(args.source, args.max_frames)
    except ValueError as exc:
        raise SystemExit(str(exc))
    rows = run_benchmark(frames, args.factors, args.noise, args.det_conf,
                         progress=lambda frac, text: print(f"[{frac:>4.0%}] {text}"))

    out = ROOT / "results"
    out.mkdir(exist_ok=True)
    with open(out / "lowlight_hands.csv", "w", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=rows[0].keys())
        w.writeheader()
        w.writerows(rows)
    md = rows_to_markdown(rows)
    (out / "lowlight_hands.md").write_text(md)

    x = np.arange(len(rows))
    plt.figure(figsize=(6.5, 4))
    plt.bar(x - 0.2, [r["detected_without_boost_%"] for r in rows], 0.4, label="without boost")
    plt.bar(x + 0.2, [r["detected_with_boost_%"] for r in rows], 0.4, label="with low-light boost")
    plt.xticks(x, [f"x{r['brightness_factor']}" for r in rows])
    plt.xlabel("brightness (1.0 = original, lower = darker)"); plt.ylabel("frames with hand detected (%)")
    plt.ylim(0, 105); plt.legend(); plt.tight_layout()
    plt.savefig(out / "lowlight_hands.png", dpi=150)
    print("\n" + md)
    print("saved results/lowlight_hands.[csv|md|png]")


if __name__ == "__main__":
    main()
