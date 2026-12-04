"""Hand-gesture logic shared by the app, the data collector and the trainer.

* Landmark helpers (MediaPipe gives 21 points per hand).
* A rule-based classifier (which fingers are up).
* A tiny NumPy MLP that runs a model trained with train_gesture_model.py (no PyTorch needed at runtime).
"""
import numpy as np

GESTURES = ["none", "draw", "pause", "erase", "resize", "select"]

WRIST, THUMB_TIP, INDEX_TIP, MIDDLE_MCP, LITTLE_TIP = 0, 4, 8, 9, 20
# (fingertip, PIP joint) for the four fingers
FINGER_JOINTS = {"index": (8, 6), "middle": (12, 10), "ring": (16, 14), "little": (20, 18)}
PINCH_RATIO = 0.5  # thumb-index distance below 0.5 x hand size counts as a pinch


def landmarks_to_points(landmarks, width, height):
    """MediaPipe normalised landmarks -> (21, 2) array in pixel coordinates (no aspect-ratio distortion)."""
    return np.array([[lm.x * width, lm.y * height] for lm in landmarks], dtype=np.float32)


def hand_size(pts):
    """Wrist -> middle-finger knuckle distance. Used to make everything independent of how close the hand is."""
    return float(np.linalg.norm(pts[MIDDLE_MCP] - pts[WRIST])) + 1e-6


def finger_states(pts):
    """A finger is 'up' when its tip is farther from the wrist than its middle joint.
    Unlike comparing y-coordinates, this still works when the hand is tilted or rotated."""
    wrist = pts[WRIST]
    return {
        name: bool(np.linalg.norm(pts[tip] - wrist) > np.linalg.norm(pts[pip] - wrist))
        for name, (tip, pip) in FINGER_JOINTS.items()
    }


def is_pinch(pts):
    return float(np.linalg.norm(pts[THUMB_TIP] - pts[INDEX_TIP])) < PINCH_RATIO * hand_size(pts)


def rule_classify(pts):
    f = finger_states(pts)
    if is_pinch(pts):
        return "select"
    if f["index"] and f["middle"] and f["ring"] and f["little"]:
        return "resize"
    if f["index"] and f["middle"] and f["ring"]:
        return "erase"
    if f["index"] and f["middle"]:
        return "pause"
    if f["index"] and not f["middle"] and not f["ring"]:
        return "draw"
    return "none"


def features(pts):
    """42 numbers: landmarks relative to the wrist and divided by hand size (position/size independent)."""
    return ((pts - pts[WRIST]) / hand_size(pts)).astype(np.float32).reshape(-1)


class NumpyMLP:
    """Forward pass of the 42 -> 64 -> 32 -> n_classes network saved by train_gesture_model.py."""

    def __init__(self, path):
        d = np.load(path, allow_pickle=False)
        self.layers = [(d[f"W{i}"], d[f"b{i}"]) for i in range(3)]
        self.classes = [str(c) for c in d["classes"]]

    def predict(self, x):
        h = np.asarray(x, dtype=np.float32)
        for i, (w, b) in enumerate(self.layers):
            h = h @ w + b
            if i < len(self.layers) - 1:
                h = np.maximum(h, 0)
        e = np.exp(h - h.max())
        p = e / e.sum()
        k = int(p.argmax())
        return self.classes[k], float(p[k])
