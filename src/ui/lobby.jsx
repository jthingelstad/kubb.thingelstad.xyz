// The lobby's screen (web 3.1.4; the redesign's "A pitch with friends" boards LWait,
// LSeatOpen, LSeatPerson, LSeatBot, LMenu, LOptions, LGuest and LTablet; docs/MULTIPLAYER.md
// "The lobby"). Drawn from one view, a signal the Lobby class (src/ui/lobby.js) keeps up
// to date, so someone joining never interrupts a pick:
//
//   BACK and the pitch menu at the top; the pitch's name and one line of facts
//   ("Park · Open pitch · #K2M8QXRT"); the seats under Us and Them, each a GSeat (an open
//   one says "Tap to fill"); "This game: ..." and "Watching: ..." at the box's foot; the
//   one note and PLAY (READY for everyone but the host) at the bottom. A tap on anything
//   opens its card (src/ui/look/parts.jsx Card), one at a time.
import { useEffect, useLayoutEffect, useMemo, useRef } from "preact/hooks";
import {
  BigButton,
  Card,
  PopTitle,
  RoundButton,
  BackIcon,
} from "./look/parts.jsx";
import { DomNode } from "./preact/bridge.js";
import { faceImg } from "./art.js";
import { lockIcon } from "./pin.js";
import { nameRow } from "./name-row.js";
import { THROWS } from "../game/throw-level.js";
import { optionLabel } from "../net/lobby.js";
import { HOLLER_LOBBY } from "../net/hollers.js";
import {
  LOBBY_TEXT as L,
  BOT_LEVELS,
  BOT_PLAYS,
  COMPUTER_ROW,
  KID_SWITCH,
  LEVEL_WORD,
  TEAM_MAX,
} from "./lobby-words.js";

const other = (s) => (s === "A" ? "B" : "A");

// The keyboard and a card (as the old lobby sheets did; Codex on #474): an opened card
// takes the focus on its close button, since the lobby under it goes inert; when it
// closes and nothing else took the focus (a share card, the profile), the focus goes
// back to what opened it, if that is still on the page.
function useCardFocus(root, c) {
  const opener = useRef(null);
  const key = c ? `${c.kind}:${c.side ?? ""}:${c.id ?? ""}` : null;
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    if (key) {
      const at = document.activeElement;
      if (!opener.current && at && el.contains(at) && !at.closest(".lk-card"))
        opener.current = at;
      el.querySelector(".lk-card .lk-close, .lk-card button")?.focus();
      return;
    }
    const back = opener.current;
    opener.current = null;
    const at = document.activeElement;
    const lost = !at || at === document.body || el.contains(at);
    if (lost && back?.isConnected) back.focus();
  }, [key]);
}

