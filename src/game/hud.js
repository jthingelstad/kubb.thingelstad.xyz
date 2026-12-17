// The heads-up display over the canvas, in the DOM (crisp type, real
// buttons): the rail (who throws, what, the counts), the result flag and
// verdicts after a throw, the rest distance, SLOW MOTION and WATCH, the
// advantage line's text, and the plan beside the dial (the ARC and TILT
// sliders, SIDE VIEW and STAND). The game calls update() once a frame; only
// changed text touches the DOM.
import { avatarId, faceImg } from "../ui/art.js";
import { bot, botName } from "../ui/bot-words.js";
import { h, button } from "../ui/dom.js";
import { PlanSlider, captionOf, leanOf } from "./plan-sliders.js";
import { StandPad, standCaption } from "./stand-pad.js";
import { Tray } from "./tray.js";
import { linearGeometry, tabRect } from "../render/linear.js";
import { THROW_WORD } from "./throw-level.js";
import { element } from "../ui/preact/bridge.js";
import {
  LookHint,
  LookSteps,
  LookStrip,
  STEPS,
  pipsFor,
} from "./look-parts.jsx";

// The verdict chips under the flag, from the core's words (throwplan.lua
// plan.verdictText): on target, power and release read "POWER ON" and
// "ARC ON", steadiness STEADY, the side STRAIGHT. Anything else is off
// target and reads as the plain word (LONG, SHORT, SLOW, LOW, HIGH, SHAKY,
// PULLED LEFT): inverted, larger and first, so a long throw under MISS
// cannot pass for a good one (Tyler's report, 2026-11-16). Since the 1.0
// design ("Verdict") an off word is 18 px with an arrow that says which way
// it went, so it is not told by inversion alone: down for SHORT and LOW, up
// for LONG and HIGH, left and right for PULLED, a wavy line for SHAKY, a
// clock hand for SLOW.
const VERDICT_ON = {
  power: { on: "ON", label: "POWER" },
  release: { on: "ON", label: "ARC" },
  steady: { on: "STEADY", label: "" },
  side: { on: "STRAIGHT", label: "" },
};

export const VERDICT_ICON = {
  SHORT: "down",
  LOW: "down",
  LONG: "up",
  HIGH: "up",
  "PULLED LEFT": "left",
  "PULLED RIGHT": "right",
  SHAKY: "wavy",
  SLOW: "clock",
  EARLY: "clock",
  LATE: "clock",
};

// The arrows, 14 by 14, drawn in the chip's own type colour.
const ICON_PATH = {
  down: '<path d="M7 1V12M2 7.5L7 12.5L12 7.5"/>',
  up: '<path d="M7 13V2M2 6.5L7 1.5L12 6.5"/>',
  left: '<path d="M13 7H2M6.5 2L1.5 7L6.5 12"/>',
  right: '<path d="M1 7H12M7.5 2L12.5 7L7.5 12"/>',
  wavy: '<path d="M1 7.5C2.5 3.5 4 3.5 5 7.5S7.5 11.5 9 7.5S11.5 3.5 13 7.5"/>',
  clock: '<circle cx="7" cy="7" r="5.6"/><path d="M7 7V3.4M7 7L9.8 8.6"/>',
};

