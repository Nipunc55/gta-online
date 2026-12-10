export class AudioManager {
  constructor() {
    this.ctx = null;
    this.isMuted = false;
    this.masterGain = null;

    // Engine sound nodes
    this.engineOsc1 = null;
    this.engineOsc2 = null;
    this.engineFilter = null;
    this.engineGain = null;
    this.isEngineRunning = false;

    // Tire squeal nodes
    this.tireNoiseNode = null;
    this.tireGain = null;

    // Siren nodes
    this.sirenOsc = null;
    this.sirenGain = null;
    this.sirenInterval = null;
    this.isSirenActive = false;

    // Radio (Live HTTPS Internet Radio + Procedural Synth Fallback)
    this.radioGain = null;
    this.radioAudio = null;
    this.radioVolume = 0.42;
    this.currentStationIndex = 0;
    this.radioInterval = null;
    this.isVehicleRadioActive = false;
    this.isRadioPaused = false;
    this.radioMode = 'OFF'; // 'OFF' | 'CONNECTING' | 'LIVE' | 'SYNTH'
    this.onRadioStatusChange = null;
    this._radioRequestToken = 0;
    this._radioFallbackTimer = null;
    this._radioBrowserPrefetched = false;
    this.radioTracks = [
      {
        id: 'flash_fm',
        name: 'FLASH FM 102.9',
        song: '80s Synthwave & Outrun',
        bpm: 120,
        synthStyle: 0,
        tag: 'synthwave',
        streams: [
          'https://stream.nightride.fm/nightride.m4a',
          'https://ice1.somafm.com/u80s-128-mp3'
        ]
      },
      {
        id: 'vice_wave',
        name: 'VICE WAVE 98.4',
        song: 'Chillwave & Sunset Grooves',
        bpm: 95,
        synthStyle: 1,
        tag: 'chillout',
        streams: [
          'https://ice1.somafm.com/groovesalad-128-mp3',
          'https://ice1.somafm.com/vaporwaves-128-mp3'
        ]
      },
      {
        id: 'leonida_heat',
        name: 'LEONIDA HEAT 105.1',
        song: 'Hip-Hop, Trap & Future Beats',
        bpm: 130,
        synthStyle: 2,
        tag: 'hiphop',
        streams: [
          'https://ice1.somafm.com/fluid-128-mp3',
          'https://ice1.somafm.com/beatblender-128-mp3'
        ]
      },
      {
        id: 'v_rock',
        name: 'V-ROCK 106.7',
        song: 'Hard Rock & Heavy Metal',
        bpm: 135,
        synthStyle: 0,
        tag: 'rock',
        streams: [
          'https://ice1.somafm.com/metal-128-mp3',
          'https://ice1.somafm.com/bagel-128-mp3'
        ]
      },
      {
        id: 'vice_soul',
        name: 'VICE SOUL 94.2',
        song: 'Classic 70s Soul & Funk',
        bpm: 105,
        synthStyle: 1,
        tag: 'soul',
        streams: [
          'https://ice1.somafm.com/7soul-128-mp3',
          'https://ice1.somafm.com/lush-128-mp3'
        ]
      },
      {
        id: 'cyber_fm',
        name: 'CYBER FM 107.9',
        song: 'Electronic & Night Drive',
        bpm: 128,
        synthStyle: 2,
        tag: 'electronic',
        streams: [
          'https://ice1.somafm.com/defcon-128-mp3',
          'https://ice1.somafm.com/spacestation-128-mp3'
        ]
      },
      {
        id: 'radio_off',
        name: 'RADIO OFF',
        song: 'Off',
        bpm: 0,
        isOff: true,
        streams: []
      }
    ];
  }

  init() {
    if (this.ctx) return;
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    this.ctx = new AudioContext();

    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = 0.8;
    this.masterGain.connect(this.ctx.destination);

    // Start muted until player actually enters a vehicle
    this.radioGain = this.ctx.createGain();
    this.radioGain.gain.value = 0;
    this.radioGain.connect(this.masterGain);

    this.initEngineAudio();
    this.initTireAudio();
    this._initLiveRadioAudio();
    this.startRadio();
    this.prefetchRadioBrowserBackups();
  }

  resume() {
    if (this.ctx && this.ctx.state === 'suspended') {
      return this.ctx.resume();
    }
    return Promise.resolve();
  }

  /**
   * Play a one-shot sound with a volume multiplier (used for distance attenuation).
   * Works by temporarily routing the synth graph through a dedicated gain node.
   */
  play(name, volume = 1, ...args) {
    if (!this.ctx || volume <= 0.01) return;
    const fnName = {
      gunshot: 'playGunshot',
      punch: 'playPunch',
      hit: 'playHitMarker',
      horn: 'playHorn',
      crash: 'playCrash',
      explosion: 'playExplosion',
      rocketLaunch: 'playRocketLaunch',
      rocketExplosion: 'playRocketExplosion',
      pickup: 'playPickup',
      empty: 'playEmptyClick',
      reload: 'playReload',
      prisonDoor: 'playPrisonDoor',
      carChirp: 'playCarChirp',
      missionStart: 'playMissionStart',
      missionPassed: 'playMissionPassed',
      missionFailed: 'playMissionFailed',
      radioComms: 'playRadioComms',
      cratePickup: 'playCratePickup',
      pedestrianGrunt: 'playPedestrianGrunt',
      trunkLatch: 'playTrunkLatch',
      bodyThud: 'playBodyThud',
      waterSplash: 'playWaterSplash',
      airBrake: 'playAirBrake',
      busDoor: 'playBusDoor',
      stopBell: 'playStopBell',
      trainHorn: 'playTrainHorn',
      trainDerail: 'playTrainDerail'
    }[name];
    if (!fnName || typeof this[fnName] !== 'function') return;
    const realMaster = this.masterGain;
    const g = this.ctx.createGain();
    g.gain.value = Math.min(volume, 1.5);
    g.connect(realMaster);
    this.masterGain = g;
    try {
      this[fnName](...args);
    } finally {
      this.masterGain = realMaster;
    }
    setTimeout(() => g.disconnect(), 3000);
  }

  setRadioEnabled(on) {
    if (on) {
      this.enterVehicleRadio(this.currentStationIndex);
    } else {
      this.exitVehicleRadio();
    }
  }

  setSirenVolume(v) {
    if (this.sirenGain && this.ctx) {
      this.sirenGain.gain.setTargetAtTime(0.18 * v, this.ctx.currentTime, 0.1);
    }
  }

  _noiseBuffer(seconds, decay = 0.3) {
    const size = Math.floor(this.ctx.sampleRate * seconds);
    const buffer = this.ctx.createBuffer(1, size, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < size; i++) data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (size * decay));
    return buffer;
  }

  playAirBrake() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const noise = this.ctx.createBufferSource();
    noise.buffer = this._noiseBuffer(0.45, 0.35);
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2400, t);
    bp.frequency.exponentialRampToValueAtTime(950, t + 0.42);
    bp.Q.value = 1.6;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.42, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
    noise.connect(bp); bp.connect(g); g.connect(this.masterGain);
    noise.start(t);
  }

  playBusDoor() {
    if (!this.ctx) return;
    this.playAirBrake();
    const t = this.ctx.currentTime;
    [660, 880].forEach((freq, idx) => {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t + idx * 0.11);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.18, t + idx * 0.11);
      g.gain.exponentialRampToValueAtTime(0.001, t + idx * 0.11 + 0.24);
      osc.connect(g); g.connect(this.masterGain);
      osc.start(t + idx * 0.11);
      osc.stop(t + idx * 0.11 + 0.26);
    });
  }

  playStopBell() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1318.5, t); // E6 crisp transit bell
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.32, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
    osc.connect(g); g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.58);
  }

  /** North American 5-chime Nathan AirChime locomotive horn chord. */
  playTrainHorn() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1450, t);
    const master = this.ctx.createGain();
    master.gain.setValueAtTime(0.001, t);
    master.gain.linearRampToValueAtTime(0.28, t + 0.14);
    master.gain.setValueAtTime(0.28, t + 1.05);
    master.gain.exponentialRampToValueAtTime(0.001, t + 1.50);
    lp.connect(master);
    master.connect(this.masterGain);

    const freqs = [311.1, 370.0, 440.0, 554.4, 622.3];
    for (let i = 0; i < freqs.length; i++) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freqs[i], t);
      osc.detune.setValueAtTime((i - 2) * 3.5, t);
      osc.connect(lp);
      osc.start(t);
      osc.stop(t + 1.54);
    }
  }

  /** Heavy steel derailment screech + structural impact crunch. */
  playTrainDerail() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const noise = this.ctx.createBufferSource();
    noise.buffer = this._noiseBuffer(1.8, 0.35);
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(920, t);
    bp.frequency.exponentialRampToValueAtTime(180, t + 1.6);
    bp.Q.value = 1.8;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.85, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 1.8);
    noise.connect(bp); bp.connect(ng); ng.connect(this.masterGain);
    noise.start(t);

    const sub = this.ctx.createOscillator();
    sub.type = 'triangle';
    sub.frequency.setValueAtTime(92, t);
    sub.frequency.exponentialRampToValueAtTime(26, t + 0.9);
    const sg = this.ctx.createGain();
    sg.gain.setValueAtTime(0.75, t);
    sg.gain.exponentialRampToValueAtTime(0.001, t + 0.95);
    sub.connect(sg); sg.connect(this.masterGain);
    sub.start(t);
    sub.stop(t + 1.0);
  }

  playExplosion() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const noise = this.ctx.createBufferSource();
    noise.buffer = this._noiseBuffer(1.6, 0.25);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1800, t);
    lp.frequency.exponentialRampToValueAtTime(120, t + 1.4);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(1.2, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 1.6);
    noise.connect(lp); lp.connect(g); g.connect(this.masterGain);
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(90, t);
    osc.frequency.exponentialRampToValueAtTime(25, t + 0.8);
    const og = this.ctx.createGain();
    og.gain.setValueAtTime(1.0, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.9);
    osc.connect(og); og.connect(this.masterGain);
    noise.start(t); osc.start(t); osc.stop(t + 1.0);
  }

  playRocketLaunch() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;

    // 1. Heavy initial hammer pop & tube ignition punch
    const kickOsc = this.ctx.createOscillator();
    kickOsc.type = 'sine';
    kickOsc.frequency.setValueAtTime(170, t);
    kickOsc.frequency.exponentialRampToValueAtTime(38, t + 0.22);
    const kickGain = this.ctx.createGain();
    kickGain.gain.setValueAtTime(1.1, t);
    kickGain.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
    kickOsc.connect(kickGain);
    kickGain.connect(this.masterGain);
    kickOsc.start(t);
    kickOsc.stop(t + 0.25);

    // 2. High-pressure rocket motor propellant whoosh / hiss
    const whoosh = this.ctx.createBufferSource();
    whoosh.buffer = this._noiseBuffer(0.75, 0.45);
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 2.2;
    bp.frequency.setValueAtTime(450, t);
    bp.frequency.exponentialRampToValueAtTime(1600, t + 0.18);
    bp.frequency.exponentialRampToValueAtTime(600, t + 0.72);

    const whooshGain = this.ctx.createGain();
    whooshGain.gain.setValueAtTime(0.85, t);
    whooshGain.gain.exponentialRampToValueAtTime(0.001, t + 0.74);

    whoosh.connect(bp);
    bp.connect(whooshGain);
    whooshGain.connect(this.masterGain);
    whoosh.start(t);
  }

  playRocketExplosion() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;

    // 1. Violent shockwave crack (harsh high/band noise burst)
    const crack = this.ctx.createBufferSource();
    crack.buffer = this._noiseBuffer(0.35, 0.15);
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(950, t);
    hp.frequency.exponentialRampToValueAtTime(200, t + 0.3);
    const crackGain = this.ctx.createGain();
    crackGain.gain.setValueAtTime(1.4, t);
    crackGain.gain.exponentialRampToValueAtTime(0.001, t + 0.32);
    crack.connect(hp);
    hp.connect(crackGain);
    crackGain.connect(this.masterGain);
    crack.start(t);

    // 2. Heavy sustained lowpass explosion rumble
    const rumble = this.ctx.createBufferSource();
    rumble.buffer = this._noiseBuffer(2.4, 0.35);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(2600, t);
    lp.frequency.exponentialRampToValueAtTime(90, t + 2.0);
    const rumbleGain = this.ctx.createGain();
    rumbleGain.gain.setValueAtTime(1.5, t);
    rumbleGain.gain.exponentialRampToValueAtTime(0.001, t + 2.2);
    rumble.connect(lp);
    lp.connect(rumbleGain);
    rumbleGain.connect(this.masterGain);
    rumble.start(t);

    // 3. Deep sub-bass drop (shaking sub-woofer impact)
    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(115, t);
    sub.frequency.exponentialRampToValueAtTime(20, t + 1.2);
    const subGain = this.ctx.createGain();
    subGain.gain.setValueAtTime(1.3, t);
    subGain.gain.exponentialRampToValueAtTime(0.001, t + 1.25);
    sub.connect(subGain);
    subGain.connect(this.masterGain);
    sub.start(t);
    sub.stop(t + 1.3);
  }

  playPickup() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    [880, 1320].forEach((f, i) => {
      const o = this.ctx.createOscillator();
      o.type = 'square';
      o.frequency.setValueAtTime(f, t + i * 0.07);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.setValueAtTime(0.12, t + i * 0.07);
      g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.07 + 0.1);
      o.connect(g); g.connect(this.masterGain);
      o.start(t + i * 0.07); o.stop(t + i * 0.07 + 0.12);
    });
  }

  playEmptyClick() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.type = 'square';
    o.frequency.setValueAtTime(2400, t);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.08, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.03);
    o.connect(g); g.connect(this.masterGain);
    o.start(t); o.stop(t + 0.04);
  }

  playReload() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    [0, 0.35].forEach((off) => {
      const n = this.ctx.createBufferSource();
      n.buffer = this._noiseBuffer(0.05, 0.3);
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = off ? 3000 : 1800;
      const g = this.ctx.createGain();
      g.gain.value = 0.35;
      n.connect(bp); bp.connect(g); g.connect(this.masterGain);
      n.start(t + off);
    });
  }

  playPrisonDoor() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    // Industrial security buzzer (harsh sawtooth buzz)
    const buzz = this.ctx.createOscillator();
    buzz.type = 'sawtooth';
    buzz.frequency.setValueAtTime(115, t);
    const buzzFilter = this.ctx.createBiquadFilter();
    buzzFilter.type = 'bandpass';
    buzzFilter.frequency.value = 420;
    buzzFilter.Q.value = 2.5;
    const buzzGain = this.ctx.createGain();
    buzzGain.gain.setValueAtTime(0.28, t);
    buzzGain.gain.setValueAtTime(0.28, t + 0.55);
    buzzGain.gain.exponentialRampToValueAtTime(0.001, t + 0.65);
    buzz.connect(buzzFilter);
    buzzFilter.connect(buzzGain);
    buzzGain.connect(this.masterGain);
    buzz.start(t);
    buzz.stop(t + 0.68);

    // Heavy steel cell gate clank right as buzzer finishes
    const clankTime = t + 0.52;
    const noise = this.ctx.createBufferSource();
    noise.buffer = this._noiseBuffer(0.45, 0.22);
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(950, clankTime);
    bp.Q.value = 3.0;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.65, clankTime);
    ng.gain.exponentialRampToValueAtTime(0.001, clankTime + 0.42);
    noise.connect(bp);
    bp.connect(ng);
    ng.connect(this.masterGain);
    noise.start(clankTime);

    const thud = this.ctx.createOscillator();
    thud.type = 'triangle';
    thud.frequency.setValueAtTime(160, clankTime);
    thud.frequency.exponentialRampToValueAtTime(42, clankTime + 0.28);
    const tg = this.ctx.createGain();
    tg.gain.setValueAtTime(0.55, clankTime);
    tg.gain.exponentialRampToValueAtTime(0.001, clankTime + 0.32);
    thud.connect(tg);
    tg.connect(this.masterGain);
    thud.start(clankTime);
    thud.stop(clankTime + 0.35);
  }

  playCarChirp() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    // Double high-pitched key-fob unlock chirp
    [0, 0.13].forEach((offset) => {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(2150, t + offset);
      osc.frequency.exponentialRampToValueAtTime(2650, t + offset + 0.065);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t + offset);
      g.gain.linearRampToValueAtTime(0.22, t + offset + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + offset + 0.08);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t + offset);
      osc.stop(t + offset + 0.09);
    });
  }

  playMissionStart() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    // Sleek Vice City two-note synth chime
    [523.25, 783.99].forEach((freq, idx) => {
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t + idx * 0.11);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t + idx * 0.11);
      g.gain.linearRampToValueAtTime(0.22, t + idx * 0.11 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + idx * 0.11 + 0.35);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t + idx * 0.11);
      osc.stop(t + idx * 0.11 + 0.38);
    });
  }

  playMissionPassed() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    // GTA-style triumphant synth brass chord fanfare (D minor -> A7 -> D major resolve)
    const notes = [
      { f: 293.66, start: 0.0, dur: 0.25 },
      { f: 440.00, start: 0.18, dur: 0.25 },
      { f: 523.25, start: 0.36, dur: 0.28 },
      { f: 587.33, start: 0.58, dur: 1.45 },
      { f: 440.00, start: 0.58, dur: 1.45 },
      { f: 369.99, start: 0.58, dur: 1.45 }
    ];
    for (const n of notes) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(n.f, t + n.start);
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1950, t + n.start);
      lp.frequency.exponentialRampToValueAtTime(650, t + n.start + n.dur);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t + n.start);
      g.gain.linearRampToValueAtTime(0.18, t + n.start + 0.03);
      g.gain.exponentialRampToValueAtTime(0.001, t + n.start + n.dur);
      osc.connect(lp);
      lp.connect(g);
      g.connect(this.masterGain);
      osc.start(t + n.start);
      osc.stop(t + n.start + n.dur + 0.05);
    }
  }

  playMissionFailed() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    [220, 164.81].forEach((freq, idx) => {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, t + idx * 0.28);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.72, t + idx * 0.28 + 0.45);
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 480;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.28, t + idx * 0.28);
      g.gain.exponentialRampToValueAtTime(0.001, t + idx * 0.28 + 0.5);
      osc.connect(lp);
      lp.connect(g);
      g.connect(this.masterGain);
      osc.start(t + idx * 0.28);
      osc.stop(t + idx * 0.28 + 0.55);
    });
  }

  playRadioComms() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    // Two-tone encrypted walkie/phone chirp
    [1480, 1920].forEach((freq, idx) => {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t + idx * 0.055);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.12, t + idx * 0.055);
      g.gain.exponentialRampToValueAtTime(0.001, t + idx * 0.055 + 0.048);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t + idx * 0.055);
      osc.stop(t + idx * 0.055 + 0.055);
    });
  }

  playCratePickup() {
    if (!this.ctx) return;
    this.playPickup();
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1174.66, t + 0.14);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.22, t + 0.14);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.48);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t + 0.14);
    osc.stop(t + 0.5);
  }

  playTrunkLatch() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    // Metallic car trunk latch click + heavy damped trunk slam thump
    const click = this.ctx.createOscillator();
    click.type = 'square';
    click.frequency.setValueAtTime(620, t);
    click.frequency.exponentialRampToValueAtTime(190, t + 0.06);
    const cg = this.ctx.createGain();
    cg.gain.setValueAtTime(0.18, t);
    cg.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
    click.connect(cg);
    cg.connect(this.masterGain);
    click.start(t);
    click.stop(t + 0.08);

    const slam = this.ctx.createOscillator();
    slam.type = 'triangle';
    slam.frequency.setValueAtTime(135, t + 0.08);
    slam.frequency.exponentialRampToValueAtTime(38, t + 0.24);
    const sg = this.ctx.createGain();
    sg.gain.setValueAtTime(0.42, t + 0.08);
    sg.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
    slam.connect(sg);
    sg.connect(this.masterGain);
    slam.start(t + 0.08);
    slam.stop(t + 0.28);
  }

  playBodyThud() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    // Soft heavy cloth/body thud
    const thud = this.ctx.createOscillator();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(105, t);
    thud.frequency.exponentialRampToValueAtTime(34, t + 0.18);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.45, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.20);
    thud.connect(g);
    g.connect(this.masterGain);
    thud.start(t);
    thud.stop(t + 0.22);

    const rustle = this.ctx.createBufferSource();
    rustle.buffer = this._noiseBuffer(0.16, 0.3);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(520, t);
    const rg = this.ctx.createGain();
    rg.gain.setValueAtTime(0.22, t);
    rg.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
    rustle.connect(lp);
    lp.connect(rg);
    rg.connect(this.masterGain);
    rustle.start(t);
  }

  playWaterSplash() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    // Filtered white-noise splash burst + low plunge plop
    const splash = this.ctx.createBufferSource();
    splash.buffer = this._noiseBuffer(0.65, 0.35);
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.1;
    bp.frequency.setValueAtTime(1250, t);
    bp.frequency.exponentialRampToValueAtTime(380, t + 0.55);
    const sg = this.ctx.createGain();
    sg.gain.setValueAtTime(0.65, t);
    sg.gain.exponentialRampToValueAtTime(0.001, t + 0.62);
    splash.connect(bp);
    bp.connect(sg);
    sg.connect(this.masterGain);
    splash.start(t);

    const plop = this.ctx.createOscillator();
    plop.type = 'sine';
    plop.frequency.setValueAtTime(220, t);
    plop.frequency.exponentialRampToValueAtTime(65, t + 0.16);
    const pg = this.ctx.createGain();
    pg.gain.setValueAtTime(0.32, t);
    pg.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    plop.connect(pg);
    pg.connect(this.masterGain);
    plop.start(t);
    plop.stop(t + 0.2);
  }

  initEngineAudio() {
    if (!this.ctx) return;
    this.engineOsc1 = this.ctx.createOscillator();
    this.engineOsc2 = this.ctx.createOscillator();
    this.engineFilter = this.ctx.createBiquadFilter();
    this.engineGain = this.ctx.createGain();

    this.engineOsc1.type = 'sawtooth';
    this.engineOsc2.type = 'triangle';

    this.engineOsc1.frequency.setValueAtTime(45, this.ctx.currentTime);
    this.engineOsc2.frequency.setValueAtTime(22.5, this.ctx.currentTime);

    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.setValueAtTime(400, this.ctx.currentTime);

    this.engineGain.gain.setValueAtTime(0, this.ctx.currentTime);

    this.engineOsc1.connect(this.engineFilter);
    this.engineOsc2.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.masterGain);

    this.engineOsc1.start();
    this.engineOsc2.start();
  }

  initTireAudio() {
    if (!this.ctx) return;
    // Create white noise buffer
    const bufferSize = this.ctx.sampleRate * 2;
    const noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const output = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      output[i] = Math.random() * 2 - 1;
    }

    this.tireNoiseNode = this.ctx.createBufferSource();
    this.tireNoiseNode.buffer = noiseBuffer;
    this.tireNoiseNode.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1100;
    filter.Q.value = 3.0;

    this.tireGain = this.ctx.createGain();
    this.tireGain.gain.setValueAtTime(0, this.ctx.currentTime);

    this.tireNoiseNode.connect(filter);
    filter.connect(this.tireGain);
    this.tireGain.connect(this.masterGain);

    this.tireNoiseNode.start();
  }

  updateEngine(rpmRatio, throttle, inCar) {
    if (!this.ctx || !this.engineGain) return;

    if (!inCar) {
      this.engineGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
      return;
    }

    // Base pitch from idle (50Hz) to redline (280Hz)
    const baseFreq = 50 + rpmRatio * 220;
    this.engineOsc1.frequency.setTargetAtTime(baseFreq, this.ctx.currentTime, 0.03);
    this.engineOsc2.frequency.setTargetAtTime(baseFreq * 0.5, this.ctx.currentTime, 0.03);

    // Filter opens with throttle
    const filterCutoff = 350 + throttle * 1200 + rpmRatio * 600;
    this.engineFilter.frequency.setTargetAtTime(filterCutoff, this.ctx.currentTime, 0.04);

    // Volume
    const targetGain = 0.15 + throttle * 0.12 + rpmRatio * 0.08;
    this.engineGain.gain.setTargetAtTime(targetGain, this.ctx.currentTime, 0.05);
  }

  updateTires(slipAmount) {
    if (!this.ctx || !this.tireGain) return;
    const targetGain = Math.min(Math.max(slipAmount - 0.25, 0) * 1.5, 0.3);
    this.tireGain.gain.setTargetAtTime(targetGain, this.ctx.currentTime, 0.05);
  }

  playGunshot(isAuto = false) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;

    // Noise crack
    const bufferSize = this.ctx.sampleRate * (isAuto ? 0.09 : 0.15);
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.2));
    }

    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;

    const noiseFilter = this.ctx.createBiquadFilter();
    noiseFilter.type = 'bandpass';
    noiseFilter.frequency.value = isAuto ? 1800 : 1200;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.7, t);
    gain.gain.exponentialRampToValueAtTime(0.01, t + (isAuto ? 0.08 : 0.14));

    // Bass thump
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(140, t);
    osc.frequency.exponentialRampToValueAtTime(30, t + 0.12);

    const oscGain = this.ctx.createGain();
    oscGain.gain.setValueAtTime(0.6, t);
    oscGain.gain.exponentialRampToValueAtTime(0.01, t + 0.12);

    noise.connect(noiseFilter);
    noiseFilter.connect(gain);
    gain.connect(this.masterGain);

    osc.connect(oscGain);
    oscGain.connect(this.masterGain);

    noise.start(t);
    osc.start(t);
    osc.stop(t + 0.15);
  }

  playHitMarker() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(800, t);
    osc.frequency.exponentialRampToValueAtTime(1200, t + 0.05);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.3, t);
    gain.gain.exponentialRampToValueAtTime(0.01, t + 0.05);

    osc.connect(gain);
    gain.connect(this.masterGain);

    osc.start(t);
    osc.stop(t + 0.06);
  }

  playPunch() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(110, t);
    osc.frequency.exponentialRampToValueAtTime(40, t + 0.1);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.5, t);
    gain.gain.exponentialRampToValueAtTime(0.01, t + 0.1);

    osc.connect(gain);
    gain.connect(this.masterGain);

    osc.start(t);
    osc.stop(t + 0.1);
  }

  playPedestrianGrunt(isFemale = false, isAngry = false) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    osc.type = isAngry ? 'sawtooth' : 'triangle';

    const baseFreq = isFemale ? (isAngry ? 260 : 215) : (isAngry ? 145 : 115);
    const dropFreq = isFemale ? 165 : 78;

    osc.frequency.setValueAtTime(baseFreq, t);
    osc.frequency.exponentialRampToValueAtTime(dropFreq, t + 0.18);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(isFemale ? 1450 : 880, t);
    filter.Q.value = 2.4;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(isAngry ? 0.45 : 0.32, t);
    gain.gain.exponentialRampToValueAtTime(0.01, t + 0.2);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);

    osc.start(t);
    osc.stop(t + 0.21);
  }

  playHorn() {
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
    const t = this.ctx.currentTime;
    const duration = 0.38;

    // Dual-tone automotive horn frequencies: ~440 Hz (high tone) and ~350 Hz (low tone)
    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();

    osc1.type = 'sawtooth';
    osc2.type = 'sawtooth';

    // Slight frequency modulation / initial settling ramp
    osc1.frequency.setValueAtTime(436, t);
    osc1.frequency.linearRampToValueAtTime(440, t + 0.03);
    osc2.frequency.setValueAtTime(347, t);
    osc2.frequency.linearRampToValueAtTime(350, t + 0.03);

    // Subtle LFO vibrato for realistic diaphragm acoustic resonance
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    lfo.frequency.setValueAtTime(26, t); // 26 Hz mechanical buzz
    lfoGain.gain.setValueAtTime(4.5, t); // ±4.5 Hz depth
    lfo.connect(osc1.frequency);
    lfo.connect(osc2.frequency);

    // Bandpass filter to sculpt horn acoustic body
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(820, t);
    filter.Q.setValueAtTime(1.6, t);

    // Horn envelope (subtle attack, sustain, quick release decay)
    const hornGain = this.ctx.createGain();
    hornGain.gain.setValueAtTime(0.001, t);
    hornGain.gain.linearRampToValueAtTime(0.35, t + 0.02);
    hornGain.gain.setValueAtTime(0.35, t + duration - 0.06);
    hornGain.gain.exponentialRampToValueAtTime(0.001, t + duration);

    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(hornGain);
    hornGain.connect(this.masterGain);

    lfo.start(t);
    osc1.start(t);
    osc2.start(t);

    lfo.stop(t + duration);
    osc1.stop(t + duration);
    osc2.stop(t + duration);
  }

  playCrash(speedRatio = 1.0) {
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
    const t = this.ctx.currentTime;
    const clampedSpeed = Math.max(0.2, Math.min(speedRatio, 2.0));
    const duration = 0.28 + clampedSpeed * 0.12;

    // 1. White noise burst for crunch / crumpling sheet metal
    const bufferSize = Math.floor(this.ctx.sampleRate * duration);
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      const decay = Math.exp(-i / (bufferSize * 0.35));
      data[i] = (Math.random() * 2 - 1) * decay;
    }

    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;

    // Crunch filter sweeping down from high crunch to low rumble
    const noiseFilter = this.ctx.createBiquadFilter();
    noiseFilter.type = 'bandpass';
    noiseFilter.frequency.setValueAtTime(2200, t);
    noiseFilter.frequency.exponentialRampToValueAtTime(350, t + duration);
    noiseFilter.Q.setValueAtTime(1.5, t);

    const noiseGain = this.ctx.createGain();
    const noiseLevel = Math.min(0.8, 0.4 + clampedSpeed * 0.3);
    noiseGain.gain.setValueAtTime(noiseLevel, t);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, t + duration);

    noise.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(this.masterGain);

    // 2. Heavy punchy bass thump with distortion
    const bassOsc = this.ctx.createOscillator();
    bassOsc.type = 'triangle';
    const startFreq = 120 + clampedSpeed * 30;
    bassOsc.frequency.setValueAtTime(startFreq, t);
    bassOsc.frequency.exponentialRampToValueAtTime(28, t + duration * 0.8);

    // Distortion waveshaper for bass crunch
    const waveShaper = this.ctx.createWaveShaper();
    const curveSamples = 256;
    const curve = new Float32Array(curveSamples);
    const k = 20 * clampedSpeed;
    const deg = Math.PI / 180;
    for (let i = 0; i < curveSamples; i++) {
      const x = (i * 2) / curveSamples - 1;
      curve[i] = ((3 + k) * x * 20 * deg) / (Math.PI + k * Math.abs(x));
    }
    waveShaper.curve = curve;

    const bassGain = this.ctx.createGain();
    const bassLevel = Math.min(0.9, 0.5 + clampedSpeed * 0.35);
    bassGain.gain.setValueAtTime(bassLevel, t);
    bassGain.gain.exponentialRampToValueAtTime(0.001, t + duration * 0.85);

    bassOsc.connect(waveShaper);
    waveShaper.connect(bassGain);
    bassGain.connect(this.masterGain);

    // 3. Resonant metallic clang / chassis ring
    const ringOsc = this.ctx.createOscillator();
    ringOsc.type = 'sawtooth';
    ringOsc.frequency.setValueAtTime(280, t);
    ringOsc.frequency.exponentialRampToValueAtTime(160, t + 0.2);

    const ringFilter = this.ctx.createBiquadFilter();
    ringFilter.type = 'bandpass';
    ringFilter.frequency.setValueAtTime(420, t);
    ringFilter.Q.setValueAtTime(4.0, t);

    const ringGain = this.ctx.createGain();
    ringGain.gain.setValueAtTime(0.25 * clampedSpeed, t);
    ringGain.gain.exponentialRampToValueAtTime(0.001, t + 0.22);

    ringOsc.connect(ringFilter);
    ringFilter.connect(ringGain);
    ringGain.connect(this.masterGain);

    noise.start(t);
    bassOsc.start(t);
    ringOsc.start(t);

    bassOsc.stop(t + duration);
    ringOsc.stop(t + 0.25);
  }

  setSiren(active) {
    if (this.isSirenActive === active) return;
    this.isSirenActive = active;

    if (!this.ctx) return;

    if (active) {
      if (!this.sirenOsc) {
        this.sirenOsc = this.ctx.createOscillator();
        this.sirenOsc.type = 'sawtooth';

        const filter = this.ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 1600;

        this.sirenGain = this.ctx.createGain();
        this.sirenGain.gain.value = 0.18;

        this.sirenOsc.connect(filter);
        filter.connect(this.sirenGain);
        this.sirenGain.connect(this.masterGain);

        this.sirenOsc.start();
      }

      let high = false;
      this.sirenInterval = setInterval(() => {
        if (!this.ctx || !this.sirenOsc) return;
        high = !high;
        const targetFreq = high ? 950 : 650;
        this.sirenOsc.frequency.setTargetAtTime(targetFreq, this.ctx.currentTime, 0.15);
      }, 500);

    } else {
      if (this.sirenInterval) {
        clearInterval(this.sirenInterval);
        this.sirenInterval = null;
      }
      if (this.sirenOsc) {
        this.sirenOsc.stop();
        this.sirenOsc.disconnect();
        this.sirenOsc = null;
      }
    }
  }

  _initLiveRadioAudio() {
    if (this.radioAudio || typeof Audio === 'undefined') return;
    this.radioAudio = new Audio();
    this.radioAudio.preload = 'none';
    this.radioAudio.volume = this.radioVolume;

    this.radioAudio.addEventListener('playing', () => {
      if (!this.isVehicleRadioActive || this.isRadioPaused) return;
      const station = this.getCurrentStation();
      if (!station || station.isOff) return;
      this._clearRadioFallbackTimer();
      this.radioMode = 'LIVE';
      this._setSynthRadioGain(0);
      if (this.onRadioStatusChange) {
        this.onRadioStatusChange(station, 'LIVE');
      }
    });

    this.radioAudio.addEventListener('error', () => {
      if (!this.isVehicleRadioActive || this.isRadioPaused) return;
      const station = this.getCurrentStation();
      if (!station || station.isOff) return;
      this._tryNextStreamOrSynth(this._radioRequestToken);
    });
  }

  async prefetchRadioBrowserBackups() {
    if (this._radioBrowserPrefetched || typeof fetch === 'undefined') return;
    this._radioBrowserPrefetched = true;
    const base = 'https://de1.api.radio-browser.info/json/stations/bytag/';
    const tasks = this.radioTracks
      .filter((s) => !s.isOff && s.tag)
      .map(async (station) => {
        try {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 5000);
          const url = `${base}${encodeURIComponent(station.tag)}?limit=4&hidebroken=true&order=clickcount&reverse=true`;
          const res = await fetch(url, { signal: controller.signal });
          clearTimeout(timeoutId);
          if (!res.ok) return;
          const items = await res.json();
          if (!Array.isArray(items)) return;
          for (const item of items) {
            const candidate = item?.url_resolved || item?.url;
            if (typeof candidate === 'string' && candidate.startsWith('https://') && !station.streams.includes(candidate)) {
              station.streams.push(candidate);
            }
          }
        } catch {
          // Offline or Radio-Browser unreachable; SomaFM & procedural synth remain active
        }
      });
    await Promise.allSettled(tasks);
  }

  playRadioStatic(duration = 0.22) {
    if (!this.ctx || !this.masterGain) return;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
    const t = this.ctx.currentTime;
    const size = Math.max(1, Math.floor(this.ctx.sampleRate * duration));
    const buffer = this.ctx.createBuffer(1, size, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < size; i++) {
      // Crisp FM crackle envelope (quick fade-in & fade-out)
      const norm = i / size;
      const env = Math.sin(norm * Math.PI);
      const pop = Math.random() < 0.012 ? 1.6 : 1.0;
      data[i] = (Math.random() * 2 - 1) * env * pop;
    }

    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1700, t);
    filter.frequency.exponentialRampToValueAtTime(1100, t + duration);
    filter.Q.value = 1.4;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.18, t);
    gain.gain.exponentialRampToValueAtTime(0.005, t + duration);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    noise.start(t);

    // Subtle analog FM heterodyne dial sweep
    const sweep = this.ctx.createOscillator();
    sweep.type = 'sine';
    sweep.frequency.setValueAtTime(1900, t);
    sweep.frequency.exponentialRampToValueAtTime(820, t + duration);

    const sweepGain = this.ctx.createGain();
    sweepGain.gain.setValueAtTime(0.022, t);
    sweepGain.gain.exponentialRampToValueAtTime(0.001, t + duration);

    sweep.connect(sweepGain);
    sweepGain.connect(this.masterGain);
    sweep.start(t);
    sweep.stop(t + duration + 0.02);
  }

  _setSynthRadioGain(target) {
    if (!this.ctx || !this.radioGain) return;
    this.radioGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.12);
  }

  _clearRadioFallbackTimer() {
    if (this._radioFallbackTimer) {
      clearTimeout(this._radioFallbackTimer);
      this._radioFallbackTimer = null;
    }
  }

  _stopLiveStream() {
    this._clearRadioFallbackTimer();
    this._radioRequestToken += 1;
    if (this.radioAudio) {
      try {
        this.radioAudio.pause();
        this.radioAudio.removeAttribute('src');
        this.radioAudio.load();
      } catch {
        // Ignore media reset errors
      }
    }
  }

  _startCurrentStationStream() {
    this._stopLiveStream();
    const station = this.getCurrentStation();
    if (!this.isVehicleRadioActive || this.isRadioPaused || !station || station.isOff) {
      this.radioMode = 'OFF';
      this._setSynthRadioGain(0);
      if (this.onRadioStatusChange && station) {
        this.onRadioStatusChange(station, 'OFF');
      }
      return;
    }

    const token = this._radioRequestToken;
    this._streamAttemptIndex = 0;

    if (!this.radioAudio || !station.streams || station.streams.length === 0) {
      this.radioMode = 'SYNTH';
      this._setSynthRadioGain(0.32);
      if (this.onRadioStatusChange) {
        this.onRadioStatusChange(station, 'SYNTH');
      }
      return;
    }

    this.radioMode = 'CONNECTING';
    this._setSynthRadioGain(0);
    if (this.onRadioStatusChange) {
      this.onRadioStatusChange(station, 'CONNECTING');
    }

    // If the live stream takes >3.5s to start buffering, fade in procedural synth until it connects
    this._radioFallbackTimer = setTimeout(() => {
      if (token !== this._radioRequestToken || !this.isVehicleRadioActive || this.isRadioPaused) return;
      if (this.radioMode === 'CONNECTING') {
        this.radioMode = 'SYNTH';
        this._setSynthRadioGain(0.28);
        if (this.onRadioStatusChange) {
          this.onRadioStatusChange(station, 'SYNTH');
        }
      }
    }, 3500);

    this._attemptStationStream(station, 0, token);
  }

  _attemptStationStream(station, idx, token) {
    if (token !== this._radioRequestToken || !this.isVehicleRadioActive || this.isRadioPaused) return;
    if (!this.radioAudio || !station.streams || idx >= station.streams.length) {
      this._clearRadioFallbackTimer();
      this.radioMode = 'SYNTH';
      this._setSynthRadioGain(0.32);
      if (this.onRadioStatusChange) {
        this.onRadioStatusChange(station, 'SYNTH');
      }
      return;
    }

    this._streamAttemptIndex = idx;
    const url = station.streams[idx];
    try {
      this.radioAudio.src = url;
      this.radioAudio.volume = this.radioVolume;
      const playPromise = this.radioAudio.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          if (token !== this._radioRequestToken) return;
          this._tryNextStreamOrSynth(token);
        });
      }
    } catch {
      this._tryNextStreamOrSynth(token);
    }
  }

  _tryNextStreamOrSynth(token) {
    if (token !== this._radioRequestToken || !this.isVehicleRadioActive || this.isRadioPaused) return;
    const station = this.getCurrentStation();
    if (!station || station.isOff) return;
    const nextIdx = (this._streamAttemptIndex || 0) + 1;
    this._attemptStationStream(station, nextIdx, token);
  }

  isRadioOff(index = this.currentStationIndex) {
    return !!this.radioTracks[index]?.isOff;
  }

  getOffStationIndex() {
    const idx = this.radioTracks.findIndex((s) => s.isOff);
    return idx >= 0 ? idx : this.radioTracks.length - 1;
  }

  getActiveStationCount() {
    return this.radioTracks.filter((s) => !s.isOff).length;
  }

  enterVehicleRadio(stationIndex) {
    if (typeof stationIndex === 'number' && stationIndex >= 0 && stationIndex < this.radioTracks.length) {
      this.currentStationIndex = stationIndex;
    }
    this.isVehicleRadioActive = true;
    this.isRadioPaused = false;
    const station = this.getCurrentStation();
    if (station && !station.isOff) {
      this.playRadioStatic(0.22);
      this._startCurrentStationStream();
    } else {
      this._stopLiveStream();
      this.radioMode = 'OFF';
      this._setSynthRadioGain(0);
      if (this.onRadioStatusChange && station) {
        this.onRadioStatusChange(station, 'OFF');
      }
    }
    return station;
  }

  exitVehicleRadio() {
    if (!this.isVehicleRadioActive && this.radioMode === 'OFF') return;
    this.isVehicleRadioActive = false;
    this.isRadioPaused = false;
    this._stopLiveStream();
    this.radioMode = 'OFF';
    this._setSynthRadioGain(0);
  }

  setRadioPaused(paused) {
    this.isRadioPaused = !!paused;
    if (!this.isVehicleRadioActive) return;
    if (this.isRadioPaused) {
      this._stopLiveStream();
      this._setSynthRadioGain(0);
    } else {
      const station = this.getCurrentStation();
      if (station && !station.isOff) {
        this._startCurrentStationStream();
      }
    }
  }

  setRadioStation(index) {
    if (index < 0 || index >= this.radioTracks.length) return this.getCurrentStation();
    this.currentStationIndex = index;
    const station = this.getCurrentStation();
    if (this.isVehicleRadioActive && !this.isRadioPaused) {
      this.playRadioStatic(station.isOff ? 0.08 : 0.22);
      this._startCurrentStationStream();
    }
    return station;
  }

  nextRadioStation() {
    const nextIdx = (this.currentStationIndex + 1) % this.radioTracks.length;
    return this.setRadioStation(nextIdx);
  }

  turnOffRadio() {
    return this.setRadioStation(this.getOffStationIndex());
  }

  getCurrentStation() {
    return this.radioTracks[this.currentStationIndex];
  }

  startRadio() {
    if (!this.ctx) return;
    let step = 0;

    // Procedural Synthwave generator (fallback when offline or buffering)
    const chordsFlashFM = [
      [220, 261.63, 329.63], // Am
      [174.61, 220, 261.63], // F
      [261.63, 329.63, 392], // C
      [196, 246.94, 293.66]  // G
    ];

    const notesTrap = [55, 65.41, 73.42, 82.41]; // 808 bass root notes

    this.radioInterval = setInterval(() => {
      if (!this.ctx || !this.isVehicleRadioActive || this.isRadioPaused || this.radioMode !== 'SYNTH') return;
      const station = this.getCurrentStation();
      if (!station || station.isOff) return;
      const style = station.synthStyle ?? 0;
      const t = this.ctx.currentTime;
      step = (step + 1) % 16;

      if (style === 0) { // Flash FM / Rock (Synthwave)
        const chordIdx = Math.floor(step / 4) % chordsFlashFM.length;
        const chord = chordsFlashFM[chordIdx];
        const note = chord[step % 3];

        // Synth pluck
        const osc = this.ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(note * 2, t);

        const filter = this.ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(1400, t);
        filter.frequency.exponentialRampToValueAtTime(300, t + 0.18);

        const gain = this.ctx.createGain();
        gain.gain.setValueAtTime(0.08, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);

        osc.connect(filter);
        filter.connect(gain);
        gain.connect(this.radioGain);

        osc.start(t);
        osc.stop(t + 0.2);

        // Retro Kick on 0, 4, 8, 12
        if (step % 4 === 0) {
          const kick = this.ctx.createOscillator();
          kick.frequency.setValueAtTime(130, t);
          kick.frequency.exponentialRampToValueAtTime(45, t + 0.08);

          const kickGain = this.ctx.createGain();
          kickGain.gain.setValueAtTime(0.2, t);
          kickGain.gain.exponentialRampToValueAtTime(0.01, t + 0.1);

          kick.connect(kickGain);
          kickGain.connect(this.radioGain);
          kick.start(t);
          kick.stop(t + 0.12);
        }

      } else if (style === 1) { // Vice Wave / Soul (Chillwave)
        if (step % 4 === 0) {
          const chordIdx = Math.floor(step / 4) % chordsFlashFM.length;
          const chord = chordsFlashFM[chordIdx];

          chord.forEach(freq => {
            const osc = this.ctx.createOscillator();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(freq * 1.5, t);

            const gain = this.ctx.createGain();
            gain.gain.setValueAtTime(0.03, t);
            gain.gain.exponentialRampToValueAtTime(0.001, t + 0.6);

            osc.connect(gain);
            gain.connect(this.radioGain);
            osc.start(t);
            osc.stop(t + 0.65);
          });
        }
      } else if (style === 2) { // Leonida Heat / Cyber FM (808 Trap)
        if (step % 8 === 0) {
          const bassNote = notesTrap[Math.floor(step / 4) % notesTrap.length];
          const bass = this.ctx.createOscillator();
          bass.type = 'sine';
          bass.frequency.setValueAtTime(bassNote, t);

          const bassGain = this.ctx.createGain();
          bassGain.gain.setValueAtTime(0.22, t);
          bassGain.gain.exponentialRampToValueAtTime(0.01, t + 0.35);

          bass.connect(bassGain);
          bassGain.connect(this.radioGain);
          bass.start(t);
          bass.stop(t + 0.38);
        }
      }
    }, 130);
  }

  playFlirtChime() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    [523.25, 659.25].forEach((freq, i) => {
      const o = this.ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(freq, t + i * 0.06);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t + i * 0.06);
      g.gain.linearRampToValueAtTime(0.09, t + i * 0.06 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.06 + 0.16);
      o.connect(g);
      g.connect(this.masterGain);
      o.start(t + i * 0.06);
      o.stop(t + i * 0.06 + 0.18);
    });
  }

  playKissSound() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    // Soft romantic chord + gentle lip-smack pop
    [523.25, 659.25, 783.99, 987.77].forEach((freq, i) => {
      const o = this.ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.setValueAtTime(freq, t + i * 0.04);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t + i * 0.04);
      g.gain.linearRampToValueAtTime(0.075, t + i * 0.04 + 0.06);
      g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.04 + 0.85);
      o.connect(g);
      g.connect(this.masterGain);
      o.start(t + i * 0.04);
      o.stop(t + i * 0.04 + 0.9);
    });

    const pop = this.ctx.createOscillator();
    pop.type = 'sine';
    pop.frequency.setValueAtTime(360, t);
    pop.frequency.exponentialRampToValueAtTime(720, t + 0.055);
    const pg = this.ctx.createGain();
    pg.gain.setValueAtTime(0.11, t);
    pg.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
    pop.connect(pg);
    pg.connect(this.masterGain);
    pop.start(t);
    pop.stop(t + 0.08);
  }

  playSlapSound() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const noise = this.ctx.createBufferSource();
    noise.buffer = this._noiseBuffer(0.16, 0.25);
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2200, t);
    bp.Q.value = 1.4;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.55, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    noise.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    noise.start(t);
  }
}
