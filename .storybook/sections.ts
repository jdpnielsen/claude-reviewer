// One entry per folder under components/, so the sidebar groups stories by
// the folder's section. A component used by more than one section lives in
// components/shared/.
export const sections: [directory: string, titlePrefix: string][] = [
  ['shared/ui', 'Shared/UI'],
  ['shared/markdown', 'Shared/Markdown'],
  ['shared', 'Shared'],
  ['app-shell', 'App shell'],
  ['pr-list', 'PR list'],
  ['pr/header', 'PR page/Header'],
  ['pr/comments', 'PR page/Comments'],
  ['pr/files', 'PR page/Files tab'],
  ['pr/files/diff', 'PR page/Files tab/Diff'],
  ['pr/conversation', 'PR page/Conversation tab'],
  ['pr', 'PR page'],
  ['browse', 'Browse'],
  ['settings', 'Settings'],
];
