// The tag line as a Preact component, the first piece of UI written in Preact
// (docs/CLIENT.md "Preact"). src/ui/tag-line.js gives it to the h()-built cards as an
// element; a component uses it as <TagLine tag="#K7QM3RXT" />. The same element,
// classes and words the h() version drew:
//
//   <span class="tag-line" data-test>
//     <span class="tag-text" data-tag>#K7QM3RXT</span>
//     <button class="tag-copy" type="button" aria-label data-test="<test>-copy">COPY</button>
//   </span>
//
// tag: the tag as readTag shows it (with its "#"), already checked by the caller.
// COPIED and the button's data-copied are signals bound to the text and the attribute,
// so a copy changes those two and draws nothing else.
import { useComputed, useSignal } from "@preact/signals";
import { useRef } from "preact/hooks";

export const TAG_LINE_TEXT = {
  copy: "COPY",
  copied: "COPIED",
  label: (tag) => `Copy the tag ${tag}`,
};

export const COPIED_MS = 1600;

export function TagLine({ tag, test = "tag-line", clipboard = null }) {
  const copied = useSignal(false);
  const timer = useRef(null);
  const words = useComputed(() =>
    copied.value ? TAG_LINE_TEXT.copied : TAG_LINE_TEXT.copy,
  );
  const mark = useComputed(() => (copied.value ? "1" : null));
  const copy = async () => {
    try {
      await (clipboard ?? navigator.clipboard).writeText(tag);
      copied.value = true;
      clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        copied.value = false;
      }, COPIED_MS);
    } catch {
      // no clipboard here: the tag is on screen to copy by hand
    }
  };
  return (
    <span class="tag-line" data-test={test}>
      <span class="tag-text" data-tag={tag}>
        {tag}
      </span>
      <button
        class="tag-copy"
        type="button"
        aria-label={TAG_LINE_TEXT.label(tag)}
        data-test={`${test}-copy`}
        data-copied={mark}
        onClick={copy}
      >
        {words}
      </button>
    </span>
  );
}
