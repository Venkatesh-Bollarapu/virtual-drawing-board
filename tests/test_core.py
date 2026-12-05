"""Basic unit tests (no camera needed).  Run:  python -m unittest discover -s tests -v"""
import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.path.insert(0, str(Path(__file__).resolve().parent))

import gestures  # noqa: E402
import lowlight  # noqa: E402
from synthetic_hand import make_hand, to_pixels  # noqa: E402


class TestGestures(unittest.TestCase):
    def test_rules_recognise_every_gesture(self):
        for g in gestures.GESTURES:
            self.assertEqual(gestures.rule_classify(make_hand(g)), g)

    def test_rules_ignore_position_size_and_rotation(self):
        for g in gestures.GESTURES:
            for angle in (-25, 0, 25):
                pts = to_pixels(make_hand(g), scale=70, center=(200, 150), angle_deg=angle)
                self.assertEqual(gestures.rule_classify(pts.astype(np.float32)), g, (g, angle))

    def test_features_are_wrist_relative_and_scale_free(self):
        a = gestures.features(to_pixels(make_hand("draw"), scale=60, center=(50, 50)).astype(np.float32))
        b = gestures.features(to_pixels(make_hand("draw"), scale=150, center=(400, 300)).astype(np.float32))
        self.assertEqual(a.shape, (42,))
        np.testing.assert_allclose(a, b, atol=1e-4)


class TestLowLight(unittest.TestCase):
    def setUp(self):
        rng = np.random.default_rng(0)
        self.frame = (rng.random((120, 160, 3)) * 255).astype(np.uint8)

    def test_darken_reduces_brightness(self):
        dark = lowlight.darken(self.frame, 0.2)
        self.assertLess(lowlight.mean_brightness(dark), 0.3 * lowlight.mean_brightness(self.frame))

    def test_enhance_brightens_dark_frame(self):
        dark = lowlight.darken(self.frame, 0.15)
        self.assertGreater(lowlight.mean_brightness(lowlight.enhance(dark)), 2 * lowlight.mean_brightness(dark))

    def test_auto_mode_only_touches_dark_frames(self):
        _, applied = lowlight.auto_enhance(self.frame, "auto")
        self.assertFalse(applied)
        _, applied = lowlight.auto_enhance(lowlight.darken(self.frame, 0.1), "auto")
        self.assertTrue(applied)
        _, applied = lowlight.auto_enhance(self.frame, "off")
        self.assertFalse(applied)

    def test_gentle_boost_is_milder_than_the_full_boost(self):
        dark = lowlight.darken(self.frame, 0.1)
        gentle, full = lowlight.enhance(dark, method="gentle"), lowlight.enhance(dark, method="full")
        self.assertGreater(lowlight.mean_brightness(gentle), lowlight.mean_brightness(dark))
        self.assertLess(lowlight.mean_brightness(gentle), lowlight.mean_brightness(full))
        _, applied = lowlight.auto_enhance(dark, "auto", method="gentle")
        self.assertTrue(applied)


if __name__ == "__main__":
    unittest.main()
