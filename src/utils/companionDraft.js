// What is being written to Companion, kept while the app is open and never stored.
let draft = { userId: null, text: '' };
export const readCompanionDraft = userId => draft.userId === userId ? draft.text : '';
export const keepCompanionDraft = (userId, text) => { draft = { userId, text }; };