export function LobbyScreen({ view, card, act }) {
  const v = view.value;
  const c = card.value;
  const root = useRef(null);
  useCardFocus(root, c);
  if (!v?.ready) return <div class="lb" data-test="lobby" />;
  const order = v.mySide === "B" ? ["B", "A"] : ["A", "B"];
  return (
    <div class="lb" data-test="lobby" data-scene={v.scene} ref={root}>
      {/* everything under an open card is inert: a modal card, as the old sheets were */}
      <div
        class="lb-under"
        data-test="lobby-under"
        inert={c ? true : undefined}
      >
        <div class="lb-top">
          <RoundButton label={L.back} onClick={act.back} test="lobby-home">
            <BackIcon />
          </RoundButton>
          <RoundButton
            label={L.menu}
            onClick={() => act.open({ kind: "menu" })}
            test="lobby-menu"
          >
            <MenuIcon />
          </RoundButton>
        </div>
        <Head v={v} />
        <section class="lb-box" data-test="lobby-seats">
          {order.map((side, i) => (
            <div
              class={`lb-side ${i === 0 ? "lb-us" : "lb-them"}`}
              data-test={`team-${side}`}
              data-side={side}
              key={side}
            >
              <h3 class="lb-side-head" data-test={`team-${side}-word`}>
                {v.word[side]}
              </h3>
              <div class="lb-seats">
                {v.seats[side].map((s) => (
                  <Seat
                    key={s.id ?? s.key}
                    s={s}
                    v={v}
                    act={act}
                    ring={i === 0 ? "us" : "them"}
                  />
                ))}
              </div>
            </div>
          ))}
          <div class="lb-box-foot">
            <button
              type="button"
              class="lb-foot-btn lb-game"
              data-test="lobby-game-read"
              onClick={() => act.open({ kind: "options" })}
            >
              {L.game}: <span data-test="lobby-game-line">{v.gameLine}</span>
            </button>
            {/* only while someone watches, you with no seat too (web 3.1.21): no
                "Watching: Nobody" */}
            {v.watchers.length ? (
              <button
                type="button"
                class="lb-foot-btn lb-watching"
                data-test="watchers"
                onClick={() => act.open({ kind: "watchers" })}
              >
                {L.watching}:{" "}
                <span data-test="watchers-names">{v.watchingLine}</span>
              </button>
            ) : null}
          </div>
        </section>
        {v.hollersOn ? (
          <div
            class="lb-hollers"
            role="group"
            aria-label="Holler"
            data-test="lobby-hollers"
          >
            {HOLLER_LOBBY.map((w) => (
              <button
                type="button"
                class="holler-btn holler-w"
                data-shout={w}
                onClick={() => act.holler(w)}
              >
                {w}
              </button>
            ))}
          </div>
        ) : null}
        <Foot v={v} act={act} />
      </div>
      <p
        class="visually-hidden"
        role="status"
        aria-live="polite"
        data-test="lobby-said"
      >
        {v.said}
      </p>
      <Cards c={c} v={v} act={act} />
    </div>
  );
}

function MenuIcon() {
  return (
    <span class="lb-burger" aria-hidden="true">
      <span />
      <span />
      <span />
    </span>
  );
}

function Head({ v }) {
  const f = v.facts;
  const lock = useLock();
  return (
    <header class="lb-head">
      {v.title ? (
        <PopTitle as="h2" size={40} test="lobby-pitch-name">
          <span data-test="lobby-pitch-name-text">{v.title}</span>
        </PopTitle>
      ) : null}
      <p class="lb-pill" data-test="lobby-head-line">
        {f.words.join(" · ")}
        {f.pin ? (
          <>
            {" · "}
            <span class="lobby-pin">
              <DomNode as="span" class="lobby-lock" node={lock} />
              {L.pin}
            </span>
          </>
        ) : null}
        {f.tag ? (
          <>
            {" · "}
            <span data-test="lobby-pitch-tag">{f.tag}</span>
          </>
        ) : null}
        {v.statusText ? (
          <span class="lobby-status" data-test="lobby-status">
            {" · "}
            {v.statusText}
          </span>
        ) : null}
      </p>
      {v.quickNote ? (
        <p class="lb-quick" data-test="lobby-quick-note">
          {L.quickNote}
        </p>
      ) : null}
    </header>
  );
}

function useLock() {
  return useMemo(() => lockIcon(), []);
}

// A face: the card's avatar, a bot's, a guest's grey mark (src/ui/art.js); with no
// pictures on (social pitches off), the name's first letter.
function Face({ who, name, px = 56, ring = null, test = "seat-face" }) {
  const key = JSON.stringify(who ?? null);
  const node = useMemo(() => {
    if (!who) return null;
    const img = faceImg(who, px);
    img.dataset.test = test;
    return img;
  }, [key, px]);
  const cls = `lb-face${who?.bot ? " lb-face-bot" : ""}${ring ? ` lb-ring-${ring}` : ""}`;
  if (!node)
    return (
      <span class={`${cls} lb-face-letter`} style={{ "--px": `${px}px` }}>
        {(name ?? "?").slice(0, 1)}
      </span>
    );
  return (
    <DomNode as="span" class={cls} style={{ "--px": `${px}px` }} node={node} />
  );
}

