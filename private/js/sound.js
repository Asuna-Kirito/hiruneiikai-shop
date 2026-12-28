/* 新订单提示音 */
let ac = null;
export const audio = {
  get on() { return !!ac; },
  toggle() { if (ac) { ac.close(); ac = null; } else { ac = new (window.AudioContext || window.webkitAudioContext)(); audio.beep(); } },
  beep() {
    if (!ac) return;
    ac.resume?.();
    [880, 1318].forEach((hz, i) => {
      const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + i * .14;
      o.frequency.value = hz; g.gain.setValueAtTime(.25, t); g.gain.exponentialRampToValueAtTime(.001, t + .32);
      o.connect(g).connect(ac.destination); o.start(t); o.stop(t + .32);
    });
  },
};
