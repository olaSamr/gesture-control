// === VISUALIZER ===
// canvas-based particle system and audio-reactive shapes
// this is the eye candy - particles spawn from hand positions, react to audio,
// and the whole background shifts color based on frequency content

class Visualizer {
    constructor(canvas) {
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d');
        this.particles = [];
        this.shapes = [];
        this.backgroundColor = { h: 240, s: 10, l: 5 }; // starts dark blue-ish
        this.targetBgColor = { h: 240, s: 10, l: 5 };
        this.time = 0;

        // hand positions for particle spawning (normalized 0-1)
        this.leftHand = null;
        this.rightHand = null;

        // audio data reference
        this.frequencyData = null;
        this.audioLevel = 0;

        this.resize();
        window.addEventListener('resize', () => this.resize());
    }

    resize() {
        this.canvas.width = window.innerWidth;
        this.canvas.height = window.innerHeight;
    }

    // update hand positions from gesture data
    setHandPositions(left, right) {
        this.leftHand = left;
        this.rightHand = right;
    }

    // feed in audio data each frame
    setAudioData(frequencyData, level) {
        this.frequencyData = frequencyData;
        this.audioLevel = level;
    }

    // main render loop - called every animation frame
    render() {
        this.time += 0.016; // ~60fps time step

        this._updateBackgroundColor();
        this._clearCanvas();
        this._spawnParticles();
        this._updateParticles();
        this._drawParticles();
        this._drawAudioShapes();
        this._drawHandGlow();
        this._drawCenterOrb();
    }

    // background color shifts based on dominant frequency
    _updateBackgroundColor() {
        if (this.frequencyData && this.frequencyData.length > 0) {
            // find the dominant frequency band
            let maxVal = 0;
            let maxIndex = 0;
            for (let i = 0; i < this.frequencyData.length; i++) {
                if (this.frequencyData[i] > maxVal) {
                    maxVal = this.frequencyData[i];
                    maxIndex = i;
                }
            }

            // map frequency bin to hue (low freq = warm, high freq = cool)
            const normalizedFreq = maxIndex / this.frequencyData.length;
            this.targetBgColor.h = 240 + normalizedFreq * 120; // blue -> purple range
            this.targetBgColor.s = 10 + (maxVal / 255) * 20;
            this.targetBgColor.l = 3 + (maxVal / 255) * 7;
        }

        // smooth interpolation toward target color
        this.backgroundColor.h += (this.targetBgColor.h - this.backgroundColor.h) * 0.02;
        this.backgroundColor.s += (this.targetBgColor.s - this.backgroundColor.s) * 0.02;
        this.backgroundColor.l += (this.targetBgColor.l - this.backgroundColor.l) * 0.02;
    }

    _clearCanvas() {
        const { h, s, l } = this.backgroundColor;
        // slight trail effect - don't fully clear, just overlay semi-transparent bg
        this.ctx.fillStyle = `hsla(${h}, ${s}%, ${l}%, 0.15)`;
        this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    }

    // spawn particles from hand positions - more when audio is louder
    _spawnParticles() {
        const spawnRate = Math.floor(2 + this.audioLevel * 8);

        if (this.leftHand) {
            for (let i = 0; i < spawnRate; i++) {
                this.particles.push(this._createParticle(
                    this.leftHand.x * this.canvas.width,
                    this.leftHand.y * this.canvas.height,
                    'left'
                ));
            }
        }

        if (this.rightHand) {
            for (let i = 0; i < spawnRate; i++) {
                this.particles.push(this._createParticle(
                    this.rightHand.x * this.canvas.width,
                    this.rightHand.y * this.canvas.height,
                    'right'
                ));
            }
        }

        // ambient particles that float around even without hands
        if (Math.random() < 0.3 + this.audioLevel * 0.5) {
            this.particles.push(this._createParticle(
                Math.random() * this.canvas.width,
                Math.random() * this.canvas.height,
                'ambient'
            ));
        }

        // cap particle count so we don't murder the GPU
        if (this.particles.length > 500) {
            this.particles = this.particles.slice(-400);
        }
    }

    _createParticle(x, y, source) {
        const angle = Math.random() * Math.PI * 2;
        const speed = 0.5 + Math.random() * 2 + this.audioLevel * 3;

        // color palette depends on source
        let hue;
        if (source === 'left') {
            hue = 200 + Math.random() * 40; // cyan-blue for bass hand
        } else if (source === 'right') {
            hue = 280 + Math.random() * 40; // purple-magenta for lead hand
        } else {
            hue = 180 + Math.random() * 60; // teal for ambient
        }

        return {
            x, y,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed - 1, // slight upward bias
            life: 1.0,
            decay: 0.005 + Math.random() * 0.015,
            size: 1 + Math.random() * 3 + this.audioLevel * 2,
            hue,
            source,
        };
    }

    _updateParticles() {
        for (let i = this.particles.length - 1; i >= 0; i--) {
            const p = this.particles[i];
            p.x += p.vx;
            p.y += p.vy;
            p.vy -= 0.02; // gravity pulls down slightly (negative = up on screen)
            p.vx *= 0.99; // drag
            p.vy *= 0.99;
            p.life -= p.decay;

            // audio makes particles jitter
            if (this.audioLevel > 0.1) {
                p.vx += (Math.random() - 0.5) * this.audioLevel * 0.5;
                p.vy += (Math.random() - 0.5) * this.audioLevel * 0.5;
            }

            if (p.life <= 0) {
                this.particles.splice(i, 1);
            }
        }
    }