// The GSeat part: an open seat (dashed, "+", "Tap to fill") or a taken one (white, a
// face, the name, one line).
function Seat({ s, v, act, ring }) {
  if (s.kind === "open")
    return (
      <button
        type="button"
        class="lb-seat lb-seat-open"
        data-test={`seat-open-${s.side}`}
        aria-label={`${v.word[s.side]}: ${v.mySide ? L.fill : L.sit}`}
        onClick={() => act.open({ kind: "open", side: s.side })}
      >
        <span class="lb-plus" aria-hidden="true">
          +
        </span>
        <span class="lb-fill">{v.mySide ? L.fill : L.sit}</span>
      </button>
    );
  const said = v.hollers?.[s.id];
  const attrs =
    s.kind === "bot"
      ? {
          "data-test": "seat-bot",
          "data-seat": s.id,
          "data-level": s.shownLevel,
          "aria-label": s.spoken,
        }
      : {
          "data-test": s.kind === "you" ? "lobby-you" : "seat-person",
          "data-member": s.id,
          "data-throw": s.throw ?? undefined,
          "data-ready": s.ready ? "1" : undefined,
        };
  return (
    <button
      type="button"
      class={`lb-seat lb-seat-taken${s.away ? " away" : ""}`}
      onClick={() => act.open({ kind: "seat", id: s.id })}
      {...attrs}
    >
      <Face
        who={s.face}
        name={s.name}
        px={56}
        ring={s.kind === "bot" ? null : ring}
      />
      <span class="lb-seat-name" data-test="player-name">
        {s.name}
      </span>
      <span class="lb-seat-line" data-test="seat-line">
        {s.line}
      </span>
      {said ? (
        <span class="lobby-holler" data-test="lobby-holler">
          {said}
        </span>
      ) : null}
    </button>
  );
}

// The note and PLAY (the host's) or READY (everyone else's).
function Foot({ v, act }) {
  const hint = hintOf(v);
  const canPlay = v.open && v.players > 0 && v.openSeats === 0 && !v.engineNote;
  return (
    <div class="lb-foot">
      {v.engineNote ? (
        <p class="lb-note lobby-engine" role="status" data-test="lobby-engine">
          {v.engineNote}
        </p>
      ) : null}
      {v.note ? (
        <p class="lb-note" role="status" data-test="lobby-note">
          {v.note}
        </p>
      ) : null}
      {hint ? (
        <p
          class="lb-hint"
          data-test={v.isHost ? "lobby-hint" : "waiting"}
          role="status"
        >
          {hint}
        </p>
      ) : null}
      {v.isHost ? (
        <BigButton
          size="xl"
          test="lobby-start"
          onClick={act.start}
          disabled={!canPlay}
        >
          {L.play}
        </BigButton>
      ) : (
        <ReadyButton v={v} act={act} />
      )}
    </div>
  );
}

function ReadyButton({ v, act }) {
  const on = v.readyMe;
  return (
    <button
      type="button"
      class={`lk-big lk-big-${on ? "plain" : "go"} lk-big-xl lb-ready`}
      data-test="lobby-ready"
      aria-pressed={on ? "true" : "false"}
      disabled={!v.mySide || !v.open}
      onClick={() => act.ready(!on)}
    >
      {on ? `${L.ready} ✓` : L.ready}
    </button>
  );
}

// The one line over PLAY (LWait, LGuest).
export function hintOf(v) {
  if (!v.isHost) {
    if (!v.mySide) return L.tapSeat;
    return v.hostName ? L.starts(v.hostName) : L.hostStarts;
  }
  if (!v.players) return L.tapSeat;
  if (v.openSeats) return L.openSeats(v.openSeats);
  if (v.emptySides.length)
    return L.emptySide(v.word[v.emptySides[0]], v.emptyBot);
  const ready = ["A", "B"]
    .flatMap((s) => v.seats[s])
    .filter((s) => s.ready).length;
  return ready ? L.readyCount(ready) : null;
}

