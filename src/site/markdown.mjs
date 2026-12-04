// The reading pages written in Markdown (content/*.md): each file is its front matter
// (key: value lines between --- fences) and a body in the small part of Markdown the
// site uses: ## and ### headings (each with an id from its words), paragraphs, - and 1.
// lists, | tables (a header row of empty cells means no header), definition lists (a
// term, then lines that start with ": "), an image alone on its line, **bold** and
// [links](href), and a gameplay clip, an "image" whose file is an MP4 under
// /landing/video/ (clip()). Nothing else is read as Markdown, and raw HTML is escaped, never passed
// through. The words live in content/ so they outlive the build (the web-structure
// review, 2026-12-04, Option A); this file is the whole renderer, with no dependency.
//
// A file with `path` is a page (MARKDOWN_PAGES); one with `fragment` is a piece another
// page includes (fragment()). In the words, {{play}} is where the game starts: the game's
// host where it is live (config.gameBase), else the home page's ways to start.
import fs from "node:fs";
import { esc, page } from "./layout.mjs";
import { clip, webpSize } from "./landing.mjs";
import { signup } from "./newsletter.mjs";
import { PLAY_ORIGIN, SITE_TITLE } from "./site.mjs";

const CONTENT = new URL("../../content/", import.meta.url);
const PUBLIC = new URL("../../public/", import.meta.url);

export function parse(text) {
  const m = text.match(/^---\n([\s\S]*?)\n---\n/);
  if (!m) throw new Error("no front matter");
  const meta = {};
  for (const line of m[1].split("\n")) {
    const kv = line.match(/^([a-z]+):\s*(.*)$/);
    if (!kv) throw new Error(`front matter line: ${line}`);
    meta[kv[1]] = kv[2];
  }
  return { meta, body: text.slice(m[0].length) };
}

export const slug = (words) =>
  words
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

// A link leaving the site opens with rel="noopener" (validate:site), except Jamie's
// own sites and the game's host, which are this site's.
const linkTag = (href, text) => {
  const external =
    /^https?:/.test(href) &&
    !href.startsWith(`${PLAY_ORIGIN}/`) &&
    !href.includes("thingelstad");
  return `<a href="${href}"${external ? ' rel="noopener"' : ""}>${text}</a>`;
};

// Inline: escape first, then bold and links (their href escaped with the rest).
export function inline(text) {
  return esc(text)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t, href) => linkTag(href, t));
}

function image(alt, src) {
  const { width, height } = webpSize(
    fs.readFileSync(new URL(src.slice(1), PUBLIC)),
  );
  // a tall capture (a phone's) keeps the landing pages' phone width
  const cls = height > width ? "shot shot--tall" : "shot";
  return `<p><img class="${cls}" src="${esc(src)}" width="${width}" height="${height}" alt="${esc(alt)}" loading="lazy" decoding="async"></p>`;
}

const cells = (row) =>
  row
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((c) => c.trim());

function table(lines) {
  const head = cells(lines[0]);
  const rows = lines.slice(2).map(cells);
  const thead = head.every((c) => !c)
    ? ""
    : `<thead><tr>${head.map((c) => `<th scope="col">${inline(c)}</th>`).join("")}</tr></thead>`;
  const tbody = rows
    .map(
      (r) =>
        `<tr><th scope="row">${inline(r[0])}</th>${r
          .slice(1)
          .map((c) => `<td>${inline(c)}</td>`)
          .join("")}</tr>`,
    )
    .join("\n");
  return `<table class="controls">${thead}<tbody>\n${tbody}\n</tbody></table>`;
}

function list(lines, ordered) {
  const tag = ordered ? "ol" : "ul";
  const items = lines.map(
    (l) => `<li>${inline(l.replace(ordered ? /^\d+\.\s+/ : /^-\s+/, ""))}</li>`,
  );
  return `<${tag}>\n${items.join("\n")}\n</${tag}>`;
}

