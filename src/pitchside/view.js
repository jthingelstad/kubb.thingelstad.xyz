import { h } from "../ui/dom.js";
import { readReport, MAX_BYTES, TOO_LARGE } from "./read.js";
import { takeScore } from "./handoff.js";

const book = document.querySelector(".statbook");
const input = document.querySelector("#score-file");
const status = document.querySelector("#score-status");
const report = document.querySelector("#score-report");
let active;

function header(text, scope) {
  return h("th", { scope }, text);
}

function teamLabel(side, name) {
  return h(
    "span.statbook__team",
    h("span.statbook__marker", { "data-side": side }, side),
    name,
  );
}

function results(game) {
  const teamTable = h(
    "table.statbook__metrics",
    h("caption.visually-hidden", "Team statistics"),
    h(
      "thead",
      h(
        "tr",
        header("Statistic", "col"),
        ...["A", "B"].map((s) => header(teamLabel(s, game.teams[s]), "col")),
      ),
    ),
    h(
      "tbody",
      game.metrics.map((m) =>
        h(
          "tr",
          header(h("div", m.label, m.help ? h("small", m.help) : null), "row"),
          h("td", m.A),
          h("td", m.B),
        ),
      ),
    ),
  );
  const players = game.players.length
    ? h(
        "section",
        h("h3", "Players"),
        h(
          "table",
          h("caption.visually-hidden", "Player statistics"),
          h(
            "thead",
            h(
              "tr",
              header("Player", "col"),
              header("Hits / batons", "col"),
              header("Hit %", "col"),
            ),
          ),
          h(
            "tbody",
            game.players.map((p) =>
              h(
                "tr",
                header(teamLabel(p.side, p.name), "row"),
                h("td", p.hits + " / " + p.batons),
                h(
                  "td",
                  p.hitPct == null ? "—" : Math.round(p.hitPct * 100) + "%",
                ),
              ),
            ),
          ),
        ),
      )
    : null;
  const turns = h(
    "details.statbook__turns",
    h("summary", `Turn by turn (${game.turnCount})`),
    h(
      "ol",
      game.turns.map((t) =>
        h(
          "li",
          h(
            "div",
            h("strong", `Turn ${t.turn} · ${game.teams[t.side]}`),
            h("p", t.summary),
            t.note ? h("p.statbook__note", t.note) : null,
          ),
        ),
      ),
    ),
  );
  report.replaceChildren(
    h(
      "div.statbook__result",
      h("h2.display", { tabindex: "-1" }, game.result),
      game.detail ? h("p", game.detail) : null,
    ),
    h("section", h("h3", "Team comparison"), teamTable),
    players ||
      h("p.statbook__note", "Individual player stats were not recorded."),
    turns,
    ...(game.warnings.length
      ? [
          h(
            "details",
            h("summary", "Score sheet notes"),
            h(
              "ul",
              game.warnings.map((w) => h("li", w)),
            ),
          ),
        ]
      : []),
  );
}

async function show(load) {
  active?.abort();
  const controller = new AbortController();
  active = controller;
  status.textContent = "Reading score sheet…";
  report.replaceChildren();
  try {
    const text = await load();
    controller.signal.throwIfAborted();
    const game = await readReport(text, book.dataset.worker, {
      signal: controller.signal,
    });
    controller.signal.throwIfAborted();
    results(game);
    status.textContent = "";
    report.querySelector("h2").focus({ preventScroll: true });
  } catch (error) {
    if (!controller.signal.aborted)
      status.textContent = error.message || "Could not read this score sheet.";
  }
}

function readSelectedFile() {
  const file = input.files?.[0];
  if (!file) return;
  input.value = "";
  show(async () => {
    if (file.size > MAX_BYTES) throw new Error(TOO_LARGE);
    const bytes = await file.arrayBuffer();
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      throw new Error("Choose a UTF-8 Planet Kubb Notation text file.");
    }
  });
}

input.addEventListener("change", readSelectedFile);
try {
  const incoming = takeScore();
  if (incoming && !input.files?.length) show(() => incoming);
} catch {
  // Browsers that disable session storage can still open a file from disk.
}
// The native picker is usable as soon as the HTML arrives, before this deferred script.
readSelectedFile();
