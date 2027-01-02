// Puts the focus on parts of a screenshot: red outline, everything else dimmed.
//
//   node focus.mjs <in.png> <out.png> x,y,width,height[,radius] [more areas] [--crop x,y,width,height]
//
// All values are pixels of the input picture. The radius is that of the element's own corners,
// so that the outline follows its shape. Two or more areas get numbers.
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

const STYLE = { color: '#e5262b', dim: 'rgba(20,24,32,.42)', line: 6, gap: 10, radius: 8, badge: 22 }

const fail = (message) => {
  console.error(message)
  process.exit(1)
}

const args = process.argv.slice(2)
const cropAt = args.indexOf('--crop')
const cropText = cropAt >= 0 ? args.splice(cropAt, 2)[1] : undefined
const [input, output, ...areaTexts] = args
if (!input || !output || !areaTexts.length)
  fail('Usage: node focus.mjs <in.png> <out.png> x,y,width,height[,radius] [more areas] [--crop x,y,width,height]')
if (!existsSync(input)) fail(`No such picture: ${input}`)
if (resolve(input) === resolve(output)) fail('Save the result under another name, so that the original stays.')

const png = readFileSync(input)
if (png.toString('latin1', 1, 4) !== 'PNG') fail(`Not a PNG picture: ${input}`)
const width = png.readUInt32BE(16)
const height = png.readUInt32BE(20)

const area = (text) => {
  const [x, y, w, h, r = STYLE.radius, ...rest] = String(text).split(',').map(Number)
  if (rest.length || ![x, y, w, h, r].every(Number.isFinite) || w <= 0 || h <= 0 || r < 0)
    fail(`Not an area "x,y,width,height[,radius]": ${text}`)
  if (x < 0 || y < 0 || x + w > width || y + h > height)
    fail(`The area ${text} is outside the picture of ${width} x ${height} pixels.`)
  return { x, y, w, h, r }
}
const areas = areaTexts.map(area)
const crop = cropText === undefined ? { x: 0, y: 0, w: width, h: height } : area(cropText)

areas.forEach(({ x, y, w, h }, i) => {
  if (x < crop.x || y < crop.y || x + w > crop.x + crop.w || y + h > crop.y + crop.h)
    fail(`The area ${areaTexts[i]} is outside the crop ${cropText}. Both are positions in the whole picture.`)
})

const { color, dim, line, gap, badge } = STYLE
const box = ({ x, y, w, h, r }, attributes) =>
  `<rect x="${x - gap}" y="${y - gap}" width="${w + 2 * gap}" height="${h + 2 * gap}" rx="${Math.min(r, w / 2, h / 2) + gap}" ${attributes}/>`
const number = ({ x, y }, index) => {
  const cx = Math.max(crop.x + badge, x - gap)
  const cy = Math.max(crop.y + badge, y - gap)
  return `<circle cx="${cx}" cy="${cy}" r="${badge}" fill="${color}"/><text x="${cx}" y="${cy}" dy=".35em" text-anchor="middle" fill="#fff" font-family="system-ui" font-weight="700" font-size="${badge * 1.2}">${index + 1}</text>`
}
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" style="position:absolute;inset:0">
<mask id="m"><rect width="100%" height="100%" fill="#fff"/>${areas.map((a) => box(a, 'fill="#000"')).join('')}</mask>
<rect width="100%" height="100%" fill="${dim}" mask="url(#m)"/>
${areas.map((a) => box(a, `fill="none" stroke="${color}" stroke-width="${line}"`)).join('')}
${areas.length > 1 ? areas.map(number).join('') : ''}</svg>`

const { chromium } = createRequire(resolve('frontend/package.json'))('playwright')
const browser = await chromium.launch({ timeout: 15000 })
try {
  const page = await browser.newPage({ viewport: { width, height } })
  await page.setContent(
    `<body style="margin:0"><img src="data:image/png;base64,${png.toString('base64')}" style="display:block">${svg}</body>`,
  )
  await page.waitForFunction(() => document.images[0].complete)
  await page.screenshot({ path: output, clip: { x: crop.x, y: crop.y, width: crop.w, height: crop.h } })
} finally {
  await browser.close()
}
console.log(`Saved ${output}`)
