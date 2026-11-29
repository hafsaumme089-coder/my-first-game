/**
 * RetroAudio — Free procedural 8-bit Web Audio synthesizer
 * Zero external assets required.
 */
class RetroAudio {
  constructor() {
    this.ctx = null;
    this.sfxEnabled = true;
    this.bgmEnabled = true;
    this.bgmTimer = null;
    this.bgmStep = 0;

    // Gentle 8-bit adventure melody (MIDI note numbers, null = rest)
    this.melody = [
      64, null, 67, 71, 72, null, 71, 67,
      69, null, 72, 76, 74, null, 71, null,
      64, null, 67, 71, 72, null, 74, 76,
      79, null, 76, 74, 71, null, null, null,
    ];
    this.bass = [
      48, null, 48, null, 45, null, 45, null,
      41, null, 41, null, 43, null, 43, null,
      48, null, 48, null, 45, null, 45, null,
      43, null, 43, null, 43, null, 47, null,
    ];
  }

  ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  midiToFreq(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  tone(freqStart, freqEnd, duration, type = "square", volume = 0.08, delay = 0) {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
    }

    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + duration + 0.01);
  }

  playClick() {
    if (!this.sfxEnabled) return;
    this.tone(580, 820, 0.045, "square", 0.06);
  }

  playJump(isDouble = false) {
    if (!this.sfxEnabled) return;
    if (isDouble) {
      this.tone(360, 740, 0.12, "square", 0.07);
    } else {
      this.tone(240, 560, 0.11, "square", 0.07);
    }
  }

  playDash() {
    if (!this.sfxEnabled) return;
    this.tone(520, 160, 0.12, "sawtooth", 0.07);
  }

  playCoin(combo = 1) {
    if (!this.sfxEnabled) return;
    const boost = Math.min(combo - 1, 6) * 45;
    this.tone(920 + boost, 920 + boost, 0.05, "square", 0.06, 0);
    this.tone(1320 + boost, 1320 + boost, 0.1, "square", 0.06, 0.05);
  }

  playSpring() {
    if (!this.sfxEnabled) return;
    this.tone(220, 960, 0.18, "triangle", 0.11);
  }

  playStomp() {
    if (!this.sfxEnabled) return;
    this.tone(340, 110, 0.1, "square", 0.09);
    this.tone(520, 680, 0.08, "triangle", 0.07, 0.04);
  }

  playHurt() {
    if (!this.sfxEnabled) return;
    this.tone(240, 70, 0.22, "sawtooth", 0.11);
  }

  playCheckpoint() {
    if (!this.sfxEnabled) return;
    this.tone(523, 523, 0.07, "square", 0.07, 0);
    this.tone(659, 659, 0.07, "square", 0.07, 0.07);
    this.tone(784, 784, 0.14, "square", 0.07, 0.14);
  }

  playClear() {
    if (!this.sfxEnabled) return;
    const notes = [523, 659, 784, 1046];
    notes.forEach((f, idx) => {
      this.tone(f, f, idx === notes.length - 1 ? 0.26 : 0.09, "square", 0.08, idx * 0.09);
    });
  }

  playGameOver() {
    if (!this.sfxEnabled) return;
    const notes = [392, 349, 311, 261];
    notes.forEach((f, idx) => {
      this.tone(f, f * 0.92, 0.18, "sawtooth", 0.07, idx * 0.16);
    });
  }

  startBgm() {
    this.stopBgm();
    if (!this.bgmEnabled) return;
    this.ensureContext();
    this.bgmTimer = window.setInterval(() => {
      if (!this.bgmEnabled) return;
      const m = this.melody[this.bgmStep % this.melody.length];
      const b = this.bass[this.bgmStep % this.bass.length];
      if (m) this.tone(this.midiToFreq(m), this.midiToFreq(m), 0.14, "square", 0.022);
      if (b) this.tone(this.midiToFreq(b), this.midiToFreq(b), 0.16, "triangle", 0.032);
      this.bgmStep++;
    }, 175);
  }

  stopBgm() {
    if (this.bgmTimer !== null) {
      clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
  }
}

window.RetroAudio = RetroAudio;
