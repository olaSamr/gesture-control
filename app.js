// === APP.JS ===
// main orchestrator - wires up mediapipe hand tracking, audio engine,
// gesture recognition, and visualizer into one cohesive instrument
// this is where hands become music

const audioEngine = new AudioEngine();
const gestureEngine = new GestureEngine();
const visualizer = new Visualizer(document.getElementById('visualizer'));

// DOM refs
const webcamEl = document.getElementById('webcam');
const handOverlayEl = document.getElementById('hand-overlay');
const startBtn = document.getElementById('start-btn');
const statusIndicator = document.getElementById('status-indicator');
const gestureLeftEl = document.getElementById('gesture-left');
const gestureRightEl = document.getElementById('gesture-right');
const meterBass = document.getElementById('meter-bass');
const meterLead = document.getElementById('meter-lead');
const meterMaster = document.getElementById('meter-master');
const currentPresetEl = document.getElementById('current-preset');
const beatStatusEl = document.getElementById('beat-status');

// hand overlay drawing context
const overlayCtx = handOverlayEl.getContext('2d');

let isRunning = false;
let hands = null;
let camera = null;

// mediapipe hand connections for drawing the skeleton
// these connect the 21 landmarks into a hand shape
const HAND_CONNECTIONS = [
    [0, 1], [1, 2], [2, 3], [3, 4],       // thumb
    [0, 5], [5, 6], [6, 7], [7, 8],       // index
    [0, 9], [9, 10], [10, 11], [11, 12],  // middle  (fixed: was [5,9])
    [0, 13], [13, 14], [14, 15], [15, 16], // ring   (fixed: was [9,13])
    [0, 17], [17, 18], [18, 19], [19, 20], // pinky  (fixed: was [13,17])
    [5, 9], [9, 13], [13, 17],             // palm connections
];

// === START/STOP ===
startBtn.addEventListener('click', async () => {
    if (!isRunning) {
        await start();
    } else {
        stop();
    }
});

async function start() {
    try {
        // init audio (needs user gesture to unlock web audio context)
        await audioEngine.init();

        // init mediapipe hands
        hands = new Hands({
            locateFile: (file) => {
                return `https://cdn.jsdelivr.net/npm/@mediapipe/hands@0.4.1675469240/${file}`;
            }
        });

        hands.setOptions({
            maxNumHands: 2,
            modelComplexity: 1, // 0=lite, 1=full - full is more accurate
            minDetectionConfidence: 0.7,
            minTrackingConfidence: 0.5,
        });

        hands.onResults(onHandResults);

        // start webcam via mediapipe camera utils
        camera = new Camera(webcamEl, {
            onFrame: async () => {
                await hands.send({ image: webcamEl });
            },
            width: 640,
            height: 480,
        });

        await camera.start();

        isRunning = true;
        startBtn.textContent = 'STOP';
        startBtn.classList.add('running');
        statusIndicator.textContent = 'TRACKING';
        statusIndicator.className = 'connected';

        // kick off the render loop
        requestAnimationFrame(renderLoop);

    } catch (err) {
        console.error('Failed to start:', err);
        statusIndicator.textContent = 'ERROR';
    }
}

function stop() {
    if (camera) {
        camera.stop();
    }
    audioEngine.stopBeat();
    isRunning = false;
    startBtn.textContent = 'START';
    startBtn.classList.remove('running');
    statusIndicator.textContent = 'CAM OFF';
    statusIndicator.className = 'disconnected';
}

// === MEDIAPIPE CALLBACK ===
// fires every frame with detected hand landmarks
function onHandResults(results) {
    // resize overlay canvas to match video
    handOverlayEl.width = handOverlayEl.clientWidth;
    handOverlayEl.height = handOverlayEl.clientHeight;

    // clear overlay
    overlayCtx.clearRect(0, 0, handOverlayEl.width, handOverlayEl.height);

    // track which hand data we get for visualizer
    let leftHandData = null;
    let rightHandData = null;

    if (results.multiHandLandmarks && results.multiHandedness) {
        for (let i = 0; i < results.multiHandLandmarks.length; i++) {
            const landmarks = results.multiHandLandmarks[i];
            const handedness = results.multiHandedness[i].label; // 'Left' or 'Right'

            // draw hand skeleton on overlay
            drawHandSkeleton(landmarks, handedness);

            // analyze gestures
            const gestureData = gestureEngine.analyze(landmarks, handedness);
            if (!gestureData) continue;

            // mediapipe labels are from camera's perspective (mirrored)
            // so 'Left' from camera = your right hand visually
            // we keep mediapipe's labeling for audio routing:
            // Left label = controls bass (displayed as LEFT in UI)
            // Right label = controls lead (displayed as RIGHT in UI)

            if (handedness === 'Left') {
                // left hand (from camera POV) controls bass oscillator
                leftHandData = {
                    x: 1 - gestureData.palmX, // flip x for mirrored display
                    y: 1 - gestureData.palmHeight,
                };
                processLeftHand(gestureData);
                gestureLeftEl.textContent = gestureData.gesture.toUpperCase();
            } else {
                // right hand (from camera POV) controls lead oscillator
                rightHandData = {
                    x: 1 - gestureData.palmX,
                    y: 1 - gestureData.palmHeight,
                };
                processRightHand(gestureData);
                gestureRightEl.textContent = gestureData.gesture.toUpperCase();
            }

            // swipe and point-up are global (either hand can trigger)
            if (gestureData.swipe) {
                handleSwipe(gestureData.swipe);
            }
            if (gestureData.pointUp && gestureEngine.canTriggerPointUp()) {
                handlePointUp();
            }
        }
    }

    // clear gesture display if hand not detected
    if (!results.multiHandLandmarks || results.multiHandLandmarks.length === 0) {
        gestureLeftEl.textContent = '--';
        gestureRightEl.textContent = '--';
    }

    // feed hand positions to visualizer
    visualizer.setHandPositions(leftHandData, rightHandData);

    // tick cooldowns
    gestureEngine.tickPointCooldown();
}

