import type { StartServer } from './playStory.ts';

export const startNewServer: StartServer = () =>
  Promise.reject(new Error('Nothing joins the parts of the new server yet, so every story still waits. N1 starts it here.'));
