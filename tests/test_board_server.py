"""Tests for the drawing-board web API. They need no camera and no real hand: a fake MediaPipe returns the landmarks of a
synthetic hand (tests/synthetic_hand.py), so the whole server path (gesture rules, drawing, per-visitor boards) is run.
Skipped if the server libraries (fastapi, httpx) are not installed."""
import io
import sys
import unittest
from pathlib import Path
from unittest import mock

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
sys.path.insert(0, str(HERE))
try:
    import cv2
    from fastapi.testclient import TestClient
    import board_server as bs
except Exception as exc:  # noqa: BLE001 - optional libraries not installed
    raise unittest.SkipTest(f"server libraries not available: {exc}")
from synthetic_hand import make_hand, to_pixels  # noqa: E402

W, H = 640, 480


class _LM:
    def __init__(self, x, y):
        self.x, self.y = x, y


class _Result:
    def __init__(self, hand):
        self.multi_hand_landmarks = [hand] if hand else None


class FakeHands:
    """Stands in for MediaPipe: `script` is the hand to report ((gesture, tip_xy)) or None for 'no hand'."""
    script = None

    def __init__(self, *a, **k):
        pass

    def process(self, rgb):
        if FakeHands.script is None:
            return _Result(None)
        gesture, tip = FakeHands.script
        rel = make_hand(gesture)
        pts = to_pixels(rel, scale=100, center=np.array(tip) - 100 * rel[8])
        hand = type("Hand", (), {})()
        hand.landmark = [_LM(x / W, y / H) for x, y in pts]
        return _Result(hand)

    def close(self):
        pass


def jpeg(value=120):
    ok, buf = cv2.imencode(".jpg", np.full((H, W, 3), value, np.uint8))
    return ("f.jpg", buf.tobytes(), "image/jpeg")


