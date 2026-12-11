// A dead link (the 3.0 polish's Join board, "A dead link"; Jamie, 2026-12-11): a pitch
// that is gone (the pitch server closed it after 30 days with no game, its record
// faded, or a Quick Pitch from yesterday) says what happened in one line and hands
// over a game: BACK, the pitch's scene faded, "This pitch is gone.", the line, then the
// Backyard and the top of the ranked list (GET pitches/list, two rows) with PLAY and
// JOIN, and PICK A PITCH. Its maker sees OPEN AGAIN as the go (POST
// pitch/<code>/open-again, API.md "Opening it again").
//
//   goneCard({ scene, why, rows, backyard, onBack, onPick, openAgain, sceneName, house })
//     why        "closed" | "faded" | "quick"
//     rows       the list's rows (src/net/pitch-list.js readList), the first two shown
//     backyard   { href, line, scene }
//     openAgain  the maker's: resolves once opened (null: not the maker)
//   -> { el, setRows(rows) }
import { h, button, clear } from "./dom.js";
import { rowTitle, rowLine, rowAction, PICK_WORDS } from "../net/pitch-list.js";

export const GONE_TEXT = {
  back: "BACK",
  title: "This pitch is gone.",
  why: {
    closed: "Nobody played on it for 30 days, so its stakes came up.",
    faded: "Nobody played on it for a long time, so its stakes came up.",
    quick: "A Quick Pitch lasts a day, so its stakes came up.",
  },
  more: "Here are pitches with a game on.",
  pick: "PICK A PITCH",
  openAgain: "OPEN AGAIN",
  failed: "It did not open. Try again in a moment.",
};
const T = GONE_TEXT;

export function goneCard({
  scene = "day",
  why = "closed",
  rows = [],
  backyard = { href: "/p/?solo=1&play=1", line: "", scene: "day" },
  onBack,
  onPick,
  openAgain = null,
  sceneName = (id) => id,
  house = {},
}) {
  const list = h("ul.pick-list.gone-list", { "data-test": "gone-list" });
  const status = h("p.gone-status", { role: "status" });
  const pic = (id) => h("span.pick-pic", { "data-scene": id ?? "day" });
  const row = (r) => {
    const t = rowTitle(r, house);
    const act = rowAction(r);
    const href = act === "watch" ? `/p/${r.code}?observe=1` : `/p/${r.code}`;
    const line = rowLine(r, { sceneName })
      .map((p) => (p?.pin ? PICK_WORDS.pin : p))
      .filter(Boolean)
      .join(" · ");
    return h(
      "li.pick-row",
      { "data-test": "gone-row" },
      h(
        "a.pick-row-main",
        { href },
        pic(r.scene),
        h(
          "span.pick-row-text",
          h("b.pick-row-name", t.tag ? h("span.tag", t.text) : t.text),
          h("span.pick-row-line", line),
        ),
      ),
      h(
        "a.pick-act",
        { href },
        act === "watch" ? PICK_WORDS.watch : PICK_WORDS.join,
      ),
    );
  };
  const draw = (rs) => {
    clear(list);
    list.append(
      h(
        "li.pick-row",
        { "data-test": "gone-backyard" },
        h(
          "a.pick-row-main",
          { href: backyard.href },
          pic(backyard.scene),
          h(
            "span.pick-row-text",
            h("b.pick-row-name", PICK_WORDS.backyard),
            h("span.pick-row-line", backyard.line),
          ),
        ),
        h("a.pick-act", { href: backyard.href }, PICK_WORDS.play),
      ),
      ...(rs ?? []).slice(0, 2).map(row),
    );
  };
  const again = openAgain
    ? button(
        T.openAgain,
        async () => {
          again.disabled = true;
          try {
            await openAgain();
          } catch {
            status.textContent = T.failed;
            again.disabled = false;
          }
        },
        "go wide",
        { "data-test": "gone-open-again", "data-default": true },
      )
    : null;
  const el = h(
    "div.card.gone-card",
    {
      role: "dialog",
      "aria-labelledby": "gone-title",
      "data-test": "join-gone",
    },
    button(T.back, onBack, "plain welcome-back", { "data-test": "gone-back" }),
    h("div.gone-pic", { "data-scene": scene, "aria-hidden": "true" }),
    h("h2.display", { id: "gone-title" }, T.title),
    h("p.gone-why", `${T.why[why] ?? T.why.closed} ${again ? "" : T.more}`),
    again,
    again ? null : list,
    again
      ? null
      : button(T.pick, onPick, "wide gone-pick", {
          "data-test": "gone-pick",
          "data-default": true,
        }),
    status,
  );
  draw(rows);
  return { el, setRows: draw };
}