export function verdictIconSvg(icon) {
  const d = ICON_PATH[icon];
  if (!d) return "";
  return `<svg class="verdict-icon" width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
}

// [{ text, off, icon }] for the HUD's chips: the off-target ones first, each
// group in the order power, release, steadiness, side.
export function verdictChips(vs) {
  if (!vs) return [];
  const off = [];
  const on = [];
  for (const [key, v] of Object.entries(VERDICT_ON)) {
    const word = vs[key];
    if (!word) continue;
    if (key === "release" && word === "ON TIME")
      on.push({ text: word, off: false });
    else if (word === v.on)
      on.push({ text: v.label ? `${v.label} ${word}` : word, off: false });
    else off.push({ text: word, off: true, icon: VERDICT_ICON[word] || null });
  }
  return [...off, ...on];
}

// The verdict as a screen reader hears it, once: the off words first, then the
// flag, then the on-target words, then where the throw came to rest when the screen
// shows it under the verdict (as the iPhone says it). "Short. Miss. Arc on,
// steady, straight. 50 cm away."
export function verdictSpeech(flag, vs, rest = null) {
  const chips = verdictChips(vs);
  const sentence = (t) => {
    const l = String(t).toLowerCase().replace(/!+$/, "");
    return l.charAt(0).toUpperCase() + l.slice(1);
  };
  const parts = chips.filter((c) => c.off).map((c) => `${sentence(c.text)}.`);
  if (flag) parts.push(`${sentence(flag)}.`);
  const on = chips.filter((c) => !c.off).map((c) => c.text.toLowerCase());
  if (on.length) parts.push(`${sentence(on.join(", "))}.`);
  // "50 CM AWAY", "1.2 M AWAY" (the engine's restText): "50 cm away."
  const r = String(rest || "").trim();
  if (r) parts.push(`${r.toLowerCase()}.`);
  return parts.join(" ");
}

// Where a throw came to rest, as the engine says it ("50 CM AWAY", the throw to go's
// "Mighty Maple 1.06 m · Computer 1.33 m"), with each number held to its unit, so a
// line that wraps never leaves an "m" alone on the next line.
export function restWords(text) {
  return String(text || "").replace(/(\d) (c?m)\b/gi, "$1\u00a0$2");
}

// The rail's counts in plain words. The engine's rail is the Playdate's
// (session.lua aimView): "FIELD 2", "BASE 5", "KING", and a drilled kubb's
// "2.3 M" (how far out the circle is). A new player read "BASE 5" as a level or a score; it is how many
// of the far team's kubbs are still standing on their baseline.
export function railCount(t) {
  const m = /^(FIELD|BASE) (\d+)$/.exec(t || "");
  if (m) {
    const n = Number(m[2]);
    return `${n} ${m[1]} ${n === 1 ? "KUBB" : "KUBBS"}`;
  }
  if (/^\d+\.\d M$/.test(t || "")) return `TARGET ${t}`;
  if (t === "KING") return "AT THE KING";
  return t || "";
}

// The header's words (the 1.0 design, "Header"): the line over the name, "Turn 4 ·
// baton 2 of 6" (shown in the label's capitals), with what the thrower aims at when
// it is not the base kubbs the numbers show ("2 field kubbs", "at the king"; practice:
// "Kubbs · target 2.3 m"). The iPhone's header says the same words.
export function headerLine({
  turn = null,
  kind = "",
  n = null,
  of = null,
  count = "",
  cpu = null,
  throwWord = null,
} = {}) {
  const parts = [];
  if (turn) parts.push(`Turn ${turn}`);
  if (kind) parts.push(n && of ? `${kind} ${n} of ${of}` : kind);
  if (count) parts.push(count);
  // a computer player throws (engine 0.17, need.setup.thrower.cpu): "· computer · Pro"
  if (cpu) parts.push(bot("computer"), cpu);
  // a person's throw level other than Standard (engine 1.3 on): "· easy throw"
  if (throwWord) parts.push(`${throwWord} throw`);
  const t = parts.join(" · ").toLowerCase();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

// A computer seat's id on a pitch (engine 0.17: "cpu:" and a number, never a member's).
export const isSeatKey = (key) =>
  typeof key === "string" && /^cpu:[1-9]\d?$/.test(key);

// A computer player's level as the header says it (the engine's words).
const LEVEL_WORDS = {
  kid: "Kid",
  beginner: "Beginner",
  club: "Club",
  pro: "Pro",
};

// Whose throw it is, in sentence case: the engine's rail says it in capitals
// ("MIGHTY MAPLE", "GOLDEN KUBBLETS: PLUCKY PLUM"), so the name is the team's (and
// the thrower's) as the match has it. Anything else is given its words' capitals.
// sides: a Backyard side's shown name for the engine's "Team A" (sideNamesOf), or null.
export function headerName(railName, need = null, sides = null) {
  const r = railName || "";
  if (!r) return "";
  if (r === "PRACTICE") return "Practice";
  const team = need?.teams?.[need?.side];
  const thrower = need?.setup?.thrower?.name;
  const shown = sides?.[team] ?? team;
  // the side the game plays whole, "COMPUTER" on the rail: "Club Bot" by its level
  if (r === "COMPUTER" && (!team || team === "Computer"))
    return botName(need?.setup?.thrower?.level);
  if (team && r === team.toUpperCase()) return shown;
  if (team && thrower && r === `${team}: ${thrower}`.toUpperCase())
    return `${shown}: ${thrower}`;
  return r
    .toLowerCase()
    .replace(/(^|[\s:])([a-z])/g, (m, a, b) => a + b.toUpperCase());
}

// The meter tab's distance spoken ("8 M", "1.5 M" from metresWords in game.js):
// "8 metres", "1.5 metres", "1 metre".
export function spokenMetres(words) {
  const n = parseFloat(words);
  return `${n} ${n === 1 ? "metre" : "metres"}`;
}

// The minimap as one image for a screen reader: the kubbs standing in each
// half, by team, and how far out the target is. "Map of the pitch: Mighty
// Maple 5 kubbs standing, Computer 4. The target is 8 metres out."
export function mapSummary(st, distance = null) {
  const need = st.need;
  const sd = need?.standing;
  const t = need?.teams || {};
  const side = (x) => st.sides?.[t[x]] ?? t[x] ?? `Team ${x}`;
  let text = "Map of the pitch";
  if (!st.practice && sd && Number.isInteger(sd.A) && Number.isInteger(sd.B))
    text += `: ${side("A")} ${sd.A} ${sd.A === 1 ? "kubb" : "kubbs"} standing, ${side("B")} ${sd.B}`;
  text += ".";
  if (distance) text += ` The target is ${distance} out.`;
  return text;
}

// The throw's steps, in order (hud.js steps; Game.throwStep names the one now).
export { STEPS, pipsFor };

// The hint in the throw tray (the GTray board): one or two words for what to do now
// and whether it is gold (the throw under way). st: the HUD's frame (Hud.update).
// "" where nothing is said (the flight).
export function hintFor(st, { picker = false } = {}) {
  if (picker) return { text: "SEND ONE", gold: false };
  if (st.playing) return { text: "", gold: false };
  if (st.watching) return { text: "WATCH", gold: false };
  if (!st.mayAct || !st.aiming) return { text: "", gold: false };
  const step = st.step || "throw";
  // the last stroke's own word (TOO LATE, TOO EARLY) while it shows
  if (step === "throw" && st.word) return { text: st.word, gold: false };
  const rail = st.aim?.rail || {};
  if (step === "throw" && st.flag && rail.n > 1)
    return {
      text: st.aim?.projectile === "kubb" ? "NEXT KUBB" : "NEXT BATON",
      gold: false,
    };
  return { text: step.toUpperCase(), gold: step !== "throw" };
}

export class Hud {
  constructor(root, actions) {
    this.root = root;
    this.actions = actions;
    this.cache = new Map();

    // the score strip (the new look, web 3.1.8; the GScore board): one plate at the
    // top left with your side's face, name and kubbs standing as pips, "vs", the
    // other side's, then MENU round beside it (src/ui/menu.js puts its button here:
    // hud.menuSlot), and under the plate the label: the status pill (SLOW MOTION,
    // whose throw, WATCH) and the line "Turn 4 · Baton 2 of 6" with the thrower's
    // name. The counts as numbers stay for a screen reader (rail-score).
    // The plate is a Preact component (look-parts.jsx LookStrip), rendered again when
    // what it shows changes (updateStrip).
    this.stripV = element(LookStrip, {});
    this.plate = this.stripV.el;
    this.stripKey = "";
    this.menuSlot = h("div.rail-menu");
    this.railWhat = h("span.rail-what", { "data-test": "rail-what" });
    this.railName = h(
      "span.rail-name",
      { "data-test": "rail-name" },
      // the throw owner's picture on a shared pitch (3.0, st.who.ownerFace), then the name
      h("span.rail-face", { "data-test": "rail-face", hidden: true }),
      h("span.rail-name-text"),
    );
    this.status = h(
      "div.hud.status",
      { "data-test": "status", hidden: true },
      // whose turn it is: their picture (3.0, st.who.face, not on your own turn)
      h("span.status-face", { hidden: true }),
      h("span.status-text"),
    );
    this.pill = h("div.strip-pill", this.railName, this.railWhat);
    this.label = h("div.strip-label", this.status, this.pill);
    this.rail = h(
      "div.hud.hud-rail",
      { "data-test": "rail" },
      this.plate,
      this.menuSlot,
      this.label,
    );
    // the strip's height, for what stands under it on a tall screen (game.css
    // --rail-h)
    if (typeof ResizeObserver === "function") {
      this.railObs = new ResizeObserver(() => {
        const hgt = Math.round(this.rail.offsetHeight);
        if (!hgt || hgt === this.railH) return;
        this.railH = hgt;
        document.documentElement.style.setProperty("--rail-h", `${hgt}px`);
        // the minimap stands under it upright (layout.js minimapBox)
        this.actions.railHeight?.(hgt);
      });
      this.railObs.observe(this.rail);
    }
    // the throw's steps (THROW, POWER, RELEASE: the MReady and WPower boards) and
    // the hint in the throw tray or the rail: one or two words for what to do now,
    // gold while the throw is under way. The tray and the rail have no ground of
    // their own since web 3.1.30: the pitch runs on under them, and each control
    // carries its own dark plate.
    // Preact components (look-parts.jsx), rendered again on a change (updateLook)
    this.stepsV = element(LookSteps, {});
    this.steps = this.stepsV.el;
    this.stepsProps = { shown: false, now: "throw", row: false };
    this.hintV = element(LookHint, {});
    this.hint = this.hintV.el;
    this.hintProps = { text: "", gold: false, act: false, press: false };
    // the hint is the THROW button while this player's throw waits or runs: a press
    // is THROW, POWER or RELEASE at the press's own time, as Space is (the canvas
    // under it never hears it, so a finger on it never aims). A click with no
    // pointer (a screen reader, a switch) is the same at its own time.
    this.hint.addEventListener("pointerdown", (e) => {
      if (!this.hintProps.act) return;
      e.preventDefault();
      this.actions.throwPress?.(e.timeStamp / 1000);
    });
    this.hint.addEventListener("click", (e) => {
      if (!this.hintProps.act || e.detail !== 0) return;
      this.actions.throwPress?.(performance.now() / 1000);
    });
    this.center = h(
      "div.hud.center",
      h("div.flag", { "data-test": "flag", "aria-hidden": "true" }),
      h("div.verdicts", { "data-test": "verdicts", "aria-hidden": "true" }),
      // in the spoken line (verdictSpeech), so hidden from a screen reader here
      h("div.rest", { "data-test": "rest", "aria-hidden": "true" }),
    );
    // the verdict for a screen reader, said once (verdictSpeech)
    this.said = h("div.visually-hidden", {
      role: "status",
      "aria-live": "polite",
      "data-test": "verdict-said",
    });
    // Stand-ins over what the canvas draws, for a screen reader and the
    // keyboard (the 1.0 design's order: the header, the prompt and distance,
    // the meter, the tray, the minimap as one image with a spoken summary).
    // They take no presses: the canvas under them does.
    const proxy = (test) =>
      h("div.meter-proxy", { tabindex: "0", role: "img", "data-test": test });
    this.promptProxy = proxy("prompt-proxy");
    this.meterProxy = proxy("meter-proxy");
    this.mapProxy = proxy("map-proxy");
    this.adv = h("div.hud.adv");

    const a = actions;
    // the plan: ARC and TILT (or SPIN) as sliders (src/game/plan-sliders.js)
    this.arc = new PlanSlider("arc", { onSlide: a.slide, onKey: a.step });
    this.side = new PlanSlider("side", { onSlide: a.slide, onKey: a.step });
    // STAND: where the thrower stands, dragged on a picture of the line
    // (src/game/stand-pad.js; it replaced WALK, the Playdate's held A)
    this.stand = new StandPad({ onStand: a.stand, onKey: a.standKey });
    // the tray (src/game/tray.js, the 1.0 design): the three as plates of one
    // size at the screen's edge away from the meter, each opened by a tap;
    // ARC open is the side view (SIDE VIEW is no longer a button)
    this.tray = new Tray(
      { arc: this.arc, side: this.side, stand: this.stand },
      {
        onOpen: (key) => {
          this.cache.delete("capPlace");
          this.cache.delete("coachPlace");
          a.open?.(key);
        },
        onKey: (key, [dx, dy]) => {
          if (key === "stand") a.standKey(dx * 0.25, dy * 0.25);
          else if (key === "arc" && dy) a.step("arc", dy, true);
          else if (key === "side" && dx) a.step("side", dx, true);
        },
      },
    );
    this.plans = this.tray.el;
    // what the held slider does (plan-sliders.js CAPTIONS), above the plan
    // where the finger on a slider is not, with a baton that leans by the
    // tilt while TILT is held
    this.capWood = h("div.cap-wood");
    this.capBaton = h(
      "div.cap-baton",
      { "aria-hidden": "true" },
      h("div.cap-plumb"),
      this.capWood,
    );
    this.capText = h("span.cap-text");
    this.caption = h(
      "div.hud.plan-caption",
      { "data-test": "plan-caption", role: "status" },
      this.capBaton,
      this.capText,
    );
    this.caption.hidden = true;
    // the throw's coach (coach.js): a line over the meter's prompt that
    // follows the stroke, for a learner and after a SLOW flick
    // in one style (the 1.0 design): one inverted ink chip, the SLOW lead
    // and the line in it, never pills of their own
    this.coachLead = h("span.coach-lead");
    this.coachLine = h("span.coach-line");
    this.coach = h(
      "div.hud.coach",
      { "data-test": "coach", role: "status" },
      h("span.coach-chip", this.coachLead, this.coachLine),
    );
    this.coach.hidden = true;
    this.skip = button("SKIP", () => a.skip(), "skip-btn", {
      "data-test": "skip",
    });
    // the computer's turn against the computer (engine 1.4): how fast it is watched
    // (1X, 2X, 4X, kept on the device) and a skip to the person's next throw, in SKIP's
    // place while the computer plays
    this.cpuSpeed = button(
      "1X",
      () => {
        a.speed?.();
        this.cache.delete(this.cpuSpeed);
      },
      "cpu-speed",
      {
        "data-test": "cpu-speed",
        "aria-label": bot("Computer's speed"),
      },
    );
    this.cpuSkip = button("", () => a.skipCpu?.(), "cpu-skip", {
      "data-test": "cpu-skip",
      "aria-label": bot("Skip the computer's turn"),
      title: bot("Skip the computer's turn"),
    });
    this.cpuSkip.innerHTML =
      '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M4 5l9 7-9 7z M12 5l9 7-9 7z" fill="currentColor"/><rect x="20" y="5" width="2.5" height="14" fill="currentColor"/></svg>';
    this.cpuBar = h("div.skip-btn.cpu-bar", this.cpuSpeed, this.cpuSkip);
    this.cpuBar.hidden = true;
    root.append(
      this.steps,
      this.hint,
      this.rail,
      this.center,
      this.said,
      this.adv,
      this.promptProxy,
      this.meterProxy,
      this.plans,
      this.mapProxy,
      this.caption,
      this.coach,
      this.skip,
      this.cpuBar,
    );
  }

  text(el, value) {
    const v = value ?? "";
    if (this.cache.get(el) === v) return;
    this.cache.set(el, v);
    el.textContent = v;
    el.hidden = v === "";
  }

  // A picture in a slot (src/ui/art.js faceImg's `who`), drawn again only when it
  // changes; null empties and hides the slot.
  face(slot, who, px) {
    const key = who
      ? who.bot
        ? `bot:${who.bot}`
        : who.card
          ? `card:${avatarId(who.card.king)}`
          : "guest"
      : "";
    if (this.cache.get(slot) === key) return;
    this.cache.set(slot, key);
    slot.replaceChildren(...(who ? [faceImg(who, px)] : []));
    slot.hidden = !who;
  }

  show(el, on) {
    if (this.cache.get(el) === !!on) return;
    this.cache.set(el, !!on);
    el.hidden = !on;
  }

  // st: { aim, need, phase, playing, slow, watching, plan, practice, flag,
  //       verdicts, restText, layout, who: { text, mine } | null, wide,
  //       caption: the held slider's "arc" | "side", or null,
  //       coach: coach.js coachFor's { stage, lead, line }, or null }
  update(st) {
    const aim = st.aim || {};
    const rail = aim.rail || {};
    const what = this.railWhat;
    const name = this.railName;
    const need = st.need;
    const [nameFace, nameText] = name.children;
    const sides = this.actions.sideNames?.() ?? null;
    const nameWords = headerName(rail.name, need, sides);
    if (this.cache.get(nameText) !== nameWords) {
      // a long "Team: thrower" (QA 2026-12-10, "Larch Woodchucks: Plucky Plum" on two
      // lines): a wide screen sets it a size smaller on one line, cut with an ellipsis
      // only past that, the whole name its title (game.css .rail-name)
      name.title = nameWords;
      name.classList.toggle("long", nameWords.length > 22);
    }
    this.text(nameText, nameWords);
    name.hidden = nameWords === "";
    this.face(nameFace, nameWords ? (st.who?.ownerFace ?? null) : null, 22);
    let line = "";
    if (st.practice)
      line = headerLine({
        kind: aim.drill ? "Kubbs" : "Batons",
        count: railCount(rail.r1),
      });
    // the throw to go (engine 1.4): one baton at the king before the match
    else if (need?.kind === "togo")
      line = headerLine({
        kind: need.again ? "Throw to go again" : "Throw to go",
        throwWord: THROW_WORD[need.throwers?.[need.side]?.throw] ?? null,
      });
    else if (rail.kind || aim.projectile) {
      // what the thrower aims at, when it is not the base kubbs the numbers show
      const at = /^(FIELD \d+|KING)$/.test(rail.r1 || "")
        ? railCount(rail.r1)
        : "";
      // a computer player in a team, by its seat id (a side the computer plays whole
      // is the header's name, "Computer", as before)
      const th =
        need?.kind === "throw" && isSeatKey(need.setup?.thrower?.key)
          ? need.setup.thrower
          : null;
      line = headerLine({
        turn: need?.turn,
        // a kubb rethrown (engine 0.17.0): counted among the rethrows, "rethrow 1 of 1"
        kind: rail.rethrow ? "Rethrow" : rail.kind || aim.projectile || "",
        n: rail.n,
        of: rail.of,
        count: at,
        cpu: th?.cpu ? (LEVEL_WORDS[th.level] ?? th.level ?? "") : null,
        throwWord: THROW_WORD[need?.setup?.thrower?.throw] ?? null,
      });
    }
    this.text(what, line);
    // the kubbs standing in each half, on the team colours (a match only)
    const sd = !st.practice && need?.standing;
    const score = sd && Number.isInteger(sd.A) && Number.isInteger(sd.B);
    const tm = (score && need.teams) || {};
    const label = score
      ? `Kubbs standing: ${tm.A || "Team A"} ${sd.A}, ${tm.B || "Team B"} ${sd.B}`
      : null;
    this.show(this.pill, !!(nameWords || line));
    this.updateStrip(st, score ? sd : null, label);
    this.show(this.rail, !!(rail.name || line || this.menuSlot.firstChild));

    const [flag, verdicts, rest] = this.center.children;
    this.text(flag, st.flag || "");
    this.text(rest, restWords(st.restText));
    const chips = verdictChips(st.verdicts);
    const vtext = chips.map((c) => (c.off ? "!" : "") + c.text).join("|");
    if (this.cache.get(verdicts) !== vtext) {
      this.cache.set(verdicts, vtext);
      verdicts.replaceChildren(
        ...chips.map((c) => {
          const el = h(c.off ? "span.chip.off" : "span.chip");
          if (c.icon) {
            el.dataset.icon = c.icon;
            el.innerHTML = verdictIconSvg(c.icon);
          }
          el.append(c.text);
          return el;
        }),
      );
      verdicts.hidden = !vtext;
    }
    // said once to a screen reader, the off word first (the chips and the
    // flag are hidden from it: this line is the verdict)
    const said =
      vtext || st.flag || st.restText
        ? verdictSpeech(st.flag, st.verdicts, st.restText)
        : "";
    if (this.cache.get("said") !== said) {
      this.cache.set("said", said);
      if (said) this.said.textContent = said;
    }

    // who acts, on a shared pitch (st.who from game.whoActs): YOUR THROW,
    // or whose it is
    const who = !st.slow && !st.playing ? st.who : null;
    const [statusFace, statusText] = this.status.children;
    this.text(
      statusText,
      st.slow
        ? "SLOW MOTION"
        : who
          ? who.text
          : st.watching && !st.meterWatch
            ? "WATCH"
            : "",
    );
    this.status.hidden = statusText.hidden;
    this.face(statusFace, who && !who.mine ? (who.face ?? null) : null, 20);
    // the verdict stands under the pill while the pill shows (game.css)
    this.center.classList.toggle("status-on", !this.status.hidden);
    const cls = who ? (who.mine ? "mine" : "theirs") : "";
    if (this.cache.get("statusCls") !== cls) {
      this.cache.set("statusCls", cls);
      this.status.classList.toggle("mine", cls === "mine");
      this.status.classList.toggle("theirs", cls === "theirs");
    }
    this.proxies(st);
    this.updateLook(st);
    const showPlans = !!st.aiming && st.mayAct;
    this.show(this.plans, showPlans);
    if (showPlans) {
      const p = aim.plan || {};
      const kubb = aim.projectile === "kubb";
      // engine 0.9 on: each slider's range and value from the engine
      this.arc.update(p, kubb, aim.controls);
      this.side.update(p, kubb, aim.controls);
      this.stand.update(aim);
      // with the timed release, where the thrower stands has no plate: two fingers
      // or a sideways scroll walk it (game.js standBy)
      const noStand = !!st.noStand;
      if (this.tray.plates.stand.el.hidden !== noStand) {
        this.tray.plates.stand.el.hidden = noStand;
        if (noStand && this.tray.open === "stand") this.tray.setOpen(null);
      }
      this.tray.update(aim);
      this.place(st.layout);
      const cap =
        st.caption === "stand"
          ? standCaption(aim.thrower, aim)
          : st.caption
            ? captionOf(st.caption, kubb, p, aim.controls?.arc)
            : null;
      this.showCaption(cap, p);
      // one voice at a time: a held slider's caption wins, but for the king in the
      // line (coach.js withKing), which stays over the prompt alone: walking STAND is
      // how it comes and goes
      const coach = st.coach || null;
      this.showCoach(
        cap ? (coach?.king ? { ...coach, line: "" } : null) : coach,
        st.kingBox,
      );
    } else {
      this.tray.setOpen(null);
      this.arc.cancel();
      this.side.cancel();
      this.stand.cancel();
      this.showCaption(null);
      this.showCoach(null);
    }
    // the computer's turn (solo): its speed and skip in SKIP's place
    const cpu = !!this.actions.cpuTurn?.();
    this.show(this.skip, !!st.playing && !cpu);
    this.show(this.cpuBar, cpu);
    if (cpu) {
      const sp = `${this.actions.cpuSpeedNow?.() ?? 1}X`;
      if (this.cache.get(this.cpuSpeed) !== sp) {
        this.cache.set(this.cpuSpeed, sp);
        this.cpuSpeed.textContent = sp;
        this.cpuSpeed.setAttribute(
          "aria-label",
          `${bot("Computer's speed")}: ${sp}`,
        );
      }
    }
  }

  // The strip's two sides (the GScore board): yours at the left (the side this
  // browser plays, else Team A), each with its face, its word (a name, "Us" or
  // "Them" for a side of several, the bot's level) and its kubbs standing as pips.
  // In practice the line can take the place of the pips. sd: need.standing, or null.
  updateStrip(st, sd, label = null) {
    const practice = !!st.practice;
    // Upright, the practice buttons occupy the usual advantage chip's row.
    const adv = st.aiming && !st.wide ? st.aim?.advText || "" : "";
    const inStrip = practice && st.layout?.tall && st.aim?.advY != null;
    this.text(this.adv, inStrip ? "" : adv);
    const mine = this.actions.mySide?.() ?? null;
    const left = mine === "B" ? "B" : "A";
    const right = left === "A" ? "B" : "A";
    const look = (X) =>
      this.actions.sideLook?.(X) ?? {
        face: null,
        name: st.need?.teams?.[X] ?? "",
      };
    const u = look(left);
    const o = practice ? null : look(right);
    const props = {
      us: {
        face: u.face ?? {},
        name: practice ? "Practice" : u.name || "",
        adv: inStrip ? adv : "",
        team: left,
        pips: sd ? sd[left] : null,
      },
      them: o
        ? {
            face: o.face ?? {},
            name: o.name || "",
            team: right,
            pips: sd ? sd[right] : null,
          }
        : null,
      score: sd ? { A: sd.A, B: sd.B, label } : null,
    };
    const key = JSON.stringify(props);
    if (key === this.stripKey) return;
    this.stripKey = key;
    this.stripV.update(props);
  }

  // The throw tray's or the rail's parts (the MReady and WPower boards): the hint,
  // the steps, and the page's classes the CSS lays them out by. They show while a
  // throw is aimed or flies (not over the raise or the watch view's whole pitch).
  updateLook(st) {
    const L = st.layout;
    const on = !!L && !st.wide && ("aiming" in st || "playing" in st);
    const mode = on ? (L.rail ? "rail" : "bar") : "";
    if (this.cache.get("lookMode") !== mode) {
      this.cache.set("lookMode", mode);
      const c = document.documentElement.classList;
      c.toggle("look-on", !!mode);
      c.toggle("look-bar", mode === "bar");
      c.toggle("look-rail", mode === "rail");
    }
    if (on) this.place(L);
    const picker = on && !!this.root.querySelector?.(".emote-pop");
    const hint = on ? hintFor(st, { picker }) : { text: "", gold: false };
    const step = st.step || "throw";
    // the THROW button: this player's own throw, aimed or running, nothing over it
    const act =
      !!hint.text &&
      !picker &&
      !!st.mayAct &&
      !!st.aiming &&
      !st.playing &&
      !st.watching;
    this.lookHint({
      text: hint.text,
      gold: !!hint.gold,
      act,
      press: act && !!st.ghostPress,
    });
    const swing = on && !!st.mayAct && step !== "throw";
    if (this.cache.get("lookSwing") !== swing) {
      this.cache.set("lookSwing", swing);
      document.documentElement.classList.toggle("look-swing", swing);
    }
    const steps =
      on && !!L.steps && !!st.mayAct && !!st.aiming && !st.flag && !st.playing;
    this.lookSteps(
      steps ? { shown: true, now: step } : { shown: false, now: "throw" },
    );
  }

  // The steps' and the hint's props, rendered again only when one changes.
  lookSteps(next) {
    const p = { ...this.stepsProps, ...next };
    const o = this.stepsProps;
    if (p.shown === o.shown && p.now === o.now && p.row === o.row) return;
    this.stepsProps = p;
    this.stepsV.update(p);
  }
  lookHint(next) {
    const o = this.hintProps;
    if (
      next.text === o.text &&
      next.gold === o.gold &&
      next.act === o.act &&
      next.press === o.press
    )
      return;
    this.hintProps = next;
    this.hintV.update(next);
  }

  // The stand-ins' words and places: the prompt with the distance, the meter,
  // and the minimap's summary, each over what the canvas draws there, shown
  // while the meter is (st.meter: game.meterShown; null in the wide view).
  proxies(st) {
    const L = st.layout;
    const m = st.meter;
    const on = !!(L && m && !st.playing);
    this.show(this.promptProxy, on && !!m.prompt);
    this.show(this.meterProxy, on);
    this.show(this.mapProxy, on && !!L.minimap);
    if (!on) return;
    const sentence = (t) => {
      const l = String(t || "")
        .toLowerCase()
        .replace(/[!↓]+/g, "")
        .trim();
      return l.charAt(0).toUpperCase() + l.slice(1);
    };
    const words = {
      prompt: m.prompt
        ? `${sentence(m.prompt)}${m.distance ? `, ${spokenMetres(m.distance)}` : ""}`
        : "",
      meter: st.watching
        ? "Throw meter, shown for watching only."
        : "Throw meter. Press THROW and the ring drops. Press again in the stripes for power, then on the solid mark to release.",
      map: mapSummary(
        { ...st, sides: this.actions.sideNames?.() ?? null },
        m.distance ? spokenMetres(m.distance) : null,
      ),
    };
    for (const [k, el] of [
      ["prompt", this.promptProxy],
      ["meter", this.meterProxy],
      ["map", this.mapProxy],
    ]) {
      if (this.cache.get(`proxy:${k}`) === words[k]) continue;
      this.cache.set(`proxy:${k}`, words[k]);
      el.setAttribute("aria-label", words[k]);
    }
    const key = `${L.W}x${L.H}:${L.meter}:${L.meterSide}:${L.dial.x}:${L.dial.y}:${L.minimap?.x}:${L.minimap?.y}`;
    if (this.cache.get("proxyPlace") === key) return;
    this.cache.set("proxyPlace", key);
    const put = (el, r) => {
      if (!r) return;
      Object.assign(el.style, {
        left: `${r.x}px`,
        top: `${r.y}px`,
        width: `${r.width}px`,
        height: `${r.height}px`,
      });
    };
    put(this.promptProxy, tabRect(linearGeometry(L.dial, L.meterSide)));
    put(this.meterProxy, L.dial);
    put(this.mapProxy, L.minimap);
  }

  // The held slider's caption (cap: { key, text } or null): over the plates where
  // the room under the tray's ceiling allows, beside the open plate where it does
  // not (or, beside the rail, at the open plate's height), never onto the bar or
  // the minimap. Measured only when the caption appears, a plate opens or closes,
  // or the layout changes.
  showCaption(cap, plan = null) {
    const key = cap ? cap.key : "";
    if (this.cache.get("capKey") !== key) {
      this.cache.set("capKey", key);
      this.caption.hidden = !cap;
      this.caption.dataset.what = key;
      this.capText.textContent = cap ? cap.text : "";
      this.capBaton.hidden = key !== "tilt";
      this.cache.delete("capPlace");
    }
    if (!cap) return;
    if (this.capText.textContent !== cap.text)
      this.capText.textContent = cap.text;
    if (key === "tilt") {
      const lean = leanOf(plan);
      if (this.cache.get("capLean") !== lean) {
        this.cache.set("capLean", lean);
        this.capWood.style.transform = `rotate(${lean}deg)`;
      }
    }
    const L = this.cache.get("placeL");
    const pk = `${this.cache.get("place")}:${this.tray.open}`;
    if (!L || !L.tray || this.cache.get("capPlace") === pk) return;
    this.cache.set("capPlace", pk);
    const open = this.tray.open && this.tray.plates[this.tray.open].el;
    const o = (open || this.plans).getBoundingClientRect();
    const s = this.caption.style;
    const t = L.tray;
    const gap = t.gap;
    const capH = 52;
    s.top = "";
    s.bottom = "";
    s.left = "";
    s.right = "";
    this.caption.classList.remove("split");
    if (L.rail) {
      // beside the open plate (itself beside the rail), toward the pitch, its top
      // level with the plate's; with none open, beside the rail
      const fromLeft = L.meterSide === "left";
      const edge = open
        ? fromLeft
          ? o.right
          : o.left
        : fromLeft
          ? L.rail.x + L.rail.width
          : L.rail.x;
      const room = fromLeft ? L.pitch.x1 - edge : edge - L.pitch.x0;
      const w = Math.max(160, Math.min(330, room - 2 * gap));
      this.caption.classList.toggle("from-left", fromLeft);
      s.width = `${w}px`;
      if (fromLeft) s.left = `${edge + gap}px`;
      else s.right = `${L.W - edge + gap}px`;
      s.top = `${Math.max(t.ceiling, Math.min(o.top, L.H - capH - gap))}px`;
      return;
    }
    // upright: between the bar and the far edge, never onto the minimap
    const barLeft = L.meterSide === "left";
    const lo = barLeft ? L.dial.x + L.dial.width + gap : L.safe.left + gap;
    const hi = barLeft ? L.W - L.safe.right - gap : L.dial.x - gap;
    const fit = (x, w) => Math.max(lo, Math.min(x, hi - w));
    this.caption.classList.add("from-left");
    if (o.top - gap - capH >= t.ceiling) {
      const w = Math.max(160, Math.min(330, hi - lo));
      s.left = `${fit(o.left, w)}px`;
      s.width = `${w}px`;
      s.bottom = `${L.H - o.top + gap}px`;
      return;
    }
    // beside the open plate, toward the middle, its top level with the plate's;
    // too narrow to read there, under the minimap
    const x0 = barLeft ? lo : o.right + gap;
    const w = Math.min(330, barLeft ? o.left - gap - lo : hi - x0);
    if (w >= 160) {
      s.left = `${barLeft ? o.left - gap - w : x0}px`;
      s.width = `${w}px`;
      s.top = `${Math.max(t.ceiling, o.top)}px`;
    } else {
      const ww = Math.max(160, Math.min(330, hi - lo));
      s.left = `${lo}px`;
      s.width = `${ww}px`;
      s.top = `${L.minimap.y + L.minimap.height + gap}px`;
    }
  }

  // The coach line (coach: { stage, lead, line } or null) just over the
  // meter's prompt, so the two read as one: centred over the clock's plate,
  // or over the linear meter's tab from the meter's inner edge. Its width
  // stops short of any plan control level with it. Placed once per layout.
  // The king in the line (coach.js withKing) is always on the line from the stance
  // to the target, which an upright screen's thrower's view draws straight up the
  // middle, over the clock's prompt: `avoid`, the king as drawn (CSS px, Game.pieceBox),
  // keeps the chip off it: under it where that still clears the prompt, else beside it
  // on the side with more room (wrapping to fit), else over it. Placed again only when
  // the king moves on the screen.
  showCoach(coach, avoid = null) {
    // set only when it changes: written every frame it was an attribute change a
    // frame for the browser's style pass (QA 2026-12-04, iPhone Safari)
    if (this.coach.hidden !== !coach) this.coach.hidden = !coach;
    // the king in the line (coach.js withKing): marked for a test and a style
    const king = coach?.king ? "1" : "";
    if (this.cache.get("coachKing") !== king) {
      this.cache.set("coachKing", king);
      if (king) this.coach.dataset.king = king;
      else delete this.coach.dataset.king;
    }
    if (!coach) return;
    this.text(this.coachLead, coach.lead || "");
    this.text(this.coachLine, coach.line);
    if (this.cache.get("coachStage") !== coach.stage) {
      this.cache.set("coachStage", coach.stage);
      this.coach.dataset.stage = coach.stage;
    }
    const L = this.cache.get("placeL");
    const kb = coach.king && avoid ? avoid : null;
    const pk = `${this.cache.get("place")}${
      kb
        ? `:${coach.line ? 1 : 0}:${[kb.x, kb.y, kb.width, kb.height].map((v) => Math.round(v / 4)).join(",")}`
        : ""
    }`;
    if (!L || this.cache.get("coachPlace") === pk) return;
    this.cache.set("coachPlace", pk);
    const d = L.dial;
    // over the bar's knob at home, from the bar's inner edge toward the middle
    const g = linearGeometry(d, L.meterSide);
    const bottom = g.y0 - g.promptH / 2 - 8;
    const align = L.meterSide === "left" ? "left" : "right";
    const anchor = align === "right" ? d.x : d.x + d.width;
    // the room left and right of the anchor, short of the screen's safe
    // edges and of plan controls level with the line (up to 76 px above it)
    let lo = L.safe.left + 8;
    let hi = L.W - L.safe.right - 8;
    const band = [bottom - 76, bottom];
    for (const el of this.plans.children) {
      const r = el.getBoundingClientRect();
      if (!r.width || r.bottom < band[0] || r.top > band[1]) continue;
      if (r.right <= anchor) lo = Math.max(lo, r.right + 8);
      else if (r.left >= anchor) hi = Math.min(hi, r.left - 8);
    }
    const max = 280;
    const s = this.coach.style;
    s.bottom = `${L.H - bottom}px`;
    s.top = "";
    this.coach.dataset.align = align;
    if (align === "right") {
      const w = Math.min(max, anchor - lo);
      s.width = `${w}px`;
      s.left = "";
      s.right = `${Math.ceil(L.W - anchor)}px`; // whole px: never onto the meter
    } else {
      const w = Math.min(max, hi - anchor);
      s.width = `${w}px`;
      s.left = `${Math.ceil(anchor)}px`;
      s.right = "";
    }
    if (!kb) return;
    // the king as drawn, with a margin: is the chip on it?
    const m = 6;
    const k = {
      left: kb.x - m,
      right: kb.x + kb.width + m,
      top: kb.y - m,
      bottom: kb.y + kb.height + m,
    };
    const c = this.coach.firstElementChild.getBoundingClientRect();
    if (
      c.right <= k.left ||
      c.left >= k.right ||
      c.bottom <= k.top ||
      c.top >= k.bottom
    )
      return;
    // never onto the linear meter, which stands beside the band
    const lo2 = align === "left" ? Math.max(lo, anchor) : lo;
    const hi2 = align === "right" ? Math.min(hi, anchor) : hi;
    const leftRoom = k.left - 2 - lo2;
    const rightRoom = hi2 - (k.right + 2);
    // under the king where it still clears the prompt (a few px of the margin over
    // it), else beside it with room to read, else over it
    const foot = L.H - parseFloat(s.bottom);
    if (k.bottom + 2 + c.height <= foot + 4) {
      s.bottom = `${L.H - (k.bottom + 2 + c.height)}px`;
      return;
    }
    const side = (least) => {
      if (Math.max(leftRoom, rightRoom) < least) return false;
      if (rightRoom >= leftRoom) {
        this.coach.dataset.align = "left";
        const x0 = Math.ceil(k.right + 2);
        s.width = `${Math.floor(Math.min(max, hi2 - x0))}px`;
        s.left = `${x0}px`;
        s.right = "";
      } else {
        this.coach.dataset.align = "right";
        const r0 = Math.ceil(L.W - (k.left - 2));
        s.width = `${Math.floor(Math.min(max, L.W - r0 - lo2))}px`;
        s.left = "";
        s.right = `${r0}px`;
      }
      return true;
    };
    if (side(120) || side(84)) return;
    s.bottom = `${L.H - (k.top - 2)}px`;
  }

  // The plates' row (layout.js plateRow): in the throw tray at a tall screen's foot
  // or at the rail's, the plates' size and each open plate's size and shift as CSS
  // variables (game.css .plans), so an open plate grows up from its place and stays
  // on the screen; and the hint, the steps and the emote button's place.
  place(L) {
    if (!L || !L.tray) return;
    const t = L.tray;
    const o = t.open;
    const key = `${L.W}x${L.H}:${t.x}:${t.y}:${t.plateW}:${t.plateH}:${o.arc.height}:${o.side.width}:${o.side.dx}:${o.stand.height}:${L.hint?.x}:${L.steps?.y}:${L.emote?.x}:${L.meterSide}`;
    if (this.cache.get("place") === key) return;
    this.cache.set("place", key);
    this.cache.set("placeL", L);
    const px = (v) => `${Math.round(v * 10) / 10}px`;
    const s = this.plans.style;
    s.left = px(t.x);
    s.top = px(t.y);
    s.right = "";
    s.bottom = "";
    s.width = px(t.width);
    s.height = px(t.plateH);
    const left = L.planEdge === "left";
    this.plans.classList.toggle("at-left", left);
    this.plans.classList.toggle("at-right", !left);
    s.setProperty("--plate-w", px(t.plateW));
    s.setProperty("--plate-h", px(t.plateH));
    s.setProperty("--plate-gap", px(t.gap));
    for (const k of ["arc", "side", "stand"]) {
      s.setProperty(`--open-${k}-x`, px(o[k].x - t.x + o[k].dx));
      s.setProperty(`--open-${k}-w`, px(o[k].width));
      s.setProperty(`--open-${k}-h`, px(o[k].height));
    }
    const put = (el, r) => {
      if (!r) return;
      Object.assign(el.style, {
        left: px(r.x),
        top: px(r.y),
        width: px(r.width),
        height: px(r.height),
      });
    };
    put(this.hint, L.hint);
    put(this.steps, L.steps);
    this.lookSteps({ row: L.steps?.dir === "row" });
    const root = document.documentElement.style;
    if (L.emote) {
      root.setProperty("--emote-x", px(L.emote.x));
      root.setProperty("--emote-y", px(L.emote.y));
    }
  }
}
