# Gesture Control - Hand-Powered Music Mixer

A futuristic instrument you play with your hands. Turn on your webcam, make gestures, and control synthesizers and visuals in real-time.

Uses MediaPipe Hands for hand tracking and the Web Audio API for sound synthesis. No backend required - pure frontend.

## Quick Start

1. Serve the directory with any static file server:
   ```bash
   # python
   python3 -m http.server 8000

   # node
   npx serve .

   # or just open index.html (some browsers restrict webcam on file:// URLs)
   ```

2. Open `http://localhost:8000` in Chrome or Edge (best MediaPipe support).

3. Click **START** to activate the webcam and audio engine.

4. Move your hands in front of the camera. Make music.

## Gesture Controls

| Gesture | Action |
|---------|--------|
| **Open palm** (height) | Volume - higher hand = louder |
| **Pinch** (thumb + index close) | Filter sweep - classic synth wah |
| **Spread fingers** | Reverb/delay amount |
| **Fist** | Mute all audio |
| **Point up** (index only) | Toggle beat sequencer |
| **Swipe left/right** | Cycle through synth presets |
| **Two hands** | Left = bass oscillator, Right = lead |
| **Hand X position** | Pitch control (pentatonic scale) |

## Architecture

```
index.html          - UI structure + CDN imports
style.css           - Glass-morphism dark theme
audio-engine.js     - Web Audio API synth rack (oscillators, filters, delay, beat sequencer)
gesture-engine.js   - Landmark math (distance calcs, gesture classification, swipe detection)
visualizer.js       - Canvas particle system + audio-reactive shapes
app.js              - Orchestrator (wires MediaPipe -> gestures -> audio -> visuals)
```

## Synth Presets

- **SAW BASS** - Classic sawtooth with resonant lowpass
- **SQUARE LEAD** - Square wave, bright filter
- **SINE PAD** - Pure sine, open filter, ambient
- **TRI PLUCK** - Triangle wave, tight resonance
- **ACID SAW** - Sawtooth with low cutoff and cranked resonance (303 vibes)

## Browser Support

- Chrome 90+ (recommended)
- Edge 90+
- Firefox 90+ (may need `about:config` tweaks for MediaPipe WASM)
- Safari: limited MediaPipe support

## How It Works

1. **MediaPipe Hands** processes webcam frames and returns 21 3D landmarks per detected hand
2. **GestureEngine** analyzes landmark positions to classify gestures (fist, pinch, spread, etc.) and extract continuous control values (palm height, pinch amount, finger spread)
3. **AudioEngine** maps those control values to Web Audio API parameters (oscillator frequency, filter cutoff, gain, delay mix)
4. **Visualizer** draws audio-reactive particles and shapes on a fullscreen canvas, with particles spawning from hand positions

All processing happens in the browser. The MediaPipe model runs via WASM/WebGL. No data leaves your machine.

## Tips

- Good lighting helps hand tracking accuracy
- Keep hands within the camera frame
- Start with one hand to get a feel for it
- The beat sequencer adds a rhythmic foundation to play over
- Pinch gesture on the ACID SAW preset = instant acid house
