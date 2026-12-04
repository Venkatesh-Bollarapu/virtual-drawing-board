# Gesture-Controlled Virtual Drawing Board

A touchless drawing app: draw, erase, pick colours and change the brush size using only hand gestures in front of a webcam. It comes in two forms that share the same gesture logic:

- **Airink web studio** (`web/`): a React website with a landing page, a drawing studio and an in-browser low-light lab. Hand tracking runs inside the browser, so video never leaves the device.
- **Desktop app** (Python, OpenCV and MediaPipe): the original app, plus an optional **gesture classifier you can train on your own hand** with PyTorch.

**Live demo:** _add your link here after deploying, for example `https://venkatesh-bollarapu.github.io/virtual-drawing-board/` (see "Deploy the website")_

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

**Web studio** (needs Node.js 20 or newer):

```bash
cd web
npm install
npm run dev        # open http://localhost:5173 and allow the camera
```

## Web studio

| Part | What it does |
|---|---|
| Landing page | Explains the project: features, the four-step pipeline, the five gestures, a low-light before/after, the tech stack |
| Studio > Draw | Live camera board: gestures, colour bar, brush size, undo, clear, save as PNG, mouse fallback when there is no webcam |
| Studio > Low-light lab | Records about 8 seconds from your camera, darkens the frames in steps, and measures how often a hand is still found with no boost, a gentle boost and a strong boost. It then recommends a setting (including "leave the boost off" if nothing helps) and can apply it to the studio. Copy the table or download the CSV |

The lab only counts frames in which a hand was found at full brightness, and reports "hand found", not landmark accuracy. Its numbers are measured on the visitor's own device, so quote them as measured on your own setup. The web boost is a JavaScript version of the desktop boost: the gentle option is blur plus gamma, the strong option adds a contrast stretch (the desktop uses OpenCV's CLAHE for that step). Whether a boost helps depends on the camera, so the lab decides; on one test camera the strong boost made detection worse.

## Deploy the website

The site is static files (`web/dist`), so hosting is free and there is no server.

**GitHub Pages (recommended, already set up)**

1. Push this repo to GitHub as `Venkatesh-Bollarapu/virtual-drawing-board` on branch `main`.
2. On GitHub open **Settings > Pages**, and under **Build and deployment > Source** choose **GitHub Actions**.
3. Open the **Actions** tab. The workflow "Deploy website" runs on every push (or press **Run workflow**). After about two minutes the site is live at `https://venkatesh-bollarapu.github.io/virtual-drawing-board/`.
4. Paste that link at the top of this README, in the repo's About box, and on your resume.

If your repository has a different name, the link changes accordingly; nothing else needs editing, because the site uses relative paths.

**Netlify or Vercel (alternative):** import the repo; `web/netlify.toml` and `web/vercel.json` already contain the build settings (build `npm run build`, publish `web/dist`).

The camera only works on HTTPS pages or on localhost. All three hosts above use HTTPS.

## Low-light mode

Webcam frames in a dim room are dark and full of sensor noise. For frames with an average brightness below 90 (out of 255) the app:

1. blurs very dark frames slightly, because brightening noise makes the detector fail
2. applies gamma correction towards a target brightness
3. applies CLAHE (adaptive histogram equalisation) on the lightness channel

Measure the effect on your own footage instead of guessing. Use the **Low-light lab** in the web studio, or record a short clip in normal light with your hand visible and run:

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
web/                       Airink website (React + Vite + Tailwind), see web/README.md
.github/workflows/         deploy-web.yml publishes web/ to GitHub Pages
gesture_drawing_board.py   desktop app
board_engine.py            drawing logic of the desktop app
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
cd web && npm test                           # website logic: gestures, drawing/undo, low-light, benchmark
```

## Limitations

- One hand at a time; the same-lighting and plain-background assumptions of any webcam tracker apply.
- Thresholds such as `PINCH_RATIO` in `gestures.py` may need tuning for your hand and camera.
- Very dark scenes can still fail - low-light mode improves detection, it does not make it perfect.
- The desktop app has no undo; the web studio does.
- The web studio uses the rule-based gestures only (no trained model).

## Tech stack

Web: React, Vite, Tailwind CSS, MediaPipe Hands (WebAssembly), Canvas, Vitest, GitHub Actions. Desktop: Python, OpenCV, MediaPipe, NumPy, PyTorch (training only), Matplotlib.

## License

MIT - see `LICENSE`.
