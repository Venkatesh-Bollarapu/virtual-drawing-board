# Gesture-Controlled Virtual Drawing Board

A touchless drawing app: draw, erase, pick colours and change the brush size using only hand gestures in front of a webcam. **Everything runs in Python** (OpenCV and MediaPipe). It comes in two forms that share the same code:

- **Desktop app** (`gesture_drawing_board.py`): the original app, plus an optional **gesture classifier you can train on your own hand** with PyTorch.
- **Web studio** (`board_server.py` + `web/`): a FastAPI server wraps the same `board_engine.py` and a React website shows the camera and the drawing. The website is only the screen: it sends camera pictures to the Python server and paints what comes back. Includes a landing page and a low-light lab that measures on your own camera.

**Live demo:** _add your link here after deploying (see "Put it online")_

## Features

- Real-time hand tracking with MediaPipe's 21-point hand landmark model
- Six gestures: draw, pause, erase, resize brush, select colour, none
- Smooth strokes (exponential smoothing of the fingertip path, `--alpha`)
- Brush size set by the thumb-to-little-finger distance, mapped onto a clamped range (2-25 px)
- Colour bar (blue / pink / green / eraser) selected with a pinch
- **Low-light mode** - dark frames are denoised, brightened and contrast-corrected before detection
- **Learned gestures (optional)** - record your own samples, train a small neural network, plug it in with `--model`
- Save the drawing (`s`), clear it (`c`), quit (`q`)

## How it works

```
webcam frame -> mirror -> low-light boost (only if dark) -> MediaPipe Hands (21 landmarks)
             -> gesture classifier (rules or trained model) -> draw / erase / resize / pick colour
             -> overlay strokes on the camera view
```

| Gesture | Hand shape | Action |
|---|---|---|
| draw | index finger up | draw with the current colour |
| pause | index + middle up | lift the pen |
| erase | index + middle + ring up | erase around the fingertip |
| resize | all four fingers up | thumb-to-little-finger distance sets brush size |
| select | thumb and index pinched, over the colour bar | choose a colour |
| none | anything else | nothing |

The rule-based classifier checks which fingers are extended by comparing each fingertip's distance from the wrist with its middle joint's distance. This keeps working when the hand is tilted, and all thresholds are relative to hand size, so it does not depend on how far you are from the camera.

## Quick start

Use **Python 3.9 - 3.12**. The project pins `mediapipe==0.10.21`, because newer MediaPipe releases removed the `mp.solutions` API that this code uses.

```bash
git clone https://github.com/Venkatesh-Bollarapu/virtual-drawing-board.git
cd virtual-drawing-board
python -m venv .venv && source .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -r requirements.txt
```

**Desktop app** (fastest, best for real-time drawing):

```bash
python gesture_drawing_board.py
```

Options: `--lowlight auto|on|off`, `--model models/gesture_model.npz`, `--alpha 0.5`, `--no-flip`, `--camera 1`.

**Web studio** (the Python server plus the website):

```bash
pip install -r requirements.txt
python board_server.py            # open http://localhost:8000
```

