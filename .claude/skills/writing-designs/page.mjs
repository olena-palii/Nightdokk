// Checks a design against the limits of the skill and builds its page.
//
//   node page.mjs <design.md> <page.html>     (from the root of the project)
//
// The page is one file: pictures and diagrams are inside it, and it loads nothing.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const LIMITS = { parts: 7, words: { Goal: 40, Why: 40 }, partWords: 100, bullets: 5, bulletWords: 15, questions: 5, terms: 5, termWords: 20, riskWords: 35, questionWords: 25, suggestionWords: 35, boxes: 6, changeWords: 35 }
const SECTIONS = ['Goal', 'Why', 'Words', 'Design', 'Risks', 'Limitations', 'Questions']

const stop = (messages) => {
  console.error([messages].flat().join('\n'))
  process.exit(1)
}
const [input, output] = process.argv.slice(2)
if (!input || !output) stop('Usage: node page.mjs <design.md> <page.html>')
if (!existsSync(input)) stop(`No such design: ${input}`)
const folder = dirname(resolve(input))
const here = dirname(fileURLToPath(import.meta.url))
// Older designs had a decision line in each part. The status line has replaced them.
const text = readFileSync(input, 'utf8').replace(/\r/g, '').replace(/^\*\*Decision:\*\*.*(\n|$)/gm, '')

// Read the sections
const title = text.match(/^# (.+)$/m)?.[1].trim()
if (!title) stop('The design needs a title: "# <Name>".')
const sections = [...text.matchAll(/^(##|###) ([^\n]+)\n([\s\S]*?)(?=^###? |(?![\s\S]))/gm)].map(([, mark, name, body]) => ({
  level: mark.length,
  name: name.trim(),
  body,
}))
const top = sections.filter(({ level }) => level === 2)
const section = (name) => top.find((s) => s.name === name)
const parts = sections.filter(({ level }) => level === 3)

// Check the limits
const problems = []
const DIAGRAM = /```mermaid\n([\s\S]*?)```/g
const PICTURE = /^!\[([^\]]*)\]\(([^)]+)\)$/
const CAPTION = /^\*([^*].*)\*$/
// "not approved" and the longer lines that begin with "approved" are from older designs.
const STATUS = /^(waiting|not approved|approved(\..*| (on|by) .+)?|rejected: .*\S.*)$/
const ALLOWED = '"Status: waiting", "Status: approved on <date>" or "Status: rejected: <reason>"'
const words = (value) =>
  value
    .replace(DIAGRAM, '')
    .replace(/^!\[.*$/gm, '')
    .replace(/^\*[^*].*\*$/gm, '')
    .replace(/^\|[ :|-]+\|$/gm, '')
    .replace(/\]\([^)]*\)/g, ']')
    .match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu)?.length ?? 0
const bullets = (value) => [...value.matchAll(/^- (.*)$/gm)].map(([, line]) => line)
const over = (name, what, count, limit) => {
  if (count > limit) problems.push(`${name}: ${count} ${what}, the limit is ${limit}.`)
}
const unknown = top.filter(({ name }) => !SECTIONS.includes(name)).map(({ name }) => name)
if (unknown.length) problems.push(`Unknown sections: ${unknown.join(', ')}. Use ${SECTIONS.join(', ')}.`)
const order = top.map(({ name }) => SECTIONS.indexOf(name)).filter((i) => i >= 0)
if (order.some((value, i) => i && value <= order[i - 1])) problems.push(`Keep the order: ${SECTIONS.join(', ')}.`)
for (const name of ['Goal', 'Why', 'Design']) if (!section(name)) problems.push(`The section ${name} is missing.`)
if (!parts.length) problems.push('Design has no parts ("### <Part>").')
over('Design', 'parts', parts.length, LIMITS.parts)
for (const [name, limit] of Object.entries(LIMITS.words)) over(name, 'words', words(section(name)?.body ?? ''), limit)
for (const { name, body } of parts) over(name, 'words', words(body), LIMITS.partWords)
for (const { name, body } of [...parts, ...['Limitations'].map(section).filter(Boolean)]) {
  over(name, 'bullets', bullets(body).length, LIMITS.bullets)
  for (const line of bullets(body)) over(`${name}, "${line.slice(0, 40)}…"`, 'words in a bullet', words(line), LIMITS.bulletWords)
}
over('Words', 'words explained', bullets(section('Words')?.body ?? '').length, LIMITS.terms)
const tableRows = (body) => body.split('\n').filter((l) => l.startsWith('|')).length - 2
if (section('Risks')) {
  if (tableRows(section('Risks').body) < 1) problems.push('Risks is a table: What may happen | What we do about it.')
  over('Risks', 'risks', tableRows(section('Risks').body), LIMITS.bullets)
}
if (/\bTo confirm\b\s*(:|\.|$)/m.test(text)) problems.push('"To confirm" belongs in Questions.')
for (const line of bullets(section('Words')?.body ?? '')) over(`Words, "${line.slice(0, 40)}…"`, 'words', words(line), LIMITS.termWords)
for (const line of (section('Risks')?.body ?? '').split('\n').filter((l) => l.startsWith('|')).slice(2)) over(`Risks, "${line.slice(2, 42)}…"`, 'words in a row', words(line), LIMITS.riskWords)

