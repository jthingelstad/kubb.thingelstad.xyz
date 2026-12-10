// Find by tag (Throwing Wood 3.0, the plan's "Tags"): a small field and FIND, on the
// game's home while accounts are on and on the tag page when a tag found nothing. It
// takes "#K7QM3RXT", "k7qm3rxt" or the tag with spaces around it (src/net/tags.js
// readTag); anything else says so here and asks nothing. A good tag goes to its page,
// /t/<TAG>.
//
//   findTagForm({ go, value })   -> the form; go(code) is given the 8 characters
import { h } from "./dom.js";
import { readTag, tagCode } from "../net/tags.js";

export const FIND_TAG_TEXT = {
  label: "Find by tag",
  placeholder: "#K7QM3RXT",
  find: "FIND",
  bad: "That is not a tag. A tag is # and 8 letters and numbers, like #K7QM3RXT.",
};
const T = FIND_TAG_TEXT;

export const tagPagePath = (text) => {
  const code = tagCode(readTag(text));
  return code ? `/t/${code}` : null;
};

let made = 0;

export function findTagForm({ go, value = "" }) {
  const id = `find-tag-${++made}`;
  const input = h("input.account-field.find-tag-field", {
    id,
    type: "text",
    inputmode: "text",
    autocapitalize: "characters",
    autocomplete: "off",
    spellcheck: "false",
    maxlength: "20",
    placeholder: T.placeholder,
    "data-test": "find-tag-field",
  });
  input.value = value;
  const said = h("p.find-tag-said", {
    role: "status",
    "data-test": "find-tag-said",
  });
  const form = h(
    "form.find-tag",
    {
      "data-test": "find-tag",
      onsubmit: (e) => {
        e.preventDefault();
        const tag = readTag(input.value);
        if (!tag) {
          said.textContent = T.bad;
          input.setAttribute("aria-invalid", "true");
          input.focus();
          return;
        }
        said.textContent = "";
        input.removeAttribute("aria-invalid");
        go(tagCode(tag));
      },
    },
    h("label.opt-label", { for: id }, T.label),
    h(
      "div.find-tag-row",
      input,
      h(
        "button.btn.small",
        { type: "submit", "data-test": "find-tag-go" },
        T.find,
      ),
    ),
    said,
  );
  input.addEventListener("input", () => {
    if (!said.textContent) return;
    said.textContent = "";
    input.removeAttribute("aria-invalid");
  });
  return form;
}
