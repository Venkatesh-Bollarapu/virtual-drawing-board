"""Fake 21-point hand skeletons for tests (no camera needed). Image coordinates: y grows downwards, fingers point up."""
import numpy as np

# finger -> (MCP landmark index, MCP position); hand size (wrist -> middle MCP) = 1
_MCP = {"index": (5, (-0.25, -0.95)), "middle": (9, (0.0, -1.0)),
        "ring": (13, (0.22, -0.95)), "little": (17, (0.42, -0.8))}
_UP = {  # which fingers are extended for each gesture
    "none": set(), "draw": {"index"}, "pause": {"index", "middle"}, "erase": {"index", "middle", "ring"},
    "resize": {"index", "middle", "ring", "little"}, "select": {"index"},
}


def make_hand(gesture, rng=None, jitter=0.0):
    """Return (21, 2) landmarks (hand size ~ 1, wrist at origin) for a gesture."""
    p = np.zeros((21, 2))
    for name, (base, mcp) in _MCP.items():
        mcp = np.array(mcp)
        p[base] = mcp
        if name in _UP[gesture]:
            p[base + 1] = mcp + (0, -0.4); p[base + 2] = mcp + (0, -0.65); p[base + 3] = mcp + (0, -0.85)
        else:  # folded: tip curls back towards the palm
            p[base + 1] = mcp + (0, -0.3); p[base + 2] = mcp + (0, -0.12); p[base + 3] = mcp + (0, 0.0)
    p[1], p[2], p[3] = (-0.3, -0.2), (-0.45, -0.35), (-0.55, -0.5)
    if gesture == "resize":
        p[4] = (-0.85, -0.75)                      # thumb out wide
    elif gesture == "select":
        p[4] = p[8] + (-0.05, 0.05)                # thumb touching index tip (pinch)
    else:
        p[4] = (0.0, -0.35)                        # thumb tucked across the palm
    if rng is not None and jitter > 0:
        p = p + rng.normal(0, jitter, p.shape)
    return p


def to_pixels(hand, scale=120.0, center=(320.0, 300.0), angle_deg=0.0):
    a = np.deg2rad(angle_deg)
    r = np.array([[np.cos(a), -np.sin(a)], [np.sin(a), np.cos(a)]])
    return (hand @ r.T) * scale + np.array(center)
