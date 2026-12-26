// Builds awesome-bonsai.json from README.md, so websites can show the list
// without copying it by hand. Zero dependencies; Node 20+.
//
//   node .github/scripts/build-json.mjs [outDir]
//
// The parser is strict on purpose: any line it doesn't recognize fails the
// build, so a formatting slip can't silently drop an entry from the JSON.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { join } from 'node:path';

const REPO = 'https://github.com/ovation22/awesome-bonsai';
const SKIP = new Set(['Contents', 'Contributing']);
const outDir = process.argv[2] || '_site';

const escapeHtml = (s) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const absolute = (url) => (/^https?:\/\//.test(url) ? url : `${REPO}/blob/main/${url}`);

// The README uses a small subset of Markdown inside text: links, _italic_, **bold**.
function toHtml(md) {
  return escapeHtml(md)
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, text, url) => `<a href="${absolute(url)}">${text}</a>`)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[\s(])_(.+?)_(?=$|[\s.,;:!?)])/g, '$1<em>$2</em>');
}

function toText(md) {
  return md
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '$1')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/(^|[\s(])_(.+?)_(?=$|[\s.,;:!?)])/g, '$1$2');
}

const slug = (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const lines = readFileSync('README.md', 'utf8').replace(/\r/g, '').split('\n');
const list = { name: '', description: '', intro: '', introHtml: '', sections: [] };
let section = null; // current ## section
let target = null; // where entries and intro text go: the section or its ### subsection
let skipping = false;
let paragraph = [];
const errors = [];

function flushParagraph() {
  if (!paragraph.length) return;
  const md = paragraph.join(' ');
  paragraph = [];
  if (skipping) return;
  const holder = target || list;
  holder.intro = holder.intro ? `${holder.intro}\n\n${toText(md)}` : toText(md);
  holder.introHtml = (holder.introHtml || '') + `<p>${toHtml(md)}</p>`;
}

lines.forEach((line, i) => {
  const n = i + 1;
  let m;
  if (!line.trim()) return flushParagraph();
  if ((m = line.match(/^# (.+?)(?: \[!\[.*)?$/))) {
    list.name = m[1].trim();
    return;
  }
  if ((m = line.match(/^> (.+)$/))) {
    list.description = toText(m[1]);
    return;
  }
  if ((m = line.match(/^## (.+)$/))) {
    flushParagraph();
    skipping = SKIP.has(m[1]);
    if (skipping) return;
    section = { id: slug(m[1]), title: m[1], intro: '', introHtml: '', entries: [], subsections: [] };
    list.sections.push(section);
    target = section;
    return;
  }
  if ((m = line.match(/^### (.+)$/))) {
    flushParagraph();
    if (skipping) return;
    if (!section) return errors.push(`${n}: subsection before any section`);
    target = { id: slug(m[1]), title: m[1], intro: '', introHtml: '', entries: [] };
    section.subsections.push(target);
    return;
  }
  if (skipping) return;
  if (/^\s*- /.test(line)) {
    flushParagraph();
    m = line.match(/^- \[(.+?)\]\((https?:\/\/[^)\s]+)\)(?: - (.+))?$/);
    if (!m) return errors.push(`${n}: list item not in "- [Name](https://...) - Description." form: ${line}`);
    if (!target) return errors.push(`${n}: entry outside any section`);
    const [, name, url, desc = ''] = m;
    target.entries.push({ name, url, description: toText(desc), descriptionHtml: toHtml(desc) });
    return;
  }
  if (/^#/.test(line)) return errors.push(`${n}: unexpected heading: ${line}`);
  paragraph.push(line.trim());
});
flushParagraph();

const count = list.sections.reduce(
  (sum, s) => sum + s.entries.length + s.subsections.reduce((t, sub) => t + sub.entries.length, 0),
  0
);
if (!list.name) errors.push('no "# Title" line');
if (count < 50) errors.push(`only ${count} entries parsed; expected the whole list`);
for (const s of list.sections) {
  if (!s.entries.length && !s.subsections.length) errors.push(`section "${s.title}" has no entries`);
}
if (errors.length) {
  console.error(`README.md could not be converted:\n${errors.join('\n')}`);
  process.exit(1);
}

let commit = '';
let updated = new Date().toISOString();
try {
  commit = execSync('git log -1 --format=%H -- README.md', { encoding: 'utf8' }).trim();
  updated = execSync('git log -1 --format=%cI -- README.md', { encoding: 'utf8' }).trim() || updated;
} catch {
  // Not a git checkout: keep the build time.
}

const json = {
  name: list.name,
  description: list.description,
  intro: list.intro,
  introHtml: list.introHtml,
  source: REPO,
  suggest: `${REPO}/issues/new?template=suggest-a-resource.yml`,
  license: 'CC0-1.0',
  updated,
  commit,
  count,
  sections: list.sections,
};

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'awesome-bonsai.json'), `${JSON.stringify(json, null, 2)}\n`);
console.log(`Wrote ${count} entries in ${list.sections.length} sections to ${join(outDir, 'awesome-bonsai.json')}`);
