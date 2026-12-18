/* =====================================================================================
   GRIMORIO — js/engine/sound-engine.js
   Sound Engine procedurale (Fase 10): 6 paesaggi sonori loopabili e una libreria di effetti tattili, generati al
   100% con la Web Audio API (nessun file, nessuna rete). Si affianca alla musica del Bardo (js/media/audio.js):
   il Bardo suona la colonna musicale, il Sound Engine l'ambiente (fuoco, vento, gocce, pioggia…) e gli effetti.
   - Paesaggi: taverna, foresta, dungeon, pioggia, battaglia, cripta; crossfade dolce, volume dedicato.
   - Auto-atmosfera: «battaglia» quando inizia uno scontro, ritorno all'ambiente precedente quando finisce, e
     cambio automatico quando il Narratore descrive un bioma riconoscibile (Engine.SoundEngine.detect).
   - Effetti: dado che rotola e atterra, fanfara NAT 20, gong NAT 1, fendente, incantesimo, cura, pergamena,
     clic, avviso di turno. Si spengono con il loro interruttore.
   Il contesto audio nasce solo dopo un gesto dell'utente; si parte sempre in silenzio (anche dopo un ricaricamento).
   Preferenze in localStorage «grimorio_suono». I comandi stanno nel Menu ≡ → Regia IA & Voce/Musica (#sed).
   ===================================================================================== */
