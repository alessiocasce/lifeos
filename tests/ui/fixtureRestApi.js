const account = () => JSON.parse(localStorage.getItem('qa-user') || '{"id":"qa-user-a"}');
const key = () => `qa-rest:${account().id}`;
const read = () => JSON.parse(localStorage.getItem(key()) || '{"preference":{"enabled":false,"seconds":120,"notifications":false},"timer":null}');
const write = value => localStorage.setItem(key(), JSON.stringify(value));
function check(expectedUserId, { isCurrent } = {}) {
  if (isCurrent && !isCurrent()) {
    const error = new Error('Training view changed. Reopen the timer.');
    error.code = 'obsolete';
    throw error;
  }
  if (expectedUserId && account().id !== expectedUserId) throw new Error('Account changed. Reopen Training before changing the timer.');
}
export const workoutRestApi = {
  async read(workoutId, expectedUserId, guard) { check(expectedUserId, guard); if(localStorage.getItem('qa-rest-read-fail'))throw new Error('Training timer is unavailable. Your workout is still saved.');const value = read(); return { ...value, device:{status:value.preference.notifications?(localStorage.getItem('qa-push-device')||'ready'):'off'}, timer: value.timer?.workout_id === workoutId ? value.timer : null }; },
  async save(preference, expectedUserId, guard) {
    check(expectedUserId, guard);
    if (localStorage.getItem('qa-rest-fail')) throw new Error('Training timer is unavailable. Your workout is still saved.');
    const value = read(); value.preference = preference; if (!preference.enabled) value.timer = null; write(value);
    if (localStorage.getItem('qa-rest-response-lost')) throw new Error('Preference response was lost.');
    return preference;
  },
  async cancel(workoutId = null, expectedUserId, guard) { check(expectedUserId, guard); const value = read(); if (!workoutId || value.timer?.workout_id === workoutId) value.timer = null; write(value); },
  async adjust(workoutId, seconds, expectedUserId, guard) { check(expectedUserId, guard); const value = read(); if (value.timer?.workout_id !== workoutId) return null; value.timer.scheduled_for = new Date(Math.max(Date.now(), Math.max(Date.now(), Date.parse(value.timer.scheduled_for)) + seconds * 1000)).toISOString(); write(value); return value.timer; },
  async enableNotifications(expectedUserId, guard) { check(expectedUserId, guard); if (localStorage.getItem('qa-push-fail')) throw Object.assign(new Error('Notification permission was not granted.'), { code: 'permission_denied' }); localStorage.setItem('qa-push-device','ready'); },
  async detachDevice() {},
  async detachLocalDevice() {},
};
window.addEventListener('lifeos:workout-set-saved', event => {
  const value = read();
  if (value.preference.enabled && event.detail?.userId === account().id) {
    value.timer = { id: 'qa-rest-timer', workout_id: event.detail.sessionId, scheduled_for: new Date(Date.now() + value.preference.seconds * 1000).toISOString(), state: 'queued' }; write(value);
  }
});
