// 여러 놀이가 같이 쓰는 것: 소리, 진동, 호통 글자, 알림, 오늘 액땜 횟수
window.S = (() => {
  let ac;
  function audio() {
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)();
      if (ac.state === 'suspended') ac.resume();
    } catch (e) {}
    return ac;
  }
  // 잡음 한 번 (철퍽, 와장창, 쏴아)
  function noise(dur, freq, type, gain, delay = 0) {
    const a = audio(); if (!a) return;
    const len = Math.floor(a.sampleRate * dur);
    const buf = a.createBuffer(1, len, a.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2);
    const s = a.createBufferSource(); s.buffer = buf;
    const f = a.createBiquadFilter(); f.type = type; f.frequency.value = freq;
    const g = a.createGain(); g.gain.value = gain;
    s.connect(f).connect(g).connect(a.destination); s.start(a.currentTime + delay);
  }
  // 맑은 음 한 번 (땡, 짤랑)
  function ping(freq, delay = 0, dur = .3, type = 'triangle', gain = .25) {
    const a = audio(); if (!a) return;
    const o = a.createOscillator(), g = a.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(gain, a.currentTime + delay);
    g.gain.exponentialRampToValueAtTime(.001, a.currentTime + delay + dur);
    o.connect(g).connect(a.destination); o.start(a.currentTime + delay); o.stop(a.currentTime + delay + dur);
  }
  const vib = (ms) => { if (navigator.vibrate) navigator.vibrate(ms); };
  const rnd = (a, b) => a + Math.random() * (b - a);
  const pick = (list) => list[Math.floor(Math.random() * list.length)];

  function shout(parent, x, y, text) {
    const s = document.createElement('div');
    s.className = 'shout'; s.textContent = text;
    s.style.left = x + 'px'; s.style.top = y + 'px';
    parent.appendChild(s); setTimeout(() => s.remove(), 950);
  }
  function toast(msg, ms = 3000) {
    let t = document.querySelector('.toast');
    if (!t) { t = document.createElement('div'); t.className = 'toast'; (document.querySelector('.app') || document.body).appendChild(t); }
    t.textContent = msg; t.hidden = false;
    clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), ms);
  }

  // 오늘 액땜 횟수 (날짜가 바뀌면 0부터). 폰 안에만 저장.
  const KEY = 'sseok.today';
  const dayKey = () => { const d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); };
  function read() { try { const v = JSON.parse(localStorage.getItem(KEY)); if (v && v.d === dayKey()) return v; } catch (e) {} return { d: dayKey(), n: 0, hung: false }; }
  function write(v) { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch (e) {} }
  function today() { return read().n; }
  function aek() { const v = read(); v.n++; write(v); return v.n; }
  function hung(set) { const v = read(); if (set !== undefined) { v.hung = set; write(v); } return v.hung; }

  const pad = (n) => String(n).padStart(3, '0');
  return { audio, noise, ping, vib, rnd, pick, shout, toast, today, aek, hung, pad };
})();
