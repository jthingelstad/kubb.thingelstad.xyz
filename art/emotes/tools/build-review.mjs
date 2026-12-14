import { readFile, writeFile } from "node:fs/promises";
import { format } from "prettier";
import { recipes } from "../source/motions.mjs";

const output = new URL(
  "../../../public/art/emotes/catalog.json",
  import.meta.url,
);
const catalog = JSON.parse(await readFile(output, "utf8"));
const snapshot =
  "window.THROWING_WOOD_EMOTES = " +
  JSON.stringify(catalog, null, 2) +
  ";\n" +
  "window.THROWING_WOOD_MOTIONS = " +
  JSON.stringify(recipes, null, 2) +
  ";\n";
await writeFile(
  new URL("../review/catalog.js", import.meta.url),
  await format(snapshot, { parser: "babel" }),
);
console.log("Review snapshot:", catalog.emotes.length, "emotes");
