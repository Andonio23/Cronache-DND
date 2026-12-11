/* =====================================================================================
   CRONACHE — js/media/audio.js
   BardoAudio — musica ed effetti
   Motore audio procedurale in Web Audio API: scenari ambientali, crepitio del camino, liuto
   Karplus-Strong, eco da dungeon, vento con LFO, tamburi da battaglia, compositore generativo,
   regia delle scene ed effetti sonori dei dadi.
   Il codice è quello dell'originale, riga per riga; cambiano solo i riferimenti ad altri moduli
   (nome → Layer.nome) e l'import iniziale dei dati statici. Il corpo non è indentato di proposito.
   ===================================================================================== */
(function (C) {
'use strict';
const { Core, Events, Media } = C;
const { clampInt } = Core;


/* ================= audio: il Bardo =================
   Motore procedurale in Web Audio API: nessun file, nessuna dipendenza, funziona offline.
   Il contesto audio nasce solo dopo un gesto dell'utente (Play, caricamento di un brano, tiro di dadi con effetti attivi). */
const BardoAudio = (() => {
  const STORAGE_KEY = 'cr_audio',
    CROSSFADE_S = 1.5,
    DUCK_LEVEL = 0.25;
  const SCENE_LIST = [
    ['taverna', 'Taverna e focolare', 'Ambienti ed effetti'],
    ['dungeon', 'Dungeon e ombre', 'Ambienti ed effetti'],
    ['selvaggio', 'Terre selvagge e viaggio', 'Ambienti ed effetti'],
    ['scontro', 'Scontro epico', 'Ambienti ed effetti'],
    ['playlist', 'Playlist musicale (a rotazione)', 'Musica di sottofondo'],
    ['cammino', "Cammino dell'avventuriero", 'Musica di sottofondo'],
    ['mistero', 'Mistero lunare', 'Musica di sottofondo'],
    ['epica', 'Eroica e solenne', 'Musica di sottofondo'],
    ['malinconia', 'Ricordi e malinconia', 'Musica di sottofondo'],
    ['file', 'Brano personale', 'Il tuo file']
  ];
  const SCENE_TRIM = {
    taverna: 1,
    dungeon: 0.72,
    selvaggio: 1,
    scontro: 0.85,
    playlist: 1.05,
    cammino: 1.1,
    mistero: 1.3,
    epica: 1,
    malinconia: 1.4,
    file: 1
  };
  const prefs = { on: false, sc: 'taverna', vol: 25, auto: true, sfx: true };
  try {
    const j = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (j && typeof j === 'object') {
      if (SCENE_LIST.some(value => value[0] === j.sc && value[0] !== 'file')) prefs.sc = j.sc;
      prefs.vol = clampInt(j.vol, 25, 0, 100);
      prefs.auto = j.auto !== false;
      prefs.sfx = j.sfx !== false;
    }
  } catch (err) {}
  /* si parte sempre in pausa: lo stato "on" viene salvato ma al caricamento non si applica */
  const listeners = [];
  let ctx = null,
    master = null,
    compressor = null,
    musicBus = null,
    sfxBus = null,
    reverbIn = null,
    buffers = null;
  let currentScene = null,
    inCombat = false,
    userOverride = false,
    statusMsg = '',
    userFile = { url: '', name: '' },
    lastSfxAt = 0,
    parkTimer = 0,
    rollBus = null,
    saveTimer2 = 0,
    duckGain = null,
    ducked = false;
  const leaving = new Set();
  const rand = (min, max) => min + Math.random() * (max - min),
    pick = list => list[Math.floor(Math.random() * list.length)],
    midiFreq = note => 440 * Math.pow(2, (note - 69) / 12);
  const volumeCurve = value => Math.pow(value / 100, 1.5);
  const save = () => {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ on: prefs.on, sc: prefs.sc, vol: prefs.vol, auto: prefs.auto, sfx: prefs.sfx })
      );
    } catch (err) {}
  };
  const saveSoon = () => {
    clearTimeout(saveTimer2);
    saveTimer2 = setTimeout(save, 300);
  };
  const notify = () =>
    listeners.forEach(listener => {
      try {
        listener();
      } catch (err) {}
    });
  const say = text => {
    statusMsg = text;
    notify();
  };
  const target = () => {
    const text = inCombat && prefs.auto && !userOverride ? 'scontro' : prefs.sc;
    return text === 'file' && !userFile.url ? 'taverna' : text;
  };

  /* ---------- piccoli attrezzi ---------- */
  const gainNode = (audioCtx, value) => {
    const node = audioCtx.createGain();
    node.gain.value = value;
    return node;
  };
  const filterNode = (audioCtx, type, freq, quality) => {
    const node = audioCtx.createBiquadFilter();
    node.type = type;
    node.frequency.value = freq;
    if (quality != null) node.Q.value = quality;
    return node;
  };
  const panner = (audioCtx, value) => {
    if (!audioCtx.createStereoPanner) return gainNode(audioCtx, 1);
    const node = audioCtx.createStereoPanner();
    node.pan.value = Math.max(-1, Math.min(1, value));
    return node;
  };
  const noise = (audioCtx, loop) => {
    const source = audioCtx.createBufferSource();
    source.buffer = buffers.nb;
    source.loop = !!loop;
    return source;
  };
  const free = (...nodes) => {
    nodes.forEach(node => {
      try {
        node.disconnect();
      } catch (err) {}
    });
  };
  const impulse = audioCtx => {
    const sampleRate = audioCtx.sampleRate,
      len = Math.floor(sampleRate * 3.2),
      audioBuffer = audioCtx.createBuffer(2, len, sampleRate);
    for (let channel = 0; channel < 2; channel++) {
      const samples = audioBuffer.getChannelData(channel);
      let smooth = 0;
      for (let i = 0; i < len; i++) {
        const progress = i / len,
          sample = (Math.random() * 2 - 1) * Math.pow(1 - progress, 2.8);
        smooth += (sample - smooth) * (0.6 - 0.45 * progress);
        samples[i] = smooth;
      }
    }
    return audioBuffer;
  };
  function ensure() {
    if (ctx) return ctx;
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return null;
    try {
      ctx = new AudioContext({ latencyHint: 'playback' });
    } catch (err) {
      try {
        ctx = new AudioContext();
      } catch (innerErr) {
        ctx = null;
        return null;
      }
    }
    const audioCtx = ctx,
      sampleRate = audioCtx.sampleRate;
    master = gainNode(audioCtx, volumeCurve(prefs.vol));
    compressor = audioCtx.createDynamicsCompressor();
    compressor.threshold.value = -14;
    compressor.knee.value = 18;
    compressor.ratio.value = 5;
    compressor.attack.value = 0.01;
    compressor.release.value = 0.3;
    master.connect(compressor);
    compressor.connect(audioCtx.destination);
    duckGain = gainNode(audioCtx, ducked ? DUCK_LEVEL : 1);
    duckGain.connect(master);
    musicBus = gainNode(audioCtx, 0);
    musicBus.connect(duckGain);
    sfxBus = gainNode(audioCtx, 0.9);
    sfxBus.connect(master);
    const audioBuffer = audioCtx.createBuffer(1, sampleRate * 3, sampleRate),
      samples = audioBuffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    buffers = { nb: audioBuffer, ks: new Map() };
    reverbIn = gainNode(audioCtx, 1);
    const conv = audioCtx.createConvolver(),
      rvOut = gainNode(audioCtx, 0.85);
    conv.buffer = impulse(audioCtx);
    reverbIn.connect(conv);
    conv.connect(rvOut);
    rvOut.connect(musicBus);
    audioCtx.onstatechange = () => notify();
    return audioCtx;
  }

  /* ---------- una scena è un insieme di sorgenti e timer che si spegne tutto insieme ---------- */
  function mkScene(audioCtx) {
    const scene = { c: audioCtx, dead: false, srcs: new Set(), nodes: [], timers: new Set(), onKill: null };
    scene.n = (...nodes) => {
      scene.nodes.push(...nodes);
      return nodes[0];
    };
    scene.src = source => {
      scene.srcs.add(source);
      source.addEventListener('ended', () => scene.srcs.delete(source));
      return source;
    };
    scene.at = (callback, delayMs) => {
      const id = setTimeout(() => {
        scene.timers.delete(id);
        if (scene.dead) return;
        try {
          callback();
        } catch (err) {
          console.warn('bardo', err);
        }
      }, delayMs);
      scene.timers.add(id);
      return id;
    };
    scene.every = (callback, minMs, maxMs) => {
      const schedule = () =>
        scene.at(
          () => {
            try {
              if (audioCtx.state === 'running') callback();
            } catch (err) {
              console.warn('bardo', err);
            }
            schedule();
          },
          rand(minMs, maxMs)
        );
      schedule();
    };
    /* pianificatore audio a finestra (lookahead) per la sintesi musicale: non legge lo stato della partita */
    scene.tick = (callback, intervalMs) => {
      const id = setInterval(() => {
        if (scene.dead) return;
        try {
          if (audioCtx.state === 'running') callback();
        } catch (err) {
          console.warn('bardo', err);
        }
      }, intervalMs);
      scene.timers.add(id);
    };
    scene.kill = () => {
      if (scene.dead) return;
      scene.dead = true;
      scene.timers.forEach(id => {
        clearTimeout(id);
        clearInterval(id);
      });
      scene.timers.clear();
      try {
        scene.onKill && scene.onKill();
      } catch (err) {}
      scene.srcs.forEach(src => {
        try {
          src.stop();
        } catch (err) {}
      });
      scene.srcs.clear();
      free(...scene.nodes);
      scene.nodes.length = 0;
    };
    return scene;
  }

  /* accordo sostenuto: più voci leggermente scordate, filtro che respira, entrata e uscita lente */
  function padChord(scene, dest, notes, opts) {
    const audioCtx = scene.c,
      time = opts.t != null ? opts.t : audioCtx.currentTime + 0.05,
      fade = opts.fade,
      end = time + opts.dur;
    const envelope = gainNode(audioCtx, 0),
      mix = gainNode(audioCtx, 1 / Math.sqrt(notes.length * 2)),
      lowpass = filterNode(audioCtx, 'lowpass', opts.lp * 0.7, 0.4);
    envelope.gain.setValueAtTime(0, time);
    envelope.gain.linearRampToValueAtTime(opts.a, time + fade);
    envelope.gain.setValueAtTime(opts.a, end - fade);
    envelope.gain.linearRampToValueAtTime(0, end);
    lowpass.frequency.setValueAtTime(opts.lp * 0.7, time);
    lowpass.frequency.linearRampToValueAtTime(opts.lp * 1.15, time + opts.dur * 0.5);
    lowpass.frequency.linearRampToValueAtTime(opts.lp * 0.7, end);
    mix.connect(envelope);
    envelope.connect(lowpass);
    lowpass.connect(dest);
    let first = null;
    notes.forEach(note =>
      [-1, 1].forEach(side => {
        const osc = audioCtx.createOscillator();
        osc.type = opts.type;
        osc.frequency.value = midiFreq(note);
        osc.detune.value = side * (opts.det || 5) + rand(-2, 2);
        osc.connect(mix);
        osc.start(time);
        osc.stop(end + 0.1);
        scene.src(osc);
        if (!first) first = osc;
      })
    );
    first.addEventListener('ended', () => free(mix, envelope, lowpass));
  }

  /* corda pizzicata (Karplus-Strong) generata una volta per nota e riusata */
  function ksBuf(audioCtx, freq) {
    const key = freq.toFixed(1),
      hit = buffers.ks.get(key);
    if (hit) return hit;
    const sampleRate = audioCtx.sampleRate,
      value = Math.max(2, Math.round(sampleRate / freq)),
      len = Math.floor(sampleRate * 2.8),
      dec = Math.min(0.9995, Math.max(0.95, Math.exp(-6.9 / (2.4 * freq))));
    const buf = audioCtx.createBuffer(1, len, sampleRate),
      samples = buf.getChannelData(0),
      ring = new Float32Array(value);
    let smooth = 0,
      peak = 0;
    for (let i = 0; i < value; i++) {
      smooth += (Math.random() * 2 - 1 - smooth) * 0.5;
      ring[i] = smooth;
      peak = Math.max(peak, Math.abs(smooth));
    }
    if (peak > 0) for (let i = 0; i < value; i++) ring[i] /= peak;
    let pos = 0;
    for (let i = 0; i < len; i++) {
      const current = ring[pos],
        following = ring[(pos + 1) % value];
      samples[i] = current;
      ring[pos] = dec * 0.5 * (current + following);
      pos = (pos + 1) % value;
    }
    const fadeLen = Math.min(2000, len);
    for (let i = 0; i < fadeLen; i++) samples[len - 1 - i] *= i / fadeLen;
    const entry = { buf, rate: (freq * (value + 0.5)) / sampleRate };
    buffers.ks.set(key, entry);
    if (buffers.ks.size > 48) buffers.ks.delete(buffers.ks.keys().next().value);
    return entry;
  }
  function pluck(audioCtx, dest, reverb, freq, time, vel) {
    const pluckBuf = ksBuf(audioCtx, freq),
      source = audioCtx.createBufferSource();
    source.buffer = pluckBuf.buf;
    source.playbackRate.value = pluckBuf.rate;
    const lowpass = filterNode(audioCtx, 'lowpass', 2600, 0.5),
      amp = gainNode(audioCtx, vel),
      stereo = panner(audioCtx, rand(-0.4, 0.4)),
      reverbSend = reverb ? gainNode(audioCtx, 0.55) : null;
    source.connect(lowpass);
    lowpass.connect(amp);
    amp.connect(stereo);
    stereo.connect(dest);
    if (reverbSend) {
      stereo.connect(reverbSend);
      reverbSend.connect(reverb);
    }
    source.start(time);
    source.onended = () => free(source, lowpass, amp, stereo, reverbSend || source);
  }

  /* ---------- musica di sottofondo: piccolo compositore generativo ----------
     Progressioni di accordi, basso, arpeggi e melodie che si ricombinano senza mai ripetersi uguali.
     Ogni "brano" è solo una descrizione (tempo, accordi, scala, strumenti): compose() la esegue. */
  const PARTIALS = {
    bell: [
      [1, 1, 2.6],
      [2.76, 0.3, 1.6],
      [5.4, 0.12, 0.9],
      [8.9, 0.05, 0.5]
    ],
    piano: [
      [1, 1, 1.9],
      [2, 0.5, 1.2],
      [3, 0.22, 0.7],
      [4.01, 0.1, 0.45]
    ]
  };
  function voice(audioCtx, dest, reverb, kind, note, time, dur, vel) {
    const freq = midiFreq(note);
    if (kind === 'pluck') {
      pluck(audioCtx, dest, reverb, freq, time, vel);
      return;
    }
    const stereo = panner(audioCtx, rand(-0.35, 0.35)),
      reverbSend = gainNode(audioCtx, kind === 'bell' ? 0.7 : 0.45),
      all = [stereo, reverbSend];
    stereo.connect(dest);
    stereo.connect(reverbSend);
    reverbSend.connect(reverb);
    let last = null;
    if (PARTIALS[kind]) {
      const lowpass = filterNode(audioCtx, 'lowpass', kind === 'piano' ? 3200 : 7000, 0.4);
      lowpass.connect(stereo);
      all.push(lowpass);
      PARTIALS[kind].forEach(([ratio, amp, decay]) => {
        const osc1 = audioCtx.createOscillator(),
          envelope = gainNode(audioCtx, 0);
        osc1.type = 'sine';
        osc1.frequency.value = freq * ratio;
        osc1.connect(envelope);
        envelope.connect(lowpass);
        all.push(osc1, envelope);
        envelope.gain.setValueAtTime(0, time);
        envelope.gain.linearRampToValueAtTime(vel * amp * 0.6, time + 0.005);
        envelope.gain.exponentialRampToValueAtTime(0.0001, time + decay);
        osc1.start(time);
        osc1.stop(time + decay + 0.1);
        if (!last) last = osc1;
      });
    } else {
      const isHorn = kind === 'horn',
        lowpass = filterNode(audioCtx, 'lowpass', isHorn ? 1300 : 3200, 0.5),
        envelope = gainNode(audioCtx, 0),
        osc1 = audioCtx.createOscillator(),
        osc2 = audioCtx.createOscillator(),
        osc2Gain = gainNode(audioCtx, isHorn ? 0.6 : 0.12),
        vib = audioCtx.createOscillator(),
        vibratoDepth = gainNode(audioCtx, isHorn ? 5 : 8),
        att = isHorn ? 0.28 : 0.09,
        rel = isHorn ? 0.6 : 0.35,
        endTime = time + dur;
      osc1.type = isHorn ? 'sawtooth' : 'sine';
      osc2.type = isHorn ? 'sawtooth' : 'triangle';
      osc1.frequency.value = freq;
      osc2.frequency.value = isHorn ? freq : freq * 2;
      osc2.detune.value = isHorn ? 8 : 0;
      vib.frequency.value = 5.2;
      vib.connect(vibratoDepth);
      vibratoDepth.connect(osc1.detune);
      vibratoDepth.connect(osc2.detune);
      osc1.connect(lowpass);
      osc2.connect(osc2Gain);
      osc2Gain.connect(lowpass);
      lowpass.connect(envelope);
      envelope.connect(stereo);
      envelope.gain.setValueAtTime(0, time);
      envelope.gain.linearRampToValueAtTime(vel * (isHorn ? 0.32 : 0.5), time + att);
      envelope.gain.setValueAtTime(vel * (isHorn ? 0.32 : 0.5), Math.max(time + att, endTime));
      envelope.gain.linearRampToValueAtTime(0, endTime + rel);
      [osc1, osc2, vib].forEach(node => {
        node.start(time);
        node.stop(endTime + rel + 0.1);
      });
      all.push(lowpass, envelope, osc1, osc2, osc2Gain, vib, vibratoDepth);
      last = osc1;
    }
    last.onended = () => free(...all);
  }
  function timp(audioCtx, dest, reverb, time, velocity) {
    const osc = audioCtx.createOscillator(),
      envelope = gainNode(audioCtx, 0),
      noiseSrc = noise(audioCtx, false),
      noiseFilter = filterNode(audioCtx, 'lowpass', 300, 0.7),
      noiseGain = gainNode(audioCtx, 0),
      reverbSend = gainNode(audioCtx, 0.5);
    osc.type = 'sine';
    osc.frequency.setValueAtTime(95, time);
    osc.frequency.exponentialRampToValueAtTime(52, time + 0.35);
    envelope.gain.setValueAtTime(0, time);
    envelope.gain.linearRampToValueAtTime(velocity, time + 0.01);
    envelope.gain.exponentialRampToValueAtTime(0.0001, time + 1.1);
    noiseGain.gain.setValueAtTime(0, time);
    noiseGain.gain.linearRampToValueAtTime(velocity * 0.6, time + 0.004);
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, time + 0.12);
    osc.connect(envelope);
    envelope.connect(dest);
    envelope.connect(reverbSend);
    reverbSend.connect(reverb);
    noiseSrc.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(dest);
    osc.start(time);
    osc.stop(time + 1.2);
    noiseSrc.start(time, rand(0, 2));
    noiseSrc.stop(time + 0.2);
    osc.onended = () => free(osc, envelope, noiseSrc, noiseFilter, noiseGain, reverbSend);
  }
  /* basso: una nota lunga che entra piano e si spegne con l'accordo */
  function bassNote(audioCtx, dest, note, time, dur, velocity) {
    const osc = audioCtx.createOscillator(),
      envelope = gainNode(audioCtx, 0);
    osc.type = 'sine';
    osc.frequency.value = midiFreq(note);
    osc.connect(envelope);
    envelope.connect(dest);
    envelope.gain.setValueAtTime(0, time);
    envelope.gain.linearRampToValueAtTime(velocity, time + 0.25);
    envelope.gain.setValueAtTime(velocity, time + dur * 0.75);
    envelope.gain.linearRampToValueAtTime(0, time + dur);
    osc.start(time);
    osc.stop(time + dur + 0.1);
    osc.onended = () => free(osc, envelope);
  }
  const SONGS = {
    cammino: {
      bpm: 76,
      beats: 4,
      cb: 2,
      pad: { type: 'triangle', lp: 900, a: 0.5, fade: 2.6 },
      bass: 0.4,
      prog: [
        { b: 38, p: [50, 57, 62, 66], t: [62, 66, 69, 74] },
        { b: 33, p: [45, 57, 61, 64], t: [57, 61, 64, 69] },
        { b: 35, p: [47, 54, 59, 62], t: [59, 62, 66, 71] },
        { b: 31, p: [43, 55, 59, 62], t: [59, 62, 67, 71] }
      ],
      scale: [62, 64, 66, 67, 69, 71, 73, 74, 76, 78, 79, 81],
      arp: { k: 'pluck', v: 0.22, p: 0.85, pat: [0, 1, 2, 1, 3, 2, 1, 2], o: 0 },
      mel: {
        k: 'flute',
        v: 0.5,
        p: 0.6,
        on: 0,
        r: [
          [
            [0, 1.5],
            [1.5, 0.5],
            [2, 2]
          ],
          [
            [0, 2],
            [2, 1],
            [3, 1]
          ],
          [
            [1, 1],
            [2, 2]
          ],
          [[0, 4]]
        ]
      }
    },
    mistero: {
      bpm: 54,
      beats: 4,
      cb: 2,
      pad: { type: 'triangle', lp: 700, a: 0.4, fade: 3.5 },
      bass: 0.32,
      prog: [
        { b: 33, p: [45, 57, 60, 64], t: [64, 69, 72, 76] },
        { b: 41, p: [41, 57, 60, 65], t: [65, 69, 72, 77] },
        { b: 36, p: [48, 55, 60, 64], t: [64, 67, 72, 76] },
        { b: 40, p: [40, 55, 59, 64], t: [64, 67, 71, 76] }
      ],
      scale: [69, 71, 72, 74, 76, 77, 79, 81, 83, 84, 86],
      arp: { k: 'bell', v: 0.2, p: 0.55, pat: [0, 1, 2, 3, 2, 1, 3, 2], o: 12 },
      mel: {
        k: 'bell',
        v: 0.26,
        p: 0.5,
        on: 1,
        r: [
          [
            [0, 2],
            [3, 1]
          ],
          [[1, 1]],
          [
            [0, 1],
            [2, 2]
          ]
        ]
      }
    },
    epica: {
      bpm: 66,
      beats: 4,
      cb: 2,
      pad: { type: 'sawtooth', lp: 900, a: 0.3, fade: 3, l2: { type: 'triangle', lp: 700, a: 0.35 } },
      bass: 0.5,
      timp: 0.55,
      prog: [
        { b: 38, p: [50, 57, 62, 65], t: [62, 65, 69, 74] },
        { b: 34, p: [46, 58, 62, 65], t: [62, 65, 70, 74] },
        { b: 41, p: [41, 57, 60, 65], t: [60, 65, 69, 72] },
        { b: 36, p: [48, 55, 60, 64], t: [60, 64, 67, 72] }
      ],
      scale: [62, 64, 65, 67, 69, 70, 72, 74, 76, 77, 79],
      mel: {
        k: 'horn',
        v: 0.6,
        p: 0.75,
        on: 0,
        r: [
          [
            [0, 3],
            [3, 1]
          ],
          [
            [0, 2],
            [2, 2]
          ],
          [
            [0, 1.5],
            [1.5, 1.5],
            [3, 1]
          ],
          [[0, 4]]
        ]
      }
    },
    malinconia: {
      bpm: 58,
      beats: 4,
      cb: 2,
      pad: { type: 'sine', lp: 500, a: 0.3, fade: 3 },
      bass: 0.28,
      prog: [
        { b: 40, p: [52, 59, 64, 67], t: [59, 64, 67, 71] },
        { b: 36, p: [48, 55, 60, 64], t: [60, 64, 67, 72] },
        { b: 31, p: [43, 55, 59, 62], t: [59, 62, 67, 71] },
        { b: 38, p: [50, 57, 62, 66], t: [62, 66, 69, 74] }
      ],
      scale: [64, 66, 67, 69, 71, 72, 74, 76, 78, 79, 81, 83],
      arp: { k: 'piano', v: 0.26, p: 0.9, pat: [0, 1, 2, 3, 2, 1, 2, 1], o: 0 },
      mel: {
        k: 'piano',
        v: 0.36,
        p: 0.55,
        on: 1,
        r: [
          [
            [0, 1],
            [1, 1],
            [2, 2]
          ],
          [
            [0, 2],
            [2, 2]
          ],
          [
            [1, 1.5],
            [2.5, 1.5]
          ]
        ]
      }
    }
  };
  /* list: uno o più brani; con più brani si passa al successivo ogni rot millisecondi, a fine battuta */
  function compose(scene, out, reverb, list, rot) {
    const audioCtx = scene.c,
      pad = gainNode(audioCtx, 0.55),
      bassBus = gainNode(audioCtx, 0.7),
      arpBus = gainNode(audioCtx, 0.6),
      melodyBus = gainNode(audioCtx, 0.6),
      drumBus = gainNode(audioCtx, 0.7);
    [pad, bassBus, arpBus, melodyBus, drumBus].forEach(bus => bus.connect(out));
    scene.n(pad, bassBus, arpBus, melodyBus, drumBus);
    let songIdx = 0,
      barNum = 0,
      melodyIdx = 0,
      nextTime = audioCtx.currentTime + 0.2,
      until = Date.now() + (rot || 1e15);
    const reset = () => {
      barNum = 0;
      melodyIdx = Math.floor(list[songIdx].scale.length / 2);
    };
    reset();
    const bar = time => {
      const song = list[songIdx],
        beatDur = 60 / song.bpm,
        barLen = beatDur * song.beats,
        chord = song.prog[Math.floor(barNum / song.cb) % song.prog.length];
      if (barNum % song.cb === 0) {
        const dur = song.cb * barLen + song.pad.fade;
        padChord(scene, pad, chord.p, {
          t: time,
          type: song.pad.type,
          lp: song.pad.lp,
          a: song.pad.a,
          fade: song.pad.fade,
          dur,
          det: 6
        });
        if (song.pad.l2)
          padChord(scene, pad, chord.p, {
            t: time,
            type: song.pad.l2.type,
            lp: song.pad.l2.lp,
            a: song.pad.l2.a,
            fade: song.pad.fade,
            dur,
            det: 5
          });
        bassNote(audioCtx, bassBus, chord.b, time, song.cb * barLen, song.bass);
        if (song.timp) timp(audioCtx, drumBus, reverb, time, song.timp);
      } else if (song.timp && Math.random() < 0.5)
        timp(audioCtx, drumBus, reverb, time + 2 * beatDur, song.timp * 0.45);
      const arp = song.arp;
      if (arp)
        for (let i = 0; i < song.beats * 2; i++)
          if (Math.random() < arp.p)
            voice(
              audioCtx,
              arpBus,
              reverb,
              arp.k,
              chord.t[arp.pat[i % arp.pat.length] % chord.t.length] + arp.o,
              time + (i * beatDur) / 2 + rand(0, 0.012),
              beatDur,
              arp.v * (i % 2 ? 0.7 : 1) * rand(0.8, 1.05)
            );
      const melody = song.mel;
      if (melody && barNum % 2 === melody.on && Math.random() < melody.p) {
        const pcs = chord.t.map(note => note % 12),
          cand = [];
        song.scale.forEach((note, i) => {
          if (pcs.includes(note % 12)) cand.push(i);
        });
        cand.sort((left, bus) => Math.abs(left - melodyIdx) - Math.abs(bus - melodyIdx));
        melodyIdx = cand[Math.floor(Math.random() * Math.min(2, cand.length))];
        pick(melody.r).forEach(([start, dur], j) => {
          if (j) melodyIdx = Math.max(0, Math.min(song.scale.length - 1, melodyIdx + pick([-2, -1, -1, 0, 1, 1, 2])));
          voice(
            audioCtx,
            melodyBus,
            reverb,
            melody.k,
            song.scale[melodyIdx],
            time + start * beatDur,
            dur * beatDur * 0.95,
            melody.v * rand(0.85, 1.05)
          );
        });
      }
      barNum++;
      return barLen;
    };
    scene.tick(() => {
      if (nextTime < audioCtx.currentTime) nextTime = audioCtx.currentTime + 0.1;
      while (nextTime < audioCtx.currentTime + 2.6) {
        if (list.length > 1 && Date.now() > until && barNum > 0 && barNum % list[songIdx].cb === 0) {
          songIdx = (songIdx + 1) % list.length;
          until = Date.now() + rot;
          reset();
        }
        nextTime += bar(nextTime);
      }
    }, 300);
  }

  /* ---------- gli scenari ---------- */
  const SCENES = {
    taverna(scene, out, reverb) {
      const audioCtx = scene.c;
      /* bordone in quinte giuste, filtrato passabasso */
      const pad = gainNode(audioCtx, 0.55),
        padReverb = gainNode(audioCtx, 0.4);
      pad.connect(out);
      pad.connect(padReverb);
      padReverb.connect(reverb);
      scene.n(pad, padReverb);
      const chords = [
        [38, 45, 50, 57],
        [43, 50, 55, 62],
        [45, 52, 57, 64],
        [41, 48, 53, 60]
      ];
      let chordIdx = 0;
      const next = () => {
        const chord = chords[chordIdx];
        padChord(scene, pad, chord, { type: 'triangle', lp: 560, a: 0.75, fade: 5, dur: 18, det: 5 });
        padChord(scene, pad, chord, { type: 'sawtooth', lp: 360, a: 0.22, fade: 5, dur: 18, det: 7 });
        let nextIdx;
        do {
          nextIdx = Math.floor(Math.random() * chords.length);
        } while (nextIdx === chordIdx);
        chordIdx = nextIdx;
        scene.at(next, 13000);
      };
      next();
      /* camino: rombo grave, sfrigolio e schiocchi */
      const fire = gainNode(audioCtx, 0.8);
      fire.connect(out);
      scene.n(fire);
      const rumble = scene.src(noise(audioCtx, true)),
        rumbleFilter = filterNode(audioCtx, 'lowpass', 260, 0.6),
        rumbleGain = gainNode(audioCtx, 1.6);
      rumble.connect(rumbleFilter);
      rumbleFilter.connect(rumbleGain);
      rumbleGain.connect(fire);
      rumble.start(0, rand(0, 2));
      scene.n(rumbleFilter, rumbleGain);
      const lfo = scene.src(audioCtx.createOscillator()),
        lfoDepth = gainNode(audioCtx, 0.5);
      lfo.frequency.value = 0.21;
      lfo.connect(lfoDepth);
      lfoDepth.connect(rumbleGain.gain);
      lfo.start();
      scene.n(lfoDepth);
      const hiss = scene.src(noise(audioCtx, true)),
        hissFilter = filterNode(audioCtx, 'bandpass', 5200, 0.7),
        hissGain = gainNode(audioCtx, 0.07);
      hiss.connect(hissFilter);
      hissFilter.connect(hissGain);
      hissGain.connect(fire);
      hiss.start(0, rand(0, 2));
      scene.n(hissFilter, hissGain);
      const pop = (time, big) => {
        const noiseSrc = noise(audioCtx, false),
          bandpass = filterNode(audioCtx, 'bandpass', big ? rand(700, 1500) : rand(1400, 4800), rand(0.9, 2.4)),
          envelope = gainNode(audioCtx, 0),
          stereo = panner(audioCtx, rand(-0.5, 0.2)),
          dur = big ? rand(0.05, 0.11) : rand(0.012, 0.05),
          amp = big ? rand(0.5, 1) : Math.pow(Math.random(), 2) * 0.7 + 0.08;
        noiseSrc.connect(bandpass);
        bandpass.connect(envelope);
        envelope.connect(stereo);
        stereo.connect(fire);
        envelope.gain.setValueAtTime(0, time);
        envelope.gain.linearRampToValueAtTime(amp, time + 0.002);
        envelope.gain.exponentialRampToValueAtTime(0.0001, time + 0.002 + dur);
        noiseSrc.start(time, rand(0, 2.6));
        noiseSrc.stop(time + dur + 0.05);
        noiseSrc.onended = () => free(noiseSrc, bandpass, envelope, stereo);
      };
      scene.every(
        () => {
          const value = audioCtx.currentTime + 0.01,
            value2 = Math.random() < 0.3 ? Math.floor(rand(2, 5)) : 1;
          for (let i = 0; i < value2; i++) pop(value + i * rand(0.015, 0.09), Math.random() < 0.07);
        },
        80,
        380
      );
      /* liuto: rare note arpeggiate nella pentatonica di re minore */
      const lute = gainNode(audioCtx, 1);
      lute.connect(out);
      scene.n(lute);
      const sca = [62, 65, 67, 69, 72, 74, 77];
      const arp = () => {
        const startTime = audioCtx.currentTime + 0.05,
          noteCount = Math.floor(rand(3, 6)),
          ascending = Math.random() < 0.6,
          startIdx = Math.floor(rand(0, sca.length - 3)),
          gap = rand(0.2, 0.34);
        for (let i = 0; i < noteCount; i++) {
          const idx = Math.max(
            0,
            Math.min(sca.length - 1, ascending ? startIdx + i : Math.min(sca.length - 1, startIdx + noteCount - 1) - i)
          );
          pluck(audioCtx, lute, reverb, midiFreq(sca[idx]), startTime + i * gap, 0.26 * (0.85 + 0.3 * Math.random()));
        }
      };
      scene.at(arp, 4500);
      scene.every(arp, 12000, 30000);
    },
    dungeon(scene, out, reverb) {
      const audioCtx = scene.c;
      const droneBus = gainNode(audioCtx, 0.9),
        droneWet = gainNode(audioCtx, 0.55);
      droneBus.connect(out);
      droneBus.connect(droneWet);
      droneWet.connect(reverb);
      scene.n(droneBus, droneWet);
      /* drone: Mi1 con una lenta deriva, Mi2 ruvido e un Fa2 appena percepibile che batte contro di lui */
      const osc1 = scene.src(audioCtx.createOscillator()),
        gain1 = gainNode(audioCtx, 0.7),
        lfo1 = scene.src(audioCtx.createOscillator()),
        lfoDepth1 = gainNode(audioCtx, 9);
      osc1.type = 'sine';
      osc1.frequency.value = 41.2;
      osc1.connect(gain1);
      gain1.connect(droneBus);
      lfo1.frequency.value = 0.063;
      lfo1.connect(lfoDepth1);
      lfoDepth1.connect(osc1.detune);
      osc1.start();
      lfo1.start();
      scene.n(gain1, lfoDepth1);
      const osc2 = scene.src(audioCtx.createOscillator()),
        filter2 = filterNode(audioCtx, 'lowpass', 200, 0.7),
        gain2 = gainNode(audioCtx, 0.22),
        lfo2 = scene.src(audioCtx.createOscillator()),
        lfoDepth2 = gainNode(audioCtx, 90);
      osc2.type = 'sawtooth';
      osc2.frequency.value = 82.41;
      osc2.connect(filter2);
      filter2.connect(gain2);
      gain2.connect(droneBus);
      lfo2.frequency.value = 0.045;
      lfo2.connect(lfoDepth2);
      lfoDepth2.connect(filter2.frequency);
      osc2.start();
      lfo2.start();
      scene.n(filter2, gain2, lfoDepth2);
      const osc3 = scene.src(audioCtx.createOscillator()),
        filter3 = filterNode(audioCtx, 'lowpass', 260, 0.5),
        gain3 = gainNode(audioCtx, 0.08);
      osc3.type = 'triangle';
      osc3.frequency.value = 87.31;
      osc3.connect(filter3);
      filter3.connect(gain3);
      gain3.connect(droneBus);
      osc3.start();
      scene.n(filter3, gain3);
      /* soffio d'aria nei cunicoli */
      const airNoise = scene.src(noise(audioCtx, true)),
        airFilter = filterNode(audioCtx, 'bandpass', 400, 1.3),
        airGain = gainNode(audioCtx, 0),
        airPan = panner(audioCtx, rand(-0.4, 0.4));
      airNoise.connect(airFilter);
      airFilter.connect(airGain);
      airGain.connect(airPan);
      airPan.connect(out);
      airNoise.start(0, rand(0, 2));
      scene.n(airFilter, airGain, airPan);
      const breath = () => {
        const time = audioCtx.currentTime + 0.05,
          dur = rand(5, 9),
          freqStart = rand(250, 420),
          freqEnd = freqStart * rand(1.3, 1.9);
        airFilter.frequency.cancelScheduledValues(time);
        airFilter.frequency.setValueAtTime(freqStart, time);
        airFilter.frequency.linearRampToValueAtTime(freqEnd, time + dur);
        airGain.gain.cancelScheduledValues(time);
        airGain.gain.setValueAtTime(0, time);
        airGain.gain.linearRampToValueAtTime(rand(0.28, 0.45), time + dur * 0.45);
        airGain.gain.linearRampToValueAtTime(0, time + dur);
      };
      scene.at(breath, 2500);
      scene.every(breath, 10000, 21000);
      /* gocce lontane con eco */
      const echoDelay = audioCtx.createDelay(2),
        echoFeedback = gainNode(audioCtx, 0.42),
        dlp = filterNode(audioCtx, 'lowpass', 1700, 0.5),
        dwet = gainNode(audioCtx, 0.6);
      echoDelay.delayTime.value = 0.46;
      echoDelay.connect(dlp);
      dlp.connect(echoFeedback);
      echoFeedback.connect(echoDelay);
      dlp.connect(dwet);
      dwet.connect(out);
      dwet.connect(reverb);
      scene.n(echoDelay, echoFeedback, dlp, dwet);
      const drop = () => {
        const time = audioCtx.currentTime + 0.02,
          freq = rand(750, 1500),
          osc = audioCtx.createOscillator(),
          envelope = gainNode(audioCtx, 0),
          stereo = panner(audioCtx, rand(-0.7, 0.7)),
          reverbSend = gainNode(audioCtx, 0.8),
          amp = rand(0.12, 0.26);
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, time);
        osc.frequency.exponentialRampToValueAtTime(freq * rand(1.5, 2.2), time + 0.08);
        envelope.gain.setValueAtTime(0, time);
        envelope.gain.linearRampToValueAtTime(amp, time + 0.004);
        envelope.gain.exponentialRampToValueAtTime(0.0001, time + 0.28);
        osc.connect(envelope);
        envelope.connect(stereo);
        stereo.connect(echoDelay);
        stereo.connect(droneBus);
        stereo.connect(reverbSend);
        reverbSend.connect(reverb);
        osc.start(time);
        osc.stop(time + 0.32);
        osc.onended = () => free(osc, envelope, stereo, reverbSend);
      };
      scene.every(
        () => {
          drop();
          if (Math.random() < 0.25) scene.at(drop, rand(300, 800));
        },
        2500,
        8500
      );
    },
    selvaggio(scene, out, reverb) {
      const audioCtx = scene.c;
      /* vento: tre strati con filtri e ampiezze mossi da LFO lentissimi */
      const wind = gainNode(audioCtx, 1);
      wind.connect(out);
      scene.n(wind);
      const layer = (baseFreq, depth, rate, quality, baseGain, type) => {
        const noiseSrc = scene.src(noise(audioCtx, true)),
          bandpass = filterNode(audioCtx, type || 'bandpass', baseFreq, quality),
          level = gainNode(audioCtx, baseGain * 0.6),
          lfo = scene.src(audioCtx.createOscillator()),
          lfoDepth = gainNode(audioCtx, depth),
          lf2 = scene.src(audioCtx.createOscillator()),
          ld2 = gainNode(audioCtx, baseGain * 0.4);
        lfo.frequency.value = rate;
        lf2.frequency.value = rate * 0.57 + 0.01;
        lfo.connect(lfoDepth);
        lfoDepth.connect(bandpass.frequency);
        lf2.connect(ld2);
        ld2.connect(level.gain);
        noiseSrc.connect(bandpass);
        bandpass.connect(level);
        level.connect(wind);
        noiseSrc.start(0, rand(0, 2));
        lfo.start();
        lf2.start();
        scene.n(bandpass, level, lfoDepth, ld2);
      };
      layer(450, 220, 0.07, 0.9, 1.5);
      layer(1100, 420, 0.11, 1.1, 0.6);
      layer(190, 60, 0.05, 0.6, 1.6, 'lowpass');
      /* pad aperto e arioso: quinte, none e un'ottava sopra */
      const pad = gainNode(audioCtx, 0.6),
        padReverb = gainNode(audioCtx, 0.5);
      pad.connect(out);
      pad.connect(padReverb);
      padReverb.connect(reverb);
      scene.n(pad, padReverb);
      const chords = [
        [50, 57, 64, 66],
        [43, 50, 57, 62],
        [45, 52, 59, 64],
        [47, 54, 61, 66]
      ];
      let chordIdx = 0;
      const next = () => {
        const chord = chords[chordIdx];
        padChord(scene, pad, chord, { type: 'triangle', lp: 1500, a: 0.55, fade: 7, dur: 26, det: 6 });
        padChord(
          scene,
          pad,
          chord.map(notes => notes + 12),
          { type: 'sine', lp: 3200, a: 0.2, fade: 8, dur: 26, det: 4 }
        );
        chordIdx = (chordIdx + 1 + Math.floor(Math.random() * 2)) % chords.length;
        scene.at(next, 18000);
      };
      next();
    },
    scontro(scene, out, reverb) {
      const audioCtx = scene.c,
        BPM = 90,
        spb = 60 / BPM / 2;
      const drumBus = gainNode(audioCtx, 1),
        drumWet = gainNode(audioCtx, 0.3),
        pad = gainNode(audioCtx, 0.7);
      drumBus.connect(out);
      drumBus.connect(drumWet);
      drumWet.connect(reverb);
      pad.connect(out);
      scene.n(drumBus, drumWet, pad);
      /* tamburi da guerra: sinusoide che cala di tono + colpo di rumore, decadimento lento */
      const drum = (time, freq, amp, decay) => {
        const osc = audioCtx.createOscillator(),
          envelope = gainNode(audioCtx, 0),
          noiseSrc = noise(audioCtx, false),
          noiseFilter = filterNode(audioCtx, 'lowpass', freq * 4, 0.7),
          noiseGain = gainNode(audioCtx, 0);
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, time);
        osc.frequency.exponentialRampToValueAtTime(freq * 0.55, time + 0.16);
        envelope.gain.setValueAtTime(0, time);
        envelope.gain.linearRampToValueAtTime(amp, time + 0.004);
        envelope.gain.exponentialRampToValueAtTime(0.0001, time + decay);
        noiseGain.gain.setValueAtTime(0, time);
        noiseGain.gain.linearRampToValueAtTime(amp * 0.9, time + 0.003);
        noiseGain.gain.exponentialRampToValueAtTime(0.0001, time + 0.09);
        osc.connect(envelope);
        envelope.connect(drumBus);
        noiseSrc.connect(noiseFilter);
        noiseFilter.connect(noiseGain);
        noiseGain.connect(drumBus);
        osc.start(time);
        osc.stop(time + decay + 0.05);
        noiseSrc.start(time, rand(0, 2.5));
        noiseSrc.stop(time + 0.12);
        osc.onended = () => free(osc, envelope, noiseSrc, noiseFilter, noiseGain);
      };
      const patternA = [1, 0, 0, 0.55, 0, 0, 1, 0.55, 1, 0, 0, 0.55, 0, 0.55, 1, 0],
        patternB = [0, 0, 0.45, 0, 0.4, 0, 0, 0, 0, 0.4, 0, 0, 0.45, 0, 0, 0.4];
      /* tensione armonica: La minore, Fa, Re minore, Mi maggiore (con il Sol# della minore armonica) */
      const chords = [
        [45, 52, 57, 60],
        [41, 48, 53, 57],
        [38, 45, 50, 53],
        [40, 47, 52, 56]
      ];
      let step = 0,
        chordIdx = 0,
        nextT = audioCtx.currentTime + 0.12;
      const ped = scene.src(audioCtx.createOscillator()),
        pedalGain = gainNode(audioCtx, 0.5);
      ped.type = 'sine';
      ped.frequency.value = 55;
      ped.connect(pedalGain);
      pedalGain.connect(pad);
      ped.start();
      scene.n(pedalGain);
      scene.tick(() => {
        const lookAhead = document.hidden ? 3 : 0.6;
        if (nextT < audioCtx.currentTime) nextT = audioCtx.currentTime + 0.05;
        while (nextT < audioCtx.currentTime + lookAhead) {
          const stepIdx = step % 16;
          if (step % 32 === 0) {
            const chord = chords[chordIdx % chords.length];
            chordIdx++;
            const chordTime = Math.max(nextT - 0.1, audioCtx.currentTime);
            padChord(scene, pad, chord, {
              t: chordTime,
              type: 'sawtooth',
              lp: 700,
              a: 0.34,
              fade: 2.4,
              dur: spb * 32 + 2.4,
              det: 6
            });
            padChord(scene, pad, chord, {
              t: chordTime,
              type: 'triangle',
              lp: 1000,
              a: 0.3,
              fade: 2.4,
              dur: spb * 32 + 2.4,
              det: 4
            });
          }
          if (patternA[stepIdx]) drum(nextT, rand(82, 90), patternA[stepIdx] * 1.15, 0.7);
          if (patternB[stepIdx]) drum(nextT, rand(138, 152), patternB[stepIdx] * 0.8, 0.3);
          step++;
          nextT += spb;
        }
      }, 100);
      /* ogni tanto un crescendo di aria rarefatta */
      const rise = () => {
        const time = audioCtx.currentTime + 0.05,
          dur = rand(5, 7),
          noiseSrc = noise(audioCtx, false),
          bandpass = filterNode(audioCtx, 'bandpass', 500, 2),
          envelope = gainNode(audioCtx, 0);
        noiseSrc.connect(bandpass);
        bandpass.connect(envelope);
        envelope.connect(out);
        bandpass.frequency.setValueAtTime(500, time);
        bandpass.frequency.exponentialRampToValueAtTime(2800, time + dur);
        envelope.gain.setValueAtTime(0, time);
        envelope.gain.linearRampToValueAtTime(0.35, time + dur * 0.8);
        envelope.gain.linearRampToValueAtTime(0, time + dur);
        noiseSrc.start(time, rand(0, 0.5));
        noiseSrc.stop(time + dur + 0.05);
        noiseSrc.onended = () => free(noiseSrc, bandpass, envelope);
      };
      scene.every(rise, 20000, 35000);
    },
    /* musica di sottofondo */
    playlist(scene, out, reverb) {
      compose(scene, out, reverb, [SONGS.cammino, SONGS.mistero, SONGS.epica, SONGS.malinconia], 200000);
    },
    cammino(scene, out, reverb) {
      compose(scene, out, reverb, [SONGS.cammino]);
    },
    mistero(scene, out, reverb) {
      compose(scene, out, reverb, [SONGS.mistero]);
    },
    epica(scene, out, reverb) {
      compose(scene, out, reverb, [SONGS.epica]);
    },
    malinconia(scene, out, reverb) {
      compose(scene, out, reverb, [SONGS.malinconia]);
    }
  };

  /* brano personale: due elementi audio che si alternano con dissolvenza, così il loop non ha stacchi */
  function fileScene(scene, out) {
    const audioCtx = scene.c,
      url = userFile.url;
    if (!url) throw new Error('nessun brano');
    const makeDeck = () => {
      const audioEl = new Audio();
      audioEl.preload = 'auto';
      audioEl.src = url;
      const deckGain = gainNode(audioCtx, 0),
        mediaSrc = audioCtx.createMediaElementSource(audioEl);
      mediaSrc.connect(deckGain);
      deckGain.connect(out);
      scene.n(mediaSrc, deckGain);
      return { a: audioEl, g: deckGain };
    };
    const decks = [makeDeck(), makeDeck()];
    let currentDeck = 0,
      switching = false;
    const hop = (nextDeck, fadeSec) => {
      switching = true;
      const fromDeck = decks[currentDeck],
        toDeck = decks[nextDeck],
        currentTime = audioCtx.currentTime;
      toDeck.a.currentTime = 0;
      toDeck.a.play().catch(() => {});
      toDeck.g.gain.setTargetAtTime(1, currentTime, fadeSec / 4);
      fromDeck.g.gain.setTargetAtTime(0, currentTime, fadeSec / 4);
      scene.at(
        () => {
          try {
            fromDeck.a.pause();
          } catch (err) {}
          currentDeck = nextDeck;
          switching = false;
        },
        fadeSec * 1000 + 250
      );
    };
    decks.forEach((deck, i) => {
      deck.a.onerror = () => {
        if (!scene.dead && !scene.failed) {
          scene.failed = true;
          fileFail();
        }
      };
      deck.a.onended = () => {
        if (!scene.dead && !switching && currentDeck === i) hop(1 - i, 0.05);
      };
    });
    decks[0].g.gain.value = 1;
    decks[0].a.play().catch(() => say('Tocca Play per avviare il brano.'));
    /* la dissolvenza di fine brano segue l'evento timeupdate dell'elemento in riproduzione, senza polling */
    const onTime = i => () => {
      if (scene.dead || switching || currentDeck !== i || audioCtx.state !== 'running') return;
      const deck = decks[i],
        duration = deck.a.duration;
      if (!isFinite(duration) || duration <= 0) return;
      if (duration < 4) {
        deck.a.loop = true;
        return;
      }
      const value = Math.min(3.5, duration / 3);
      if (deck.a.currentTime >= duration - value - 0.05) hop(1 - i, value);
    };
    decks.forEach((deck, i) => deck.a.addEventListener('timeupdate', onTime(i)));
    scene.onKill = () =>
      decks.forEach(deck => {
        try {
          deck.a.onerror = null;
          deck.a.onended = null;
          deck.a.pause();
          deck.a.removeAttribute('src');
          deck.a.load();
        } catch (err) {}
      });
  }
  function fileFail() {
    if (prefs.sc === 'file') {
      prefs.sc = 'taverna';
      save();
    }
    say('Non riesco a riprodurre questo file: torno alla Taverna.');
    if (prefs.on) apply(CROSSFADE_S);
  }

  /* ---------- regia: scene, dissolvenze, cambio automatico ---------- */
  function build(id) {
    const audioCtx = ctx,
      scene = mkScene(audioCtx),
      bus = gainNode(audioCtx, 0),
      reverbSend = gainNode(audioCtx, 0),
      lvl = gainNode(audioCtx, SCENE_TRIM[id] || 1),
      reverbLevel = gainNode(audioCtx, SCENE_TRIM[id] || 1);
    lvl.connect(bus);
    bus.connect(musicBus);
    reverbSend.connect(reverbLevel);
    reverbLevel.connect(reverbIn);
    scene.n(lvl, bus, reverbSend, reverbLevel);
    scene.fade = [bus.gain, reverbSend.gain];
    try {
      if (id === 'file') fileScene(scene, lvl);
      else SCENES[id](scene, lvl, reverbSend);
    } catch (err) {
      console.warn('bardo', id, err);
      scene.kill();
      return null;
    }
    return scene;
  }
  const fadeTo = (scene, level, sec) => {
    const currentTime = ctx.currentTime,
      value = Math.max(0.03, sec / 5);
    scene.fade.forEach(param => param.setTargetAtTime(level, currentTime, value));
  };
  function apply(sec) {
    if (!ctx || !prefs.on) return;
    const id = target();
    if (currentScene && currentScene.id === id && (id !== 'file' || currentScene.url === userFile.url)) return;
    const old = currentScene,
      scene = build(id);
    if (!scene) {
      say('Scenario non disponibile.');
      return;
    }
    scene.id = id;
    scene.url = userFile.url;
    currentScene = scene;
    fadeTo(scene, 1, sec);
    if (old) {
      fadeTo(old, 0, sec);
      leaving.add(old);
      setTimeout(
        () => {
          old.kill();
          leaving.delete(old);
        },
        sec * 1400 + 200
      );
    }
  }
  const killAll = () => {
    if (currentScene) {
      currentScene.kill();
      currentScene = null;
    }
    leaving.forEach(scene => scene.kill());
    leaving.clear();
  };
  const park = delayMs => {
    clearTimeout(parkTimer);
    parkTimer = setTimeout(() => {
      if (!prefs.on && ctx && ctx.state === 'running' && Date.now() - lastSfxAt > 2200) ctx.suspend().catch(() => {});
    }, delayMs);
  };
  async function play() {
    const audioCtx = ensure();
    if (!audioCtx) {
      say("Questo browser non supporta l'audio.");
      return;
    }
    prefs.on = true;
    statusMsg = '';
    save();
    notify();
    try {
      await audioCtx.resume();
    } catch (err) {}
    if (!prefs.on) return;
    if (audioCtx.state !== 'running') {
      prefs.on = false;
      save();
      say("Il browser ha bloccato l'audio: premi di nuovo Play.");
      return;
    }
    clearTimeout(parkTimer);
    musicBus.gain.setTargetAtTime(1, audioCtx.currentTime, 0.35);
    apply(1.2);
    notify();
  }
  function pause() {
    if (!prefs.on) return;
    prefs.on = false;
    save();
    notify();
    if (!ctx) return;
    musicBus.gain.setTargetAtTime(0, ctx.currentTime, 0.18);
    setTimeout(() => {
      if (prefs.on) return;
      killAll();
      park(600);
    }, 900);
  }
  function setScene(id) {
    if (!SCENE_LIST.some(scene => scene[0] === id)) return;
    if (id === 'file' && !userFile.url) return;
    prefs.sc = id;
    if (inCombat && prefs.auto) userOverride = true;
    statusMsg = '';
    save();
    apply(CROSSFADE_S);
    notify();
  }
  function setVol(value) {
    prefs.vol = clampInt(value, 25, 0, 100);
    if (master) master.gain.setTargetAtTime(volumeCurve(prefs.vol), ctx.currentTime, 0.03);
    saveSoon();
    notify();
  }
  function setAuto(enabled) {
    prefs.auto = !!enabled;
    userOverride = false;
    save();
    apply(CROSSFADE_S);
    notify();
  }
  function setSfx(enabled) {
    prefs.sfx = !!enabled;
    save();
    notify();
  }
  function loadFile(file) {
    if (!file) return;
    if (!(/^audio\//.test(file.type) || /\.(mp3|ogg|oga|opus|wav|m4a|aac|flac|webm)$/i.test(file.name))) {
      say('Il file non sembra un brano audio: usa MP3, OGG o WAV.');
      return;
    }
    const old = userFile.url;
    userFile = { url: URL.createObjectURL(file), name: file.name.slice(0, 80) };
    if (old) setTimeout(() => URL.revokeObjectURL(old), 15000);
    prefs.sc = 'file';
    if (inCombat && prefs.auto) userOverride = true;
    statusMsg = '';
    save();
    if (prefs.on) {
      apply(CROSSFADE_S);
      notify();
    } else play();
  }
  function toggle() {
    return prefs.on ? pause() : play();
  }
  /* ducking: mentre il Narratore parla la musica scende (DUCK) e poi risale al volume scelto, che non viene toccato */
  function duck(active) {
    ducked = !!active;
    if (ctx && duckGain) duckGain.gain.setTargetAtTime(ducked ? DUCK_LEVEL : 1, ctx.currentTime, ducked ? 0.25 : 0.8);
  }

  /* il combattimento si osserva dall'esterno: nessuna funzione di gioco viene toccata */
  Events.on('state', () => {
    let value = false;
    try {
      value = !!(Core.game && Core.game.started && Core.game.combat && Core.game.combat.active);
    } catch (err) {}
    if (value !== inCombat) {
      inCombat = value;
      userOverride = false;
      if (prefs.on && prefs.auto) apply(CROSSFADE_S);
      notify();
    }
  });
  document.addEventListener(
    'pointerdown',
    () => {
      if (prefs.on && ctx && ctx.state !== 'running' && ctx.state !== 'closed') ctx.resume().catch(() => {});
    },
    true
  );

  /* ---------- effetti sonori dei dadi ---------- */
  function sfxCtx() {
    if (!prefs.sfx) return null;
    if (!ctx) {
      if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return null;
      ensure();
    }
    if (!ctx) return null;
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
    lastSfxAt = Date.now();
    return ctx;
  }
  function knock(audioCtx, dest, time, amp, low) {
    const noiseSrc = noise(audioCtx, false),
      bandpass = filterNode(audioCtx, 'bandpass', low ? rand(900, 1600) : rand(1900, 3900), low ? 1.4 : 2.6),
      envelope = gainNode(audioCtx, 0),
      stereo = panner(audioCtx, rand(-0.4, 0.4)),
      osc = audioCtx.createOscillator(),
      oscGain = gainNode(audioCtx, 0),
      freq = low ? rand(150, 230) : rand(230, 380);
    noiseSrc.connect(bandpass);
    bandpass.connect(envelope);
    envelope.connect(stereo);
    stereo.connect(dest);
    envelope.gain.setValueAtTime(0, time);
    envelope.gain.linearRampToValueAtTime(amp, time + 0.001);
    envelope.gain.exponentialRampToValueAtTime(0.0001, time + (low ? 0.05 : 0.03));
    noiseSrc.start(time, rand(0, 2.6));
    noiseSrc.stop(time + 0.08);
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, time);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.62, time + 0.05);
    oscGain.gain.setValueAtTime(0, time);
    oscGain.gain.linearRampToValueAtTime(amp * 0.5, time + 0.002);
    oscGain.gain.exponentialRampToValueAtTime(0.0001, time + 0.07);
    osc.connect(oscGain);
    oscGain.connect(stereo);
    osc.start(time);
    osc.stop(time + 0.09);
    osc.onended = () => free(noiseSrc, bandpass, envelope, stereo, osc, oscGain);
  }
  function chime(audioCtx, dest, time) {
    [
      [1, 0.5, 2.4],
      [1.5, 0.28, 2],
      [2.76, 0.22, 1.5],
      [3, 0.1, 1.2],
      [5.4, 0.1, 0.9]
    ].forEach(([ratio, amp, decay]) => {
      const osc = audioCtx.createOscillator(),
        envelope = gainNode(audioCtx, 0);
      osc.type = 'sine';
      osc.frequency.value = 1318.5 * ratio;
      envelope.gain.setValueAtTime(0, time);
      envelope.gain.linearRampToValueAtTime(amp * 0.7, time + 0.004);
      envelope.gain.exponentialRampToValueAtTime(0.0001, time + decay);
      osc.connect(envelope);
      envelope.connect(dest);
      osc.start(time);
      osc.stop(time + decay + 0.05);
      osc.onended = () => free(osc, envelope);
    });
  }
  function thud(audioCtx, dest, time) {
    const osc = audioCtx.createOscillator(),
      envelope = gainNode(audioCtx, 0),
      noiseSrc = noise(audioCtx, false),
      noiseFilter = filterNode(audioCtx, 'lowpass', 260, 0.7),
      noiseGain = gainNode(audioCtx, 0);
    osc.type = 'sine';
    osc.frequency.setValueAtTime(130, time);
    osc.frequency.exponentialRampToValueAtTime(42, time + 0.32);
    envelope.gain.setValueAtTime(0, time);
    envelope.gain.linearRampToValueAtTime(0.9, time + 0.006);
    envelope.gain.exponentialRampToValueAtTime(0.0001, time + 0.55);
    noiseGain.gain.setValueAtTime(0, time);
    noiseGain.gain.linearRampToValueAtTime(0.8, time + 0.004);
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, time + 0.14);
    osc.connect(envelope);
    envelope.connect(dest);
    noiseSrc.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(dest);
    osc.start(time);
    osc.stop(time + 0.6);
    noiseSrc.start(time, rand(0, 2.5));
    noiseSrc.stop(time + 0.18);
    osc.onended = () => free(osc, envelope, noiseSrc, noiseFilter, noiseGain);
  }
  /* n dadi, durata stimata del rotolamento in millisecondi */
  function roll(diceCount, durationMs) {
    try {
      const audioCtx = sfxCtx();
      if (!audioCtx) return;
      if (rollBus) {
        const oldBus = rollBus;
        try {
          oldBus.gain.setTargetAtTime(0, audioCtx.currentTime, 0.02);
        } catch (err) {}
        setTimeout(() => free(oldBus), 200);
      }
      const bus = gainNode(audioCtx, 1);
      bus.connect(sfxBus);
      rollBus = bus;
      const durationSec = Math.max(0.15, Math.min(durationMs / 1000, 2.8)),
        knockCount = Math.max(6, Math.min(16, 4 + diceCount * 3)),
        startTime = audioCtx.currentTime + 0.02;
      for (let i = 0; i < knockCount; i++) {
        const progress = Math.pow(i / knockCount, 0.6);
        knock(
          audioCtx,
          bus,
          startTime + progress * durationSec * 0.92,
          0.9 * (1 - (0.65 * i) / knockCount) * rand(0.6, 1),
          Math.random() < 0.35
        );
      }
      park(durationSec * 1000 + 3000);
    } catch (err) {}
  }
  /* ds: i dadi come arrivano a showDice ({s:facce, v:valore, x:scartato}) */
  function land(dice) {
    try {
      const audioCtx = sfxCtx();
      if (!audioCtx) return;
      if (rollBus) {
        const oldBus = rollBus;
        rollBus = null;
        oldBus.gain.setTargetAtTime(0, audioCtx.currentTime, 0.02);
        setTimeout(() => free(oldBus), 300);
      }
      const time = audioCtx.currentTime + 0.02,
        live = dice.filter(value => !value.x);
      live.slice(0, 6).forEach((die, i) => knock(audioCtx, sfxBus, time + i * 0.045, 1.1, true));
      if (live.some(die => die.s === 20 && die.v === 20)) chime(audioCtx, sfxBus, time + 0.08);
      else if (live.some(die => die.s === 20 && die.v === 1)) thud(audioCtx, sfxBus, time + 0.05);
      park(3500);
    } catch (err) {}
  }
  return {
    scenes: SCENE_LIST,
    toggle,
    play,
    pause,
    setScene,
    setVol,
    setAuto,
    setSfx,
    loadFile,
    roll,
    land,
    duck,
    onChange: listener => listeners.push(listener),
    get st() {
      return {
        on: prefs.on,
        sc: prefs.sc,
        vol: prefs.vol,
        auto: prefs.auto,
        sfx: prefs.sfx,
        eff: prefs.on && currentScene ? currentScene.id : target(),
        cmb: inCombat,
        file: userFile.name,
        msg: statusMsg,
        running: !!ctx && ctx.state === 'running'
      };
    },
    get ctx() {
      return ctx;
    },
    get master() {
      return master;
    }
  };
})();

/* ----- esportazione nel namespace ----- */
Object.assign(Media, {
  BardoAudio
});
})(window.Cronache);
