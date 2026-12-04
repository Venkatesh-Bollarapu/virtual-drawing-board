"""Low-light benchmark logic (used by eval_lowlight.py and by the web app)."""
from pathlib import Path

import cv2
import mediapipe as mp
import numpy as np

import lowlight

VIDEO_EXT = {".mp4", ".avi", ".mov", ".mkv", ".webm"}
IMAGE_EXT = {".jpg", ".jpeg", ".png", ".bmp"}


def load_frames(source, max_frames=120):
    """source: video file, image file, or folder of images (path). Returns a list of BGR frames."""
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
        raise ValueError(f"No frames could be read from {source}")
    return frames


def run_benchmark(frames, factors=(1.0, 0.5, 0.3, 0.15, 0.08), noise=4.0, det_conf=0.7, progress=None):
    """For every brightness factor: % of frames where a hand is found without / with the low-light boost.
    progress(fraction, text) is called after each factor (optional)."""
    rng = np.random.default_rng(0)
    hands = mp.solutions.hands.Hands(static_image_mode=True, max_num_hands=1, min_detection_confidence=det_conf)

    def found(img):
        return bool(hands.process(cv2.cvtColor(img, cv2.COLOR_BGR2RGB)).multi_hand_landmarks)

    rows = []
    try:
        for i, f in enumerate(factors):
            raw_hits = boost_hits = 0
            bright = []
            for fr in frames:
                dark = lowlight.darken(fr, f, noise, rng)
                bright.append(lowlight.mean_brightness(dark))
                raw_hits += found(dark)
                boost_hits += found(lowlight.auto_enhance(dark, "auto")[0])  # same rule as the app
            n = len(frames)
            rows.append({"brightness_factor": f, "mean_brightness": round(float(np.mean(bright)), 1), "frames": n,
                         "detected_without_boost_%": round(100 * raw_hits / n, 1),
                         "detected_with_boost_%": round(100 * boost_hits / n, 1)})
            if progress:
                progress((i + 1) / len(factors), f"brightness x{f} done")
    finally:
        hands.close()
    return rows


def rows_to_markdown(rows):
    md = ["| brightness factor | mean brightness (0-255) | frames | detected without boost | detected with boost |",
          "|---|---|---|---|---|"]
    for r in rows:
        md.append(f"| {r['brightness_factor']} | {r['mean_brightness']} | {r['frames']} | "
                  f"{r['detected_without_boost_%']}% | {r['detected_with_boost_%']}% |")
    return "\n".join(md) + "\n"