// ---------- the cards ----------

function Cards({ c, v, act }) {
  if (!c) return null;
  if (c.kind === "menu") return <MenuCard v={v} act={act} />;
  if (c.kind === "options") return <OptionsCard v={v} act={act} />;
  if (c.kind === "watchers") return <WatchersCard v={v} act={act} />;
  if (c.kind === "open") return <OpenSeatCard side={c.side} v={v} act={act} />;
  if (c.kind === "seat") {
    const s =
      ["A", "B"].flatMap((x) => v.seats[x]).find((x) => x.id === c.id) ??
      v.watchers.find((w) => w.id === c.id);
    if (!s) return <Gone act={act} />;
    if (s.kind === "bot") return <BotCard s={s} v={v} act={act} />;
    if (s.you || s.kind === "you") return <YouCard s={s} v={v} act={act} />;
    return <PersonCard s={s} v={v} act={act} />;
  }
  return null;
}

// a card whose seat went (they left, a bot removed): closed
function Gone({ act }) {
  useEffect(() => act.close(), []);
  return null;
}

// LSeatOpen: sit here, invite by link, or (the host's) a bot.
function OpenSeatCard({ side, v, act }) {
  const room = v.counts[side] < TEAM_MAX;
  const sit = v.open && room && v.mySide !== side;
  const bots = v.isHost && v.open && room;
  const tag = !v.quick && !v.houseOn ? v.pitchTag : null;
  return (
    <Card
      title={L.fillTitle}
      sub={v.word[side]}
      onClose={act.close}
      test="lobby-seat-open"
    >
      {sit ? (
        <BigButton
          size="lg"
          test={`join-${side}`}
          onClick={() => act.sit(side)}
        >
          {L.sitHere}
        </BigButton>
      ) : null}
      <BigButton
        size="lg"
        kind={sit ? "plain" : "go"}
        test="lobby-invite"
        onClick={act.share}
      >
        {L.invite}
      </BigButton>
      {tag ? (
        <p class="lb-card-line" data-test="lobby-tell-tag">
          {L.tellTag} <b>{tag}</b>
        </p>
      ) : null}
      {bots ? (
        <>
          <p class="lb-card-line">{L.orBot}</p>
          <div class="lb-bot-row" data-test="add-bot" data-side={side}>
            {BOT_LEVELS.map(([lv, word]) => (
              <button
                type="button"
                class="lb-bot-btn"
                data-value={lv}
                data-test={`add-computer-${side}-${lv}`}
                onClick={() => act.addBot(side, lv)}
              >
                {word}
              </button>
            ))}
          </div>
        </>
      ) : null}
    </Card>
  );
}

function WhoHead({ s, line, ring, nameTest = "lobby-card-name" }) {
  return (
    <div class="lb-who">
      <Face who={s.face} name={s.name} px={64} ring={ring} test="card-face" />
      <div class="lb-who-words">
        <span class="lb-who-name" data-test={nameTest}>
          {s.name}
        </span>
        {line ? (
          <span class="lb-who-line" data-test="lobby-card-line">
            {line}
          </span>
        ) : null}
      </div>
    </div>
  );
}

const ringOf = (v, side) =>
  !side ? null : side === (v.mySide ?? "A") ? "us" : "them";

