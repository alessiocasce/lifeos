import { useEffect, useRef } from 'react';
import { createSpring, project, rubberband, velocityOf } from '../utils/spring';

const START = 6;
const phone = () => matchMedia('(max-width: 767px)').matches;

// Drag a bottom sheet down to close it. Only `translate` is written: the sheets' own
// enter and exit animations use `transform`, so the two never fight.
export function useSheetDrag(dialog, { active = true, canDismiss = () => true, onDismiss, onRefuse }) {
  const options = useRef();
  options.current = { canDismiss, onDismiss, onRefuse };
  useEffect(() => {
    const element = dialog.current;
    if (!active || !element) return undefined;
    const spring = createSpring(y => {
      element.style.translate = y ? `0 ${y}px` : '';
      element.style.setProperty('--sheet-dim', String(Math.max(0, Math.min(1, 1 - y / (element.offsetHeight || 1)))));
    });
    let gesture = null;
    const down = event => {
      if (!event.isPrimary || event.button || !phone() || !event.target.closest('[data-sheet-drag]') || event.target.closest('button, a, input, select, textarea, label')) return;
      // Caught mid-flight, the sheet stays exactly where it is.
      spring.stop();
      gesture = { id: event.pointerId, start: event.clientY, from: spring.value, samples: [{ y: event.clientY, time: event.timeStamp }], dragging: spring.value > 0 };
      element.setPointerCapture(event.pointerId);
    };
    const move = event => {
      if (gesture?.id !== event.pointerId) return;
      const distance = event.clientY - gesture.start;
      if (!gesture.dragging && Math.abs(distance) < START) return;
      if (!gesture.dragging) { gesture.dragging = true; gesture.start = event.clientY; }
      gesture.samples = [...gesture.samples, { y: event.clientY, time: event.timeStamp }].slice(-8);
      const y = gesture.from + event.clientY - gesture.start;
      spring.set(y < 0 ? rubberband(y, element.offsetHeight) / 3 : y);
    };
    const up = event => {
      if (gesture?.id !== event.pointerId) return;
      const { samples } = gesture, y = spring.value, height = element.offsetHeight;
      gesture = null;
      const still = event.timeStamp - samples.at(-1).time > 80;
      const velocity = still || event.type === 'pointercancel' ? 0 : velocityOf(samples);
      const leaving = event.type !== 'pointercancel' && y > 0 && y + project(velocity) > height * .5;
      if (leaving && options.current.canDismiss()) spring.to(height + 40, { velocity: Math.max(velocity, 600), response: .3, onRest: () => options.current.onDismiss() });
      else {
        spring.to(0, { velocity, damping: .85, response: .32 });
        if (leaving) options.current.onRefuse?.();
      }
    };
    element.addEventListener('pointerdown', down);
    element.addEventListener('pointermove', move);
    element.addEventListener('pointerup', up);
    element.addEventListener('pointercancel', up);
    return () => {
      spring.stop();
      element.style.translate = '';
      element.style.removeProperty('--sheet-dim');
      element.removeEventListener('pointerdown', down);
      element.removeEventListener('pointermove', move);
      element.removeEventListener('pointerup', up);
      element.removeEventListener('pointercancel', up);
    };
  }, [active, dialog]);
}