To get the website itself (needs Node.js 20 or newer), build it once: `cd web && npm install && npm run build`, then restart the server; it serves `web/dist` at the same address. For website development: `cd web && npm run dev` (open http://localhost:5173; it talks to the server on port 8000).

## Web studio

| Part | What it does |
|---|---|
| `board_server.py` (Python) | FastAPI server. `POST /api/frame` takes one camera picture and returns the gesture, the 21 hand points and, only when it changed, the drawing as a transparent PNG. Also `/api/pen` (mouse and touch strokes, drawn by OpenCV on the same board), `/api/undo`, `/api/clear`, `/api/tool` (colour, brush), `/api/board`, `/api/save` (PNG on white), `/api/detect` and `/api/lab`. Each visitor gets a private board that lives only in memory |
| Landing page | Explains the project: features, the four-step pipeline, the five gestures, a low-light before/after, the tech stack |
| Studio > Draw | The live camera is drawn by the page at full speed; the Python drawing and hand are painted on top. Colour bar, brush size, **undo** (Ctrl+Z), clear, save as PNG. **No camera? Draw with the mouse or a finger on the screen**: the points are sent to the Python server, which draws the line. Low-light boost: Auto / Always / Off, Gentle or Strong; line smoothing; hand skeleton and camera picture can be hidden |
| Studio > Low-light lab | Records about 8 seconds from your camera and sends the frames to the Python server, which darkens them in steps (with camera-like grain) and counts how often MediaPipe still finds the hand with no boost, the gentle boost and the strong boost. It then recommends a setting (including "leave the boost off" if nothing helps) and can apply it. Copy the table or download the CSV |

The lab only counts frames in which a hand was found at full brightness, and reports "hand found", not landmark accuracy. Its numbers are measured on the visitor's own camera, so quote them as measured on your own setup. Whether a boost helps depends on the camera, so the lab decides.

Everything the studio does, including undo and mouse drawing, is Python: `board_engine.py` keeps the undo steps and draws the mouse lines. The page only sends pictures and mouse points and shows what comes back.

### Put it online (so nothing has to run on your computer)

One address does everything: `deploy/Dockerfile` puts the Python server and the website together on **Render** (free, no credit card). GitHub Pages is not needed:

1. Sign up at render.com with your GitHub account.
2. **New -> Web Service**, pick this repo (public). Name `airink-board`, a region near you, branch `main`.
3. **Language: Docker**, **Dockerfile Path: `deploy/Dockerfile`**, **Instance type: Free**. No environment variables are needed.
4. **Create Web Service** and wait about 10 minutes for the first build. Then open the `onrender.com` address Render shows: it serves the website and the Python server together.
5. That `onrender.com` address is your live link (landing page, studio and low-light lab). Optional, only if you also want a GitHub Pages copy: repo -> Settings -> Secrets and variables -> Actions -> **Variables** -> new variable `SERVER_URL` = that `onrender.com` address (no trailing slash), then run the "Deploy website" workflow again (Settings -> Pages -> Source: **GitHub Actions**).

What to expect on the free plan: 512 MB RAM and a small slice of a CPU, so tracking is slower than on your own computer (each picture also travels over the internet), and drawing lags a little behind your finger. The server sleeps after 15 minutes without visitors and needs about a minute to wake up (the website shows a "waking up" screen). A board uses about 85 MB, so only 2 boards are kept (`MAX_BOARDS`); if a third person starts drawing, the board that was idle longest starts again empty. Pictures are processed in memory and nothing is saved. To keep it as quick as possible the server uses MediaPipe's lite hand model (`BOARD_MODEL_COMPLEXITY=0`, set it to `1` on a faster server for the full model) and sends the page only the small box of the drawing that changed. For smooth drawing, run the desktop app or pay for a bigger Render instance.

## Low-light mode

Webcam frames in a dim room are dark and full of sensor noise. For frames with an average brightness below 90 (out of 255) the app:

1. blurs very dark frames slightly, because brightening noise makes the detector fail
2. applies gamma correction towards a target brightness
3. applies CLAHE (adaptive histogram equalisation) on the lightness channel

Measure the effect on your own footage instead of guessing. Use the **Low-light lab** in the web studio (it runs the same Python code on the server), or record a short clip in normal light with your hand visible and run:

```bash
python eval_lowlight.py --source my_hand_clip.mp4
```

The script darkens each frame to several levels (adding sensor-like noise) and reports the percentage of frames in which the hand is still detected with and without the boost. Results are saved to `results/lowlight_hands.csv`, `.md` and `.png`. It only checks that a hand was *found*, not that the landmarks are accurate.

## Train your own gesture model (optional)

```bash
pip install -r requirements-train.txt
python collect_gestures.py          # keys 0-5 choose a gesture, SPACE starts/stops recording
python train_gesture_model.py       # trains and saves models/gesture_model.npz + results/gesture_*
python gesture_drawing_board.py --model models/gesture_model.npz
```

- Landmarks are saved relative to the wrist and divided by hand size, so position and distance do not matter.
- Training data is augmented (small random rotation, scale and jitter); validation data is not.
- Train and validation are split **by recording session**, not by frame. Frames from one recording are almost identical, so a random split would leak and report a misleadingly high accuracy.
- The script saves the loss curves, a confusion matrix, and compares the learned model with the rule-based classifier on the same validation sessions.
- At run time the model is evaluated with plain NumPy, so PyTorch is only needed for training.

## Project structure

```
web/                       Airink website (React + Vite + Tailwind), the screen for board_server.py
deploy/Dockerfile          builds the website and runs the Python server (Render)
.github/workflows/         deploy-web.yml publishes web/ to GitHub Pages
gesture_drawing_board.py   desktop app
board_server.py            FastAPI server for the web studio (uses board_engine.py)
board_engine.py            drawing logic shared by the desktop app and the server
gestures.py                landmark helpers, rule-based classifier, NumPy model inference
lowlight.py                low-light boost + dim-room simulation
benchmark.py               low-light benchmark (used by eval_lowlight.py)
eval_lowlight.py           command-line benchmark -> results/
collect_gestures.py        record your own gesture samples
train_gesture_model.py     train / evaluate the gesture classifier (PyTorch)
assets/                    colour-bar images
tests/                     Python unit tests (no camera needed)
results/, models/          generated outputs
```

## Tests

```bash
python -m unittest discover -s tests -v      # desktop logic
cd web && npm test                           # the little logic left in the page (texts, lab table, server address)
```

## Limitations

- One hand at a time; the same-lighting and plain-background assumptions of any webcam tracker apply.
- Thresholds such as `PINCH_RATIO` in `gestures.py` may need tuning for your hand and camera.
- Very dark scenes can still fail - low-light mode improves detection, it does not make it perfect.
- Undo keeps the last 30 strokes; Clear can be undone too.
- The web studio uses the rule-based gestures only (no trained model).

## Tech stack

Web: React, Vite, Tailwind CSS, MediaPipe Hands (WebAssembly), Canvas, Vitest, GitHub Actions. Desktop: Python, OpenCV, MediaPipe, NumPy, PyTorch (training only), Matplotlib.

## License

MIT - see `LICENSE`.