(function (C) {
'use strict';
const { Core, Engine, Events } = C;
const { clampInt, store } = Core;

const SoundEngine = (() => {
  const KEY = 'grimorio_suono',
    FADE_S = 2.2;
  const SCAPES = [
    ['taverna', 'Taverna', 'Camino e brusio caldo', '🍺'],
    ['foresta', 'Foresta', 'Vento e foglie', '🌲'],
    ['dungeon', 'Dungeon', 'Risonanza cava e gocce', '⛓'],
    ['pioggia', 'Pioggia', 'Pioggia e tuoni lontani', '🌧'],
    ['battaglia', 'Battaglia', 'Pulsazione ritmica epica', '⚔'],
    ['cripta', 'Cripta', 'Drone mistico grave', '🕯']
  ];
  const IDS = SCAPES.map(item => item[0]);
  const SFX = ['roll', 'land', 'nat20', 'nat1', 'slash', 'spell', 'heal', 'page', 'click', 'alert'];
  const prefs = { scape: 'taverna', vol: 45, auto: true, sfx: true };
  try {
    const saved = JSON.parse(store.get(KEY) || 'null');
    if (saved && typeof saved === 'object') {
      if (IDS.includes(saved.scape)) prefs.scape = saved.scape;
      prefs.vol = clampInt(saved.vol, 45, 0, 100);
      prefs.auto = saved.auto !== false;
      prefs.sfx = saved.sfx !== false;
    }
  } catch (err) {}
  const save = () => store.set(KEY, JSON.stringify(prefs));

  let ctx = null,
    out = null,
    sfxBus = null,
    noiseBuf = null,
    brownBuf = null,
    current = null /* { id, gain, nodes, timer } */,
    playing = false,
    beforeBattle = '',
    inCombat = false,
    lastLog = 0,
    played = [];
  const listeners = [];
  const notify = () => listeners.forEach(fn => {
    try {
      fn();
    } catch (err) {}
  });
  const rand = (min, max) => min + Math.random() * (max - min);
  const volCurve = value => Math.pow(value / 100, 1.6);

  /* ---------- contesto e buffer di rumore ---------- */
  function ensure() {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try {
      ctx = new AC();
    } catch (err) {
      return null;
    }
    out = ctx.createGain();
    out.gain.value = volCurve(prefs.vol);
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 3;
    out.connect(comp);
    comp.connect(ctx.destination);
    sfxBus = ctx.createGain();
    sfxBus.gain.value = 0.8;
    sfxBus.connect(comp);
    const len = ctx.sampleRate * 3;
    noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    brownBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const white = noiseBuf.getChannelData(0),
      brown = brownBuf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      white[i] = Math.random() * 2 - 1;
      last = (last + 0.02 * white[i]) / 1.02;
      brown[i] = last * 3.5;
    }
    return ctx;
  }
  const resume = () => {
    if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
  };
  const gain = (value, dest) => {
    const node = ctx.createGain();
    node.gain.value = value;
    if (dest) node.connect(dest);
    return node;
  };
  const filter = (type, freq, q, dest) => {
    const node = ctx.createBiquadFilter();
    node.type = type;
    node.frequency.value = freq;
    if (q != null) node.Q.value = q;
    if (dest) node.connect(dest);
    return node;
  };
  const loopNoise = (buf, dest) => {
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.connect(dest);
    src.start(ctx.currentTime, Math.random() * 2);
    return src;
  };
  const lfo = (freq, depth, param) => {
    const osc = ctx.createOscillator(),
      amount = gain(depth);
    osc.frequency.value = freq;
    osc.connect(amount);
    amount.connect(param);
    osc.start();
    return osc;
  };
  const tone = (type, freq, dest) => {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    osc.connect(dest);
    osc.start();
    return osc;
  };
  /* suono breve con inviluppo: f0→f1 in dur secondi */
  function blip(dest, { type = 'sine', f0, f1 = f0, at = 0, dur = 0.3, peak = 0.3, attack = 0.005 }) {
    const time = ctx.currentTime + at,
      osc = ctx.createOscillator(),
      env = gain(0, dest);
    osc.type = type;
    osc.frequency.setValueAtTime(f0, time);
    if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), time + dur);
    env.gain.setValueAtTime(0, time);
    env.gain.linearRampToValueAtTime(peak, time + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    osc.connect(env);
    osc.start(time);
    osc.stop(time + dur + 0.05);
    osc.onended = () => {
      try {
        env.disconnect();
      } catch (err) {}
    };
  }
  /* soffio di rumore filtrato */
  function burst(dest, { type = 'bandpass', freq = 1200, q = 1, at = 0, dur = 0.12, peak = 0.3, sweep = 0, buf = noiseBuf }) {
    const time = ctx.currentTime + at,
      src = ctx.createBufferSource(),
      flt = filter(type, freq, q),
      env = gain(0, dest);
    src.buffer = buf;
    src.connect(flt);
    flt.connect(env);
    if (sweep) flt.frequency.exponentialRampToValueAtTime(Math.max(40, freq * sweep), time + dur);
    env.gain.setValueAtTime(0, time);
    env.gain.linearRampToValueAtTime(peak, time + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    src.start(time, Math.random() * 2);
    src.stop(time + dur + 0.05);
    src.onended = () => {
      try {
        flt.disconnect();
        env.disconnect();
      } catch (err) {}
    };
  }

  /* ---------- i 6 paesaggi: nodi continui + eventi sparsi (tick ogni 250 ms) ---------- */
  const BUILD = {
    taverna(bus) {
      const fire = filter('lowpass', 380, 0.6, gain(0.55, bus)),
        crowd = gain(0.16, bus),
        murmur = filter('bandpass', 520, 0.9, crowd);
      const nodes = [loopNoise(brownBuf, fire), loopNoise(noiseBuf, murmur), lfo(0.23, 0.07, crowd.gain), lfo(0.11, 160, murmur.frequency)];
      return {
        nodes,
        tick() {
          if (Math.random() < 0.55) burst(bus, { type: 'highpass', freq: rand(1800, 4200), dur: rand(0.02, 0.06), peak: rand(0.08, 0.22) }); /* schiocchi del fuoco */
          if (Math.random() < 0.025) [0, 0.07].forEach(at => blip(bus, { f0: rand(2300, 3100), at, dur: 0.35, peak: 0.05 })); /* boccali */
        }
      };
    },
    foresta(bus) {
      const windGain = gain(0.3, bus),
        wind = filter('bandpass', 480, 0.7, windGain),
        leaves = filter('highpass', 3200, 0.5, gain(0.05, bus));
      return {
        nodes: [loopNoise(noiseBuf, wind), loopNoise(noiseBuf, leaves), lfo(0.07, 220, wind.frequency), lfo(0.13, 0.16, windGain.gain)],
        tick() {
          if (Math.random() < 0.05) {
            const f = rand(2600, 4200); /* cinguettii */
            [0, 0.11, 0.2].forEach(at => blip(bus, { f0: f, f1: f * rand(1.1, 1.35), at, dur: 0.08, peak: 0.05 }));
          }
          if (Math.random() < 0.18) burst(bus, { type: 'highpass', freq: rand(2500, 5000), dur: rand(0.15, 0.4), peak: 0.04 }); /* foglie */
        }
      };
    },
    dungeon(bus) {
      const echo = ctx.createDelay(1.2),
        fb = gain(0.42),
        wet = gain(0.5, bus);
      echo.delayTime.value = 0.41;
      echo.connect(fb);
      fb.connect(echo);
      echo.connect(wet);
      const hollow = filter('bandpass', 120, 6, gain(0.5, bus)),
        drone = gain(0.05, bus);
      return {
        nodes: [loopNoise(brownBuf, hollow), tone('sine', 55, drone), tone('sine', 82.4, drone), lfo(0.05, 0.025, drone.gain), echo, fb, wet],
        tick() {
          if (Math.random() < 0.12) {
            const f = rand(950, 1800); /* goccia nell'eco */
            blip(echo, { f0: f, f1: f * 0.55, dur: 0.16, peak: 0.16 });
            blip(bus, { f0: f, f1: f * 0.55, dur: 0.12, peak: 0.08 });
          }
        }
      };
    },
    pioggia(bus) {
      const rain = filter('lowpass', 6500, 0.4, gain(0.32, bus)),
        hp = filter('highpass', 900, 0.5, rain);
      return {
        nodes: [loopNoise(noiseBuf, hp), loopNoise(brownBuf, filter('lowpass', 300, 0.5, gain(0.18, bus)))],
        tick() {
          if (Math.random() < 0.7) burst(bus, { type: 'bandpass', freq: rand(2500, 6000), q: 3, dur: 0.03, peak: rand(0.03, 0.08) });
          if (Math.random() < 0.012) burst(bus, { type: 'lowpass', freq: 160, q: 0.7, dur: rand(2.6, 4), peak: 0.5, buf: brownBuf, sweep: 0.6 }); /* tuono lontano */
        }
      };
    },
    battaglia(bus) {
      const ost = gain(0.06, bus),
        lp = filter('lowpass', 420, 2, ost);
      const nodes = [tone('sawtooth', 73.4, lp), tone('sawtooth', 110, lp), lfo(0.5, 160, lp.frequency)];
      let beat = 0;
      return {
        nodes,
        tick() {
          /* 120 bpm: un tick ogni 250 ms = croma; cassa sui tempi forti, tom in levare */
          const step = beat++ % 8;
          if (step === 0 || step === 3 || step === 4) blip(bus, { f0: 130, f1: 42, dur: 0.38, peak: 0.55 });
          if (step === 6) blip(bus, { f0: 210, f1: 95, dur: 0.22, peak: 0.32 });
          if (step % 2 === 1) burst(bus, { type: 'highpass', freq: 6000, dur: 0.04, peak: 0.05 });
        }
      };
    },
    cripta(bus) {
      const drone = gain(0.09, bus),
        breath = filter('bandpass', 700, 0.6, gain(0.05, bus));
      return {
        nodes: [tone('sine', 65.4, drone), tone('sine', 98.2, drone), tone('triangle', 130.6, gain(0.02, bus)), lfo(0.04, 0.05, drone.gain), loopNoise(noiseBuf, breath), lfo(0.09, 300, breath.frequency)],
        tick() {
          if (Math.random() < 0.02) [1, 2.76, 5.4].forEach((r, i) => blip(bus, { f0: 196 * r, dur: 4 - i, peak: 0.06 / (i + 1), attack: 0.02 })); /* campana grave */
        }
      };
    }
  };
  function stopScape(scape, fade) {
    if (!scape) return;
    clearInterval(scape.timer);
    const now = ctx.currentTime;
    scape.gain.gain.cancelScheduledValues(now);
    scape.gain.gain.setValueAtTime(scape.gain.gain.value, now);
    scape.gain.gain.linearRampToValueAtTime(0, now + fade);
    setTimeout(() => {
      scape.nodes.forEach(node => {
        try {
          if (node.stop) node.stop();
        } catch (err) {}
        try {
          node.disconnect();
        } catch (err) {}
      });
      try {
        scape.gain.disconnect();
      } catch (err) {}
    }, fade * 1000 + 120);
  }
  function startScape(id) {
    const bus = gain(0, out),
      built = BUILD[id](bus),
      now = ctx.currentTime;
    bus.gain.setValueAtTime(0, now);
    bus.gain.linearRampToValueAtTime(1, now + FADE_S);
    const scape = { id, gain: bus, nodes: built.nodes, timer: setInterval(() => playing && built.tick(), 250) };
    return scape;
  }
  /* ---------- comandi ---------- */
  function play(id) {
    if (id && IDS.includes(id)) prefs.scape = id;
    if (!ensure()) return false;
    resume();
    if (!current || current.id !== prefs.scape || !playing) {
      const old = current;
      current = startScape(prefs.scape);
      if (old) stopScape(old, FADE_S);
    }
    playing = true;
    save();
    notify();
    Events.emit('soundscape', { id: prefs.scape, playing });
    return true;
  }
  function stop() {
    playing = false;
    if (ctx && current) stopScape(current, 1.2);
    current = null;
    notify();
    Events.emit('soundscape', { id: prefs.scape, playing });
  }
  const toggle = id => (playing && (!id || id === current?.id) ? stop() : play(id));
  function setVol(value) {
    prefs.vol = clampInt(value, 45, 0, 100);
    if (ctx && out) out.gain.setTargetAtTime(volCurve(prefs.vol), ctx.currentTime, 0.08);
    save();
    notify();
  }
  function setAuto(on) {
    prefs.auto = !!on;
    save();
    notify();
  }
  function setSfx(on) {
    prefs.sfx = !!on;
    save();
    notify();
    if (on) sfx('click');
  }
  /* cambio d'ambiente automatico (solo se il Sound Engine suona e l'auto-atmosfera è attiva) */
  function autoTo(id, why) {
    if (!prefs.auto || !playing || !IDS.includes(id) || current?.id === id) return false;
    play(id);
    Events.emit('soundscapeAuto', { id, why });
    return true;
  }

  /* ---------- riconoscimento del bioma da un testo narrativo (nel dubbio nulla) ---------- */
  const BIOMES = [
    ['pioggia', /\b(pioggia|piove|piovig|temporal|tempesta|acquazzon|diluvi|tuon[oi])/],
    ['cripta', /\b(cripta|tomb[ae]|sepolcr|catacomb|mausole|ossari|necropol|sarcofag|cimiter)/],
    ['dungeon', /\b(dungeon|grott[ae]|cavern|sotterrane|gallerie?|miniera|cunicol|segrete|fogn[ae])/],
    ['foresta', /\b(forest[ae]|bosc[oh]|radur[ae]|selv[ae]|sottobosco|querc[ei]|sentiero tra gli alberi)/],
    ['taverna', /\b(tavern[ae]|locand[ae]|osteri[ae]|focolare|bancone|oste\b)/]
  ];
  function detect(text) {
    const low = String(text || '').toLowerCase();
    let best = '',
      at = -1;
    /* vince il bioma nominato per ultimo: la scena «arriva» dove finisce il testo */
    for (const [id, re] of BIOMES) {
      const all = [...low.matchAll(new RegExp(re.source, 'g'))];
      const pos = all.length ? all[all.length - 1].index : -1;
      if (pos > at) {
        at = pos;
        best = id;
      }
    }
    return best;
  }

  /* ---------- effetti tattili ---------- */
  const SFX_PLAY = {
    roll() {
      for (let i = 0; i < 9; i++) burst(sfxBus, { type: 'bandpass', freq: rand(1500, 3800), q: 2.4, at: Math.pow(i / 9, 0.7) * 0.85, dur: 0.035, peak: 0.5 * (1 - i / 14) });
    },
    land() {
      burst(sfxBus, { type: 'bandpass', freq: 1100, q: 1.3, dur: 0.06, peak: 0.7 });
      blip(sfxBus, { type: 'triangle', f0: 210, f1: 120, dur: 0.09, peak: 0.35 });
    },
    nat20() {
      [523.3, 659.3, 784, 1046.5].forEach((f, i) => {
        blip(sfxBus, { type: 'sawtooth', f0: f, at: i * 0.11, dur: 0.55 + i * 0.1, peak: 0.08 });
        blip(sfxBus, { type: 'sine', f0: f * 2, at: i * 0.11, dur: 0.8, peak: 0.06 });
      });
    },
    nat1() {
      [1, 1.48, 2.09, 2.76, 3.4].forEach((r, i) => blip(sfxBus, { f0: 82 * r, f1: 80 * r, dur: 3.2 - i * 0.4, peak: 0.28 / (i + 1), attack: 0.003 }));
    },
    slash() {
      burst(sfxBus, { type: 'highpass', freq: 1500, q: 0.8, dur: 0.22, peak: 0.45, sweep: 4 });
    },
    spell() {
      [0, 0.06, 0.12, 0.18, 0.24].forEach((at, i) => blip(sfxBus, { f0: 880 * Math.pow(1.26, i), f1: 1320 * Math.pow(1.26, i), at, dur: 0.5, peak: 0.05 }));
    },
    heal() {
      [392, 523.3, 659.3].forEach((f, i) => blip(sfxBus, { f0: f, at: i * 0.09, dur: 0.9, peak: 0.09, attack: 0.03 }));
    },
    page() {
      burst(sfxBus, { type: 'bandpass', freq: 3200, q: 0.7, dur: 0.18, peak: 0.16, sweep: 0.6 });
      burst(sfxBus, { type: 'bandpass', freq: 2400, q: 0.7, at: 0.14, dur: 0.14, peak: 0.1 });
    },
    click() {
      blip(sfxBus, { type: 'triangle', f0: 1800, f1: 1200, dur: 0.035, peak: 0.12 });
    },
    alert() {
      blip(sfxBus, { f0: 987.8, dur: 0.5, peak: 0.12 });
      blip(sfxBus, { f0: 1318.5, at: 0.16, dur: 0.7, peak: 0.12 });
    }
  };
  /* un effetto suona solo con l'interruttore acceso e dopo un gesto dell'utente (regola dei browser) */
  function sfx(name) {
    if (!prefs.sfx || !SFX.includes(name)) return false;
    if (!ctx && navigator.userActivation && !navigator.userActivation.hasBeenActive) return false;
    if (!ensure()) return false;
    resume();
    try {
      SFX_PLAY[name]();
    } catch (err) {
      return false;
    }
    played.push(name);
    if (played.length > 40) played.shift();
    return true;
  }

  /* ---------- auto-atmosfera: scontri e biomi descritti dal Narratore ---------- */
  Events.on('state', () => {
    let combat = false;
    try {
      combat = !!(Core.game && Core.game.started && Core.game.combat && Core.game.combat.active);
    } catch (err) {}
    if (combat !== inCombat) {
      inCombat = combat;
      if (combat) {
        beforeBattle = current?.id && current.id !== 'battaglia' ? current.id : beforeBattle || prefs.scape;
        autoTo('battaglia', 'scontro');
      } else if (beforeBattle) {
        autoTo(beforeBattle, 'fine scontro');
        beforeBattle = '';
      }
    }
    /* nuovo messaggio del Narratore: il bioma descritto cambia l'ambiente (fuori dagli scontri) */
    const log = Core.game && Core.game.log;
    if (!log || log.length === lastLog) return;
    const fresh = log.slice(Math.max(lastLog, log.length - 3));
    lastLog = log.length;
    if (inCombat) return;
    const said = fresh.filter(entry => entry && entry.r === 'dm' && !entry.aside).map(entry => entry.t).join('\n');
    const biome = said && detect(said);
    if (biome) autoTo(biome, 'scena');
  });
  Events.on('combatTurn', () => {
    try {
      const who = Engine.currentCombatant && Engine.currentCombatant();
      if (who && who.isPg && Engine.combatLive()) sfx('alert');
    } catch (err) {}
  });
  document.addEventListener(
    'pointerdown',
    () => {
      if (playing) resume();
    },
    true
  );
  /* scheda nascosta a lungo: si sospende il contesto (batteria); al ritorno riprende */
  document.addEventListener('visibilitychange', () => {
    if (!ctx) return;
    if (document.visibilityState === 'hidden' && playing) ctx.suspend().catch(() => {});
    else if (playing) resume();
  });

  return {
    SCAPES,
    SFX,
    play,
    stop,
    toggle,
    setVol,
    setAuto,
    setSfx,
    sfx,
    detect,
    autoTo,
    onChange: fn => listeners.push(fn),
    get st() {
      return {
        playing,
        scape: current ? current.id : prefs.scape,
        vol: prefs.vol,
        auto: prefs.auto,
        sfx: prefs.sfx,
        ready: !!ctx,
        state: ctx ? ctx.state : 'none',
        played: played.slice()
      };
    }
  };
})();

/* ----- esportazione nel namespace ----- */
Object.assign(Engine, { SoundEngine });
})(window.Cronache);
