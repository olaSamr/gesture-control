// === AUDIO ENGINE ===
// all sound generation lives here - oscillators, filters, gain nodes, delay lines
// web audio API is our synth rack - no samples, everything generated in real-time

class AudioEngine {
    constructor() {
        this.ctx = null;
        this.isInitialized = false;
        this.isMuted = false;
        this.beatPlaying = false;
        this.beatInterval = null;
        this.beatStep = 0;

        // synth presets - different waveform + filter combos for each
        this.presets = [
            { name: 'SAW BASS', wave: 'sawtooth', filterFreq: 300, resonance: 8 },
            { name: 'SQUARE LEAD', wave: 'square', filterFreq: 1200, resonance: 4 },
            { name: 'SINE PAD', wave: 'sine', filterFreq: 2000, resonance: 1 },
            { name: 'TRI PLUCK', wave: 'triangle', filterFreq: 800, resonance: 12 },
            { name: 'ACID SAW', wave: 'sawtooth', filterFreq: 150, resonance: 20 },
        ];
        this.currentPresetIndex = 0;

        // these get filled on init
        this.bassOsc = null;
        this.leadOsc = null;
        this.bassGain = null;
        this.leadGain = null;
        this.masterGain = null;
        this.bassFilter = null;
        this.leadFilter = null;
        this.delay = null;
        this.delayGain = null;
        this.analyser = null;
        this.frequencyData = null;
        this.timeDomainData = null;
    }

    // web audio context can only start from a user gesture (thanks browser security)
    async init() {
        if (this.isInitialized) return;

        this.ctx = new (window.AudioContext || window.webkitAudioContext)();

        // === BASS CHAIN ===
        // oscillator -> filter -> gain -> master
        this.bassOsc = this.ctx.createOscillator();
        this.bassFilter = this.ctx.createBiquadFilter();
        this.bassGain = this.ctx.createGain();

        this.bassOsc.type = this.presets[0].wave;
        this.bassOsc.frequency.setValueAtTime(55, this.ctx.currentTime); // low A - gut rumbler

        // biquad filter with resonance cranked = instant acid bass
        this.bassFilter.type = 'lowpass';
        this.bassFilter.frequency.setValueAtTime(this.presets[0].filterFreq, this.ctx.currentTime);
        this.bassFilter.Q.setValueAtTime(this.presets[0].resonance, this.ctx.currentTime);

        this.bassGain.gain.setValueAtTime(0, this.ctx.currentTime); // start silent

        this.bassOsc.connect(this.bassFilter);
        this.bassFilter.connect(this.bassGain);

        // === LEAD CHAIN ===
        // oscillator -> filter -> gain -> master
        this.leadOsc = this.ctx.createOscillator();
        this.leadFilter = this.ctx.createBiquadFilter();
        this.leadGain = this.ctx.createGain();

        this.leadOsc.type = 'sawtooth';
        this.leadOsc.frequency.setValueAtTime(220, this.ctx.currentTime); // A3 - nice lead range

        this.leadFilter.type = 'lowpass';
        this.leadFilter.frequency.setValueAtTime(1200, this.ctx.currentTime);
        this.leadFilter.Q.setValueAtTime(4, this.ctx.currentTime);

        this.leadGain.gain.setValueAtTime(0, this.ctx.currentTime);

        this.leadOsc.connect(this.leadFilter);
        this.leadFilter.connect(this.leadGain);

        // === DELAY (reverb-ish) ===
        // feedback delay gives us that spacey reverb-like tail
        this.delay = this.ctx.createDelay(2.0);
        this.delay.delayTime.setValueAtTime(0.3, this.ctx.currentTime);

        this.delayFeedback = this.ctx.createGain();
        this.delayFeedback.gain.setValueAtTime(0.3, this.ctx.currentTime);

        this.delayGain = this.ctx.createGain();
        this.delayGain.gain.setValueAtTime(0, this.ctx.currentTime); // reverb amount controlled by gesture

        // delay feedback loop: delay -> feedback gain -> delay (infinite reflections)
        this.delay.connect(this.delayFeedback);
        this.delayFeedback.connect(this.delay);
        this.delay.connect(this.delayGain);

        // === MASTER OUTPUT ===
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.setValueAtTime(0.7, this.ctx.currentTime);

        // === ANALYSER for visualizer ===
        this.analyser = this.ctx.createAnalyser();
        this.analyser.fftSize = 256; // 128 frequency bins - enough for pretty visuals
        this.analyser.smoothingTimeConstant = 0.8;
        this.frequencyData = new Uint8Array(this.analyser.frequencyBinCount);
        this.timeDomainData = new Uint8Array(this.analyser.frequencyBinCount);

        // === ROUTING ===
        // both synths -> master and delay send
        this.bassGain.connect(this.masterGain);
        this.bassGain.connect(this.delay);
        this.leadGain.connect(this.masterGain);
        this.leadGain.connect(this.delay);
        this.delayGain.connect(this.masterGain);

        this.masterGain.connect(this.analyser);
        this.analyser.connect(this.ctx.destination);

        // start the oscillators - they run forever, we just control gain
        this.bassOsc.start();
        this.leadOsc.start();

        this.isInitialized = true;
    }