    _drawParticles() {
        for (const p of this.particles) {
            const alpha = p.life * 0.8;
            this.ctx.beginPath();
            this.ctx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2);
            this.ctx.fillStyle = `hsla(${p.hue}, 80%, 60%, ${alpha})`;
            this.ctx.fill();

            // glow effect for larger particles
            if (p.size > 2) {
                this.ctx.beginPath();
                this.ctx.arc(p.x, p.y, p.size * p.life * 2, 0, Math.PI * 2);
                this.ctx.fillStyle = `hsla(${p.hue}, 80%, 60%, ${alpha * 0.2})`;
                this.ctx.fill();
            }
        }
    }

    // draw audio-reactive geometric shapes in the center
    _drawAudioShapes() {
        if (!this.frequencyData) return;

        const cx = this.canvas.width / 2;
        const cy = this.canvas.height / 2;
        const baseRadius = 80 + this.audioLevel * 60;

        // circular frequency visualization - each bin becomes a point on a circle
        const bins = this.frequencyData.length;
        const step = Math.floor(bins / 64); // use 64 points around the circle

        this.ctx.beginPath();
        for (let i = 0; i < 64; i++) {
            const binIndex = i * step;
            const value = this.frequencyData[binIndex] / 255;
            const angle = (i / 64) * Math.PI * 2 - Math.PI / 2;
            const radius = baseRadius + value * 100;

            const x = cx + Math.cos(angle) * radius;
            const y = cy + Math.sin(angle) * radius;

            if (i === 0) {
                this.ctx.moveTo(x, y);
            } else {
                this.ctx.lineTo(x, y);
            }
        }
        this.ctx.closePath();

        // gradient stroke that pulses with audio
        const gradient = this.ctx.createRadialGradient(cx, cy, baseRadius * 0.5, cx, cy, baseRadius + 100);
        gradient.addColorStop(0, `hsla(200, 80%, 60%, ${0.1 + this.audioLevel * 0.3})`);
        gradient.addColorStop(1, `hsla(280, 80%, 60%, ${0.05 + this.audioLevel * 0.2})`);
        this.ctx.strokeStyle = gradient;
        this.ctx.lineWidth = 1.5 + this.audioLevel * 2;
        this.ctx.stroke();
        this.ctx.fillStyle = `hsla(240, 60%, 30%, ${0.02 + this.audioLevel * 0.05})`;
        this.ctx.fill();

        // inner ring - simpler, rotates with time
        this.ctx.beginPath();
        for (let i = 0; i < 32; i++) {
            const binIndex = i * step * 2;
            const value = (binIndex < bins) ? this.frequencyData[binIndex] / 255 : 0;
            const angle = (i / 32) * Math.PI * 2 + this.time * 0.5;
            const radius = baseRadius * 0.5 + value * 40;

            const x = cx + Math.cos(angle) * radius;
            const y = cy + Math.sin(angle) * radius;

            if (i === 0) {
                this.ctx.moveTo(x, y);
            } else {
                this.ctx.lineTo(x, y);
            }
        }
        this.ctx.closePath();
        this.ctx.strokeStyle = `hsla(320, 70%, 50%, ${0.2 + this.audioLevel * 0.4})`;
        this.ctx.lineWidth = 1;
        this.ctx.stroke();
    }

    // glowing orbs where the hands are
    _drawHandGlow() {
        if (this.leftHand) {
            this._drawGlowOrb(
                this.leftHand.x * this.canvas.width,
                this.leftHand.y * this.canvas.height,
                30 + this.audioLevel * 20,
                200 // cyan hue
            );
        }

        if (this.rightHand) {
            this._drawGlowOrb(
                this.rightHand.x * this.canvas.width,
                this.rightHand.y * this.canvas.height,
                30 + this.audioLevel * 20,
                300 // magenta hue
            );
        }
    }

    _drawGlowOrb(x, y, radius, hue) {
        // multi-layered glow for that neon look
        for (let i = 3; i >= 0; i--) {
            const r = radius * (1 + i * 0.8);
            const alpha = 0.1 / (i + 1);
            this.ctx.beginPath();
            this.ctx.arc(x, y, r, 0, Math.PI * 2);
            this.ctx.fillStyle = `hsla(${hue}, 80%, 60%, ${alpha})`;
            this.ctx.fill();
        }

        // bright center
        this.ctx.beginPath();
        this.ctx.arc(x, y, radius * 0.3, 0, Math.PI * 2);
        this.ctx.fillStyle = `hsla(${hue}, 80%, 80%, 0.6)`;
        this.ctx.fill();
    }

    // pulsing orb in the center that reacts to master audio level
    _drawCenterOrb() {
        const cx = this.canvas.width / 2;
        const cy = this.canvas.height / 2;
        const pulse = Math.sin(this.time * 2) * 0.2 + 0.8;
        const radius = (20 + this.audioLevel * 30) * pulse;

        const gradient = this.ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
        gradient.addColorStop(0, `hsla(220, 80%, 80%, ${0.3 + this.audioLevel * 0.4})`);
        gradient.addColorStop(0.5, `hsla(260, 70%, 50%, ${0.1 + this.audioLevel * 0.2})`);
        gradient.addColorStop(1, 'hsla(300, 60%, 30%, 0)');

        this.ctx.beginPath();
        this.ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        this.ctx.fillStyle = gradient;
        this.ctx.fill();
    }
}