// LSeatPerson: their profile; for the host MOVE TO the other side and REMOVE.
function PersonCard({ s, v, act }) {
  const side = s.side ?? null;
  // a guest has no profile yet: said, and no VIEW PROFILE (the old player sheet's)
  const line = [
    s.about,
    s.tag,
    s.guest ? L.guest : s.throw ? L.throwLine(s.throw) : null,
    side ? L.withSide(v.word[side]) : L.watching,
  ]
    .filter(Boolean)
    .join(" · ");
  const host = v.isHost && v.open;
  const to = side ? other(side) : null;
  const muted = v.mutedOf?.(s.id) ?? false;
  return (
    <Card onClose={act.close} test="lobby-person" label={s.name}>
      <WhoHead s={s} line={line} ring={ringOf(v, side)} />
      {v.hasProfile && s.guest ? (
        <p class="lb-card-line" data-test="lobby-no-profile">
          {L.noProfile}
        </p>
      ) : null}
      {v.hasProfile && !s.guest ? (
        <BigButton
          kind="plain"
          size="lg"
          test="lobby-view-profile"
          onClick={() => act.view(s.id)}
        >
          {L.profile}
        </BigButton>
      ) : null}
      {host && to ? (
        <BigButton
          kind="plain"
          size="lg"
          test="member-move"
          onClick={() => act.move(s.id, to)}
        >
          {L.moveTo(v.word[to])}
        </BigButton>
      ) : null}
      {v.hollersOn && v.mutedOf ? (
        <button
          type="button"
          class="lb-text-btn"
          data-test="player-mute"
          aria-pressed={muted ? "true" : "false"}
          onClick={() => act.mute(s.id, !muted)}
        >
          {muted ? L.unmute : L.mute}
        </button>
      ) : null}
      {host ? (
        <button
          type="button"
          class="lb-text-btn"
          data-test="member-kick"
          onClick={() => act.kick(s.id)}
        >
          {L.remove}
        </button>
      ) : null}
    </Card>
  );
}

// Your own seat: your name (a guest's NEW NAME), your throw, the other side, SIT OUT.
function YouCard({ s, v, act }) {
  const side = v.mySide;
  const to = side ? other(side) : null;
  const room = to ? v.counts[to] < TEAM_MAX : false;
  const line = [
    v.guestYou && v.cardsOn ? L.guest : null,
    side ? L.withSide(v.word[side]) : L.watching,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <Card onClose={act.close} test="lobby-you-card" label={s.name}>
      <WhoHead
        s={{ ...s, name: v.youName }}
        line={line}
        ring={ringOf(v, side)}
        nameTest="lobby-you-name"
      />
      {v.canName && !side ? (
        <BigButton
          kind="plain"
          size="md"
          test="lobby-name-shuffle"
          onClick={act.newName}
        >
          {L.shuffleName}
        </BigButton>
      ) : null}
      {v.throws ? (
        <div class="opt lobby-opt" data-test="lobby-opt-throw">
          <span class="opt-label" id="lobby-label-throw">
            {L.yourThrow}
          </span>
          <Seg
            k="throw"
            labelledBy="lobby-label-throw"
            choices={THROWS}
            value={v.throwV}
            onPick={act.setThrow}
          />
        </div>
      ) : null}
      {to && v.open && room ? (
        <BigButton
          kind="plain"
          size="lg"
          test={`join-${to}`}
          onClick={() => act.sit(to)}
        >
          {L.moveTo(v.word[to])}
        </BigButton>
      ) : null}
      {side ? (
        <button
          type="button"
          class="lb-text-btn"
          data-test="sit-out"
          onClick={act.sitOut}
        >
          {L.sitOut}
        </button>
      ) : null}
    </Card>
  );
}

// LSeatBot: the level (the host's), DONE, REMOVE BOT.
function BotCard({ s, v, act }) {
  const host = v.isHost && v.open;
  return (
    <Card onClose={act.close} test="lobby-bot" label={s.name}>
      <WhoHead
        s={s}
        line={
          s.shownLevel === "kid"
            ? `${L.bot} · ${LEVEL_WORD.kid}`
            : (BOT_PLAYS[s.level]?.line ?? null)
        }
      />
      {host && s.shownLevel !== "kid" ? (
        <div class="opt lobby-opt" data-test="bot-level">
          <span class="opt-label" id="lobby-label-bot">
            {L.level}
          </span>
          <Seg
            k="level"
            labelledBy="lobby-label-bot"
            choices={BOT_LEVELS}
            value={s.level}
            onPick={(lv) => act.setLevel(s.id, lv)}
          />
        </div>
      ) : null}
      <BigButton size="lg" test="bot-done" onClick={act.close}>
        {L.done}
      </BigButton>
      {host ? (
        <button
          type="button"
          class="lb-text-btn"
          data-test="seat-remove"
          onClick={() => act.removeBot(s.id)}
        >
          {L.removeBot}
        </button>
      ) : null}
    </Card>
  );
}

