export const INSTALLED_COMMITS = [
  'feat(updates): check for a new version at once (#90)',
  'fix(remote-access): show that Connect is in progress (#89)',
  'feat(navigation): return to the same page with Back (#88)',
  'fix(ui): keep the focus inside an open dialog (#85)',
  'feat(ui): choose the kind of session with buttons (#84)',
  'fix(board): keep the place of the board after a reload (#83)',
].map((title, index) => ({ commit: `installed-${String(index)}`, short_commit: 'installed', title }));