    // volume control via hand height (0-1 normalized)
    setBassVolume(value) {
        if (!this.isInitialized || this.isMuted) return;
        // exponential curve feels more natural for volume
        const vol = Math.pow(value, 2) * 0.5;
        this.bassGain.gain.linearRampToValueAtTime(vol, this.ctx.currentTime + 0.05);
    }

    setLeadVolume(value) {
        if (!this.isInitialized || this.isMuted) return;
        const vol = Math.pow(value, 2) * 0.4;
        this.leadGain.gain.linearRampToValueAtTime(vol, this.ctx.currentTime + 0.05);
    }

    // filter sweep via pinch gesture (0-1 maps to frequency range)
    setBassFilter(value) {
        if (!this.isInitialized) return;
        // map 0-1 to 60hz-4000hz logarithmically (how we hear frequency)
        const freq = 60 * Math.pow(4000 / 60, value);
        this.bassFilter.frequency.linearRampToValueAtTime(freq, this.ctx.currentTime + 0.03);
    }

    setLeadFilter(value) {
        if (!this.isInitialized) return;
        const freq = 200 * Math.pow(8000 / 200, value);
        this.leadFilter.frequency.linearRampToValueAtTime(freq, this.ctx.currentTime + 0.03);
    }

    // reverb/delay amount via finger spread (0-1)
    setReverb(value) {
        if (!this.isInitialized) return;
        // more spread = more delay signal mixed in
        this.delayGain.gain.linearRampToValueAtTime(value * 0.6, this.ctx.currentTime + 0.05);
        // also adjust feedback - more spread = longer tail
        this.delayFeedback.gain.linearRampToValueAtTime(0.2 + value * 0.5, this.ctx.currentTime + 0.05);
    }

    // mute everything (fist gesture)
    mute() {
        if (!this.isInitialized) return;
        this.isMuted = true;
        this.bassGain.gain.linearRampToValueAtTime(0, this.ctx.currentTime + 0.1);
        this.leadGain.gain.linearRampToValueAtTime(0, this.ctx.currentTime + 0.1);
    }

    unmute() {
        this.isMuted = false;
    }

    // cycle through synth presets (swipe gesture triggers this)
    nextPreset() {
        this.currentPresetIndex = (this.currentPresetIndex + 1) % this.presets.length;
        this._applyPreset();
        return this.presets[this.currentPresetIndex].name;
    }

    prevPreset() {
        this.currentPresetIndex = (this.currentPresetIndex - 1 + this.presets.length) % this.presets.length;
        this._applyPreset();
        return this.presets[this.currentPresetIndex].name;
    }

    _applyPreset() {
        if (!this.isInitialized) return;
        const preset = this.presets[this.currentPresetIndex];
        this.bassOsc.type = preset.wave;
        this.bassFilter.frequency.linearRampToValueAtTime(preset.filterFreq, this.ctx.currentTime + 0.1);
        this.bassFilter.Q.linearRampToValueAtTime(preset.resonance, this.ctx.currentTime + 0.1);
    }

    getCurrentPresetName() {
        return this.presets[this.currentPresetIndex].name;
    }

    // beat sequencer - simple kick pattern using oscillator + noise burst
    toggleBeat() {
        if (this.beatPlaying) {
            this.stopBeat();
            return false;
        } else {
            this.startBeat();
            return true;
        }
    }

    startBeat() {
        if (!this.isInitialized || this.beatPlaying) return;
        this.beatPlaying = true;
        this.beatStep = 0;

        // 120 BPM = 500ms per beat, 16th notes = 125ms
        this.beatInterval = setInterval(() => this._playBeatStep(), 125);
    }