// The Last game row's line: the last match (or "Watch the replay"), then tonight's score.
function lastLine(v) {
  const first = v.lastText || (v.replayOn && !v.gamesOn ? L.replayLine : null);
  if (!v.tonightText) return first;
  const tonight = <span data-test="lobby-tonight">{v.tonightText}</span>;
  return first ? (
    <>
      {first} · {tonight}
    </>
  ) : (
    tonight
  );
}

function MenuRow({ title, line, go, onClick, test, children }) {
  const body = (
    <>
      <span class="lb-row-words">
        <span class="lb-row-title">{title}</span>
        {line ? <span class="lb-row-line">{line}</span> : null}
      </span>
      {go ? <span class="lb-row-go">{go}</span> : null}
      {children}
    </>
  );
  if (!onClick)
    return (
      <div class="lb-row" data-test={test}>
        {body}
      </div>
    );
  return (
    <button type="button" class="lb-row" data-test={test} onClick={onClick}>
      {body}
    </button>
  );
}

// LMenu: everything that is not a seat or PLAY.
function MenuCard({ v, act }) {
  const tag = !v.quick && !v.houseOn ? v.pitchTag : null;
  const sub = [
    v.quick ? L.quickLine : v.mode ? L.modes[v.mode] : null,
    v.maker ? L.madeBy(v.maker) : null,
    tag,
  ]
    .filter(Boolean)
    .join(" · ");
  const shuffle =
    v.isHost && v.open && v.players >= 2 && v.counts.A && v.counts.B;
  const last = v.replayOn || v.gamesOn || v.lastText || v.tonightText;
  return (
    <Card
      title={v.title ?? L.menu}
      sub={sub || null}
      onClose={act.close}
      test="lobby-menu-card"
    >
      <MenuRow
        title={L.share}
        line={L.shareLine(tag)}
        go={L.shareGo}
        onClick={act.share}
        test="share"
      />
      <MenuRow
        title={L.options}
        line={L.optionsLine(v.gameLine)}
        go={v.isHost ? L.edit : L.view}
        onClick={() => act.open({ kind: "options" })}
        test="lobby-options-open"
      />
      {v.ownScene ? (
        <MenuRow
          title={L.changeScene}
          line={v.sceneName}
          go={L.change}
          onClick={act.scene}
          test="lobby-scene-change"
        />
      ) : null}
      {v.pinOn ? (
        <MenuRow
          title={L.pin}
          line={L.pinLine}
          go={v.pinCode ?? L.pinOn}
          test="lobby-pin"
        />
      ) : null}
      {shuffle ? (
        <MenuRow
          title={L.shuffle}
          go={L.shuffleGo}
          onClick={act.shuffleTeams}
          test="lobby-shuffle"
        />
      ) : null}
      {last ? (
        <MenuRow
          title={L.lastGame}
          line={lastLine(v)}
          go={v.gamesOn ? L.games.toUpperCase() : v.replayOn ? L.replay : null}
          onClick={v.gamesOn ? act.games : v.replayOn ? act.replay : null}
          test={
            v.gamesOn
              ? "lobby-games"
              : v.replayOn
                ? "lobby-replay"
                : "lobby-last"
          }
        />
      ) : null}
      {v.cardOn ? (
        <MenuRow
          title={L.card}
          line={L.cardLine}
          go={L.open}
          onClick={act.pitchCard}
          test="lobby-pic"
        />
      ) : null}
    </Card>
  );
}

