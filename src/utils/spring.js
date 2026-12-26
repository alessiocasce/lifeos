// One spring for everything a finger can move. It always starts from the current value and
// velocity, so a new target, or a new touch, never makes the motion jump.
export function stepSpring(state, { target, damping = 1, response = .35 }, seconds) {
  const omega = 2 * Math.PI / response;
  let { value, velocity } = state;
  for (let left = Math.min(seconds, .064); left > 0; left -= 1 / 240) {
    const dt = Math.min(left, 1 / 240);
    velocity += (-omega * omega * (value - target) - 2 * damping * omega * velocity) * dt;
    value += velocity * dt;
  }
  return { value, velocity };
}

export function createSpring(onChange) {
  let state = { value: 0, velocity: 0 }, frame = 0, last = 0, goal = null;
  const stop = () => { cancelAnimationFrame(frame); frame = 0; goal = null; };
  const tick = now => {
    state = stepSpring(state, goal, (now - last) / 1000);
    last = now;
    if (Math.abs(state.value - goal.target) < .5 && Math.abs(state.velocity) < 20) {
      const { target, onRest } = goal;
      state = { value: target, velocity: 0 };
      stop(); onChange(target); onRest?.();
      return;
    }
    onChange(state.value);
    frame = requestAnimationFrame(tick);
  };
  return {
    get value() { return state.value; },
    set(value) { stop(); state = { value, velocity: 0 }; onChange(value); },
    to(target, { velocity = state.velocity, ...options } = {}) {
      cancelAnimationFrame(frame);
      goal = { ...options, target };
      state = { ...state, velocity };
      last = performance.now();
      frame = requestAnimationFrame(tick);
    },
    stop,
  };
}

// Where a flick is heading, with the deceleration of a normal scroll.
export const project = (velocity, rate = .998) => velocity / 1000 * rate / (1 - rate);
// The further past the edge, the less it follows.
export const rubberband = (distance, size, constant = .55) => distance * size * constant / (size + constant * Math.abs(distance));

export function velocityOf(samples) {
  const last = samples.at(-1), first = samples.find(sample => last.time - sample.time < 100) || last;
  return last.time > first.time ? (last.y - first.y) / (last.time - first.time) * 1000 : 0;
}