// A definition list: blocks of a term line and ": " lines, one after another.
function definitions(block) {
  const out = [];
  for (const line of block) {
    if (line.startsWith(": ")) out.push(`<dd>${inline(line.slice(2))}</dd>`);
    else out.push(`<dt>${inline(line)}</dt>`);
  }
  return `<dl>\n${out.join("\n")}\n</dl>`;
}

export function render(body, words = {}) {
  const text = body.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    if (!(key in words)) throw new Error(`no value for {{${key}}}`);
    return words[key];
  });
  // blocks are separated by blank lines; a definition list's terms are joined into one
  const blocks = text
    .trim()
    .split(/\n\s*\n/)
    .map((b) => b.split("\n"));
  const merged = [];
  for (const b of blocks) {
    const isDef = b.length >= 2 && b.slice(1).every((l) => l.startsWith(": "));
    const last = merged.at(-1);
    if (isDef && last?.def) last.lines.push(...b);
    else merged.push({ lines: b, def: isDef });
  }
  return merged
    .map(({ lines, def }) => {
      const first = lines[0];
      if (def) return definitions(lines);
      const h = first.match(/^(#{2,3})\s+(.+)$/);
      if (h && lines.length === 1) {
        const level = h[1].length;
        return `<h${level} id="${slug(h[2])}"${level === 2 ? ' class="display"' : ""}>${inline(h[2])}</h${level}>`;
      }
      const im = first.match(/^!\[([^\]]+)\]\((\/[^)\s]+\.webp)\)$/);
      if (im && lines.length === 1) return image(im[1], im[2]);
      const mv = first.match(
        /^!\[([^\]]+)\]\((\/landing\/video\/[a-z0-9-]+\.mp4)\)$/,
      );
      if (mv && lines.length === 1) return clip(mv[1], mv[2]);
      if (lines.every((l) => l.startsWith("|"))) return table(lines);
      if (lines.every((l) => /^-\s/.test(l))) return list(lines, false);
      if (lines.every((l) => /^\d+\.\s/.test(l))) return list(lines, true);
      if (lines.some((l) => /^(#|-\s|\d+\.\s|\||!\[)/.test(l)))
        throw new Error(`a block this renderer does not read: ${first}`);
      return `<p>${inline(lines.join(" "))}</p>`;
    })
    .join("\n");
}

const read = (file) => parse(fs.readFileSync(new URL(file, CONTENT), "utf8"));
export const CONTENT_FILES = fs
  .readdirSync(CONTENT)
  .filter((f) => f.endsWith(".md"))
  .sort();

// The words a page's {{...}} take, from the build's config.
export const wordsFor = (config = {}) => ({
  play: config.gameBase ? `${config.gameBase}/` : "/#play",
});

export function fragment(name, config = {}) {
  const file = CONTENT_FILES.find((f) => read(f).meta.fragment === name);
  if (!file) throw new Error(`no fragment ${name}`);
  return render(read(file).body, wordsFor(config));
}

function markdownPage(file) {
  const { meta, body } = read(file);
  for (const key of ["path", "tab", "title", "description", "lede"])
    if (!meta[key]) throw new Error(`content/${file}: no ${key}`);
  return {
    path: meta.path,
    file: `${meta.path.slice(1)}index.html`,
    sources: [`content/${file}`],
    // the words are read again at each build, so `npm run dev` shows an edit at once
    render: ({ tinylytics, config = {} }) => {
      const { meta, body } = read(file);
      return page({
        path: meta.path,
        title: `${meta.tab} · ${SITE_TITLE}`,
        description: meta.description,
        body: `<section class="frame intro">
  <h1 class="display">${inline(meta.title)}</h1>
  <p class="lede">${inline(meta.lede)}</p>
</section>
<section class="frame prose article">
${render(body, wordsFor(config))}
</section>
${signup()}`,
        tinylytics,
        release: config.release?.text,
      });
    },
  };
}

export const MARKDOWN_PAGES = CONTENT_FILES.filter(
  (f) => read(f).meta.path,
).map(markdownPage);