// LOptions: this game's options, the host's to set, everyone else's to read.
function OptionsCard({ v, act }) {
  const host = v.isHost && v.open;
  return (
    <Card
      title={L.optionsTitle}
      sub={host ? L.optionsSub : v.hostName ? L.setBy(v.hostName) : null}
      onClose={act.close}
      test="lobby-options-sheet"
    >
      <div class="lobby-options" data-test="lobby-options">
        {v.unavailable ? <p class="opt-note">{v.unavailable}</p> : null}
        <Row
          k="sides"
          name={L.sides}
          host={host}
          choices={v.sidesChoices.map(([n, w]) => [n, w])}
          off={v.sidesChoices.filter(([, , o]) => o).map(([n]) => n)}
          value={v.sides}
          onPick={act.sides}
        />
        {v.optRows.map((r) =>
          r.k === "computer" ? (
            <ComputerRow r={r} v={v} host={host} act={act} />
          ) : (
            <Row
              k={r.k}
              name={L.rows[r.k] ?? r.label}
              host={host}
              choices={r.choices.map(([x, w]) => [x, L.values[r.k]?.[x] ?? w])}
              value={v.options[r.k]}
              note={host ? (L.notes[r.k]?.[v.options[r.k]] ?? null) : null}
              onPick={(x) => act.option(r.k, x)}
            />
          ),
        )}
        {["A", "B"]
          .filter((s) => v.counts[s] > 1)
          .map((s) => (
            <TeamName key={s} side={s} v={v} host={host} act={act} />
          ))}
      </div>
      <BigButton size="lg" test="lobby-options-done" onClick={act.close}>
        {L.done}
      </BigButton>
    </Card>
  );
}

function Row({ k, name, host, choices, value, note = null, onPick, off = [] }) {
  const id = `lobby-label-${k}`;
  if (host)
    return (
      <div class="opt lobby-opt" data-test={`lobby-opt-${k}`}>
        <span class="opt-label" id={id}>
          {name}
        </span>
        <Seg
          k={k}
          labelledBy={id}
          choices={choices}
          value={value}
          onPick={onPick}
          off={off}
        />
        {note ? <p class="opt-note">{note}</p> : null}
      </div>
    );
  const word =
    choices.find(([x]) => x === value)?.[1] ??
    (k === "sides" ? String(value) : optionLabel(k, value));
  return (
    <div class="opt lobby-opt lobby-opt-read" data-test={`lobby-opt-${k}`}>
      <span class="lobby-opt-name">{name}</span>
      <span class="opt-value">{word}</span>
    </div>
  );
}

// The Computer row (docs/SYSTEM.md "Computer seats"): "An empty side plays as" while a
// side has nobody; "Kid match" Off/On with no empty side and a seat on the pitch.
function ComputerRow({ r, v, host, act }) {
  const value = v.options.computer;
  const form = v.computerRow;
  const id = "lobby-label-computer";
  let bar;
  if (form === "empty")
    bar = host ? (
      <Seg
        k="computer"
        labelledBy={id}
        choices={r.choices}
        value={value}
        onPick={(x) => act.option("computer", x)}
      />
    ) : (
      <span class="opt-value">
        {r.choices.find(([x]) => x === value)?.[1] ??
          optionLabel("computer", value)}
      </span>
    );
  else
    bar = host ? (
      <Seg
        k="computer-kid"
        labelledBy={id}
        choices={KID_SWITCH}
        value={value === "kid" ? "on" : "off"}
        onPick={(x) => act.option("computer", x === "on" ? "kid" : "club")}
      />
    ) : (
      <span class="opt-value">{value === "kid" ? "On" : "Off"}</span>
    );
  return (
    <div
      class={`opt lobby-opt${host ? "" : " lobby-opt-read"}`}
      data-test="lobby-opt-computer"
      data-form={form}
    >
      <span class={host ? "opt-label" : "lobby-opt-name"} id={id}>
        {COMPUTER_ROW[form]}
      </span>
      {bar}
    </div>
  );
}

