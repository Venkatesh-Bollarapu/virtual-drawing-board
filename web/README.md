# Airink web studio

React + Vite + Tailwind. This is only the **screen** for the Python server (`../board_server.py`): it shows the live camera, sends pictures to the server, and paints the drawing and hand that the server sends back. All hand tracking, gesture reading and drawing is done in Python (`../board_engine.py`, `../gestures.py`, `../lowlight.py`).

```bash
# in the project root: pip install -r requirements.txt && python board_server.py
npm install
npm run dev        # http://localhost:5173  (the camera works on localhost; talks to the server on port 8000)
npm test           # unit tests for the page's own helpers
npm run build      # static site in dist/ (the Python server serves it at http://localhost:8000)
```

```
src/lib/api.js            the only code that talks to the Python server (server address, /api/frame, /api/lab, ...)
src/lib/gestures.js       gesture names and texts, the 21-point skeleton used for drawing the overlay
src/lib/lowlight.js       brightness maths for the landing page's before/after picture only
src/lib/benchmark.js      shows and recommends from the lab results the server measured
src/pages/Landing.jsx     marketing page      src/pages/Studio.jsx   the app
src/components/           UI pieces; LowLightLab.jsx = the lab; ServerGate.jsx = server offline / waking up screens
```

The address of the Python server is set when the site is built: `VITE_SERVER_URL` (the GitHub variable `SERVER_URL` in the workflow). When the page is served by the server itself, it uses the same address. Set your repo URL in `src/config.js`. The site uses hash routing and relative paths, so it works from any sub-path.
