// Synthesized Web Audio API sound effects for "도전 아산 골든벨"
(function attachSoundEngine(global) {
  class GoldenBellSound {
    constructor() {
      this.ctx = null;
      this.enabled = true;
    }

    ensureContext() {
      if (!this.enabled) return null;
      const AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx) return null;
      if (!this.ctx) {
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    setEnabled(val) {
      this.enabled = Boolean(val);
      return this.enabled;
    }

    tone(freq, startOffset, duration, type = 'sine', volume = 0.14) {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime + startOffset;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(volume, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    }

    playClick() {
      this.tone(660, 0, 0.07, 'triangle', 0.09);
    }

    playJoin() {
      this.tone(523.25, 0, 0.11, 'triangle', 0.1);
      this.tone(783.99, 0.07, 0.15, 'triangle', 0.11);
    }

    playQuestionStart() {
      const notes = [440, 554.37, 659.25, 880];
      notes.forEach((n, idx) => {
        this.tone(n, idx * 0.08, 0.24, 'triangle', 0.13);
      });
    }

    playTick(urgent = false) {
      if (urgent) {
        this.tone(980, 0, 0.09, 'square', 0.07);
        this.tone(1320, 0.05, 0.07, 'sine', 0.08);
      } else {
        this.tone(720, 0, 0.05, 'triangle', 0.05);
      }
    }

    playTimeUp() {
      // Resonant Golden Bell chime
      this.tone(523.25, 0, 0.9, 'sine', 0.18);
      this.tone(1046.5, 0, 0.75, 'triangle', 0.1);
      this.tone(1567.98, 0.02, 0.5, 'sine', 0.07);
    }

    playReveal(isCorrect = true) {
      if (isCorrect) {
        this.tone(523.25, 0, 0.18, 'triangle', 0.14);
        this.tone(659.25, 0.09, 0.2, 'triangle', 0.14);
        this.tone(783.99, 0.18, 0.22, 'triangle', 0.15);
        this.tone(1046.5, 0.27, 0.42, 'sine', 0.16);
      } else {
        this.tone(392, 0, 0.18, 'sawtooth', 0.06);
        this.tone(329.63, 0.14, 0.28, 'triangle', 0.09);
      }
    }

    playLeaderboard() {
      const notes = [392, 493.88, 587.33, 783.99];
      notes.forEach((n, idx) => {
        this.tone(n, idx * 0.07, 0.22, 'triangle', 0.12);
      });
    }

    playFanfare() {
      // Celebratory Golden Bell victory fanfare
      const melody = [
        [523.25, 0.0, 0.16],
        [523.25, 0.16, 0.14],
        [523.25, 0.30, 0.14],
        [659.25, 0.45, 0.35],
        [587.33, 0.80, 0.18],
        [659.25, 0.98, 0.2],
        [783.99, 1.2, 0.45],
        [1046.5, 1.65, 0.95]
      ];
      melody.forEach(([freq, start, dur]) => {
        this.tone(freq, start, dur, 'triangle', 0.16);
        this.tone(freq / 2, start, dur, 'sine', 0.09);
      });
      // Final chord shimmer
      this.tone(523.25, 1.65, 0.95, 'sine', 0.12);
      this.tone(659.25, 1.65, 0.95, 'sine', 0.11);
      this.tone(783.99, 1.65, 0.95, 'sine', 0.11);
    }
  }

  global.GoldenBellSound = new GoldenBellSound();
})(window);
