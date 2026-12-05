// Names and texts for the gestures, and the 21-point hand skeleton used to draw the overlay.
// The gesture RULES live in Python (gestures.py); the page only displays what the server reports.

export const GESTURES = ['none', 'draw', 'pause', 'erase', 'resize', 'select']

export const LM = { WRIST: 0, THUMB_TIP: 4, INDEX_TIP: 8, MIDDLE_MCP: 9, LITTLE_TIP: 20 }

// the 21-point hand skeleton, used to draw the overlay
export const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [0, 17], [17, 18], [18, 19], [19, 20],
]

export const GESTURE_INFO = {
  draw: { title: 'Draw', hint: 'Raise only your index finger' },
  pause: { title: 'Pause', hint: 'Raise index and middle finger' },
  erase: { title: 'Erase', hint: 'Raise three fingers and sweep' },
  resize: { title: 'Brush size', hint: 'Open hand: spread thumb and little finger' },
  select: { title: 'Pick colour', hint: 'Pinch thumb and index over the colour bar' },
  none: { title: 'Waiting', hint: 'Show your hand to the camera' },
}
