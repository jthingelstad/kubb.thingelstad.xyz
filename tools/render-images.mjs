// Render the site's images: from the drawings in src/site/art.mjs the share
// image (public/share/kubb.png, 1200 x 630), Pitchside's share image
// (public/share/pitchside.png, 1200 x 630) and the favicon (public/favicon.png,
// 64 x 64); from art/app-icon.png the apple-touch-icon (public/apple-touch-icon.png,
// 180 x 180) and the installed game's icons (public/icons/: 192 and 512, and a
// maskable 512; src/site/pwa.mjs).
//
// art/app-icon.png is the iPhone app's default icon, Park (Jamie, 2026-12-17: "make
// the icon for the PWA for play. The same as the default icon for the iOS app."): a
// byte-for-byte copy of throwingwood-apple
// ThrowingWood/Assets.xcassets/AppIcon.appiconset/AppIcon.png, 1024 x 1024, which its
// make-app-icons draws. Copy it again when that icon changes. It is full bleed, so the
// maskable icon is the same picture: a launcher's mask trims the edges as the iPhone's
// does.
//
//   npm run images
//
// Uses Playwright's Chromium (npx playwright install chromium once), with
// Londrina Solid loaded from public/fonts so the title is the real face. The
// PNGs are committed; run this again after changing a drawing.
import fs from "node:fs/promises";
import { chromium } from "playwright";
import {
  iconImage,
  pitchsideShareImage,
  shareImage,
} from "../src/site/art.mjs";

const font = (
  await fs.readFile("public/fonts/LondrinaSolid-Black.woff2")
).toString("base64");
const html = (svg, size) => `<!doctype html><html><head><style>
@font-face { font-family: "Londrina Solid"; font-weight: 900; src: url(data:font/woff2;base64,${font}) format("woff2"); }
html, body { margin: 0; padding: 0; width: ${size[0]}px; height: ${size[1]}px; overflow: hidden; }
svg, img { display: block; width: ${size[0]}px; height: ${size[1]}px; }
</style></head><body>${svg}</body></html>`;

const appIcon = `<img src="data:image/png;base64,${(
  await fs.readFile("art/app-icon.png")
).toString("base64")}">`;

const browser = await chromium.launch();
try {
  for (const [file, svg, size] of [
    ["public/share/kubb.png", shareImage(), [1200, 630]],
    ["public/share/pitchside.png", pitchsideShareImage(), [1200, 630]],
    ["public/favicon.png", iconImage(64), [64, 64]],
    ["public/apple-touch-icon.png", appIcon, [180, 180]],
    ["public/icons/icon-192.png", appIcon, [192, 192]],
    ["public/icons/icon-512.png", appIcon, [512, 512]],
    ["public/icons/maskable-512.png", appIcon, [512, 512]],
  ]) {
    const page = await browser.newPage({
      viewport: { width: size[0], height: size[1] },
      deviceScaleFactor: 1,
    });
    await page.setContent(html(svg, size));
    await page.evaluate(() => document.fonts.ready);
    await fs.mkdir(file.split("/").slice(0, -1).join("/"), { recursive: true });
    await page.screenshot({ path: file, omitBackground: false });
    await page.close();
    console.log(`Wrote ${file}`);
  }
} finally {
  await browser.close();
}
