// === GESTURE ENGINE ===
// takes raw mediapipe hand landmarks and turns them into musical control signals
// mediapipe returns 21 landmarks per hand - we only care about fingertip positions
// and palm center for the gesture math

class GestureEngine {
    constructor() {
        // landmark indices that matter (mediapipe hand model)
        // 0=wrist, 4=thumb tip, 8=index tip, 12=middle tip, 16=ring tip, 20=pinky tip
        // 5=index MCP (knuckle), 9=middle MCP, 13=ring MCP, 17=pinky MCP
        this.WRIST = 0;
        this.THUMB_TIP = 4;
        this.INDEX_TIP = 8;
        this.MIDDLE_TIP = 12;
        this.RING_TIP = 16;
        this.PINKY_TIP = 20;
        this.INDEX_MCP = 5;
        this.MIDDLE_MCP = 9;
        this.RING_MCP = 13;
        this.PINKY_MCP = 17;
        this.THUMB_MCP = 2;

        // swipe detection state
        this.leftHandHistory = [];
        this.rightHandHistory = [];
        this.swipeCooldown = 0;
        this.SWIPE_THRESHOLD = 0.15; // normalized screen distance for a swipe
        this.HISTORY_LENGTH = 8; // frames to track for swipe detection

        // point-up detection needs debouncing so it doesn't flip constantly
        this.pointUpCooldown = 0;
    }

    // main analysis function - takes landmarks for one hand, returns gesture state
    analyze(landmarks, handedness) {
        if (!landmarks || landmarks.length < 21) return null;

        const result = {
            gesture: 'none',
            palmHeight: 0,     // 0 (bottom) to 1 (top) - maps to volume
            pinchAmount: 0,    // 0 (open) to 1 (pinched) - maps to filter
            spreadAmount: 0,   // 0 (closed) to 1 (spread) - maps to reverb
            palmX: 0,          // 0 (left) to 1 (right) - maps to pitch
            swipe: null,       // 'left', 'right', or null
            pointUp: false,
        };

        // palm height = average y of palm landmarks (inverted because y=0 is top)
        const palmY = (landmarks[0].y + landmarks[5].y + landmarks[9].y + landmarks[17].y) / 4;
        result.palmHeight = 1 - Math.max(0, Math.min(1, palmY));

        // palm x position for pitch control
        const palmX = (landmarks[0].x + landmarks[5].x + landmarks[9].x + landmarks[17].x) / 4;
        result.palmX = Math.max(0, Math.min(1, palmX));

        // === PINCH DETECTION ===
        // distance between thumb tip and index tip - closer = more pinch
        const pinchDist = this._distance(landmarks[this.THUMB_TIP], landmarks[this.INDEX_TIP]);
        // normalize: typical pinch range is 0.02 (touching) to 0.15 (apart)
        result.pinchAmount = 1 - Math.max(0, Math.min(1, (pinchDist - 0.02) / 0.12));

        // === FINGER SPREAD ===
        // average distance between adjacent fingertips - more spread = higher value
        const spread1 = this._distance(landmarks[this.INDEX_TIP], landmarks[this.MIDDLE_TIP]);
        const spread2 = this._distance(landmarks[this.MIDDLE_TIP], landmarks[this.RING_TIP]);
        const spread3 = this._distance(landmarks[this.RING_TIP], landmarks[this.PINKY_TIP]);
        const avgSpread = (spread1 + spread2 + spread3) / 3;
        // typical range: 0.03 (closed) to 0.12 (spread wide)
        result.spreadAmount = Math.max(0, Math.min(1, (avgSpread - 0.03) / 0.09));

        // === GESTURE CLASSIFICATION ===
        // priority order: fist > point-up > pinch > spread > open palm
        const isFist = this._isFist(landmarks);
        const isPointUp = this._isPointUp(landmarks);
        const isPinch = result.pinchAmount > 0.7;
        const isSpread = result.spreadAmount > 0.6;

        if (isFist) {
            result.gesture = 'fist';
        } else if (isPointUp) {
            result.gesture = 'point-up';
            result.pointUp = true;
        } else if (isPinch) {
            result.gesture = 'pinch';
        } else if (isSpread) {
            result.gesture = 'spread';
        } else {
            result.gesture = 'open-palm';
        }

        // === SWIPE DETECTION ===
        // track wrist x position over time, detect rapid horizontal movement
        const history = handedness === 'Left' ? this.leftHandHistory : this.rightHandHistory;
        history.push(landmarks[this.WRIST].x);
        if (history.length > this.HISTORY_LENGTH) {
            history.shift();
        }

        if (this.swipeCooldown > 0) {
            this.swipeCooldown--;
        } else if (history.length >= this.HISTORY_LENGTH) {
            const dx = history[history.length - 1] - history[0];
            if (Math.abs(dx) > this.SWIPE_THRESHOLD) {
                // mediapipe x is mirrored, so positive dx = visual left swipe
                result.swipe = dx > 0 ? 'left' : 'right';
                this.swipeCooldown = 15; // ~0.5s cooldown at 30fps
                // clear history after swipe so we don't double-trigger
                history.length = 0;
            }
        }

        return result;
    }

    // check if hand is making a fist - all fingertips should be close to palm
    _isFist(landmarks) {
        const palmCenter = {
            x: (landmarks[0].x + landmarks[9].x) / 2,
            y: (landmarks[0].y + landmarks[9].y) / 2,
        };

        // all four fingertips should be within a small radius of palm center
        const tips = [this.INDEX_TIP, this.MIDDLE_TIP, this.RING_TIP, this.PINKY_TIP];
        let closeTips = 0;
        for (const tip of tips) {
            const dist = this._distance(landmarks[tip], palmCenter);
            if (dist < 0.08) closeTips++;
        }

        // also check that fingers are curled (tip below MCP)
        const indexCurled = landmarks[this.INDEX_TIP].y > landmarks[this.INDEX_MCP].y;
        const middleCurled = landmarks[this.MIDDLE_TIP].y > landmarks[this.MIDDLE_MCP].y;

        return closeTips >= 3 && indexCurled && middleCurled;
    }

    // check if index finger is pointing up (other fingers curled)
    _isPointUp(landmarks) {
        // index tip should be significantly above index MCP (pointing up)
        const indexExtended = (landmarks[this.INDEX_MCP].y - landmarks[this.INDEX_TIP].y) > 0.08;

        // other fingers should be curled (tips below their MCPs)
        const middleCurled = landmarks[this.MIDDLE_TIP].y > landmarks[this.MIDDLE_MCP].y - 0.02;
        const ringCurled = landmarks[this.RING_TIP].y > landmarks[this.RING_MCP].y - 0.02;
        const pinkyCurled = landmarks[this.PINKY_TIP].y > landmarks[this.PINKY_MCP].y - 0.02;

        return indexExtended && middleCurled && ringCurled && pinkyCurled;
    }

    // euclidean distance between two landmarks (2D, ignoring z)
    _distance(a, b) {
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        return Math.sqrt(dx * dx + dy * dy);
    }

    // cooldown management for point-up toggle
    tickPointCooldown() {
        if (this.pointUpCooldown > 0) this.pointUpCooldown--;
    }

    canTriggerPointUp() {
        if (this.pointUpCooldown > 0) return false;
        this.pointUpCooldown = 30; // 1 second cooldown
        return true;
    }
}
