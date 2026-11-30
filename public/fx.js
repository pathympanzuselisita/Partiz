// Effets visuels et sonores partagés par tous les jeux.
const FX = (() => {
  // ---------- Sons (synthétisés : aucun fichier à télécharger) ----------
  let ctx = null;
  let muted = (() => { try { return localStorage.getItem('partiz-muted') === '1'; } catch { return false; } })();
  const ac = () => {
    if (!ctx) { try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return null; } }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  };
  // Le navigateur n'autorise le son qu'après une première interaction
  addEventListener('pointerdown', () => ac(), { once: true });

  function tone(freq, dur = 0.12, { type = 'sine', vol = 0.18, delay = 0, slide = 0 } = {}) {
    if (muted) return;
    const a = ac(); if (!a) return;
    const t = a.currentTime + delay, o = a.createOscillator(), g = a.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(a.destination); o.start(t); o.stop(t + dur + 0.02);
  }
  function noise(dur = 0.15, { vol = 0.12, delay = 0, freq = 1800, type = 'bandpass', q = 1 } = {}) {
    if (muted) return;
    const a = ac(); if (!a) return;
    const t = a.currentTime + delay, buf = a.createBuffer(1, a.sampleRate * dur, a.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    const src = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
    f.type = type; f.frequency.value = freq; f.Q.value = q; g.gain.value = vol;
    src.buffer = buf; src.connect(f).connect(g).connect(a.destination); src.start(t);
  }
  // Billard : « clac » de deux billes, « toc » de la queue, bande, poche
  const ballClack = v => {
    const k = 0.25 + 0.75 * v;
    tone(1900 + Math.random() * 500, 0.045, { type: 'sine', vol: 0.32 * k });
    tone(3900 + Math.random() * 600, 0.02, { type: 'triangle', vol: 0.12 * k });
    noise(0.025, { vol: 0.35 * k, freq: 4200, type: 'highpass' });
  };
  const SOUNDS = {
    ball: v => ballClack(v ?? 0.6),
    cue: v => { const k = 0.3 + 0.7 * (v ?? 0.6); tone(820, 0.05, { type: 'triangle', vol: 0.3 * k }); tone(260, 0.07, { type: 'sine', vol: 0.25 * k }); noise(0.04, { vol: 0.25 * k, freq: 1500 }); },
    cushion: v => { const k = 0.25 + 0.75 * (v ?? 0.5); tone(150, 0.09, { type: 'sine', vol: 0.35 * k, slide: -60 }); noise(0.06, { vol: 0.18 * k, freq: 380, type: 'lowpass' }); },
    drop: () => {
      tone(110, 0.22, { type: 'sine', vol: 0.4, slide: -50 });
      noise(0.1, { vol: 0.15, freq: 600, type: 'lowpass' });
      [0.08, 0.15, 0.21].forEach((d, i) => tone(1300 - i * 250, 0.03, { type: 'triangle', vol: 0.1 / (i + 1), delay: d }));
    },
    turn: () => { tone(660, 0.12, { type: 'triangle' }); tone(990, 0.18, { type: 'triangle', delay: 0.11 }); },
    click: () => tone(520, 0.05, { type: 'square', vol: 0.06 }),
    place: () => { tone(320, 0.07, { type: 'triangle', vol: 0.2 }); noise(0.05, { vol: 0.05, freq: 3000 }); },
    card: () => noise(0.09, { vol: 0.16, freq: 2600 }),
    draw: () => { noise(0.12, { vol: 0.12, freq: 1600 }); tone(300, 0.1, { vol: 0.06, slide: 200 }); },
    penalty: () => { tone(220, 0.18, { type: 'sawtooth', vol: 0.1, slide: -80 }); tone(180, 0.22, { type: 'sawtooth', vol: 0.1, delay: 0.15, slide: -60 }); },
    hit: () => tone(1400, 0.03, { type: 'square', vol: 0.05 }),
    pocket: () => { tone(140, 0.16, { vol: 0.3, slide: -60 }); noise(0.08, { vol: 0.08, freq: 500 }); },
    capture: () => { tone(400, 0.08, { type: 'square', vol: 0.08 }); tone(600, 0.1, { type: 'square', vol: 0.08, delay: 0.07 }); },
    liar: () => { tone(300, 0.1, { type: 'sawtooth', vol: 0.1 }); tone(200, 0.25, { type: 'sawtooth', vol: 0.1, delay: 0.1 }); },
    truth: () => { tone(523, 0.1, { type: 'triangle' }); tone(784, 0.2, { type: 'triangle', delay: 0.1 }); },
    win: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.22, { type: 'triangle', delay: i * 0.11, vol: 0.2 })),
    lose: () => [440, 392, 330, 262].forEach((f, i) => tone(f, 0.25, { type: 'triangle', delay: i * 0.14, vol: 0.14 })),
    howl: () => { tone(320, 1.1, { type: 'sine', vol: 0.12, slide: 260 }); tone(330, 1.0, { type: 'triangle', vol: 0.05, delay: 0.05, slide: 240 }); },
    levelup: () => [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0.16, { type: 'square', delay: i * 0.08, vol: 0.08 })),
  };
  const play = (name, v) => { try { SOUNDS[name]?.(v); } catch {} };
  const setMuted = m => { muted = m; try { localStorage.setItem('partiz-muted', m ? '1' : '0'); } catch {} };

  // ---------- Confettis ----------
  function confetti(n = 120) {
    const colors = ['#ff5d73', '#ffc83d', '#3fa7ff', '#3ddc84', '#b47cff', '#ff7ad9'];
    const box = document.createElement('div'); box.className = 'confetti';
    for (let i = 0; i < n; i++) {
      const c = document.createElement('i');
      c.style.left = Math.random() * 100 + 'vw';
      c.style.background = colors[i % colors.length];
      c.style.setProperty('--dx', (Math.random() - 0.5) * 300 + 'px');
      c.style.setProperty('--r', Math.random() * 900 + 'deg');
      c.style.animationDelay = Math.random() * 0.5 + 's';
      c.style.animationDuration = 1.8 + Math.random() * 1.4 + 's';
      if (i % 3 === 0) c.style.borderRadius = '50%';
      box.append(c);
    }
    document.body.append(box);
    setTimeout(() => box.remove(), 4000);
  }

  // ---------- Grande bannière (« À toi ! », « Victoire ! »…) ----------
  function banner(text, cls = '', ms = 1300) {
    const b = document.createElement('div'); b.className = 'banner ' + cls; b.textContent = text;
    document.body.append(b);
    setTimeout(() => b.classList.add('out'), ms);
    setTimeout(() => b.remove(), ms + 400);
  }

  // ---------- Élément qui vole d'un endroit à un autre ----------
  function fly(fromEl, toEl, makeEl, { delay = 0, dur = 450, rotate = 0, scaleFrom = 1 } = {}) {
    if (!fromEl || !toEl) return;
    const a = fromEl.getBoundingClientRect ? fromEl.getBoundingClientRect() : fromEl, b = toEl.getBoundingClientRect();
    const node = makeEl(); node.classList.add('flying');
    document.body.append(node);
    const w = node.offsetWidth, h = node.offsetHeight;
    const x0 = a.left + a.width / 2 - w / 2, y0 = a.top + a.height / 2 - h / 2;
    const x1 = b.left + b.width / 2 - w / 2, y1 = b.top + b.height / 2 - h / 2;
    node.style.left = '0px'; node.style.top = '0px';
    node.style.transform = `translate(${x0}px, ${y0}px) scale(${scaleFrom})`;
    node.style.opacity = '0';
    const anim = node.animate([
      { transform: `translate(${x0}px, ${y0}px) scale(${scaleFrom}) rotate(0deg)`, opacity: 1 },
      { transform: `translate(${(x0 + x1) / 2}px, ${Math.min(y0, y1) - 40}px) scale(1.1) rotate(${rotate / 2}deg)`, opacity: 1, offset: 0.5 },
      { transform: `translate(${x1}px, ${y1}px) scale(1) rotate(${rotate}deg)`, opacity: 1 },
    ], { duration: dur, delay, easing: 'cubic-bezier(.3,.7,.4,1)', fill: 'forwards' });
    anim.onfinish = () => node.remove();
    return anim;
  }

  // Petite secousse
  const shake = el => el?.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(6px)' }, { transform: 'translateX(-4px)' }, { transform: 'translateX(0)' }], { duration: 350 });
  const pop = el => el?.animate([{ transform: 'scale(.4)', opacity: 0 }, { transform: 'scale(1.15)', opacity: 1, offset: 0.6 }, { transform: 'scale(1)' }], { duration: 320, easing: 'ease-out' });

  // Bulle au-dessus d'un élément (« +2 », « Pioche… »)
  function bubble(target, text, cls = '') {
    if (!target) return;
    const r = target.getBoundingClientRect();
    const b = document.createElement('div'); b.className = 'fx-bubble ' + cls; b.textContent = text;
    b.style.left = r.left + r.width / 2 + 'px'; b.style.top = r.top + 'px';
    document.body.append(b);
    setTimeout(() => b.remove(), 1500);
  }

  const vibrate = p => { try { navigator.vibrate?.(p); } catch {} };

  const clearBanners = cls => document.querySelectorAll('.banner' + (cls ? '.' + cls : '')).forEach(b => b.remove());

  return { clearBanners, play, isMuted: () => muted, setMuted, confetti, banner, fly, shake, pop, bubble, vibrate };
})();
