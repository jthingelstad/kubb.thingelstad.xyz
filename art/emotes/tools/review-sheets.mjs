import { createRequire } from "node:module";
import { readFile, readdir, mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { format } from "prettier";
import { recipes, standard, roster } from "../source/motions.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const source = join(here, "../source/sprites"),
  review = join(here, "../review");
const release = join(here, "../../../public/art/emotes");
const catalog = JSON.parse(
  await readFile(join(release, "catalog.json"), "utf8"),
);
assert.deepEqual(
  catalog.emotes.map((row) => row.id),
  roster.map((row) => row.id),
);
const data = async (file) =>
  "data:image/png;base64," + (await readFile(file)).toString("base64");
const sprites = Object.fromEntries(
  await Promise.all(
    (await readdir(source))
      .filter((n) => n.endsWith(".png"))
      .map(async (name) => [name.slice(0, -4), await data(join(source, name))]),
  ),
);

const groups = [];
for (let i = 0; i < catalog.emotes.length; i += 12)
  groups.push(catalog.emotes.slice(i, i + 12));
const { chromium } = createRequire(import.meta.url)(
  process.env.PLAYWRIGHT_MODULE ?? "playwright",
);
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_EXECUTABLE || undefined,
});
await mkdir(join(review, "sheets"), { recursive: true });
try {
  const page = await browser.newPage();
  await page.addScriptTag({ path: join(here, "draw.js") });
  await page.evaluate(
    async ({ sprites, standard }) => {
      const emote = await createEmoteRenderer({ ...standard, sprites });

      globalThis.drawSheet = async (rows, index) => {
        const canv = new OffscreenCanvas(1050, 728),
          c = canv.getContext("2d");
        const pitchColors = ["#48782d", "#3f6e29"];
        c.fillStyle = "#f3e8cc";
        c.fillRect(0, 0, 1050, 728);
        c.fillStyle = "#221b12";
        c.font = "bold 23px system-ui";
        c.fillText("Emote contact sheet " + index, 18, 33);
        c.font = "13px system-ui";
        c.fillText(
          "Early pose on the left, exported payoff still on the right. Bubble width 80 px.",
          18,
          53,
        );
        for (const [j, row] of rows.entries()) {
          const bubble = new Image();
          bubble.src = row.shell;
          await bubble.decode();
          const x = 13 + 347 * (j % 3),
            y = 64 + 163 * Math.floor(j / 3);
          c.fillStyle = "#241a10";
          c.font = "bold 16px system-ui";
          c.fillText(row.title, x + 4, y + 15);
          c.fillStyle = "#6a5339";
          c.font = "11px system-ui";
          c.fillText(row.id, x + 4, y + 29);
          for (let pose = 0; pose < 2; pose++) {
            const offset = x + pose * 164;
            c.fillStyle = pitchColors[pose];
            c.beginPath();
            c.roundRect(offset, y + 34, 164, 124, 4);
            c.fill();
            c.drawImage(bubble, offset, y + 34, 164, 124);
            const image =
              pose === 0
                ? emote.render(row.motion, 300)
                : await createImageBitmap(
                    await (await fetch(row.still)).blob(),
                  );
            c.drawImage(image, offset, y + 34, 164, 124);
          }
        }
        const blob = await canv.convertToBlob({ type: "image/png" });
        return await new Promise((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result).split(",")[1]);
          reader.readAsDataURL(blob);
        });
      };
    },
    { sprites, standard },
  );
  for (const [i, group] of groups.entries()) {
    const rows = await Promise.all(
      group.map(async (e) => ({
        id: e.id,
        title: e.name,
        shell: await data(
          join(
            release,
            catalog.bubbleShellsByTier?.[e.tier]?.collection ??
              catalog.bubbleShells.collection,
          ),
        ),
        still: await data(join(release, e.still)),
        motion: recipes[e.id],
      })),
    );
    const image = await page.evaluate(({ rows, i }) => drawSheet(rows, i + 1), {
      rows,
      i,
    });
    await writeFile(
      join(review, "sheets", String(i + 1) + ".png"),
      Buffer.from(image, "base64"),
    );
  }
} finally {
  await browser.close();
}
const sections = groups
  .map(
    (rows, i) =>
      `<section><h2>Sheet ${i + 1}</h2><p>${rows[0].name} through ${rows.at(-1).name}</p><img class="sheet" loading="lazy" src="sheets/${i + 1}.png" alt="Start and payoff poses for ${rows.length} emotes"></section>`,
  )
  .join("\n");
const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Emote contact sheets</title><link rel="stylesheet" href="review.css"></head>
<body><main class="page"><header class="masthead"><h1>Emote contact sheets</h1><nav class="top-links"><a href="index.html">All emotes</a><a href="match.html">Match view</a></nav></header><div class="sheets">${sections}</div></main></body>
</html>\n`;
await writeFile(
  join(review, "contacts.html"),
  await format(html, { parser: "html" }),
);
console.log(
  "Contact sheets:",
  groups.length,
  "covering",
  catalog.emotes.length,
  "emotes",
);
