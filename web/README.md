# Airink web studio

React + Vite + Tailwind. Hand tracking is MediaPipe Hands (JavaScript/WebAssembly), served from this site, so camera frames never leave the browser.

```bash
npm install        # also copies the MediaPipe files into public/mediapipe (postinstall)
npm run dev        # http://localhost:5173  (the camera works on localhost)
npm test           # unit tests: gestures, drawing/undo, low-light maths, benchmark
npm run build      # static site in dist/
npm run preview    # serve dist/ locally
```

```
src/lib/gestures.js       finger rules, pinch, gesture stabiliser   (port of ../gestures.py)
src/lib/controller.js     gesture -> draw / erase / colour / brush  (port of ../board_engine.py)
src/lib/drawingEngine.js  stroke list, smoothing, undo, canvas painting
src/lib/lowlight.js       blur, gamma, contrast stretch, dim-room simulation
src/lib/benchmark.js      measures hand-found rate at several darkness levels
src/lib/handTracker.js    loads MediaPipe Hands
src/pages/Landing.jsx     marketing page      src/pages/Studio.jsx   the app
src/components/           UI pieces, LowLightLab.jsx = in-browser benchmark
```

Set your repo URL in `src/config.js`. The site uses hash routing and relative paths, so it works from any sub-path (GitHub Pages, Netlify, Vercel).
