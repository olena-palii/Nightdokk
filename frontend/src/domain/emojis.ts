export interface Emoji {
  emoji: string;
  words: string;
}

export interface EmojiGroup {
  title: string;
  emojis: readonly Emoji[];
}

export const EMOJI_GROUPS: readonly EmojiGroup[] = [
  {
    title: 'Money',
    emojis: [
      { emoji: '🏦', words: 'bank finance statement' },
      { emoji: '💰', words: 'money budget' },
      { emoji: '💳', words: 'card payment' },
      { emoji: '🧾', words: 'receipt invoice' },
      { emoji: '💶', words: 'euro currency exchange' },
      { emoji: '🛒', words: 'shop cart purchase' },
      { emoji: '🏷️', words: 'price label category tag' },
      { emoji: '📈', words: 'growth chart report' },
      { emoji: '⚖️', words: 'balance rules law' },
    ],
  },
  {
    title: 'Work',
    emojis: [
      { emoji: '📚', words: 'books docs documentation' },
      { emoji: '📝', words: 'note text write' },
      { emoji: '📄', words: 'page document file' },
      { emoji: '🗂️', words: 'folders archive files' },
      { emoji: '📋', words: 'list board plan' },
      { emoji: '📅', words: 'calendar date schedule' },
      { emoji: '📌', words: 'pin important' },
      { emoji: '📎', words: 'attachment clip' },
      { emoji: '✂️', words: 'cut split' },
      { emoji: '🔍', words: 'search find' },
      { emoji: '📊', words: 'statistics report chart' },
      { emoji: '🗺️', words: 'map plan direction' },
      { emoji: '🧭', words: 'compass direction' },
      { emoji: '🎯', words: 'goal target' },
      { emoji: '🏁', words: 'finish release flag' },
      { emoji: '🏆', words: 'win best prize' },
      { emoji: '💼', words: 'work business' },
      { emoji: '🤝', words: 'deal team agreement' },
    ],
  },
  {
    title: 'Tools',
    emojis: [
      { emoji: '🛠️', words: 'tools build fix' },
      { emoji: '🔧', words: 'wrench repair settings' },
      { emoji: '🔨', words: 'hammer build' },
      { emoji: '⚙️', words: 'gear settings setup' },
      { emoji: '🧰', words: 'toolbox tools' },
      { emoji: '🧱', words: 'bricks base foundation' },
      { emoji: '🏗️', words: 'construction refactor' },
      { emoji: '🧪', words: 'test experiment' },
      { emoji: '🔬', words: 'research check science' },
      { emoji: '🧹', words: 'clean cleanup' },
      { emoji: '🧩', words: 'puzzle parts plugin' },
      { emoji: '🔌', words: 'plug connection provider' },
      { emoji: '🔋', words: 'battery power energy' },
      { emoji: '💾', words: 'save backup disk' },
      { emoji: '💻', words: 'computer laptop' },
      { emoji: '📱', words: 'phone mobile layout' },
      { emoji: '⌨️', words: 'keyboard shortcuts' },
      { emoji: '🖨️', words: 'print export' },
      { emoji: '📷', words: 'photo picture image' },
      { emoji: '🗄️', words: 'database storage log' },
      { emoji: '📦', words: 'package box import' },
      { emoji: '🧲', words: 'magnet attract' },
      { emoji: '🪜', words: 'ladder steps' },
      { emoji: '⏱️', words: 'timer speed time' },
    ],
  },
  {
    title: 'Safety',
    emojis: [
      { emoji: '🛡️', words: 'shield prevention protection security' },
      { emoji: '🛟', words: 'lifebuoy rescue reliability' },
      { emoji: '🔒', words: 'lock private security' },
      { emoji: '🔑', words: 'key sign-in access' },
      { emoji: '🚨', words: 'alarm alert urgent' },
      { emoji: '🚧', words: 'blocked work limits' },
      { emoji: '🧯', words: 'fire incident' },
      { emoji: '🩺', words: 'health check doctor' },
      { emoji: '🩹', words: 'patch fix' },
      { emoji: '🐞', words: 'bug issue' },
      { emoji: '⚠️', words: 'warning problem' },
      { emoji: '🚦', words: 'traffic light status' },
      { emoji: '♻️', words: 'recycle again reuse' },
      { emoji: '👀', words: 'eyes review look' },
    ],
  },
  {
    title: 'Sound and design',
    emojis: [
      { emoji: '🔔', words: 'bell notification chime' },
      { emoji: '🎧', words: 'headphones audio' },
      { emoji: '🎵', words: 'music sound' },
      { emoji: '🎚️', words: 'mixer volume level' },
      { emoji: '🎙️', words: 'microphone voice dictation' },
      { emoji: '🔊', words: 'speaker loud sound' },
      { emoji: '🎨', words: 'palette colour design theme' },
      { emoji: '🖌️', words: 'brush paint design' },
      { emoji: '✏️', words: 'pencil draw edit' },
      { emoji: '📐', words: 'layout ruler measure' },
      { emoji: '🪄', words: 'magic automatic' },
      { emoji: '✨', words: 'sparkles new polish' },
      { emoji: '💡', words: 'idea light bulb' },
      { emoji: '🎬', words: 'film video' },
      { emoji: '🖼️', words: 'frame picture gallery' },
    ],
  },
  {
    title: 'Messages',
    emojis: [
      { emoji: '📥', words: 'inbox receive' },
      { emoji: '📤', words: 'outbox send' },
      { emoji: '✉️', words: 'mail letter' },
      { emoji: '💬', words: 'chat message talk' },
      { emoji: '📣', words: 'announce news' },
      { emoji: '🔗', words: 'link connection' },
      { emoji: '🌐', words: 'web internet language' },
      { emoji: '📡', words: 'remote signal' },
      { emoji: '☎️', words: 'phone call' },
      { emoji: '❓', words: 'question help' },
      { emoji: '📰', words: 'news history' },
    ],
  },
  {
    title: 'Nature',
    emojis: [
      { emoji: '🌱', words: 'plant start growth' },
      { emoji: '🌳', words: 'tree notes' },
      { emoji: '🍀', words: 'clover luck' },
      { emoji: '🌻', words: 'sunflower' },
      { emoji: '🍄', words: 'mushroom' },
      { emoji: '🌵', words: 'cactus' },
      { emoji: '🌊', words: 'wave water' },
      { emoji: '🔥', words: 'fire hot fast' },
      { emoji: '⚡', words: 'lightning fast speed' },
      { emoji: '❄️', words: 'snow cold freeze' },
      { emoji: '🌙', words: 'moon night' },
      { emoji: '☀️', words: 'sun day light' },
      { emoji: '⭐', words: 'star favourite' },
      { emoji: '🌈', words: 'rainbow' },
      { emoji: '⛰️', words: 'mountain big' },
    ],
  },
  {
    title: 'Animals',
    emojis: [
      { emoji: '🦊', words: 'fox' },
      { emoji: '🐻', words: 'bear' },
      { emoji: '🐼', words: 'panda' },
      { emoji: '🦉', words: 'owl wise night' },
      { emoji: '🐝', words: 'bee busy' },
      { emoji: '🐙', words: 'octopus many' },
      { emoji: '🐢', words: 'turtle slow' },
      { emoji: '🐬', words: 'dolphin' },
      { emoji: '🐘', words: 'elephant memory postgres' },
      { emoji: '🦋', words: 'butterfly' },
      { emoji: '🐱', words: 'cat' },
      { emoji: '🐶', words: 'dog' },
      { emoji: '🦁', words: 'lion' },
      { emoji: '🐧', words: 'penguin linux' },
      { emoji: '🐳', words: 'whale docker container' },
      { emoji: '🦄', words: 'unicorn' },
      { emoji: '🐿️', words: 'squirrel collect' },
      { emoji: '🦔', words: 'hedgehog' },
      { emoji: '🐌', words: 'snail slow' },
      { emoji: '🐜', words: 'ant small' },
    ],
  },
  {
    title: 'Food and things',
    emojis: [
      { emoji: '☕', words: 'coffee break' },
      { emoji: '🍎', words: 'apple' },
      { emoji: '🍋', words: 'lemon' },
      { emoji: '🍒', words: 'cherry' },
      { emoji: '🥕', words: 'carrot' },
      { emoji: '🍕', words: 'pizza' },
      { emoji: '🍪', words: 'cookie' },
      { emoji: '🎂', words: 'birthday cake' },
      { emoji: '🚀', words: 'rocket launch start' },
      { emoji: '🚲', words: 'bicycle' },
      { emoji: '🚂', words: 'train pipeline' },
      { emoji: '✈️', words: 'travel plane' },
      { emoji: '🏠', words: 'home house' },
      { emoji: '🏝️', words: 'island' },
      { emoji: '🎁', words: 'gift' },
      { emoji: '🎲', words: 'dice random' },
      { emoji: '🎈', words: 'balloon' },
      { emoji: '🪁', words: 'kite' },
      { emoji: '🧵', words: 'thread' },
      { emoji: '💎', words: 'gem quality' },
      { emoji: '👑', words: 'crown main' },
      { emoji: '❤️', words: 'heart love' },
      { emoji: '🤖', words: 'robot automatic agent' },
      { emoji: '👻', words: 'ghost' },
      { emoji: '👽', words: 'alien' },
    ],
  },
];

const ALL = EMOJI_GROUPS.flatMap(({ emojis }) => emojis);
const wordsOf = (text: string) =>
  text
    .toLowerCase()
    .split(/[^\p{L}\p{N}-]+/u)
    .filter(Boolean);

export function typedEmoji(text: string): string | null {
  const symbols = [...new Intl.Segmenter().segment(text)].map(({ segment }) => segment);
  return symbols.find((symbol) => /\p{Extended_Pictographic}|\p{Regional_Indicator}{2}|\u20E3/u.test(symbol)) ?? null;
}

export function findEmojis(query: string): EmojiGroup[] {
  const terms = wordsOf(query);
  return EMOJI_GROUPS.map(({ title, emojis }) => ({
    title,
    emojis: emojis.filter(({ words }) => terms.every((term) => wordsOf(words).some((word) => word.startsWith(term)))),
  })).filter(({ emojis }) => emojis.length > 0);
}

export function emojiFor(name: string, used: readonly string[]): string {
  const free = ALL.filter(({ emoji }) => !used.includes(emoji));
  const named = wordsOf(name);
  const fitting = free.find(({ words }) => wordsOf(words).some((word) => named.includes(word)));
  return (fitting ?? free[0] ?? ALL[0])?.emoji ?? '';
}
