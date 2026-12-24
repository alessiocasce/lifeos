// In-app rest alert. Browsers only allow sound after a tap, so the audio
// context is opened from real gestures and reused at the deadline.
const KEY = 'lifeos:rest-alert';
let audio = null;

export function restAlertEnabled() {
  try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; }
}

export function setRestAlertEnabled(enabled) {
  try { localStorage.setItem(KEY, enabled ? 'on' : 'off'); } catch { /* The choice lasts for this screen only. */ }
}

export function unlockRestAlert() {
  try {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    audio ||= new Context();
    if (audio.state !== 'running') audio.resume()?.catch?.(() => {});
  } catch { /* Sound is optional. */ }
}

export function playRestAlert() {
  try { navigator.vibrate?.([200, 100, 200]); } catch { /* Vibration is optional. */ }
  try {
    if (audio?.state !== 'running') return;
    for (const [delay, frequency] of [[0, 880], [.22, 880], [.44, 1174]]) {
      const start = audio.currentTime + delay, tone = audio.createOscillator(), gain = audio.createGain();
      tone.frequency.value = frequency;
      gain.gain.setValueAtTime(.0001, start);
      gain.gain.exponentialRampToValueAtTime(.25, start + .02);
      gain.gain.exponentialRampToValueAtTime(.0001, start + .18);
      tone.connect(gain).connect(audio.destination);
      tone.start(start); tone.stop(start + .2);
    }
  } catch { /* Sound is optional. */ }
}