class TestBoardApi(unittest.TestCase):
    def setUp(self):
        self.patch = mock.patch.object(bs.mp.solutions.hands, "Hands", FakeHands)
        self.patch.start()
        bs.BOARDS.clear()
        bs._shared = None
        FakeHands.script = None
        self.c = TestClient(bs.app)

    def tearDown(self):
        self.patch.stop()
        bs.BOARDS.clear()
        bs._shared = None

    def frame(self, client="a", **data):
        r = self.c.post("/api/frame", files={"image": jpeg()}, data={"client": client, **data})
        self.assertEqual(r.status_code, 200, r.text)
        return r.json()

    def test_health(self):
        h = self.c.get("/api/health").json()
        self.assertTrue(h["ok"])
        self.assertEqual(h["engine"], "python")

    def test_no_hand_gives_a_board_once_and_then_nothing_new(self):
        a = self.frame()
        self.assertFalse(a["handFound"])
        self.assertTrue(a["board"].startswith("data:image/png;base64,"))     # the colour bar
        b = self.frame(ver=a["ver"])
        self.assertIsNone(b["board"])                                          # unchanged -> not sent again

    def test_pointing_finger_draws_and_the_board_changes(self):
        first = self.frame()
        FakeHands.script = ("draw", (100, 250))
        self.frame()
        FakeHands.script = ("draw", (300, 250))
        r = self.frame(ver=first["ver"])
        self.assertEqual(r["gesture"], "draw")
        self.assertTrue(r["handFound"])
        self.assertEqual(len(r["points"]), 21)
        self.assertIsNotNone(r["board"])                                       # ink was added
        self.assertNotEqual(r["ver"], first["ver"])

    def test_save_needs_ink_and_returns_a_png_with_white_background(self):
        self.frame()
        self.assertEqual(self.c.get("/api/save", params={"client": "a"}).status_code, 400)
        FakeHands.script = ("draw", (100, 250))
        self.frame()
        FakeHands.script = ("draw", (400, 250))
        self.frame()
        r = self.c.get("/api/save", params={"client": "a"})
        self.assertEqual(r.status_code, 200)
        img = cv2.imdecode(np.frombuffer(r.content, np.uint8), cv2.IMREAD_COLOR)
        self.assertEqual(img.shape, (H, W, 3))
        self.assertTrue((img[400, 5] == 255).all())                            # empty places are white

    def test_clear_removes_the_drawing(self):
        FakeHands.script = ("draw", (100, 250))
        self.frame()
        FakeHands.script = ("draw", (400, 250))
        self.frame()
        self.assertEqual(self.c.get("/api/save", params={"client": "a"}).status_code, 200)
        self.c.post("/api/clear", data={"client": "a"})
        self.assertEqual(self.c.get("/api/save", params={"client": "a"}).status_code, 400)

    def test_every_visitor_has_a_private_board(self):
        FakeHands.script = ("draw", (100, 250))
        self.frame("alice")
        FakeHands.script = ("draw", (400, 250))
        self.frame("alice")
        FakeHands.script = None
        self.frame("bob")
        self.assertEqual(self.c.get("/api/save", params={"client": "alice"}).status_code, 200)
        self.assertEqual(self.c.get("/api/save", params={"client": "bob"}).status_code, 400)

    def test_only_a_few_boards_are_kept(self):
        for i in range(bs.MAX_BOARDS + 3):
            self.frame(f"user{i}")
        self.assertLessEqual(len(bs.BOARDS), bs.MAX_BOARDS)
        self.assertIn(f"user{bs.MAX_BOARDS + 2}", bs.BOARDS)                  # the newest is kept

    def test_colour_and_brush_can_be_set_from_the_page(self):
        r = self.frame(slot="2", brush="14")
        self.assertEqual((r["slot"], r["brush"]), (2, 14))
        r = self.frame()                                                       # no new request: stays
        self.assertEqual((r["slot"], r["brush"]), (2, 14))

    def test_bad_input_is_refused(self):
        r = self.c.post("/api/frame", files={"image": ("f.jpg", b"not an image", "image/jpeg")}, data={"client": "a"})
        self.assertEqual(r.status_code, 400)
        r = self.c.post("/api/frame", files={"image": jpeg()}, data={"client": "a", "lowlight_mode": "sometimes"})
        self.assertEqual(r.status_code, 400)

    def test_low_light_boost_is_reported_for_dark_pictures(self):
        r = self.c.post("/api/frame", files={"image": jpeg(20)}, data={"client": "a", "lowlight_mode": "auto"}).json()
        self.assertTrue(r["boosted"])
        r = self.c.post("/api/frame", files={"image": jpeg(20)}, data={"client": "a", "lowlight_mode": "off"}).json()
        self.assertFalse(r["boosted"])

    def test_hand_check_for_a_single_picture(self):
        r = self.c.post("/api/detect", files={"image": jpeg()}).json()
        self.assertFalse(r["handFound"])
        FakeHands.script = ("draw", (300, 250))
        r = self.c.post("/api/detect", files={"image": jpeg()}).json()
        self.assertTrue(r["handFound"])
        self.assertEqual(len(r["points"]), 21)

    def test_lab_counts_only_frames_with_a_hand_at_full_brightness(self):
        FakeHands.script = ("pause", (320, 250))
        files = [("frames", jpeg(150)) for _ in range(4)]
        r = self.c.post("/api/lab", files=files).json()
        self.assertEqual((r["framesCaptured"], r["framesUsable"]), (4, 4))
        self.assertEqual([row["level"] for row in r["rows"]], list(bs.LAB_LEVELS))
        self.assertEqual(r["rows"][0]["rates"]["none"], 1.0)
        FakeHands.script = None
        r = self.c.post("/api/lab", files=files).json()
        self.assertEqual(r["framesUsable"], 0)

    # ---- things the old JavaScript site could do, now done by Python: undo, mouse drawing, boost strength ----------
    def pen(self, points, client="a", start=False, end=False, ver=""):
        import json
        r = self.c.post("/api/pen", data={"client": client, "points": json.dumps(points), "start": str(start).lower(),
                                           "end": str(end).lower(), "ver": ver})
        self.assertEqual(r.status_code, 200, r.text)
        return r.json()

    def saved(self, client="a"):
        r = self.c.get("/api/save", params={"client": client})
        return None if r.status_code != 200 else cv2.imdecode(np.frombuffer(r.content, np.uint8), cv2.IMREAD_COLOR)

    def test_the_board_can_be_fetched_without_a_camera(self):
        r = self.c.get("/api/board", params={"client": "a"}).json()
        self.assertTrue(r["board"].startswith("data:image/png;base64,"))
        self.assertEqual((r["slot"], r["brush"], r["barHeight"], r["canUndo"]), (0, 6, 96, False))
        self.assertIsNone(self.c.get("/api/board", params={"client": "a", "ver": r["ver"]}).json()["board"])

    def test_mouse_drawing_makes_a_line_in_the_chosen_colour(self):
        r = self.pen([[100, 250], [200, 250], [300, 250]], start=True, end=True)
        self.assertIsNotNone(r["board"])
        self.assertTrue(r["canUndo"])
        img = self.saved()
        self.assertTrue((img[250, 200] == (255, 0, 0)).all())                  # blue (BGR)
        self.assertTrue((img[400, 200] == 255).all())                          # elsewhere still white
        self.c.post("/api/tool", data={"client": "a", "slot": "1"})
        self.pen([[100, 300], [300, 300]], start=True, end=True)
        self.assertTrue((self.saved()[300, 200] == (203, 192, 255)).all())     # pink

    def test_mouse_ignores_the_colour_bar_and_keeps_inside_the_board(self):
        r = self.pen([[100, 30], [200, 30]], start=True, end=True)             # inside the bar (top 96 px)
        self.assertFalse(r["canUndo"])
        self.assertIsNone(self.saved())
        self.pen([[-50, 200], [5000, 200]], start=True, end=True)              # far outside: clipped, not an error
        self.assertIsNotNone(self.saved())

    def test_a_stroke_can_arrive_in_several_pieces(self):
        self.pen([[100, 250]], start=True)
        self.pen([[200, 250]])
        self.pen([[300, 250]], end=True)
        img = self.saved()
        self.assertTrue((img[250, 150] == (255, 0, 0)).all() and (img[250, 250] == (255, 0, 0)).all())

    def test_eraser_rubs_out_ink(self):
        self.pen([[100, 250], [400, 250]], start=True, end=True)
        self.c.post("/api/tool", data={"client": "a", "slot": "3", "brush": "10"})
        self.pen([[200, 250], [300, 250]], start=True, end=True)
        img = self.saved()
        self.assertTrue((img[250, 250] == 255).all())                          # rubbed out
        self.assertTrue((img[250, 150] == (255, 0, 0)).all())                  # the rest is still there

    def test_undo_takes_back_one_stroke_at_a_time(self):
        self.pen([[100, 200], [300, 200]], start=True, end=True)
        self.pen([[100, 300], [300, 300]], start=True, end=True)
        r = self.c.post("/api/undo", data={"client": "a"}).json()
        self.assertTrue(r["undone"])
        img = self.saved()
        self.assertTrue((img[300, 200] == 255).all())                          # second stroke gone
        self.assertTrue((img[200, 200] == (255, 0, 0)).all())                  # first stroke still there
        r = self.c.post("/api/undo", data={"client": "a"}).json()
        self.assertTrue(r["undone"])
        self.assertFalse(r["canUndo"])
        self.assertIsNone(self.saved())
        self.assertFalse(self.c.post("/api/undo", data={"client": "a"}).json()["undone"])   # nothing left: no error

    def test_undo_brings_back_a_cleared_board(self):
        self.pen([[100, 200], [300, 200]], start=True, end=True)
        self.c.post("/api/clear", data={"client": "a"})
        self.assertIsNone(self.saved())
        self.c.post("/api/undo", data={"client": "a"})
        self.assertIsNotNone(self.saved())

    def test_a_hand_stroke_is_one_undo_step(self):
        FakeHands.script = ("draw", (100, 250))
        for x in (100, 200, 300, 400):
            FakeHands.script = ("draw", (x, 250))
            self.frame()
        self.assertIsNotNone(self.saved())
        FakeHands.script = None
        self.frame()
        self.assertTrue(self.c.post("/api/undo", data={"client": "a"}).json()["undone"])
        self.assertIsNone(self.saved())                                        # the whole line went in one undo

    def test_erasing_with_the_hand_can_be_undone(self):
        self.pen([[100, 250], [400, 250]], start=True, end=True)
        FakeHands.script = ("erase", (250, 250))
        self.frame()
        self.frame()
        FakeHands.script = None
        self.frame()
        self.assertTrue((self.saved()[250, 250] == 255).all())
        self.c.post("/api/undo", data={"client": "a"})
        self.assertTrue((self.saved()[250, 250] == (255, 0, 0)).all())

    def test_boards_do_not_share_undo_or_mouse_lines(self):
        self.pen([[100, 200], [300, 200]], client="alice", start=True, end=True)
        self.assertIsNone(self.saved("bob"))
        self.assertFalse(self.c.post("/api/undo", data={"client": "bob"}).json()["undone"])
        self.assertIsNotNone(self.saved("alice"))

    def test_bad_mouse_points_are_refused(self):
        r = self.c.post("/api/pen", data={"client": "a", "points": "not json"})
        self.assertEqual(r.status_code, 400)

    def test_boost_strength_can_be_chosen_and_checked(self):
        for m in ("gentle", "full"):
            r = self.c.post("/api/frame", files={"image": jpeg(20)}, data={"client": "a", "lowlight_method": m}).json()
            self.assertTrue(r["boosted"])
        r = self.c.post("/api/frame", files={"image": jpeg(20)}, data={"client": "a", "lowlight_method": "huge"})
        self.assertEqual(r.status_code, 400)

    def test_lab_reports_no_boost_gentle_and_strong(self):
        FakeHands.script = ("pause", (320, 250))
        r = self.c.post("/api/lab", files=[("frames", jpeg(150)) for _ in range(3)]).json()
        self.assertEqual([v["id"] for v in r["variants"]], ["none", "gentle", "full"])
        self.assertEqual(set(r["rows"][0]["rates"]), {"none", "gentle", "full"})


    # ---- the page is only sent what changed (a small box) so strokes stay quick on a slow server --------------------------
    def test_after_the_first_full_picture_only_the_changed_box_is_sent(self):
        first = self.c.get("/api/board", params={"client": "a"}).json()
        self.assertEqual(first["kind"], "full")
        r = self.pen([[100, 250], [140, 250]], start=True, end=True, ver=first["ver"])
        self.assertEqual((r["kind"], r["base"]), ("delta", first["ver"]))
        x0, y0, x1, y1 = r["rect"]
        self.assertTrue(x1 - x0 < 100 and y1 - y0 < 40, r["rect"])             # a short line: a small box, not 640x480
        self.assertLessEqual(x0, 100)
        self.assertGreaterEqual(x1, 140)
        again = self.c.get("/api/board", params={"client": "a", "ver": r["ver"]}).json()
        self.assertEqual((again["kind"], again["board"]), ("none", None))

    def test_a_page_that_missed_a_step_gets_the_whole_drawing(self):
        first = self.c.get("/api/board", params={"client": "a"}).json()
        self.pen([[100, 250], [140, 250]], start=True, end=True, ver=first["ver"])      # the page never saw this answer
        r = self.pen([[100, 300], [140, 300]], start=True, end=True, ver=first["ver"])
        self.assertEqual(r["kind"], "full")
        self.assertEqual(self.c.get("/api/board", params={"client": "a", "ver": ""}).json()["kind"], "full")

    def test_undo_and_clear_send_the_whole_drawing(self):
        first = self.pen([[100, 250], [300, 250]], start=True, end=True)
        for path in ("/api/undo", "/api/clear"):
            r = self.c.post(path, data={"client": "a", "ver": first["ver"]}).json()
            self.assertEqual(r["kind"], "full")
            first = r

    def test_changing_colour_does_not_resend_the_drawing(self):
        first = self.c.get("/api/board", params={"client": "a"}).json()
        r = self.c.post("/api/tool", data={"client": "a", "slot": "2", "ver": first["ver"]}).json()
        self.assertEqual((r["kind"], r["board"], r["slot"]), ("none", None, 2))

    def test_the_picture_sent_has_no_colour_bar(self):
        import base64
        r = self.c.get("/api/board", params={"client": "a"}).json()
        img = cv2.imdecode(np.frombuffer(base64.b64decode(r["board"].split(",", 1)[1]), np.uint8), cv2.IMREAD_UNCHANGED)
        self.assertEqual(img.shape[2], 4)
        self.assertEqual(int(img[:, :, 3].max()), 0)                           # nothing drawn yet: fully transparent, bar included


if __name__ == "__main__":
    unittest.main()
