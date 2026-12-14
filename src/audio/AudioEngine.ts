export type BgmTheme = 'title' | 'meadow' | 'rainbow' | 'star' | 'podium' | 'none';

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private bgmGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;

  // Continuous kart engine & drift tire scrub nodes
  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;

  private driftNoiseGain: GainNode | null = null;
  private driftNoiseFilter: BiquadFilterNode | null = null;

  private muted = false;
  private initialized = false;
  private currentTheme: BgmTheme = 'none';
  private stepIndex = 0;
  private bgmInterval: number | null = null;
  private sirenCooldown = 0;

  public unlock(): void {
    if (!this.initialized) {
      this.initContext();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.72, this.ctx.currentTime, 0.03);
    }
    return this.muted;
  }

  private initContext(): void {
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.72;
      this.masterGain.connect(this.ctx.destination);

      this.bgmGain = this.ctx.createGain();
      this.bgmGain.gain.value = 0.22;
      this.bgmGain.connect(this.masterGain);

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = 0.52;
      this.sfxGain.connect(this.masterGain);

      // Cute purring cartoon kart engine synthesizer
      this.engineFilter = this.ctx.createBiquadFilter();
      this.engineFilter.type = 'lowpass';
      this.engineFilter.frequency.value = 320;

      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0.0;

      this.engineOsc1 = this.ctx.createOscillator();
      this.engineOsc1.type = 'triangle';
      this.engineOsc1.frequency.value = 82;

      this.engineOsc2 = this.ctx.createOscillator();
      this.engineOsc2.type = 'sawtooth';
      this.engineOsc2.frequency.value = 164;

      const osc2SubGain = this.ctx.createGain();
      osc2SubGain.gain.value = 0.25;

      this.engineOsc1.connect(this.engineFilter);
      this.engineOsc2.connect(osc2SubGain);
      osc2SubGain.connect(this.engineFilter);
      this.engineFilter.connect(this.engineGain);
      this.engineGain.connect(this.sfxGain);

      this.engineOsc1.start();
      this.engineOsc2.start();

      // Drift tire scrub noise generator
      const bufferSize = this.ctx.sampleRate * 1.5;
      const noiseBuf = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1;

      const noiseSrc = this.ctx.createBufferSource();
      noiseSrc.buffer = noiseBuf;
      noiseSrc.loop = true;

      this.driftNoiseFilter = this.ctx.createBiquadFilter();
      this.driftNoiseFilter.type = 'bandpass';
      this.driftNoiseFilter.frequency.value = 1200;
      this.driftNoiseFilter.Q.value = 2.8;

      this.driftNoiseGain = this.ctx.createGain();
      this.driftNoiseGain.gain.value = 0.0;

      noiseSrc.connect(this.driftNoiseFilter);
      this.driftNoiseFilter.connect(this.driftNoiseGain);
      this.driftNoiseGain.connect(this.sfxGain);
      noiseSrc.start();

      this.initialized = true;
      if (this.currentTheme !== 'none') {
        this.startBgmLoop();
      }
    } catch {
      // AudioContext not supported or blocked
    }
  }

  public updateEngine(
    active: boolean,
    speedRatio: number,
    isDrifting: boolean,
    driftLevel: number,
    isBoosting: boolean,
    dt: number
  ): void {
    this.sirenCooldown = Math.max(0, this.sirenCooldown - dt);
    if (!this.ctx || !this.engineGain || !this.engineOsc1 || !this.engineOsc2 || !this.engineFilter) {
      return;
    }
    const now = this.ctx.currentTime;
    if (!active) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.08);
      this.driftNoiseGain?.gain.setTargetAtTime(0, now, 0.06);
      return;
    }

    const clamped = Math.max(0, Math.min(1.5, speedRatio));
    const baseFreq = 68 + clamped * 112 + (isBoosting ? 36 : 0);
    this.engineOsc1.frequency.setTargetAtTime(baseFreq, now, 0.05);
    this.engineOsc2.frequency.setTargetAtTime(baseFreq * 2.01, now, 0.05);
    this.engineFilter.frequency.setTargetAtTime(260 + clamped * 560 + (isBoosting ? 420 : 0), now, 0.06);
    this.engineGain.gain.setTargetAtTime(0.08 + clamped * 0.08, now, 0.06);

    if (this.driftNoiseGain && this.driftNoiseFilter) {
      this.driftNoiseGain.gain.setTargetAtTime(isDrifting ? 0.095 : 0.0, now, 0.05);
      this.driftNoiseFilter.frequency.setTargetAtTime(1050 + driftLevel * 380, now, 0.06);
    }
  }

  public setBgmTheme(theme: BgmTheme): void {
    if (this.currentTheme === theme) return;
    this.currentTheme = theme;
    this.stepIndex = 0;
    if (this.bgmInterval !== null) {
      window.clearInterval(this.bgmInterval);
      this.bgmInterval = null;
    }
    if (theme !== 'none' && this.initialized) {
      this.startBgmLoop();
    }
  }

  private startBgmLoop(): void {
    if (this.bgmInterval !== null) {
      window.clearInterval(this.bgmInterval);
      this.bgmInterval = null;
    }
    const bpm =
      this.currentTheme === 'star'
        ? 168
        : this.currentTheme === 'rainbow'
          ? 138
          : this.currentTheme === 'podium'
            ? 124
            : 132;
    const eighthMs = (60 / bpm / 2) * 1000;

    this.bgmInterval = window.setInterval(() => {
      if (!this.ctx || !this.bgmGain || this.ctx.state !== 'running' || this.muted) return;
      this.playBgmStep(this.stepIndex++);
    }, eighthMs);
  }

  private playBgmStep(step: number): void {
    if (!this.ctx || !this.bgmGain) return;
    const now = this.ctx.currentTime;

    // Cheerful Nintendo-style bright melodies (MIDI notes, 0 = rest)
    const meadowLead = [
      72, 0, 76, 79, 84, 0, 79, 76, 77, 0, 81, 79, 74, 0, 76, 0,
      72, 0, 76, 79, 86, 0, 84, 79, 81, 83, 84, 0, 79, 0, 0, 0,
    ];
    const meadowBass = [
      48, 0, 55, 0, 48, 0, 55, 0, 53, 0, 57, 0, 55, 0, 50, 0,
      48, 0, 55, 0, 50, 0, 55, 0, 53, 0, 55, 0, 48, 0, 55, 0,
    ];

    const rainbowLead = [
      76, 79, 83, 88, 86, 83, 79, 83, 77, 81, 84, 89, 88, 84, 81, 0,
      74, 79, 83, 86, 84, 81, 79, 76, 79, 83, 86, 91, 88, 0, 84, 0,
    ];
    const rainbowBass = [
      52, 0, 59, 0, 57, 0, 64, 0, 53, 0, 60, 0, 55, 0, 62, 0,
      50, 0, 57, 0, 55, 0, 62, 0, 48, 0, 55, 0, 52, 0, 59, 0,
    ];

    const starLead = [
      84, 84, 0, 84, 83, 84, 0, 88, 86, 86, 0, 86, 84, 86, 0, 91,
    ];
    const starBass = [
      48, 55, 48, 55, 50, 57, 50, 57, 53, 60, 53, 60, 55, 62, 55, 62,
    ];

    const podiumLead = [
      72, 76, 79, 84, 0, 84, 83, 84, 81, 0, 79, 0, 76, 79, 84, 0,
    ];

    let leadSeq = meadowLead;
    let bassSeq = meadowBass;
    let leadWave: OscillatorType = 'triangle';

    if (this.currentTheme === 'rainbow') {
      leadSeq = rainbowLead;
      bassSeq = rainbowBass;
      leadWave = 'sine';
    } else if (this.currentTheme === 'star') {
      leadSeq = starLead;
      bassSeq = starBass;
      leadWave = 'square';
    } else if (this.currentTheme === 'podium') {
      leadSeq = podiumLead;
      bassSeq = meadowBass;
      leadWave = 'triangle';
    }

    const leadMidi = leadSeq[step % leadSeq.length];
    const bassMidi = bassSeq[step % bassSeq.length];

    if (leadMidi > 0) {
      this.playTone(
        this.midiToFreq(leadMidi),
        now,
        0.18,
        leadWave,
        this.currentTheme === 'star' ? 0.14 : 0.24,
        this.bgmGain
      );
      // Soft sparkly bell harmonic on rainbow / title
      if (this.currentTheme === 'rainbow' || this.currentTheme === 'title') {
        this.playTone(this.midiToFreq(leadMidi + 12), now, 0.12, 'sine', 0.08, this.bgmGain);
      }
    }

    if (bassMidi > 0) {
      this.playTone(this.midiToFreq(bassMidi), now, 0.22, 'triangle', 0.26, this.bgmGain);
    }

    // Light crisp rhythmic hi-hat / kick feel
    if (step % 4 === 0) {
      this.playKick(now, 0.18, this.bgmGain);
    } else if (step % 2 === 1) {
      this.playTone(950, now, 0.03, 'triangle', 0.04, this.bgmGain);
    }
  }

  public playUiClick(): void {
    this.unlock();
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    this.playTone(660, now, 0.07, 'sine', 0.28, this.sfxGain);
    this.playTone(990, now + 0.045, 0.09, 'triangle', 0.22, this.sfxGain);
  }

  public playCountdown(isGo: boolean): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    if (isGo) {
      this.playTone(523.25, now, 0.14, 'triangle', 0.35, this.sfxGain);
      this.playTone(659.25, now + 0.04, 0.18, 'triangle', 0.35, this.sfxGain);
      this.playTone(783.99, now + 0.08, 0.28, 'triangle', 0.4, this.sfxGain);
      this.playTone(1046.5, now + 0.11, 0.42, 'sine', 0.38, this.sfxGain);
    } else {
      this.playTone(440, now, 0.22, 'triangle', 0.36, this.sfxGain);
      this.playTone(880, now, 0.12, 'sine', 0.16, this.sfxGain);
    }
  }

  public playHop(): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(260, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.11);
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  public playDriftTierUp(tier: 1 | 2 | 3): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const base = tier === 1 ? 587.33 : tier === 2 ? 783.99 : 1046.5;
    this.playTone(base, now, 0.14, 'triangle', 0.32, this.sfxGain);
    this.playTone(base * 1.25, now + 0.05, 0.18, 'sine', 0.28, this.sfxGain);
    if (tier === 3) {
      this.playTone(base * 1.5, now + 0.1, 0.24, 'sine', 0.32, this.sfxGain);
    }
  }

  public playBoost(strong = false): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(strong ? 220 : 180, now);
    osc.frequency.exponentialRampToValueAtTime(strong ? 760 : 540, now + 0.35);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1400, now);

    g.gain.setValueAtTime(0.22, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    osc.connect(filter);
    filter.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.44);

    // Sparkly chime overtone
    this.playTone(strong ? 1046 : 880, now, 0.22, 'sine', 0.18, this.sfxGain);
  }

  public playTrick(): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    [660, 880, 1174, 1318].forEach((f, i) => {
      this.playTone(f, now + i * 0.045, 0.14, 'sine', 0.24, this.sfxGain!);
    });
  }

  public playTaunt(
    voice: 'cute' | 'bright' | 'yaha' | 'sigh' | 'smug' | 'energetic' | 'knight',
    styleBonus: boolean
  ): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;

    if (voice === 'yaha') {
      // Cheeky rising "Ya-HA!!"
      this.playTone(620, now, 0.09, 'triangle', 0.3, this.sfxGain);
      this.playTone(932, now + 0.08, 0.16, 'triangle', 0.34, this.sfxGain);
      this.playTone(1174, now + 0.16, 0.14, 'sine', 0.24, this.sfxGain);
    } else if (voice === 'sigh') {
      // Kurimanju's cozy relaxed "Haaa~!" descending warm chord
      this.playTone(440, now, 0.24, 'sine', 0.26, this.sfxGain);
      this.playTone(349, now + 0.11, 0.32, 'triangle', 0.24, this.sfxGain);
    } else if (voice === 'smug') {
      // Momonga's bratty playful trill
      [784, 880, 740, 1046].forEach((f, i) => {
        this.playTone(f, now + i * 0.055, 0.1, 'triangle', 0.24, this.sfxGain!);
      });
    } else if (voice === 'knight') {
      // Master Rakko crisp heroic sword chime!
      this.playTone(1318, now, 0.12, 'sine', 0.28, this.sfxGain);
      this.playTone(1760, now + 0.05, 0.24, 'triangle', 0.24, this.sfxGain);
      this.playTone(2093, now + 0.11, 0.22, 'sine', 0.18, this.sfxGain);
    } else if (voice === 'energetic') {
      // Shisa cheerful double-beat salute
      [587, 784, 988].forEach((f, i) => {
        this.playTone(f, now + i * 0.06, 0.14, 'triangle', 0.28, this.sfxGain!);
      });
    } else if (voice === 'bright') {
      // Hachiware bright sunny chime
      [659, 880, 1046].forEach((f, i) => {
        this.playTone(f, now + i * 0.055, 0.14, 'sine', 0.28, this.sfxGain!);
      });
    } else {
      // Chiikawa / Kani sweet gentle squeak-chime
      this.playTone(740, now, 0.11, 'sine', 0.26, this.sfxGain);
      this.playTone(988, now + 0.09, 0.16, 'sine', 0.28, this.sfxGain);
    }

    if (styleBonus) {
      this.playTone(1396, now + 0.2, 0.16, 'sine', 0.22, this.sfxGain);
      this.playTone(1760, now + 0.26, 0.22, 'sine', 0.2, this.sfxGain);
    }
  }

  public playItemBox(): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    [880, 1174, 1567].forEach((f, i) => {
      this.playTone(f, now + i * 0.035, 0.14, 'triangle', 0.24, this.sfxGain!);
    });
  }

  public playRouletteTick(): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    this.playTone(720 + Math.random() * 160, now, 0.035, 'sine', 0.14, this.sfxGain);
  }

  public playItemLocked(): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    this.playTone(784, now, 0.1, 'triangle', 0.3, this.sfxGain);
    this.playTone(1046.5, now + 0.07, 0.24, 'triangle', 0.34, this.sfxGain);
  }

  public playItemThrow(): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(220, now + 0.14);
    g.gain.setValueAtTime(0.26, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  public playHit(): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(360, now);
    osc.frequency.exponentialRampToValueAtTime(95, now + 0.38);
    g.gain.setValueAtTime(0.32, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.44);
  }

  public playExplosion(): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    this.playKick(now, 0.55, this.sfxGain);
    this.playTone(120, now, 0.45, 'sawtooth', 0.28, this.sfxGain);
    this.playTone(75, now + 0.05, 0.52, 'triangle', 0.35, this.sfxGain);
  }

  public playWarningBeep(urgent: boolean): void {
    if (!this.ctx || !this.sfxGain || this.sirenCooldown > 0) return;
    this.sirenCooldown = urgent ? 0.26 : 0.42;
    const now = this.ctx.currentTime;
    this.playTone(urgent ? 1120 : 880, now, 0.1, 'square', 0.12, this.sfxGain);
  }

  public playWallBump(): void {
    if (!this.ctx || !this.sfxGain) return;
    this.playKick(this.ctx.currentTime, 0.28, this.sfxGain);
  }

  public playStall(): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    this.playTone(165, now, 0.28, 'sawtooth', 0.25, this.sfxGain);
    this.playTone(115, now + 0.18, 0.32, 'sawtooth', 0.22, this.sfxGain);
  }

  public playLapComplete(isFinalLap: boolean): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const notes = isFinalLap ? [587, 740, 880, 1175, 1480] : [523, 659, 784, 1046];
    notes.forEach((f, i) => {
      this.playTone(f, now + i * 0.07, 0.2, 'triangle', 0.3, this.sfxGain!);
    });
  }

  public playFinishFanfare(won: boolean): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const notes = won
      ? [523.25, 659.25, 783.99, 1046.5, 987.77, 1046.5, 1318.5]
      : [523.25, 587.33, 659.25, 783.99];
    notes.forEach((f, i) => {
      this.playTone(f, now + i * 0.11, 0.34, 'triangle', 0.34, this.sfxGain!);
    });
  }

  private playTone(
    freq: number,
    startTime: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    dest: AudioNode
  ): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);
    g.gain.setValueAtTime(0.0001, startTime);
    g.gain.linearRampToValueAtTime(volume, startTime + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
    osc.connect(g);
    g.connect(dest);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  private playKick(startTime: number, volume: number, dest: AudioNode): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(145, startTime);
    osc.frequency.exponentialRampToValueAtTime(42, startTime + 0.14);
    g.gain.setValueAtTime(volume, startTime);
    g.gain.exponentialRampToValueAtTime(0.001, startTime + 0.16);
    osc.connect(g);
    g.connect(dest);
    osc.start(startTime);
    osc.stop(startTime + 0.18);
  }

  private midiToFreq(midi: number): number {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }
}
