import { createCanvas } from "@napi-rs/canvas";
import { mkdir, writeFile } from "node:fs/promises";

const output = new URL("../../../public/art/emotes/chips/", import.meta.url);
const variants = [
  { id: "counter", points: 24, filename: "counter.png" },
  { id: "inline", points: 14, filename: "inline.png" },
];
const scale = 3;

function drawChip(size, detailed) {
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext("2d");
  const ink = "#39271c";
  ctx.scale(size / 24, size / 24);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  ctx.beginPath();
  ctx.moveTo(3.4, 8.6);
  ctx.lineTo(8, 4.4);
  ctx.lineTo(17, 4.4);
  ctx.lineTo(21.4, 8.5);
  ctx.lineTo(21.4, 15.5);
  ctx.lineTo(16.8, 20.4);
  ctx.lineTo(7.5, 20.1);
  ctx.lineTo(2.6, 15.8);
  ctx.closePath();
  ctx.fillStyle = "#a5572c";
  ctx.strokeStyle = ink;
  ctx.lineWidth = 1.8;
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(2.6, 9.1);
  ctx.lineTo(8, 3.7);
  ctx.lineTo(16.6, 3.6);
  ctx.lineTo(21.4, 8.5);
  ctx.lineTo(19.8, 12.6);
  ctx.lineTo(15.8, 16.1);
  ctx.lineTo(7, 16.3);
  ctx.lineTo(2.5, 12.2);
  ctx.closePath();
  ctx.fillStyle = "#f5c575";
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(6.4, 11.3);
  ctx.bezierCurveTo(7.3, 7.2, 14.3, 5.9, 17.4, 8.9);
  ctx.bezierCurveTo(20.1, 11.8, 13.4, 14.6, 9.3, 13.2);
  ctx.strokeStyle = "#9b541f";
  ctx.lineWidth = 1.35;
  ctx.stroke();

  if (detailed) {
    ctx.beginPath();
    ctx.moveTo(10.1, 10.4);
    ctx.quadraticCurveTo(12.7, 8.1, 15.1, 10.1);
    ctx.quadraticCurveTo(14.8, 12, 11.8, 11.5);
    ctx.stroke();
  }
  return canvas.toBuffer("image/png");
}

await mkdir(output, { recursive: true });
const icons = [];
for (const { id, points, filename } of variants) {
  const size = points * scale;
  await writeFile(new URL(filename, output), drawChip(size, id === "counter"));
  icons.push({ id, asset: filename, points, width: size, height: size, scale });
}
const manifest = { schemaVersion: 1, currency: "chips", icons };
await writeFile(
  new URL("index.json", output),
  JSON.stringify(manifest, null, 2) + "\n",
);