// === HAND DRAWING ===
// draw the skeleton overlay on the webcam feed
function drawHandSkeleton(landmarks, handedness) {
    const w = handOverlayEl.width;
    const h = handOverlayEl.height;

    // color coding: cyan for left/bass, magenta for right/lead
    const color = handedness === 'Left' ? '#64c8ff' : '#c864ff';
    const glowColor = handedness === 'Left' ? 'rgba(100, 200, 255, 0.3)' : 'rgba(200, 100, 255, 0.3)';

    // draw connections (bone lines)
    overlayCtx.strokeStyle = color;
    overlayCtx.lineWidth = 2;
    overlayCtx.shadowColor = color;
    overlayCtx.shadowBlur = 6;

    for (const [startIdx, endIdx] of HAND_CONNECTIONS) {
        const start = landmarks[startIdx];
        const end = landmarks[endIdx];
        overlayCtx.beginPath();
        overlayCtx.moveTo(start.x * w, start.y * h);
        overlayCtx.lineTo(end.x * w, end.y * h);
        overlayCtx.stroke();
    }

    // draw landmark points
    overlayCtx.shadowBlur = 0;
    for (let i = 0; i < landmarks.length; i++) {
        const lm = landmarks[i];
        const size = [4, 8, 12, 16, 20].includes(i) ? 5 : 3; // bigger dots for fingertips

        overlayCtx.beginPath();
        overlayCtx.arc(lm.x * w, lm.y * h, size, 0, Math.PI * 2);
        overlayCtx.fillStyle = color;
        overlayCtx.fill();

        // glow ring on fingertips
        if ([4, 8, 12, 16, 20].includes(i)) {
            overlayCtx.beginPath();
            overlayCtx.arc(lm.x * w, lm.y * h, size + 4, 0, Math.PI * 2);
            overlayCtx.strokeStyle = glowColor;
            overlayCtx.lineWidth = 2;
            overlayCtx.stroke();
        }
    }
}

// === GESTURE -> AUDIO MAPPING ===

function processLeftHand(gestureData) {
    // left hand = bass control
    switch (gestureData.gesture) {
        case 'fist':
            audioEngine.mute();
            break;
        case 'pinch':
            audioEngine.unmute();
            audioEngine.setBassFilter(gestureData.pinchAmount);
            audioEngine.setBassVolume(gestureData.palmHeight);
            break;
        case 'spread':
            audioEngine.unmute();
            audioEngine.setReverb(gestureData.spreadAmount);
            audioEngine.setBassVolume(gestureData.palmHeight);
            break;
        case 'open-palm':
        default:
            audioEngine.unmute();
            audioEngine.setBassVolume(gestureData.palmHeight);
            audioEngine.setBassPitch(gestureData.palmX);
            break;
    }
}

function processRightHand(gestureData) {
    // right hand = lead control
    switch (gestureData.gesture) {
        case 'fist':
            audioEngine.mute();
            break;
        case 'pinch':
            audioEngine.unmute();
            audioEngine.setLeadFilter(gestureData.pinchAmount);
            audioEngine.setLeadVolume(gestureData.palmHeight);
            break;
        case 'spread':
            audioEngine.unmute();
            audioEngine.setReverb(gestureData.spreadAmount);
            audioEngine.setLeadVolume(gestureData.palmHeight);
            break;
        case 'open-palm':
        default:
            audioEngine.unmute();
            audioEngine.setLeadVolume(gestureData.palmHeight);
            audioEngine.setLeadPitch(gestureData.palmX);
            break;
    }
}

function handleSwipe(direction) {
    // swipe changes synth preset
    let presetName;
    if (direction === 'right') {
        presetName = audioEngine.nextPreset();
    } else {
        presetName = audioEngine.prevPreset();
    }
    currentPresetEl.textContent = presetName;

    // visual feedback - flash the preset display
    currentPresetEl.style.textShadow = '0 0 20px rgba(200, 100, 255, 0.8)';
    setTimeout(() => {
        currentPresetEl.style.textShadow = 'none';
    }, 300);
}

function handlePointUp() {
    // point up = toggle beat
    const isPlaying = audioEngine.toggleBeat();
    beatStatusEl.textContent = isPlaying ? 'PLAYING' : 'STOPPED';
    beatStatusEl.className = isPlaying ? 'beat-value playing' : 'beat-value';
}

// === RENDER LOOP ===
// animation frame loop for visualizer and UI updates
function renderLoop() {
    if (!isRunning) return;

    // feed audio data to visualizer
    const freqData = audioEngine.getFrequencyData();
    const masterLevel = audioEngine.getMasterLevel();
    visualizer.setAudioData(freqData, masterLevel);

    // render the beautiful visuals
    visualizer.render();

    // update UI meters
    const bassLevel = audioEngine.getBassLevel();
    const leadLevel = audioEngine.getLeadLevel();
    meterBass.style.width = `${Math.min(100, bassLevel * 100)}%`;
    meterLead.style.width = `${Math.min(100, leadLevel * 100)}%`;
    meterMaster.style.width = `${Math.min(100, masterLevel * 100)}%`;

    requestAnimationFrame(renderLoop);
}
