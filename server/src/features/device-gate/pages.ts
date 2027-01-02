import { createHash } from 'node:crypto';

const CONNECTING = `
const button = document.querySelector("button");
document.querySelector("form").addEventListener("submit", () => {
  button.disabled = true;
  button.textContent = "Connecting…";
  document.querySelector("[role=status]").textContent = "Connecting…";
});
addEventListener("pageshow", (event) => {
  if (event.persisted) location.reload();
});
`;

export const CONNECTING_HASH = createHash('sha256').update(CONNECTING).digest('base64');

const STYLE = `
:root {
  color-scheme: light dark;
  --page: #f7f8fa;
  --card: #ffffff;
  --line: #e3e6ec;
  --text: #23262f;
  --quiet: #4b515e;
  --focus: #5f80e4;
  --button: #2c50bd;
}
@media (prefers-color-scheme: dark) {
  :root {
    --page: #15171c;
    --card: #1b1e24;
    --line: #353943;
    --text: #eceef3;
    --quiet: #b4b9c5;
    --focus: #7f9bef;
  }
}
* { box-sizing: border-box }
body {
  display: grid;
  min-height: 100vh;
  min-height: 100dvh;
  margin: 0;
  padding: 1.5rem;
  place-items: center;
  background: var(--page);
  color: var(--text);
  font: 1rem/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
}
main {
  width: 100%;
  max-width: 25rem;
  padding: 2rem;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--card);
}
h1 { margin: 0; font-size: 1.375rem; font-weight: 600; line-height: 1.3 }
p { margin: 0.5rem 0 0; color: var(--quiet) }
.brand { margin: 0 0 1.5rem; color: var(--text); font-size: 1.25rem; font-weight: 600 }
button {
  width: 100%;
  min-height: 3rem;
  margin-top: 1.5rem;
  border: 0;
  border-radius: 8px;
  background: var(--button);
  color: #ffffff;
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}
button:hover { background: #2444a3 }
button:disabled { background: var(--button); cursor: progress }
button:disabled::before {
  content: "";
  display: inline-block;
  width: 1em;
  height: 1em;
  margin-right: 0.5em;
  border: 2px solid currentColor;
  border-right-color: transparent;
  border-radius: 50%;
  vertical-align: -0.125em;
  animation: turn 1s linear infinite;
}
[role=status] {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: 0;
  overflow: hidden;
  clip-path: inset(50%);
}
@keyframes turn { to { transform: rotate(1turn) } }
@media (prefers-reduced-motion: reduce) { button:disabled::before { animation: none } }
button:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px }
`;

const pageOf = (title: string, content: string): string => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${title}</title>
<style>${STYLE}</style>
</head>
<body>
<main>
${content}
</main>
</body>
</html>
`;

export const connectPage = (ends: string): string =>
  pageOf(
    'Connect this device',
    `<p class="brand">Nightdokk</p>
<h1>Connect this device</h1>
<p>This link works once. This browser then stays connected
until ${ends}, for 30 days at most.</p>
<form method="post"><button>Connect</button></form>
<p role="status"></p>
<script>${CONNECTING}</script>`,
  );

export const REFUSED_PAGE = pageOf(
  'Nothing to see here',
  `<h1>Nothing to see here</h1>
<p>If you opened a link, it was used or has expired. Ask for a new one.</p>`,
);

export const REFUSED = 'Nothing to see here. If you opened a link, it was used or has expired. Ask for a new one.\n';