    stopBeat() {
        this.beatPlaying = false;
        if (this.beatInterval) {
            clearInterval(this.beatInterval);
            this.beatInterval = null;
        }
    }

    _playBeatStep() {
        // simple 4-on-the-floor kick pattern with some hi-hat flavor
        // kick on 0, 4, 8, 12 | hat on even steps | accent on 0, 8
        const isKick = this.beatStep % 4 === 0;
        const isHat = this.beatStep % 2 === 0;
        const isAccent = this.beatStep % 8 === 0;

        if (isKick) {
            this._playKick(isAccent ? 1.0 : 0.7);
        }
        if (isHat && !isKick) {
            this._playHat(0.3);
        }

        this.beatStep = (this.beatStep + 1) % 16;
    }

    // synthesized kick drum - sine wave with fast pitch envelope
    _playKick(velocity) {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();

        osc.type = 'sine';
        // pitch drops from 150hz to 40hz in ~50ms - classic 808 technique
        osc.frequency.setValueAtTime(150 * velocity, this.ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(40, this.ctx.currentTime + 0.05);

        gain.gain.setValueAtTime(0.8 * velocity, this.ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.3);

        osc.connect(gain);
        gain.connect(this.masterGain);
        osc.start();
        osc.stop(this.ctx.currentTime + 0.3);
    }

    // synthesized hi-hat - filtered noise burst
    _playHat(velocity) {
        // create noise via buffer - white noise through a highpass filter
        const bufferSize = this.ctx.sampleRate * 0.05; // 50ms of noise
        const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < bufferSize; i++) {
            data[i] = (Math.random() * 2 - 1) * velocity;
        }

        const noise = this.ctx.createBufferSource();
        noise.buffer = buffer;

        const filter = this.ctx.createBiquadFilter();
        filter.type = 'highpass';
        filter.frequency.setValueAtTime(8000, this.ctx.currentTime);

        const gain = this.ctx.createGain();
        gain.gain.setValueAtTime(0.3 * velocity, this.ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.05);

        noise.connect(filter);
        filter.connect(gain);
        gain.connect(this.masterGain);
        noise.start();
    }

    // pitch control based on hand position (for lead oscillator)
    setLeadPitch(normalizedX) {
        if (!this.isInitialized) return;
        // map x position to a pentatonic-ish scale so it always sounds decent
        // A minor pentatonic: A C D E G across 2 octaves
        const notes = [220, 261.63, 293.66, 329.63, 392, 440, 523.25, 587.33, 659.25, 783.99];
        const index = Math.floor(normalizedX * (notes.length - 1));
        const freq = notes[Math.min(index, notes.length - 1)];
        this.leadOsc.frequency.linearRampToValueAtTime(freq, this.ctx.currentTime + 0.02);
    }

    // set bass pitch based on hand x position
    setBassPitch(normalizedX) {
        if (!this.isInitialized) return;
        // bass stays in the low octave - pentatonic again
        const notes = [55, 65.41, 73.42, 82.41, 98, 110, 130.81, 146.83];
        const index = Math.floor(normalizedX * (notes.length - 1));
        const freq = notes[Math.min(index, notes.length - 1)];
        this.bassOsc.frequency.linearRampToValueAtTime(freq, this.ctx.currentTime + 0.02);
    }

    // get frequency data for visualizer
    getFrequencyData() {
        if (!this.analyser) return null;
        this.analyser.getByteFrequencyData(this.frequencyData);
        return this.frequencyData;
    }

    getTimeDomainData() {
        if (!this.analyser) return null;
        this.analyser.getByteTimeDomainData(this.timeDomainData);
        return this.timeDomainData;
    }

    // get overall audio level (0-1) for UI meters
    getBassLevel() {
        if (!this.bassGain) return 0;
        return this.bassGain.gain.value / 0.5;
    }

    getLeadLevel() {
        if (!this.leadGain) return 0;
        return this.leadGain.gain.value / 0.4;
    }

    getMasterLevel() {
        if (!this.frequencyData) return 0;
        this.analyser.getByteFrequencyData(this.frequencyData);
        let sum = 0;
        for (let i = 0; i < this.frequencyData.length; i++) {
            sum += this.frequencyData[i];
        }
        return (sum / this.frequencyData.length) / 255;
    }
}
