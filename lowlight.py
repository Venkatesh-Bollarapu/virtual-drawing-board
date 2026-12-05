"""Low-light helpers: decide whether a frame is dark and brighten it before detection.

Three cheap OpenCV steps, all fast enough for a live webcam:
  0. Light blur (only for very dark frames) - dark webcam frames are full of sensor noise, and brightening
     amplifies that noise until the detector no longer finds anything. Blurring first removes it.
  1. Gamma correction  - lifts the overall brightness towards a target level.
  2. CLAHE on the L channel - restores local contrast so edges (fingers, faces) are visible again.
"""
import cv2
import numpy as np

_CLAHE = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))
DENOISE_BELOW = 70.0  # frames darker than this are blurred a little before being brightened


def mean_brightness(frame_bgr):
    """Average grey level of the frame, 0 (black) to 255 (white)."""
    return float(cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2GRAY).mean())


def is_dark(frame_bgr, threshold=90.0):
    return mean_brightness(frame_bgr) < threshold


def enhance(frame_bgr, target=110.0, method="full"):
    """Brighten a dim frame (denoise if very dark, gamma towards `target` mean brightness, then CLAHE).

    method "full" does all three steps. method "gentle" stops after the gamma step (and never brightens by more
    than gamma 0.5), because stretching the contrast of a very noisy dark picture can make detection worse."""
    mean = max(mean_brightness(frame_bgr), 1.0)
    if mean < DENOISE_BELOW:
        frame_bgr = cv2.GaussianBlur(frame_bgr, (5, 5), 0)
    if mean >= target:
        gamma = 1.0
    else:
        # gamma < 1 brightens; chosen so that the current mean maps to `target`
        gamma = float(np.clip(np.log(target / 255.0) / np.log(mean / 255.0), 0.5 if method == "gentle" else 0.3, 1.0))
    lut = (255.0 * (np.arange(256) / 255.0) ** gamma).astype(np.uint8)
    out = cv2.LUT(frame_bgr, lut)
    if method == "gentle":
        return out
    l, a, b = cv2.split(cv2.cvtColor(out, cv2.COLOR_BGR2LAB))
    out = cv2.merge((_CLAHE.apply(l), a, b))
    return cv2.cvtColor(out, cv2.COLOR_LAB2BGR)


def auto_enhance(frame_bgr, mode="auto", threshold=90.0, method="full"):
    """mode: 'auto' (only when dark), 'on' (always) or 'off'. method: 'full' or 'gentle'. Returns (frame, was_enhanced)."""
    if mode == "off":
        return frame_bgr, False
    if mode == "on" or is_dark(frame_bgr, threshold):
        return enhance(frame_bgr, method=method), True
    return frame_bgr, False


def darken(frame_bgr, factor, noise_sigma=4.0, rng=None):
    """Simulate a dim room: scale brightness by `factor` and add sensor-like noise.
    Used by the evaluation script so you can measure low-light behaviour without turning the lights off."""
    if factor >= 1.0 and noise_sigma <= 0:
        return frame_bgr.copy()
    rng = rng or np.random.default_rng(0)
    out = frame_bgr.astype(np.float32) * factor
    if noise_sigma > 0 and factor < 1.0:
        out += rng.normal(0, noise_sigma, out.shape)
    return np.clip(out, 0, 255).astype(np.uint8)