// A side of several plays under a team name: the host's name row, else the name.
function TeamName({ side, v, host, act }) {
  const name = v.teamNames[side];
  const valid = useMemo(() => {
    try {
      return !!act.names?.valid("team", name)?.ok;
    } catch {
      return false;
    }
  }, [name]);
  const row = useMemo(
    () =>
      host && valid
        ? nameRow({
            names: act.names,
            kind: "team",
            text: name,
            label: `${v.word[side]}'s name`,
            key: `team-${side}-name`,
            onChange: (t) => act.teamName(side, t),
          })
        : null,
    [host, valid, side],
  );
  useEffect(() => {
    row?.set(name);
  }, [row, name]);
  return (
    <div class="opt lobby-opt" data-test={`team-${side}-name-box`}>
      <span class="opt-label">{L.teamName(v.word[side])}</span>
      {row ? (
        <DomNode node={row.el} />
      ) : (
        <p class="team-title" data-test={`team-${side}-name-text`}>
          {name}
        </p>
      )}
    </div>
  );
}

// Watching: everyone on the pitch with no seat, a row each.
function WatchersCard({ v, act }) {
  return (
    <Card
      title={L.watchingTitle(v.watchers.length)}
      onClose={act.close}
      test="watchers-card"
    >
      {v.watchers.map((w) => (
        <button
          type="button"
          class="lb-row lb-watcher"
          data-test="watcher"
          data-member={w.id}
          data-you={w.you ? "1" : undefined}
          onClick={() => act.open({ kind: "seat", id: w.id })}
        >
          <Face who={w.face} name={w.name} px={40} test="watcher-face" />
          <span class="lb-row-words">
            <span class="lb-row-title">{w.name}</span>
            {w.you ? <span class="lb-row-line">{L.you}</span> : null}
          </span>
        </button>
      ))}
    </Card>
  );
}

// The segmented bar (src/ui/seg.js) as a component: the same markup, so the rows read
// and test as every other bar does, and the same keyboard: one Tab stop, the chosen
// part; the arrow keys, Home and End move the choice and pick as they go, skipping a
// part that is off.
const NEXT = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
export function Seg({ k, choices, value, onPick, labelledBy, off = [] }) {
  const cur = choices.some(([x]) => x === value) ? value : choices[0]?.[0];
  const bar = useRef(null);
  // the Tab stop: the chosen part, or the first part on when the chosen one is off
  // (Codex on #474: Sides at 1 v 1 with two on a side)
  const stop = off.includes(cur)
    ? (choices.find(([x]) => !off.includes(x))?.[0] ?? cur)
    : cur;
  function onKey(e) {
    const on = choices.map(([x]) => x).filter((x) => !off.includes(x));
    if (!on.length) return;
    const i = on.indexOf(cur);
    let j = null;
    if (e.key in NEXT) {
      j = i < 0 ? 0 : (i + NEXT[e.key] + on.length) % on.length;
    } else if (e.key === "Home") j = 0;
    else if (e.key === "End") j = on.length - 1;
    if (j === null) return;
    e.preventDefault();
    const v = on[j];
    bar.current
      ?.querySelector(`[data-value="${CSS.escape(String(v))}"]`)
      ?.focus();
    if (v !== cur) onPick?.(v);
  }
  return (
    <div
      ref={bar}
      class="seg"
      role="radiogroup"
      data-key={k}
      aria-labelledby={labelledBy}
      onKeyDown={onKey}
    >
      {choices.map(([x, w]) => (
        <button
          type="button"
          class="seg-btn"
          role="radio"
          aria-checked={String(x === cur)}
          tabIndex={x === stop ? 0 : -1}
          data-value={x}
          disabled={off.includes(x)}
          onClick={() => x !== cur && onPick?.(x)}
        >
          {w}
        </button>
      ))}
    </div>
  );
}