// Everything must have a place on the page
const beforeFirst = text.slice(text.match(/^# .+$/m).index).split('\n').slice(1).join('\n').split(/^## /m)[0]
const [statusLine = '', change = '', ...more] = beforeFirst.split('\n').map((l) => l.trim()).filter(Boolean)
const written = statusLine.match(/^Status:(.*)$/)?.[1].trim()
const status = written === undefined || written === 'not approved' ? 'waiting' : written
if (written === undefined) problems.push(`Below the title stands the status line: ${ALLOWED}.`)
else if (!STATUS.test(written)) problems.push(`"${statusLine}" is not a status. Write ${ALLOWED}.`)
if (more.length) problems.push('Below the status line stands at most one line: what changed.')
if (change && status !== 'waiting') problems.push('The line about what changed stands there only with "Status: waiting". Remove it.')
over('The line about what changed', 'words', words(change), LIMITS.changeWords)
if (section('Design')?.body.trim()) problems.push('Nothing stands between "## Design" and its first part. Give it a part of its own.')
if (/^#{4,} /m.test(text)) problems.push('No headings below "### <Part>".')
for (const { name, body } of sections.filter(({ name }) => name !== 'Questions')) {
  const rows = body.replace(DIAGRAM, '').split('\n')
  if (rows.some((l) => /^\s*\d+[.)] /.test(l))) problems.push(`${name}: use bullets or a diagram, not a numbered list.`)
  if (rows.some((l) => /^\s+\S/.test(l))) problems.push(`${name}: no indented lines.`)
  const plainRow = (l) => l?.trim() && !/^(- |\||!\[)/.test(l)
  if (rows.some((l, i) => i && plainRow(l) && rows[i - 1].trim())) problems.push(`${name}: write each paragraph or bullet on one line, with an empty line around a paragraph.`)
}

const slug = (value) => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '')
const ids = ['goal-and-why', ...parts.map(({ name }) => slug(name)), 'risks', 'limitations', 'questions', 'your-answer']
if (new Set(ids).size !== ids.length) problems.push('Two parts have the same name.')
for (const [, target] of text.matchAll(/(?<!!)\[[^\]]*\]\(([^#)][^)]*)\)/g)) problems.push(`Link only to parts of this design, not to ${target}.`)
for (const [, target] of text.matchAll(/\]\(#([^)]+)\)/g)) if (!ids.includes(target)) problems.push(`No part for the link #${target}. The links are: ${ids.slice(0, -1).map((id) => `#${id}`).join(', ')}.`)

const questionLines = (section('Questions')?.body ?? '').split('\n').filter((l) => /^\d+\. /.test(l))
const questions = questionLines.map((line, i) => {
  const found = line.match(/^\d+\. (.+?) \*\*Suggestion:\*\* (.+?)(?: \*\*Changes:\*\* (.+))?$/)
  if (!found) problems.push(`Question ${i + 1}: write "1. <Question>? **Suggestion:** <answer, because …> **Changes:** [Part](#part)".`)
  const [, question = '', suggestion = '', changes = ''] = found ?? []
  return { id: `q${i + 1}`, question, suggestion, changes: [...changes.matchAll(/\(#([^)]+)\)/g)].map((m) => m[1]) }
})
over('Questions', 'questions', questions.length, LIMITS.questions)
questions.forEach(({ question, suggestion }, i) => {
  over(`Question ${i + 1}`, 'words', words(question), LIMITS.questionWords)
  over(`Question ${i + 1}`, 'words in the suggestion', words(suggestion), LIMITS.suggestionWords)
})
if ((section('Questions')?.body ?? '').split('\n').some((l) => l.trim() && !/^\d+\. /.test(l))) problems.push('Questions: each question is one numbered line, and nothing else stands there.')
if (section('Questions') && !questions.length) problems.push('Questions has no numbered question.')

const lines = text.split('\n')
const nextLine = (i) => lines.slice(i + 1).find((l) => l.trim()) ?? ''
lines.forEach((line, i) => {
  const picture = line.match(PICTURE)
  if (picture && !existsSync(join(folder, picture[2]))) problems.push(`No such picture: ${picture[2]}`)
  if (picture && !picture[2].toLowerCase().endsWith('.png')) problems.push(`Pictures are PNG files: ${picture[2]}`)
  if ((picture || (line === '```' && lines.slice(0, i).findLast((l) => l.startsWith('```')) === '```mermaid')) && !CAPTION.test(nextLine(i)))
    problems.push(`A picture or diagram needs a caption, "*…*", below it: ${line === '```' ? 'diagram' : line}`)
})
if (problems.length) stop(['The page was not built.', ...problems.map((p) => `- ${p}`)])

// Draw the diagrams
const need = createRequire(resolve('frontend/package.json'))
const codes = [...text.matchAll(DIAGRAM)].map(([, code]) => code)
let drawings = []
if (codes.length) {
  const browser = await need('playwright').chromium.launch({ timeout: 15000 })
  try {
    const page = await browser.newPage()
    await page.setContent('<body></body>')
    await page.addScriptTag({ path: join(dirname(need.resolve('mermaid')), 'mermaid.min.js') })
    drawings = await page.evaluate(async (all) => {
      const themeVariables = { fontSize: '16px', primaryColor: '#eef2fb', primaryBorderColor: '#5b76c4', primaryTextColor: '#1b2436', lineColor: '#5a6478', clusterBkg: '#f6f7fa', clusterBorder: '#aab3c5', edgeLabelBackground: '#ffffff' }
      window.mermaid.initialize({ startOnLoad: false, theme: 'base', fontFamily: 'system-ui, sans-serif', themeVariables, flowchart: { nodeSpacing: 45, rankSpacing: 60 } })
      const done = []
      for (const [i, code] of all.entries()) done.push((await window.mermaid.render(`dg${i}`, code)).svg)
      return done
    }, codes)
  } catch (error) {
    stop(`A diagram could not be drawn: ${String(error.message).split('\n')[0]}`)
  } finally {
    await browser.close()
  }
}

const large = drawings
  .map((svg, i) => [i + 1, [...svg.matchAll(/<g[^>]*class="[^"]*\bnode\b[^"]*"[^>]*>/g)].filter(([tag]) => !/_(start|end)/.test(tag)).length])
  .filter(([, boxes]) => boxes > LIMITS.boxes)
if (large.length) stop(['The page was not built.', ...large.map(([i, boxes]) => `- Diagram ${i}: ${boxes} boxes, the limit is ${LIMITS.boxes}.`)])

// Build the page
const esc = (value) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const inline = (value) =>
  esc(value)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\((#[^)]+)\)/g, '<a href="$2">$1</a>')
const plain = (value) => value.replace(/\*\*/g, '')
const figure = (inner, caption, kind, width) =>
  `<figure><button type="button" class="zoom ${kind}" style="--w:${Math.ceil(width)}px" aria-label="Збільшити: ${esc(plain(caption))}">${inner}</button><figcaption>${inline(caption)}</figcaption></figure>`
let drawn = 0
const html = (body) => {
  const out = []
  const rows = body.split('\n')
  const captionAfter = (i) => {
    while (!rows[i].trim()) i++
    return [rows[i].match(CAPTION)[1], i + 1]
  }
  for (let i = 0; i < rows.length; ) {
    const row = rows[i]
    if (!row.trim()) i++
    else if (row === '```mermaid') {
      while (rows[i] !== '```') i++
      const [caption, next] = captionAfter(i + 1)
      const svg = drawings[drawn++]
      out.push(figure(svg, caption, 'dia', Number(svg.match(/viewBox="[\d.-]+ [\d.-]+ ([\d.]+)/)[1])))
      i = next
    } else if (PICTURE.test(row)) {
      const file = readFileSync(join(folder, row.match(PICTURE)[2]))
      const [width, height] = [file.readUInt32BE(16) / 2, file.readUInt32BE(20) / 2]
      const [caption, next] = captionAfter(i + 1)
      const image = `<img width="${width}" height="${height}" alt="${esc(plain(caption))}" src="data:image/png;base64,${file.toString('base64')}">`
      out.push(figure(image, caption, 'shot', Math.min(width, 760)))
      i = next
    } else if (row.startsWith('|')) {
      const table = []
      while (rows[i]?.startsWith('|')) table.push(rows[i++].trim().slice(1, -1).split('|').map((cell) => inline(cell.trim())))
      const [head, , ...cells] = table
      out.push(`<div class="tw"><table><thead><tr>${head.map((c) => `<th scope="col">${c}</th>`).join('')}</tr></thead><tbody>${cells.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`)
    } else if (row.startsWith('- ')) {
      const items = []
      while (rows[i]?.startsWith('- ')) items.push(`<li>${inline(rows[i++].slice(2))}</li>`)
      out.push(`<ul>${items.join('')}</ul>`)
    } else {
      out.push(`<p>${inline(row)}</p>`)
      i++
    }
  }
  return out.join('\n')
}
const hash = (value) => [...value].reduce((h, c) => (Math.imul(h, 33) ^ c.codePointAt(0)) >>> 0, 5381).toString(36)

const first = ['Goal', 'Why', 'Words'].map(section).filter(Boolean)
const blocks = [
  { id: 'goal-and-why', name: 'Goal and Why', body: first.map(({ body }) => body).join('\n'), html: first.map((s) => `<h2>${s.name}</h2>${html(s.body)}`).join('') },
  ...parts.map((s, i) => ({ id: slug(s.name), name: s.name, number: i + 1, body: s.body, html: `<h2>${inline(s.name)}</h2>${html(s.body)}` })),
  ...['Risks', 'Limitations'].map(section).filter(Boolean).map((s) => ({ id: slug(s.name), name: s.name, body: s.body, html: `<h2>${s.name}</h2>${html(s.body)}` })),
]
const head = `<div class="num" lang="en">Status: ${inline(status)}</div>${change ? `<p class="chg" lang="en">${inline(change)}</p>` : ''}`
const main = blocks.map((b) => {
  const asked = questions.map((q, i) => (q.changes.includes(b.id) ? i + 1 : 0)).filter(Boolean)
  const depends = asked.length ? `<p class="dep">Може змінитися після відповіді на питання ${asked.map((n) => `<a href="#questions">${n}</a>`).join(', ')}.</p>` : ''
  const number = b.number ? `<div class="num">Частина ${b.number} з ${parts.length}</div>` : b.id === 'goal-and-why' ? head : ''
  return `<section class="block" id="${b.id}">${number}<div lang="en">${b.html}</div>${depends}</section>`
})
if (questions.length)
  main.push(
    `<section class="block" id="questions" data-t="Questions"><h2 lang="en">Questions</h2>${questions
      .map((q, i) => `<div class="q" id="${q.id}" data-h="${hash(q.question + q.suggestion)}"><p lang="en" class="qt"><b>${i + 1}.</b> ${inline(q.question)}</p><p lang="en" class="sg"><b>Suggestion:</b> ${inline(q.suggestion)}</p><button type="button" class="acc" aria-pressed="false">Прийняти пропозицію</button><label><span>Або твоя відповідь</span><textarea rows="2"></textarea></label></div>`)
      .join('')}</section>`,
  )
// One answer for the whole design. The page forgets it when the design changes.
main.push(
  `<section class="block" id="your-answer" data-h="${hash(text)}"${status.startsWith('approved') ? ' data-yes' : status.startsWith('rejected') ? ' data-no' : ''}><h2>Рішення</h2><button type="button" class="yes" aria-pressed="false">Погодити дизайн</button><label><span>Зауваження</span><textarea rows="5"></textarea></label></section>`,
)
const links = [...blocks, ...(questions.length ? [{ id: 'questions', name: 'Questions' }] : []), { id: 'your-answer', name: 'Рішення', lang: 'uk' }]
const nav = links.map((b) => `<li><a href="#${b.id}" data-id="${b.id}"><span class="nt" lang="${b.lang ?? 'en'}">${b.number ? `${b.number}. ` : ''}${esc(b.name)}</span><span class="st"></span></a></li>`).join('')
const [css, script] = ['page.css', 'page.js'].map((name) => readFileSync(join(here, name), 'utf8'))
writeFileSync(
  output,
  `<!doctype html><html lang="uk"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><title>${esc(title)}</title><link rel="icon" href="data:,"><style>${css}</style></head><body data-key="${esc(slug(title))}">
<header><div class="ttl" lang="en">${esc(title)}</div><div class="prog"><span id="prog" role="status"></span></div><div class="act"><button type="button" id="mode" aria-pressed="false">По одній частині</button><button type="button" id="copy" class="pri">Скопіювати мою відповідь</button></div></header>
<div class="lay"><nav aria-label="Частини"><details id="nd" open><summary>Усі частини</summary><ol>${nav}</ol></details></nav><main>${main.join('\n')}<div class="pn" hidden><button type="button" id="prev">← Попередня</button><button type="button" id="next">Наступна →</button></div></main></div>
<dialog id="lb" aria-label="Збільшене зображення"><button type="button" id="lbx">Закрити</button><div id="lbc"></div></dialog><dialog id="cp"><p>Не вдалося скопіювати автоматично. Скопіюй текст звідси:</p><textarea rows="14" readonly></textarea><button type="button" id="cpx">Закрити</button></dialog><div id="toast" role="status"></div>
<script>${script}</script></body></html>`,
)
console.log(`Saved ${output}: ${parts.length} parts, ${questions.length} questions, ${words(text)} words.`)
