// A tag, small under its name, with a copy button (Throwing Wood 3.0, the plan's
// "Tags": every player, lasting pitch and kept game shows its tag). Quiet on purpose:
// the name is what a player reads first, the tag is for finding and sharing.
//
//   tagLine("#K7QM3RXT")   -> <span class="tag-line">#K7QM3RXT <button>COPY</button></span>
//   tagLine(null)          -> null (a Quick Pitch, a guest, a bot: nothing)
//
// The tag is shown as the api gives it, with its "#" (src/net/tags.js readTag puts one
// on an older answer's bare 8 characters). COPY puts the tag on the clipboard and says
// COPIED for a moment.
import { h } from "./dom.js";
import { readTag } from "../net/tags.js";

export const TAG_LINE_TEXT = {
  copy: "COPY",
  copied: "COPIED",
  label: (tag) => `Copy the tag ${tag}`,
};

export const COPIED_MS = 1600;

export function tagLine(tag, { test = "tag-line", clipboard = null } = {}) {
  const shown = readTag(tag);
  if (!shown) return null;
  let timer = null;
  const copy = h(
    "button.tag-copy",
    {
      type: "button",
      "aria-label": TAG_LINE_TEXT.label(shown),
      "data-test": `${test}-copy`,
      onclick: async () => {
        try {
          await (clipboard ?? navigator.clipboard).writeText(shown);
          copy.textContent = TAG_LINE_TEXT.copied;
          copy.dataset.copied = "1";
          clearTimeout(timer);
          timer = setTimeout(() => {
            copy.textContent = TAG_LINE_TEXT.copy;
            delete copy.dataset.copied;
          }, COPIED_MS);
        } catch {
          // no clipboard here: the tag is on screen to copy by hand
        }
      },
    },
    TAG_LINE_TEXT.copy,
  );
  return h(
    "span.tag-line",
    { "data-test": test },
    h("span.tag-text", { "data-tag": shown }, shown),
    copy,
  );
}
