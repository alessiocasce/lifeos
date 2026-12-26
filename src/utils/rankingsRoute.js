// Rankings and member profiles live on different pages; this step keeps Back going both ways.
export const RANKINGS_STATE = 'lifeosRankings';

export function openMemberProfile(setActiveTab, userId, memberId) {
  if (setActiveTab('community') === false) return;
  const hash = `#member=${encodeURIComponent(memberId)}`;
  window.history.replaceState({ lifeosCommunity: { userId, current: { search: '', scrollY: 0, key: crypto.randomUUID(), hash }, origins: [{ hash: '#rankings' }] } }, '', `/community${hash}`);
}
