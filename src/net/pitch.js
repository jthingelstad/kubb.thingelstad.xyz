// A shared pitch (docs/MULTIPLAYER.md): /p/<code> without ?solo=1. Joins the pitch on
// the pitch server (src/net/pitch-client.js), shows the lobby, and once the host starts,
// drives the Game through its seam (docs/CLIENT.md): the seat says who may act here,
// onAction commits what was done here, applyRemote plays what was done elsewhere, adopt
// takes the pitch's snapshot when this browser is out of step. The rules of who acts and
// the lobby document's reducers are the engine's (vendor/engine/room/), through
// src/net/seats.js and lobby.js.
import { bot, botName, botLevelOf, saysBot } from "../ui/bot-words.js";
import { linkOrigin } from "../site/config.js";
import { startStamp } from "../game/clock.js";
import {
  connect,
  pitchIdentity,
  PitchError,
  PITCH_CODE,
  REVISION,
  REVISION_CARDS,
} from "./pitch-client.js";
import {
  cardKeeper,
  cardOf,
  cardPayload,
  findingApi,
  houseNames,
  makerProof,
} from "./finding.js";
import { apiCall } from "./api.js";
import { listQuery, readList } from "./pitch-list.js";
import { goneCard } from "../ui/gone-pitch.js";
import { cardLine, openPlayerSheet } from "../ui/player-sheet.js";
import { openPlayer } from "../ui/you.js";
import { accountApi } from "./account.js";
import { openPitchCard } from "../ui/pitch-card.js";
import { kingChoices } from "../ui/king-picker.js";
import { AimSender, AimBuffer, aimTune } from "./aim.js";
import {
  lobbyOf,
  joinTeam,
  setOptions,
  pruneTeams,
  lineup,
  matchOptions,
  startMatch,
  backToLobby,
  seriesOf,
  cleanOptions,
  setTeamName,
  setSides,
  optionsOf,
  LEVELS,
  sideOf,
  setAccess,
  addComputer,
  setComputerLevel,
  moveComputer,
  removeComputer,
  isSeat,
  openListing,
  isReplay,
  startCheck,
  mayPlay,
  roomEngineFor,
  carriedBy,
  announce,
  speakAs,
  compareEngines,
  engineConstants,
  pitchFeatures,
  setPitch,
  pitchFixed,
  gameOptions,
  optionRows,
  ENGINE,
} from "./lobby.js";
import { decide } from "./sync.js";
import {
  outOfStepCard,
  kickCard,
  OUT_OF_STEP_WORDS,
} from "../ui/out-of-step.js";
import {
  controlFor,
  sameControl,
  mayAct,
  shownActor,
  playingSide,
  senderMay,
} from "./seats.js";
import { Lobby, SEAT_SAYS, LEVEL_WORD, LOBBY_TEXT } from "../ui/lobby.js";
import { shuffled } from "../ui/lobby-words.js";
import { welcomeCard, firstVisit, openJoinCode } from "../ui/welcome.js";
import { pinGate } from "../ui/pin.js";
import { openSharePitch, pinInHash } from "../ui/share-pitch.js";
import { makePitchCard } from "../ui/make-pitch.js";
import { SCENE_TEXT, openScenePicker } from "../ui/scene-tiles.js";
import { WatchCard } from "../ui/watching.js";
import { WatchView } from "../ui/watch-view.js";
import { END_TEXT } from "../ui/end-card.js";
import { openShareCard } from "../ui/cards.js";
import { openBadges } from "../ui/badges-board.js";
import {
  onProfile,
  profileId,
  profileName,
  profileSignedIn,
} from "../game/profile.js";
import { prefs } from "../game/prefs.js";
import { throwEntry } from "../game/throw-level.js";
import { h, button } from "../ui/dom.js";
import { CrowdLine, HollerBar, HollerPops, MomentRow } from "../ui/holler.js";
import {
  EmoteBar,
  EmotePlaces,
  coveredByCard,
  prefetchQuick,
} from "../ui/emotes.js";
import {
  emotesOn as emotesSwitch,
  emoteCatalog,
  emotesApi,
  learnPreview,
  onEmotesBought,
  onEmotesFavSaved,
  emoteTune,
  onEmotesGate,
  placeOf,
} from "./emotes.js";
import {
  HOLLER_MOMENTS,
  MOMENT_WORDS,
  hollerCast,
  hollerOf,
  itemOf,
  momentKind,
} from "./hollers.js";
import {
  EXPIRED_LAST,
  EXPIRED_REPLAY,
  NAMES_REPLAY,
  ReplayPlayer,
  expiredTitle,
  problemText,
  replayProblem,
} from "../replay/player.js";
import { NamesRefused } from "../engine/index.js";
import {
  askReplay,
  fetchReplay,
  lookupReplay,
  replayFrom,
} from "../replay/fetch.js";
import { gameInHash, gameLines } from "../replay/games.js";
import { readTag, tagLink } from "./tags.js";
import { gameEnded, gameStarted } from "./history.js";
import { keepGuestGame } from "./guest-games.js";
import { openEmbed, EMBED_ORIGIN } from "../ui/embed.js";
import { KID, levelShown } from "../game/kid-mode.js";
import { engineFor, majorMinor, withEngineFor } from "../engine/registry.js";
import { UPDATE_WORDS } from "./update-words.js";
import { sceneId, sceneName } from "../render/scenes.js";
import { goTo, reload } from "../game/leave-guard.js";
import { apartNames, playerDefault, teamDefault } from "../game/names.js";
import {
  pinPitchShown,
  pitchNameOf,
  pitchSafeName,
  typedSafe,
  checkedLineup,
  lineupFor,
  withCardNames,
  spinPitchName,
  themedEngine,
  themesSafe,
  withPitchName,
} from "./pitch-names.js";
import { socialOn } from "./social.js";

// A pitch's own name (2.1): with accounts and the `names` switch both on, since the pitch
// server checks names with the words it was deployed with (docs/VERSIONS.md "social").
const namesOn = () => socialOn("accounts") && socialOn("names");
import { counter, sceneAction } from "./counts.js";
import { knownFrom, momentSelf, momentSeries, seatProof } from "./badges.js";
import { badgeList } from "./badge-list.js";
import { crumb } from "./crumbs.js";
import {
  engineHasBadges,
  badgesOnCard,
  runBadgeMoment,
} from "../game/badge-flow.js";

const SNAPSHOT_BYTES = 64 * 1024; // the existing pitch wire limit
const utf8 = new TextEncoder();

// The line under the status pill when the member whose turn it is has gone (awayLine).
const ACTS = { throw: "THROW", raise: "RAISE", punish: "PLACE" };
export const AWAY_WORDS = {
  away: (name) => `${name} IS AWAY.`,
  waiting: "WAITING FOR THEM TO COME BACK.",
  you: (kind) => `YOU ${ACTS[kind] ?? "PLAY"} FOR THEM.`,
  other: (name, kind) => `${name} ${ACTS[kind] ?? "PLAY"}S FOR THEM.`,
};

export const tune = {
  tickMs: 200, // the controller's clock: drain, seats, the open listing
  aimMs: 1000 / aimTune.hz, // the aim's clock while it is this browser's throw
  shoutGapMs: 700, // this browser's shouts at most this often
  emoteCardGapMs: 10000, // a refused emote asks for a new card at most this often
  crowdGapMs: 2000, // a watcher's, at most this often (the pitch's crowdShoutMs)
  hollerWaitMax: 4, // hollers held while this browser aims: the newest this many
  hollerWaitMs: 10000, // and none older than this when the throw is let go
  stuckMs: 8000, // still not connected after this: say so
  watchNoteMs: 7000,
  logWaitMs: 5000, // a head waiting for its log (rebuildMatch): asked again after this
  logTries: 4, // and this many times, then the match is out of step
  cardWaitMs: 3000, // 2.1: the card token is waited for at most this long before a join
};

// The seat of a browser that may not play (watching, or an engine the match's is not).
const NO_CONTROL = Object.freeze({ sides: [], cpu: false });
const NO_PLAYERS = Object.freeze({ A: [], B: [] });

// Which of two engine versions ("0.3") is newer: > 0 when a is.
function compareVersions(a, b) {
  const x = String(a ?? "")
    .split(".")
    .map(Number);
  const y = String(b ?? "")
    .split(".")
    .map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) return d;
  }
  return 0;
}

// The card for a match this browser may not play (docs/MULTIPLAYER.md "Engines"): `mine`,
// this browser's newest; `theirs`, the match's engine, null when it names none (an older
// build). `why` "load": the match's engine is carried but did not load here.
export function versionNotice(mine, theirs, why = null) {
  if (why === "load")
    return {
      title: "Could not load the match",
      text: "This match did not load in this browser. Reload to try again.",
      reload: true,
    };
  if (!mine)
    return {
      title: "Reload to play",
      text: "This pitch needs the newest version of the game. Reload the page to update.",
      reload: true,
    };
  const newer = theirs != null && compareVersions(theirs, mine) > 0;
  return newer
    ? {
        title: "A newer version",
        text: "This pitch is playing on a newer version of the game. Reload the page to update.",
        reload: true,
      }
    : {
        title: "An older version",
        text: UPDATE_WORDS.olderMatch,
        reload: false,
      };
}

// START A PITCH: a new pitch, made through the api when it can be (makeRecord)
// names.check's report on a pitch's snapshot: every typed name in it (a name of a typed
// name's shape the game does not make, which the check passes on its shape alone) is a
// name of the match header's players, which the pitch server checked against the
// members' signed cards (PROTOCOL.md "Typed names").
export function typedFromPlayers(report, players) {
  const typed = (report?.names ?? []).filter((x) => x.typed === true);
  if (!typed.length) return true;
  const known = new Set(
    ["A", "B"].flatMap((s) => (players?.[s] ?? []).map((p) => p?.name)),
  );
  return typed.every((x) => known.has(x.text));
}

export const START_PITCH = "/p/?make=1";

// The faded pitch's card (3.0; PROTOCOL.md 4d: "This pitch has faded.")
export const FADED_WORDS = {
  title: "This pitch has faded.",
  text: "No games here for 90 days. Its games are kept, but no new game starts here. Start a pitch of your own.",
};

// POST pitches' body (API.md "The pitch record"): a Quick Pitch is its name and scene
// alone; a lasting one its mode, a point only when nearby, a PIN only when given
export function pitchBody({
  quick,
  name,
  scene,
  mode,
  pin = null,
  point = null,
}) {
  if (quick) return { name, scene, quick: true };
  return {
    name,
    scene,
    mode,
    ...(mode === "nearby" && point
      ? { point: { lat: point.lat, lon: point.lon } }
      : {}),
    ...(pin ? { pin } : {}),
  };
}

// What the making card says when the api would not make the pitch (src/ui/make-pitch.js
// shows an error's `code` from FIND_WORDS.placeWords, or its own words)
export function makeError(err) {
  const code = err?.code;
  const e = new Error("make");
  e.code =
    code === "bad-name" || code === "bad-point" || code === "slow-down"
      ? code
      : code === "signed-out"
        ? "make-signed-out"
        : code === "bad-pin"
          ? "bad-pin"
          : "make-failed";
  // a typed name's refusal keeps the api's why, suggestions and picker (API.md "Typed
  // names"): the card says them under the name
  if (code === "bad-name" && err?.body && typeof err.body === "object")
    e.body = err.body;
  return e;
}

export function startPitch(env) {
  const p = new Pitch(env);
  p.begin();
  return p;
}

// A fresh background practice can use only a scene its engine offers. A
// previously stored preference is separate from the shared lobby document:
// preserve that document so the host can see and replace a retired choice.
function previewOptions(options, mm) {
  const id = sceneId(options.scene);
  const choices = engineConstants(mm).MATCH_OPTIONS.find(
    ([key]) => key === "scene",
  )?.[2];
  return {
    surface: options.surface,
    scene: choices?.some(([value]) => value === id) ? id : "day",
  };
}

// Asking again for a pitch's games while a result is being verified (lookAgainForResults)
export const RESULT_LOOK_MS = 5000;
export const RESULT_LOOKS = 12;

export class Pitch {
  // env: { game, cards, ui, config, code, home, pitchUrl, apiUrl, sheet?, menu?,
  //        engines?, observe?, togoOff?, WebSocket?, fetch? }
  // pitchUrl: the pitch server (wss://...); apiUrl: the api over HTTPS (kept replays,
  //   shares), "/api" on the site
  // observe: /p/<code>?observe=1, an observer (docs/OBSERVER.md): joins to watch,
  //   never takes a side, the computer or the host, and never writes the document
  // pitches: socialOn("pitches") (2.1, docs/MULTIPLAYER.md "Finding a game"): join with
  //   protocol revision 3 and the signed-in player's card, show the others' cards and
  //   the bot mark, follow a house pitch's `{ t: "house", go }`, and the pitch's place
  //   and WATCH THIS PITCH in the lobby
  // accountUrl: the page's own /api, with the sign-in cookie (the card token, the
  //   place, the watch list); accounts: accounts are on here (socialOn("accounts"))
  // signIn: () => Promise<boolean>, the sign-in sheet; a guest signs in before making a
  //   pitch (3.0)
  // sheet: () => void, opens the score sheet of the Game's engine
  // engines: the page's carried engines (src/engine/registry.js); a finished match is
  //   looked back at (its replay, its score sheet) with its own when carried
  //   (docs/ENGINES.md). Without it, the Game's engine.
  constructor(env) {
    Object.assign(this, env);
    // a link that skips the PIN (src/ui/share-pitch.js): its digits are taken once,
    // and out of the address at once, so they are never kept, copied or shared on
    this.linkPin = pinInHash(globalThis.location?.hash);
    if (this.linkPin)
      try {
        history.replaceState(
          history.state,
          "",
          location.pathname + location.search,
        );
      } catch {
        // the digits stay in this tab's address; they still go only to the pitch
      }
    // the page's newest engine, the Game's at the start: the lobby, practice behind it,
    // and a match this browser may not play are drawn from it (docs/ENGINES.md)
    this.newestEngine = env.game?.engine ?? null;
    this.matchMm = undefined; // the running match's major.minor, when this page plays it
    this.engineWait = null; // a match's engine loading: the pitch's news waits for it
    this.engineFailed = null; // a match's engine that did not load
    this.mode = "lobby"; // lobby | match | replay | gone | sealed
    this.sealed = null; // a shared match's kept replay (showSealed)
    this.sealedJoin = false; // showSealed for an observer at a wiped pitch: JOIN THIS PITCH
    this.replay = null; // the replay player while one plays (src/replay/player.js)
    this.replayFrom = null; // the mode to go back to
    this.arrivedOver = null; // the match number this browser first saw finished
    this.lastReplay = null; // the pitch's kept replay, for the lobby
    this.keptBefore = false; // the api kept a match from before the live pitch was wiped
    this.local = { n: null, seq: 0 }; // the match and action this browser holds
    this.head = null; // { seq, h }: the newest action this browser knows was committed
    this.match = null; // the match header (players, cpu, host, engine), for the seats
    this.meta = null; // the match's start info, what its replay needs besides the log
    this.acts = null; // the match's log as seen here ([{ a, h, ts }]), null when not whole
    this.h0 = null; // the hash at the match's start
    this.overSnap = null; // the snapshot a finished match ended on
    this.queue = []; // remote actions waiting for a playback (or their aim) to end
    this.stale = false; // the pitch's news was missed (a replay, an engine loading)
    // engine 1.5.0's checks (docs/MULTIPLAYER.md "Checked move by move"): the match is
    // out of step ({ why, refused, seq, from }) once an action another member sent is
    // refused or the match cannot be made again from the pitch's log; it then stays on
    // the last good state and this browser sends nothing more for it
    this.outOfStep = null;
    // a head offered by the pitch, waiting for the match's log to make it again
    // (rebuildMatch): { m, tries, timer }
    this.rebuildWait = null;
    // a rebuild computed in slices, until it completes (rebuildMatch; engine 1.7.0)
    this.rebuilding = null;
    this.control = null;
    this.lastShout = 0;
    this.watchNoteUntil = 0;
    this.observe = !!env.observe;
    this.aimOut = new AimSender();
    this.aimIn = new AimBuffer();
    this.view = null; // the watcher's view (src/ui/watch-view.js), made when first needed
    this.log = []; // what happened, for the test hook and debugging
  }

  get you() {
    return this.room?.you;
  }

  // our own actions the pitch has not answered yet
  get pending() {
    return this.room?.pending.length ?? 0;
  }

  // the api calls' options (src/net/api.js): a test's fetch when it gave one
  apiOpts() {
    return { url: this.apiUrl, ...(this.fetch ? { fetch: this.fetch } : {}) };
  }

  // ---------- starting ----------

  async begin() {
    const { game, cards } = this;
    const kept = prefs.get("pitchOptions", {});
    game.newPractice(previewOptions(kept));
    if (!PITCH_CODE.test(this.code))
      return this.joinFailed(new PitchError("bad-pitch"));
    // 3.0, the pitch record: START A PITCH (/p/?make=1) asks the making card's choices
    // first, the api makes the pitch and its code, and this page joins that code
    // (docs/MULTIPLAYER.md "Making a pitch")
    if (this.recordMaking()) {
      if (!(await this.makeRecord())) return;
    }
    // the device's name (src/game/player-name.js): a generated one, kept on the device
    this.names = game.names;
    const name = game.playerName;
    this.name = name;
    // the engines this page plays a pitch on, newest first: the newest and each live
    // older engine, so a player whose client is a minor behind (the App Store's
    // iPhone) still shares one (docs/ENGINES.md). An older engine kept for replays
    // alone is for looking back at its matches, never for a new one, so it is not
    // announced.
    this.carries = this.engines?.live?.() ?? [this.engines?.newest ?? ENGINE];
    this.buildHud();
    // A shared link is immutable. A player join itself can publish an opening,
    // so resolve a configured replay service before creating a socket.
    if (this.apiUrl) {
      const close = cards.notice({
        kicker: `PITCH ${this.code}`,
        title: "Opening pitch…",
        actions: [["HOME", this.home]],
        test: "pitch-lookup",
      });
      try {
        this.keptBeforeJoin = await lookupReplay({
          ...this.apiOpts(),
          code: this.code,
        });
      } catch (err) {
        return this.joinFailed(
          new PitchError(err.code === "bad-pitch" ? "bad-pitch" : "lookup"),
        );
      } finally {
        close();
      }
      if (this.mode === "gone") return;
      const kept = this.keptBeforeJoin;
      if (kept?.pitch !== this.code || typeof kept.sealed !== "boolean")
        return this.joinFailed(new PitchError("lookup"));
      if (kept.sealed) return this.showSealed();
    }
    if (!this.pitchUrl) {
      cards.notice({
        kicker: `PITCH ${this.code}`,
        title: "No pitches here",
        text: bot(
          "This copy of the game has no pitch server, so friends cannot join this pitch. You can still play the computer.",
        ),
        actions: [
          [bot("PLAY THE COMPUTER"), () => this.solo(), "go"],
          ["HOME", this.home],
        ],
        test: "no-rooms",
      });
      return;
    }
    // 2.1: the signed-in player's card, asked for before the join (a moment at most);
    // a watcher's too (3.0: a signed-in watcher shows by their card in the Watching
    // list and the Crowd; the pitch server reads a card on any role's join and gives a
    // watcher no seat for it, PROTOCOL.md 3b)
    let cardName = null;
    if (this.pitches && this.accountUrl) {
      this.finding = findingApi({
        base: this.accountUrl,
        ...(this.fetch ? { fetch: this.fetch } : {}),
      });
      if (this.accounts) {
        this.cardKeep = cardKeeper({ api: this.finding });
        const token = await Promise.race([
          this.cardKeep.ensure(),
          new Promise((done) => setTimeout(() => done(null), tune.cardWaitMs)),
        ]);
        cardName = cardPayload(token)?.name ?? null;
      }
    }
    // a signed-in player is their card's name on the pitch, typed (3.0) or made; the
    // device's name is a guest's
    this.cardName = cardName;
    if (this.cardKeep) {
      // a card that came after the wait: the pitch is joined again with it (cardCame)
      if (!cardName)
        this.cardKeep.ensure().then(
          (t) => this.cardCame(t),
          () => {},
        );
      // a profile made, saved or signed out of in Settings while here (Codex on #395):
      // a new card, and the lobby's and welcome's name with it
      this.stopProfile = onProfile(() => this.profileChanged());
    }
    this.startEmotes();
    try {
      this.room = connect({
        url: this.pitchUrl,
        // the PIN this page made the pitch with: the maker's first join carries it
        // like anyone's (PROTOCOL.md 4d)
        pin: this.madePin ?? null,
        // revision 3 and the card while the `pitches` switch is on; else revision 2,
        // exactly as before (PROTOCOL.md section 3b)
        rev: this.pitches ? REVISION_CARDS : REVISION,
        card: () => this.cardKeep?.get() ?? null,
        // emotes (3.0): the join says `emotes: 1` while this page shows them
        emotes: () => this.emotesOn(),
        pitch: this.code,
        // who this browser is on this pitch: the member id and the key the pitch gave
        // it (PROTOCOL.md section 3a), kept per pitch; an observer is a member of its
        // own, never this browser's player
        identity: pitchIdentity(this.code, {
          role: this.observe ? "observer" : "player",
        }),
        role: this.observe ? "observer" : "player",
        // engine and engines: what this page carries, the newest until it knows the
        // pitch (the engine's docs/ROOM.md "Speaking down"; Pitch.speak)
        // and the person's throw (engine 1.3 on), left out at Standard as the engine
        // leaves it out
        // in classic words until the pitch is known to be all 2.1 (pitch-names.js)
        me: {
          // a signed-in player is their card's name on the pitch (PROTOCOL.md 3b), in
          // classic words until the pitch is known to be all 2.1 (pitch-names.js)
          name: (this.sentName = this.names.classic(
            "player",
            this.ownName(name),
          )),
          level: game.level,
          ...throwEntry(game.throwLevel),
          ...this.announcement(null),
        },
        ...(this.WebSocket ? { WebSocket: this.WebSocket } : {}),
      });
    } catch (err) {
      this.joinFailed(err);
      return;
    }
    const room = this.room;

    this.lobby = this.observe
      ? new WatchCard(
          cards,
          game,
          {
            replay: () => this.lastReplay && this.watch(this.lastReplay),
            join: () => this.joinPitch(),
            home: this.home,
          },
          { code: this.code },
        )
      : new Lobby(
          cards,
          game,
          {
            name: (t) => this.setName(t),
            // the name row's SETTINGS: a guest's name changes there (Jamie, 2026-12-10)
            settings: this.menu ? () => this.menu.settingsAlone() : null,
            teamName: (side, t) => this.setTeamName(side, t),
            team: (side) => this.pickTeam(side),
            addComputer: (side, level) => this.addSeat(side, level),
            seatLevel: (id, level) => this.seatLevel(id, level),
            // the host's MOVE TO on a player's card (the LSeatPerson board)
            moveMember: (id, side) => this.moveMember(id, side),
            // VIEW PROFILE on a player's card
            view: (id) => this.viewPlayer(id),
            // READY on everyone's but the host's (me.ready, PROTOCOL.md "me")
            ready: (on) => this.setReady(on),
            // the host's Shuffle teams and Sides (the LMenu and LOptions boards)
            shuffle: () => this.shuffleTeams(),
            sides: (n) => this.setSides(n),
            mute: (id, on) => this.setMuted(id, on),
            // the head's picture: the pitch's card (src/ui/pitch-card.js)
            pitchCard: () => this.openCard(),
            root: () => this.ui,
            moveSeat: (id, side, index, how) =>
              this.moveSeat(id, side, index, how),
            removeSeat: (id) => this.removeSeat(id),
            option: (k, v) => this.setOption(k, v),
            // the owner changes the pitch's scene (3.0, server 32)
            scene: (choices, value) => this.pickScene(choices, value),
            // hollers between games (the Hollers board): never an observer's
            holler: this.observe ? null : (item) => this.shout(item),
            start: () => this.start(),
            kick: (id) => this.askKick(id),
            share: () => this.share(),
            replay: () => this.lastReplay && this.watch(this.lastReplay),
            home: this.home,
          },
          // signed in with a profile, its name, with no picker (Jamie, 2026-12-10)
          { code: this.code, name, profile: this.cardName },
        );

    // a change of name in MENU (or the first one typed in the lobby): the pitch hears it
    this.stopName = game.onPlayerName((v) => this.nameChanged(v));
    // a change of throw (Settings, the lobby): the pitch hears it as me.throw
    this.stopThrow = game.onThrowLevel((t) => this.throwChanged(t));

    game.seat = this.seatFor({ sides: [], cpu: false });
    game.onAction = (a, snap, hash) => this.onAction(a, snap, hash);
    game.onNeed = (need) => this.onNeed(need);
    game.whoActs = (need) => this.who(need);
    game.remoteFeed = () => this.remoteAim();
    // how many actions others made wait behind the one playing (a watcher catches up)
    game.backlogOf = () => this.queue.length;
    game.onRelease = (pre) => this.castRelease(pre);
    // a blind baton's reveal, kept on the device with the match (keepBlind)
    game.onBlindKept = (kept) => this.keepBlind(kept);
    cards.who = (need) => this.who(need);

    room.on("status", () => this.onStatus());
    room.on("state", (e) => this.onState(e));
    room.on("members", () => this.onMembers());
    room.on("left", () => this.pruneLater());
    room.on("doc", (e) => this.onDoc(e));
    room.on("start", (e) => this.onStart(e));
    room.on("acts", (acts) => this.onActs(acts));
    // revision 2: the match's start and log, after a full state (rebuildMatch)
    room.on("log", () => this.onLog());
    room.on("ok", (e) => this.onOk(e));
    room.on("refused", (e) => this.onRefused(e));
    room.on("cast", (e) => this.onCast(e));
    room.on("emote", (e) => this.onEmote(e));
    room.on("error", (e) => {
      this.note("pitch", e.code);
      // an emote refused (PROTOCOL.md section 5 "emote"): nothing said; one the card
      // does not own (bought since it was made) or no card: a new card, joined again
      if (e.re === "emote") {
        if (e.code === "not-owned" || e.code === "no-card")
          this.emoteCardAgain();
        return;
      }
      // a change the pitch holds to its record (3.0): this pitch is fixed
      if (e.code === "fixed" && !this.fixed) {
        this.fixed = true;
        this.renderLobby();
      }
      // a watcher's holler refused: this pitch takes none from the crowd (its
      // CROWD_HOLLERS is off), so no HOLLER here
      if (e.code === "observer" && e.re === "cast" && this.observe) {
        this.crowdRefused = true;
        this.holler?.hide(true);
        this.momentRow?.hide();
      }
    });
    // 2.1: a busy house copy sends this player on to the next (PROTOCOL.md 4b)
    room.on("house", ({ go }) => this.toHouseCopy(go));
    room.on("card", (c) => this.onCard(c));
    // the PIN (2.1.2, PROTOCOL.md 4c): asked for before a new member is made; whether
    // the pitch has one
    room.on("pin-ask", (a) => this.askPin(a));
    // the digits this device set are forgotten once the pitch has none, or another
    // member (a host after this one) set a new PIN
    room.on("pin", ({ on, by }) => {
      if (!on || (by && by !== this.room?.you)) this.pinDigits = null;
      this.pinUi?.update();
    });
    room.on("failed", (err) => {
      if (this.ready) this.joinFailed(err);
    });

    // a device that has never played sees the welcome first, on a pitch someone else
    // made (onReady takes it away for the host of a new pitch)
    this.welcoming = !this.observe && firstVisit(prefs);
    if (this.welcoming) this.showWelcome();
    else this.lobby.show();
    this.renderLobby();
    room.ready.then(
      () => this.onReady(),
      (err) => this.joinFailed(err),
    );
    this.stuckTimer = setTimeout(() => {
      if (room.status === "connecting")
        this.lobby.say("Still trying to reach the pitch...");
    }, tune.stuckMs);
    this.timer = setInterval(() => this.tick(), tune.tickMs);
    this.aimTimer = setInterval(() => this.castAim(), tune.aimMs);
  }

  async onReady() {
    clearTimeout(this.stuckTimer);
    this.closePinGate();
    const room = this.room;
    if (this.lobby.noteText?.startsWith("Still trying")) this.lobby.say("");
    // An empty live pitch may still have a kept replay from an earlier game.
    if (room.v === 0 && !room.match) {
      // a finished pitch left empty for 30 days is wiped while the api keeps its
      // record a year: the lobby still offers that match (lookForReplay), or past
      // its 28 days says how it ended. The api answers every well formed code,
      // `replay: null` when it keeps none.
      this.keptBefore =
        !!this.keptBeforeJoin?.replay || this.keptBeforeJoin?.expired === true;
      const players = room.members.filter(
        (m) => m.connected && m.role !== "observer",
      );
      if (this.observe && players.length === 0) return this.nothingToWatch();
    }
    this.ready = true;
    // a pitch this page made through the api (makeRecord) is new here whatever the
    // pitch server wrote into its lobby first
    const fresh = room.v === 0 || !!this.madeWith;
    // the counts (docs/ANALYTICS.md): how this page came to the pitch, and its lobby
    counter().action(
      this.observe
        ? "pitch_watched"
        : room.isHost() && fresh
          ? "pitch_created"
          : "pitch_joined",
    );
    if (this.mode === "lobby") counter().screen("/online/lobby");
    // the host who made this pitch goes straight to the lobby
    if (this.welcoming && room.isHost() && fresh) this.endWelcome();
    // the host's own options go in on a new pitch, and OPEN from the web game's page
    // (/p/<code>?open=1) makes it an open game
    if (!this.observe && room.isHost() && fresh) {
      const saved = prefs.get("pitchOptions", {});
      const o = cleanOptions(saved);
      // the computer's level (engine 0.9 on): cleanOptions knows only the five, and
      // an engine before 0.9 ignores it
      // (a kept Kid is Beginner: Kid is gone, src/game/kid-mode.js)
      if (LEVELS.includes(saved?.computer) || saved?.computer === KID)
        o.computer = levelShown(saved.computer);
      // and the scene the host last picked, always named (engine 0.14: the scene
      // decides the surface and set, so a kept surface may come back changed)
      o.scene = previewOptions(saved).scene;
      if (saved?.surface === "grid") o.surface = "grid";
      // the throw to go (engine 1.4): on unless the host last turned it off
      if (this.takesTogo())
        o.togo = this.togoOff || saved?.togo === "off" ? "off" : "on";
      // no best of (2.1.2: every START is one game): a length kept from before is left
      // out, so a new pitch is one game at a time
      // ?open=1 (an older link from the web game's page) starts the card on Open
      const open = new URLSearchParams(location.search).get("open") === "1";
      // the document as made: the game's options, then the pitch's own fields. Engine
      // 3.0 writes the pitch's with setPitch (scene, who can join, name); an older
      // engine with the scene in setOptions, setAccess and the name. Who can join is
      // written both ways: a retry after a failed Open write must land on Invite only.
      const made = ({ scene, open, name, tag = null }) =>
        this.write((doc) => {
          let d = setOptions(doc, gameOptions(o, scene)) ?? lobbyOf(doc);
          if (pitchFixed())
            return (
              setPitch(d, {
                scene,
                open: !!open,
                name: name ?? null,
                // its tag (engine 3.0.2 writes it once), as the record has it
                ...(tag ? { tag } : {}),
              }) ?? d
            );
          d = setAccess(d, !!open) ?? d;
          return name ? (withPitchName(d, name) ?? d) : d;
        });
      // Making a pitch (2.1.2; Jamie, 2026-12-10): its scene, who can find it and a PIN
      // are asked once, here, and stay with the pitch (src/ui/make-pitch.js). A local
      // test not about it makes the pitch as before (the `testMakePitch` pref).
      // made through the api (makeRecord): the pitch server wrote its scene, name and
      // who can find it from the record; this page writes the game's options and lets
      // setPitch settle the scene's surface, set and wind. The same fields as the
      // record, so nothing is refused `fixed`.
      if (this.madeWith) {
        const m = this.madeWith;
        this.madeWith = null;
        made(m);
      } else if (this.fixed) {
        // a 3.0 pitch (it refused a change `fixed`), its lobby not yet written: nothing
        // of the pitch's own is this page's to write
      } else if (!this.makeOff && !room.doc?.house) {
        this.renderLobby();
        this.mountFinding();
        return this.showMaking({ options: o, open, made });
      } else made({ scene: o.scene, open, name: null });
    }
    this.renderLobby();
    this.lookForReplay();
    this.mountFinding();
  }

  // ---------- making a pitch (2.1.2, src/ui/make-pitch.js) ----------

  // 3.0, the pitch record (API.md "The pitch record"): START A PITCH comes as
  // /p/<any code>?make=1, and while the `pitches` and `accounts` switches are on and the
  // newest engine fixes a pitch's fields, the making card comes before any join and the
  // api makes the pitch. Otherwise the card is shown over the new pitch, as in 2.1.2.
  recordMaking() {
    return (
      !this.observe &&
      !!this.pitches &&
      !!this.accounts &&
      !!this.signIn &&
      !!this.accountUrl &&
      !!this.pitchUrl &&
      pitchFixed() &&
      new URLSearchParams(location.search).get("make") === "1"
    );
  }

  // The making card before the pitch exists: MAKE THE PITCH asks the api for it
  // (POST pitches: a lasting pitch signed in, a Quick Pitch as a guest), then this page
  // takes its code. Resolves true once made; CANCEL goes home.
  makeRecord() {
    const saved = prefs.get("pitchOptions", {});
    const scene = previewOptions(saved).scene;
    const open = new URLSearchParams(location.search).get("open") === "1";
    return new Promise((resolve) =>
      this.showRecordCard({ scene, open, resolve }),
    );
  }

  async showRecordCard({ scene, open, resolve }) {
    const api = findingApi({
      base: this.accountUrl,
      ...(this.fetch ? { fetch: this.fetch } : {}),
    });
    const account = accountApi({
      base: this.accountUrl,
      ...(this.fetch ? { fetch: this.fetch } : {}),
    });
    let choices;
    try {
      choices = optionRows(sceneId(scene)).rows.find(
        ([k]) => k === "scene",
      )?.[2];
    } catch {
      choices = null;
    }
    choices ??= [[sceneId(scene), sceneName(sceneId(scene))]];
    let signedIn = false;
    try {
      signedIn = !!(await account.me());
    } catch {
      signedIn = false;
    }
    if (this.mode !== "lobby") return;
    const card = makePitchCard({
      choices,
      scene: sceneId(scene),
      mode: open ? "open" : "invite",
      game: this.game,
      nearby: true,
      signedIn,
      pin: true,
      // a guest makes a Quick Pitch, or signs in here for a lasting one: the card
      // comes back, signed in, on the scene picked
      onSignIn: async (sc) => {
        if (!(await this.signIn())) return false;
        if (this.mode !== "lobby") return true;
        closeCard();
        await this.showRecordCard({ scene: sc, open, resolve });
        return true;
      },
      // 3.0: a lasting pitch's maker may type its name (the api judges it), or leave
      // it empty and the pitch goes by its tag; nothing is spun (Jamie, 2026-12-10)
      typed: namesOn() && socialOn("typedNames"),
      // this.names is set only after the record is made: the game's own door
      names: this.game.names,
      places: account,
      onPreview: (sc) => this.game.showScene?.(sc),
      onCancel: () => this.home(),
      onMake: async ({ scene: sc, mode, name, pin, point }) => {
        // a typed name, or none: the pitch goes by its tag (a Quick Pitch has none)
        const pitchName = !signedIn ? null : (name ?? null);
        const quick = !signedIn;
        const body = pitchBody({
          quick,
          name: pitchName,
          scene: sc,
          mode,
          pin,
          point,
        });
        let rec;
        try {
          rec = await api.makePitch(body);
        } catch (err) {
          throw makeError(err);
        }
        if (!PITCH_CODE.test(rec?.code ?? "")) throw makeError(null);
        // the scene this maker picks first next time
        prefs.set("pitchOptions", {
          ...prefs.get("pitchOptions", {}),
          scene: sc,
        });
        this.takeCode(rec.code);
        this.fixed = true;
        this.madePin = quick ? null : pin || null;
        this.pinDigits = this.madePin;
        this.madeWith = {
          scene: typeof rec.scene === "string" ? rec.scene : sc,
          open: typeof rec.open === "boolean" ? rec.open : mode !== "invite",
          name: typeof rec.name === "string" ? rec.name : null,
          tag: typeof rec.tag === "string" ? rec.tag : null,
        };
        closeCard();
        resolve(true);
      },
    });
    const closeCard = this.cards.show(card.el, this.game, {
      onClose: () => card.close(),
    });
  }

  // The api's code becomes this page's: its address, /p/<code>, without make= and open=
  takeCode(code) {
    this.code = code;
    try {
      const q = new URLSearchParams(location.search);
      q.delete("make");
      q.delete("open");
      const rest = q.toString();
      history.replaceState(
        history.state,
        "",
        `/p/${code}${rest ? `?${rest}` : ""}${location.hash}`,
      );
    } catch {
      // a page that cannot change its address keeps the old one; the pitch is the same
    }
  }

  // The card over a new pitch's lobby, for its maker. MAKE THE PITCH lists it first
  // (Open, nearby: the place, from the maker's proof), then writes the document (the
  // scene, open or invite only, the name), then the PIN; a refused listing leaves the
  // card up and nothing written. A guest's card makes a Quick Pitch (3.0): the scene
  // only, Invite only, unless they sign in on it. The choices go into the document and
  // the pitch server as today; the api's pitch record (a later step) takes them from
  // the same onMake.
  async showMaking({ options, open, made }) {
    const room = this.room;
    // the lobby waits under the card: nothing shows it until the pitch is made
    this.lobby.held = true;
    this.lobby.hide();
    let choices;
    try {
      choices = optionRows(sceneId(options.scene)).rows.find(
        ([k]) => k === "scene",
      )?.[2];
    } catch {
      choices = null;
    }
    choices ??= [[sceneId(options.scene), sceneName(sceneId(options.scene))]];
    let signedIn = false;
    const nearby = !!(this.pitches && this.finding);
    if (this.accounts) {
      try {
        signedIn = !!(await accountApi({
          base: this.accountUrl,
          ...(this.fetch ? { fetch: this.fetch } : {}),
        }).me());
      } catch {
        signedIn = false;
      }
    }
    if (this.mode !== "lobby" || this.room !== room) return;
    // a place this card listed (Open, nearby) whose pitch was not yet made
    let listedAs = null;
    const card = makePitchCard({
      choices,
      scene: sceneId(options.scene),
      mode: open ? "open" : "invite",
      game: this.game,
      nearby,
      signedIn,
      // a PIN is set only over revision 3 (PROTOCOL.md 4c): with the pitches switch off
      // this page joins with 2, so the card offers none
      pin: (room.rev ?? 0) >= REVISION_CARDS,
      // 3.0 (Jamie, 2026-12-10): a guest starts a Quick Pitch (Invite only, no PIN, never
      // listed) or signs in here for a lasting one; the card comes back, signed in, on
      // the scene picked
      onSignIn:
        this.accounts && this.signIn
          ? async (scene) => {
              if (!(await this.signIn())) return false;
              if (this.mode !== "lobby" || this.room !== room) return true;
              closeCard();
              this.making = null;
              // the pitch knows a member's account only from its join: ask for the
              // card again and join with it, before anything is written
              await this.joinSignedIn(room);
              if (this.mode !== "lobby" || this.room !== room) return true;
              // the pitch's panel was drawn signed out (FOLLOW): draw it again
              if (this.findingOn) {
                this.findingOn = false;
                await this.mountFinding();
              }
              await this.showMaking({
                options: { ...options, scene },
                open,
                made,
              });
              return true;
            }
          : null,
      // no name on this card: nothing is spun (Jamie, 2026-12-10), and a pitch made
      // here before 3.0's record takes no typed one
      places: accountApi({
        base: this.accountUrl,
        ...(this.fetch ? { fetch: this.fetch } : {}),
      }),
      onPreview: (scene) => this.game.showScene?.(scene),
      onCancel: () => this.home(),
      onMake: async ({ scene, mode, name, pin, point }) => {
        const place = async (p, listed) =>
          this.finding.setPlace(this.code, {
            ...p,
            listed,
            proof: await makerProof(this.code, room.key ?? null),
          });
        if (mode === "nearby") {
          // a listing from before 3.0 needs a name the game makes (PUT place): one
          // spun from the scene's words, which no list shows (the api answers it as
          // none) and the document never keeps
          const listed =
            name ??
            spinPitchName(sceneId(scene), Math.floor(Math.random() * 2 ** 31))
              ?.name ??
            null;
          await place({ name: listed, scene, point }, true);
          listedAs = { name: listed, scene, point };
        } else if (listedAs) {
          // an earlier try listed it, then failed: this pitch is not nearby
          await place(listedAs, false);
          listedAs = null;
        }
        const ok = await made({ scene, open: mode !== "invite", name });
        // the document was not written: nothing stays listed for a pitch not made
        if (!ok && listedAs) {
          try {
            await place(listedAs, false);
            listedAs = null;
          } catch {
            // kept in listedAs: the next try unlists it first
          }
        }
        // the scene this host picks first next time, as the lobby kept it before
        if (ok)
          prefs.set("pitchOptions", {
            ...prefs.get("pitchOptions", {}),
            scene,
          });
        if (!ok) {
          const err = new Error("access");
          err.code = "access";
          throw err;
        }
        if (pin) this.setPin(pin);
        closeCard();
        this.making = null;
        this.lobby.held = false;
        this.lobby.show();
        this.renderLobby();
        this.loadOwned();
        this.lookForReplay();
      },
    });
    const closeCard = this.cards.show(card.el, this.game, {
      onClose: () => card.close(),
    });
    this.making = { close: closeCard };
  }

  // Signed in while on the pitch (the making card): the card token kept while signed
  // out is renewed and the pitch joined again with it, so the games played here carry
  // the account (PROTOCOL.md 3b). Waits, a few seconds at most, for the new connection's
  // `joined` (rejoin() leaves the status "open" while its new socket connects).
  async joinSignedIn(room) {
    if (!this.cardKeep || !this.pitches) return;
    let token = null;
    try {
      token = await this.cardKeep.renew();
    } catch {
      token = null;
    }
    if (!token || this.room !== room) return;
    room.rejoin();
    for (let i = 0; i < 40 && !(room.joined && room.status === "open"); i++)
      await new Promise((r) => setTimeout(r, 100));
  }

  // ---------- finding a game (2.1, while socialOn("pitches")) ----------

  // A house copy that would make this player wait named the next: the page opens it,
  // with the same name and options, and nothing else is said (PROTOCOL.md 4b).
  toHouseCopy(go) {
    if (this.wentOn || !PITCH_CODE.test(go ?? "")) return;
    this.wentOn = true;
    clearTimeout(this.stuckTimer);
    clearInterval(this.timer);
    clearInterval(this.aimTimer);
    this.mode = "gone";
    this.note("house-copy", go);
    const u = new URL(location.href);
    u.pathname = `/p/${go}`;
    goTo(u.toString());
  }

  // The card's name, everywhere this page shows the player's own (the lobby's and the
  // welcome card's You row, ownName and what is sent as me.name).
  setCardName(n) {
    this.cardName = n;
    this.lobby?.setProfile?.(n);
    this.welcome?.setProfile?.(n);
    this.shownCache = null;
    this.sayName();
    if (this.mode === "lobby") this.renderLobby();
  }

  // The card asked for at the join came after the wait (tune.cardWaitMs): its name, and
  // the pitch joined again with it, so the others see the card and its games carry the
  // account.
  cardCame(token) {
    const n = cardPayload(token)?.name ?? null;
    if (!n || n === this.cardName || this.wentOn) return;
    this.setCardName(n);
    this.room?.rejoin();
  }

  // The profile changed in Settings (src/game/profile.js): signed in, a new profile, a
  // name saved, or signed out. A fresh card (none when signed out) and the pitch joined
  // again with it.
  async profileChanged() {
    if (!this.cardKeep) return;
    // the page's first ask for the profile (main.js loadProfileOnce) naming the card
    // this pitch already joined with: nothing changed
    if (profileName() === this.cardName && this.cardKeep.get()) return;
    let token = null;
    try {
      token = await this.cardKeep.renew();
    } catch {
      token = null;
    }
    this.setCardName(cardPayload(token)?.name ?? null);
    this.room?.rejoin();
    // signed in, out or as someone else: whether this account owns the pitch (Codex
    // on #411)
    this.loadOwned();
    // and its emotes for the picker, none of the last account's kept
    this.emoteMine = null;
    this.loadEmoteMine();
  }

  // joined's answer about the card: one that ran out is asked for again, once, and the
  // player joins again with it; any other refusal leaves them a guest on this pitch.
  async onCard(c) {
    this.note("card", c?.taken ? "taken" : (c?.why ?? "?"));
    if (c?.taken || c?.why !== "expired" || this.cardRenewed || !this.cardKeep)
      return;
    this.cardRenewed = true;
    const token = await this.cardKeep.renew();
    if (token) this.room?.rejoin();
  }

  // A member's card as the lobby shows it: { king, country } or null; the lobby draws
  // the avatar (`king`, src/ui/art.js) before the name, not its words (3.0).
  cardShown(id) {
    const c = cardOf(this.room?.members.find((m) => m.id === id));
    if (!c) return null;
    return { king: c.king ?? null, country: c.country ?? null };
  }

  // The picture beside a name where a player acts (src/ui/art.js faceImg, Throwing
  // Wood 3.0): { card } a signed-in member's, { bot: level } a bot seat's, {} a guest's
  // grey mark. A match keeps each of its players' as it was at START (takeFaces), so
  // one who drops keeps theirs to the winner card. Only while socialOn("pitches").
  faceOf(id, level = null) {
    if (!this.pitches || !id) return null;
    return this.liveFace(id, level) ?? this.faces?.get(id) ?? {};
  }

  liveFace(id, level = null) {
    if (isSeat(id))
      return {
        bot:
          level ??
          this.room?.doc?.computers?.[id]?.level ??
          this.botLevel() ??
          "club",
      };
    const card = cardOf(this.room?.members.find((m) => m.id === id));
    return card ? { card } : null;
  }

  // Each player's picture as the match starts, by `match.players` id.
  takeFaces(match) {
    this.faces = new Map();
    for (const side of ["A", "B"])
      for (const p of match?.players?.[side] ?? [])
        if (typeof p?.id === "string")
          this.faces.set(p.id, this.liveFace(p.id, p.level ?? null) ?? {});
  }

  // The picture of whoever the whose-turn line names (whoWords), for the header and that
  // line: the thrower's (YOUR THROW FOR them on this browser), the one throwing for them
  // when they are away (the engine's shownActor: a teammate or the host), a bot's, or
  // the one player of a side that raises or places; none for a side of several that
  // acts together. With owner, the thrower's own picture even when someone throws for
  // them: the header and the moment row name the throw's owner (Session:railName).
  actorFace(need, { owner = false } = {}) {
    if (!this.pitches || this.mode !== "match" || !need) return null;
    if (need.kind === "over" || need.kind === "togo") return null;
    const th = need.kind === "throw" ? need.setup?.thrower : null;
    const ctx = this.ctx();
    if (th?.cpu || need.cpu || ctx.cpu === need.side)
      return { bot: th?.level ?? this.botLevel() ?? "club" };
    if (th?.key) {
      const mine = owner || (!this.refused && mayAct(need, ctx, this.you));
      const actor = mine ? null : shownActor(need, ctx);
      return actor && actor !== "cpu" && actor !== th.key
        ? this.faceOf(actor)
        : this.faceOf(th.key, th.level ?? null);
    }
    const actor = shownActor(need, ctx);
    if (!actor) return null;
    if (actor === "cpu") return { bot: this.botLevel() ?? "club" };
    if (need.kind !== "throw" && ctx.players[need.side]?.length > 1)
      return null;
    return this.faceOf(actor);
  }

  // the avatars' scene names, asked of the engine once
  kingNamesOf() {
    this.kingNames ??= (() => {
      try {
        return kingChoices(this.game.engine);
      } catch {
        return [];
      }
    })();
    return this.kingNames;
  }

  // A player's sheet (src/ui/player-sheet.js, the Player board): a member's card (their
  // whole profile behind VIEW PROFILE), a guest's, or a bot seat's. Everything on it is
  // what the pitch already shows of them (PROTOCOL.md 3b).
  openPlayer(id, { side = null, level = null, page = false } = {}) {
    this.playerSheet?.close();
    this.kingNamesOf();
    let list = null;
    try {
      list = this.game.engine.call("badges.list", {});
      if (!list?.badges) list = null;
    } catch {
      list = null;
    }
    // the served list when it is in (src/net/badge-list.js), on an engine with badges
    if (list) list = badgeList(list);
    const team = side === "A" || side === "B" ? side : null;
    let who;
    if (isSeat(id)) who = { kind: "bot", level: level ?? "club", team };
    else if (!this.pitches)
      who = { kind: "plain", name: this.lobbyNameOf(id), team };
    else {
      const card = cardOf(this.room?.members.find((m) => m.id === id));
      const name = this.lobbyNameOf(id);
      who = card
        ? { kind: "player", name, card, team }
        : { kind: "guest", name, team };
    }
    // the end card (the MatchEnd board: "Every face and name opens that player's
    // profile"): another account's Player page from their tag (the Identity board)
    if (
      page &&
      who.kind === "player" &&
      who.card?.tag &&
      id !== this.you &&
      this.finding?.lookup
    ) {
      this.playerSheet = openPlayer(this.ui, {
        tag: who.card.tag,
        api: this.finding,
        game: this.game,
      });
      return this.playerSheet;
    }
    // MUTE HOLLERS (the Hollers board): a person's, never a bot's or your own
    this.muted ??= new Set();
    const mute =
      who.kind !== "bot" && id !== this.you && this.hollersShown()
        ? {
            on: this.muted.has(id),
            set: (on) => (on ? this.muted.add(id) : this.muted.delete(id)),
          }
        : null;
    this.playerSheet = openPlayerSheet(this.ui, {
      who,
      list,
      sceneNames: this.kingNames,
      mute,
    });
    return this.playerSheet;
  }

  // The pitch's record (API.md "The pitch record") for the lobby's head: its mode, PIN,
  // whether it is a Quick Pitch, and whether this account owns it. Asked for everyone
  // since the 3.0 polish (the head says "Nearby · PIN"); the pitch's place and FOLLOW
  // moved to the pitch's card, behind the head's picture.
  async mountFinding() {
    if (!this.pitches || !this.finding || this.observe || this.findingOn)
      return;
    this.findingOn = true;
    let signedIn = false;
    if (this.accounts) {
      try {
        const acc = await accountApi({
          base: this.accountUrl,
          ...(this.fetch ? { fetch: this.fetch } : {}),
        }).me();
        signedIn = !!acc;
      } catch {
        signedIn = false;
      }
    }
    this.signedIn = signedIn;
    this.loadOwned();
  }

  // The head's picture: the pitch's card, while the pitch has a lasting record. The
  // lobby keeps the handle, so the card closes with the lobby (a match starting).
  openCard() {
    const rec = this.record;
    if (!rec || rec.quick || !this.finding) return null;
    return openPitchCard(this.ui, {
      code: this.code,
      api: this.finding,
      game: this.game,
      onChanged: () => this.loadOwned(),
    });
  }

  // What the lobby's head says (src/ui/lobby.js headFacts): the record's mode and PIN,
  // else the document's open; a house pitch's level; a Quick Pitch's own words.
  headOf() {
    const doc = this.room?.doc;
    const rec = this.record;
    const house = doc?.house?.level ?? null;
    const quick = !house && rec?.quick === true;
    const mode = house
      ? null
      : (rec?.mode ??
        (doc && lobbyOf(doc).open ? "open" : doc ? "invite" : null));
    return {
      mode,
      pin: !house && !quick && (rec?.pin === true || !!this.room?.pinOn),
      quick,
      house,
      card: !!rec && !quick && rec.faded == null,
      signedIn: !!this.signedIn || !!this.cardName,
      // the PIN's digits, to its owner only (the menu shows them, never changes them)
      pinCode:
        !house && !quick && rec?.mine === true
          ? (rec?.pinCode ?? this.pinDigits ?? null)
          : !house && !quick && this.room?.isHost?.()
            ? (this.pinDigits ?? null)
            : null,
      maker: rec?.maker?.name ?? null,
    };
  }

  // ---------- the owner's scene (3.0, server 32) ----------

  // Whether this account made the pitch (the record's `mine`): its owner may change
  // the scene, in the lobby between games (Jamie, 2026-12-11: "the owner of a pitch
  // should be able to change its scene."). Asked on arriving (the record also gives the
  // lobby's head its mode and Quick Pitch), and again whenever the account changes (profileChanged); only the newest answer counts.
  async loadOwned() {
    if (!this.finding || this.observe) return;
    const ask = (this.ownedAsk = (this.ownedAsk ?? 0) + 1);
    this.owned = null;
    this.askedRecord = false;
    this.renderLobby();
    let rec = null;
    try {
      rec = await this.finding.pitchRecord(this.code);
    } catch {
      rec = null;
    }
    if (ask !== this.ownedAsk) return;
    this.record = rec && typeof rec === "object" ? rec : null;
    this.owned =
      rec?.mine === true &&
      !rec.quick &&
      rec.faded == null &&
      Number.isSafeInteger(rec.made) &&
      rec.scene
        ? { scene: rec.scene }
        : null;
    this.catchUpScene();
    this.renderLobby();
  }

  // The record's scene is not the lobby's yet (the pitch read its record before the
  // owner changed it, as a pitch reads it at most once in 30 s): ask it to read again,
  // once a visit, never while a match is played.
  catchUpScene() {
    const doc = this.room?.doc;
    if (!this.owned || this.askedRecord || this.mode !== "lobby") return;
    if (!doc || doc.started || doc.settings?.scene === this.owned.scene) return;
    this.askedRecord = true;
    this.room.askRecord?.();
  }

  // CHANGE on the lobby's scene: the picker, then PUT pitch/<code>/scene, then the
  // pitch is asked to read its record again; the new scene comes as the pitch's `doc`.
  pickScene(choices, value) {
    if (!this.owned || this.mode !== "lobby" || this.room?.doc?.started) return;
    // the Pickers board's Change scene: a tap picks (the pitch behind shows it), DONE
    // keeps it, the scrim or Escape puts it back
    const pick = async (v) => {
      if (v == null) {
        this.lobby?.showScene?.();
        return;
      }
      if (v === value) return;
      const name = choices.find(([c]) => c === v)?.[1] ?? v;
      try {
        const rec = await this.finding.setScene(this.code, v);
        this.owned = { scene: rec?.scene ?? v };
        this.room?.askRecord?.();
        this.lobby?.say(SCENE_TEXT.changed(name));
      } catch (err) {
        this.lobby?.showScene?.();
        this.lobby?.say(
          err?.code === "not-owner"
            ? SCENE_TEXT.changeNotOwner
            : SCENE_TEXT.changeFailed,
        );
        if (err?.code === "not-owner" || err?.code === "faded") {
          this.owned = null;
          this.renderLobby();
        }
      }
    };
    const sheet = openScenePicker(this.ui, {
      choices,
      value,
      game: this.game,
      go: () => SCENE_TEXT.done,
      test: "lobby-scene-picker",
      onPreview: (v) => this.game.showScene?.(v),
      onPick: (v) => pick(v),
      onClose: (ok) => {
        if (!ok) pick(null);
      },
    });
    this.lobby?.sheet?.(sheet);
  }

  // VIEW PROFILE on a player's card in the lobby: their Player page from their tag (the
  // Identity board), else the profile from their card, or a guest's plain sheet.
  viewPlayer(id) {
    if (!id || isSeat(id)) return null;
    const card = cardOf(this.room?.members.find((m) => m.id === id));
    const sheet =
      card?.tag && id !== this.you && this.finding?.lookup
        ? openPlayer(this.ui, {
            tag: card.tag,
            api: this.finding,
            game: this.game,
          })
        : this.openPlayer(id, {
            side: this.room?.doc ? sideOf(this.room.doc, id) : null,
          });
    this.playerSheet = sheet;
    this.lobby?.sheet?.(sheet);
    return sheet;
  }

  // READY (the LGuest board): a member's own `me.ready`, which the pitch server merges
  // and relays as it does any field of `me` (PROTOCOL.md "me"); the host's lobby shows
  // it on the seat. Nothing waits on it: the host still starts the game. Off again when
  // the match starts or the member leaves their seat.
  setReady(on) {
    if (!this.room || this.mode !== "lobby") return;
    const now = !!this.room.me?.ready;
    if (!!on === now) return;
    this.room.setMe({ ready: on ? true : null });
    this.renderLobby();
  }

  // MUTE HOLLERS on a player's card: on this screen only
  setMuted(id, on) {
    this.muted ??= new Set();
    if (on) this.muted.add(id);
    else this.muted.delete(id);
    this.renderLobby();
  }

  // The host's Sides (the LOptions board): how many seats each side shows, 1, 2, 3 or
  // 6, kept as the document's own top-level `sides` (src/net/lobby.js setSides). Open
  // seats on a side someone sits on keep PLAY off until they are filled.
  async setSides(n) {
    if (!this.room?.isHost() || this.mode !== "lobby") return;
    await this.write((d) => setSides(d, n));
    this.renderLobby();
  }

  // The host's Shuffle teams (the LMenu board): the same people and bots dealt to the
  // two sides at random, each side keeping its size, through the engine's reducers.
  async shuffleTeams(rand = Math.random) {
    if (!this.room?.isHost() || this.mode !== "lobby") return;
    let stuck = false;
    const r = await this.write((doc) => {
      stuck = false;
      const l = lobbyOf(doc);
      const same = (a, b) =>
        a.length === b.length && a.every((x) => b.includes(x));
      // A deal that puts everyone on the side they are on already would still rejoin
      // them, which starts a new series and clears its results: deal again, a few
      // times, and change nothing if it keeps coming out the same.
      let to = shuffled(l.teams, rand);
      for (let i = 0; i < 8 && same(to.A, l.teams.A); i++)
        to = shuffled(l.teams, rand);
      if (same(to.A, l.teams.A) && same(to.B, l.teams.B)) {
        stuck = true;
        return undefined;
      }
      let d = doc;
      // everyone off, then the bots to their places, then the people after them
      for (const id of [...l.teams.A, ...l.teams.B])
        if (!isSeat(id)) d = joinTeam(d, id, null) ?? d;
      // A bot can only go to a side with room: move them in passes, so a full side
      // frees a seat before a bot comes to it.
      const sideNow = (id) =>
        lobbyOf(d).teams.A.includes(id)
          ? "A"
          : lobbyOf(d).teams.B.includes(id)
            ? "B"
            : null;
      for (let moved = true; moved;) {
        moved = false;
        for (const side of ["A", "B"])
          for (const id of to[side]) {
            if (!isSeat(id) || sideNow(id) === side) continue;
            const next = moveComputer(d, id, side);
            if (next) ((d = next), (moved = true));
          }
      }
      for (const side of ["A", "B"])
        to[side].forEach((id, i) => {
          if (isSeat(id)) d = moveComputer(d, id, side, i) ?? d;
        });
      for (const side of ["A", "B"])
        for (const id of to[side])
          if (!isSeat(id)) d = joinTeam(d, id, side) ?? d;
      // every player and bot seated where the deal put them, or nothing changes
      const got = lobbyOf(d).teams;
      if (!same(got.A, to.A) || !same(got.B, to.B)) {
        stuck = true;
        return undefined;
      }
      return d === doc ? undefined : d;
    });
    if (r) this.lobby.announce(LOBBY_TEXT.shuffled);
    else if (stuck) this.lobby.say(LOBBY_TEXT.noShuffle);
    this.renderLobby();
  }

  // The host's MOVE TO TEAM on a player's sheet: that member to the other side, as their
  // own JOIN would (the engine's joinTeam).
  async moveMember(id, side) {
    if (!this.room?.isHost() || this.mode !== "lobby" || id === this.you)
      return;
    const full = lobbyOf(this.room.doc).teams[side]?.length >= 6;
    const r = await this.write((d) => joinTeam(d, id, side));
    if (!r && full) this.lobby.say(`Team ${side} is full.`);
    this.renderLobby();
    if (r) this.lobby.announce(SEAT_SAYS.across(this.lobbyNameOf(id), side));
  }

  // Between matches, a pitch that has had one offers its last finished match
  // (WATCH THE LAST MATCH) when the api keeps its replay. Asked over HTTPS
  // (src/replay/fetch.js), once on arriving and after each match.
  async lookForReplay() {
    const doc = this.room?.doc;
    if (this.mode !== "lobby" || !this.apiUrl) return;
    // a wiped pitch's kept match is offered before the new pitch has a document
    if (!this.keptBefore && (!doc || lobbyOf(doc).n < 1)) return;
    const a = await askReplay({ ...this.apiOpts(), code: this.code });
    const r = replayFrom(a, (r) => this.keptCheck(r));
    this.lastReplay = r;
    this.lobby?.setReplay(!!r);
    // past the replay window: the last match's result and the sentence instead
    this.lobby?.setLast?.(!r && a?.expired ? EXPIRED_LAST : null);

    // the pitch's games, each with its own replay (src/replay/games.js)
    this.pitchGames = a ? gameLines(a, this.game.names) : this.pitchGames;
    this.lobby?.setGames?.(this.pitchGames ?? [], (n) => this.watchGame(n));
    this.openHashGame();
    this.lookAgainForResults();
  }

  // A game whose result is still being verified (the api's `winner: null` until it has
  // played the match again) counts for nobody in tonight's score: while one is, and the
  // page is in the lobby, the games are asked for again every RESULT_LOOK_MS, at most
  // RESULT_LOOKS times, so the score catches up once it is verified.
  lookAgainForResults() {
    clearTimeout(this.resultTimer);
    const lines = this.pitchGames ?? [];
    // a newer game starts the count again
    const latest = Math.max(0, ...lines.map((l) => l.n));
    if (latest !== this.resultLatest) {
      this.resultLatest = latest;
      this.resultLooks = 0;
    }
    const pending = lines.some((l) => l.winner === null);
    if (!pending) {
      this.resultLooks = 0;
      return;
    }
    if ((this.resultLooks ?? 0) >= RESULT_LOOKS) return;
    this.resultLooks = (this.resultLooks ?? 0) + 1;
    this.resultTimer = setTimeout(() => {
      if (this.mode === "lobby") this.lookForReplay();
    }, RESULT_LOOK_MS);
  }

  // `/p/<code>#<n>`: game n's replay, once, on arriving (Jamie, 2026-12-04). A
  // later change of the fragment (a game's link opened on this page) does the same.
  openHashGame() {
    const n = gameInHash(location.hash);
    if (!n || this.hashGameDone === location.hash) return;
    if (this.mode !== "lobby" && !this.matchOver()) return;
    this.hashGameDone = location.hash;
    this.watchGame(n);
  }

  // A finished match on screen (its winner card): a game's link may open over it.
  matchOver() {
    return this.mode === "match" && this.game.need?.kind === "over";
  }

  // One game of the pitch, played again here: the last one from hand, any other read
  // from the api by its number. A game with no replay says so.
  async watchGame(n) {
    if (this.lastReplay?.n === n) return this.watch(this.lastReplay);
    const a = await askReplay({ ...this.apiOpts(), code: this.code, n });
    const r = replayFrom(a, (r) => this.keptCheck(r));
    if (this.mode !== "lobby" && this.mode !== "sealed" && !this.matchOver())
      return;
    if (r?.n === n) return this.watch(r);
    // past its 28 days (src/replay/window.js): how it ended, and the sentence
    const gone = a?.expired === true && a.n === n;
    const close = this.cards.notice({
      kicker: `PITCH ${this.code}`,
      title: gone
        ? `Game ${n}: ${expiredTitle(a.result)}`
        : `No replay of game ${n}`,
      text: gone ? EXPIRED_REPLAY : "This pitch keeps no replay of that game.",
      actions: [
        [
          "OK",
          () => {
            close();
            if (this.matchOver()) {
              if (this.overSnap) this.adoptSnap(this.overSnap); // its winner card again
            } else this.lobby?.show();
          },
          "go",
        ],
      ],
      test: "no-game-replay",
    });
  }

  // An observer found no game on the pitch: no player connected, or the join refused
  // `no-pitch` (the pitch server keeps no pitch for the code: never used, or wiped after
  // 48 empty hours). Before it says so, it asks what the api keeps for the code (the
  // answer obtained before the join): a kept match, sealed (a shared match) or not (a
  // finished pitch since wiped), is shown as a finished match (showSealed); only a code
  // with nothing kept is "No game here".
  async nothingToWatch() {
    this.mode = "lobby";
    clearInterval(this.timer);
    clearInterval(this.aimTimer);
    const kept = this.keptBeforeJoin;
    if (this.mode !== "lobby") return;
    if (!kept?.replay && !kept?.expired) return this.noGame();
    this.note(kept.sealed ? "sealed-code" : "kept-code");
    this.room?.leave();
    this.lobby?.hide();
    return this.showSealed({ join: !kept.sealed });
  }

  // An observer found an empty pitch with nothing kept: it leaves, so the pitch keeps
  // no member, and says so.
  noGame() {
    clearInterval(this.timer);
    clearInterval(this.aimTimer);
    this.mode = "gone";
    this.note("no-game");
    this.room.leave();
    this.lobby?.hide();
    this.cards.notice({
      kicker: `PITCH ${this.code}`,
      title: "No game here",
      text: "Nobody is playing on this pitch. Open games are listed on the home page.",
      actions: [
        ["JOIN THIS PITCH", () => this.joinPitch(), "go"],
        ["HOME", this.home],
      ],
      test: "no-game",
    });
  }

  // JOIN ANOTHER on a pitch that is not there: Join with a code over the card, to the
  // pitch it names (this address's other parts kept, as a test's overrides travel)
  joinAnother() {
    openJoinCode(document.getElementById("ui") ?? document.body, {
      go: (code) => {
        const u = new URL(location.href);
        u.pathname = `/p/${code}`;
        u.hash = "";
        u.searchParams.delete("observe");
        goTo(u.toString());
      },
    });
  }

  // ---------- the welcome (src/ui/welcome.js) ----------

  showWelcome() {
    if (!this.welcome)
      this.welcome = welcomeCard({
        name: this.game.playerName,
        profile: this.cardName ?? null,
        // SIGN IN comes back here, signed in (the Join board)
        signIn:
          this.accounts && this.signIn
            ? async () => {
                const room = this.room;
                if (!(await this.signIn())) return;
                if (room && this.room === room) await this.joinSignedIn(room);
              }
            : null,
        back: () => this.home(),
        host: null,
        // the scene's picture, drawn by the game (2.1.2: the pitch first)
        game: this.game,
        join: () => this.endWelcome(),
        watch: () => this.justWatch(),
        howto: this.howto
          ? () => {
              this.welcomeClose?.();
              this.howto(() => this.welcoming && this.showWelcome());
            }
          : null,
      });
    this.welcomeClose = this.cards.show(this.welcome.el, this.game, {
      onClose: () => {
        this.welcomeClose = null;
        this.game.showScene?.(null);
      },
    });
    this.welcomeHost();
  }

  // The welcome's "<host> invited you": the host's name as the lobby shows it, once
  // the pitch says who the host is (and it is not this browser).
  welcomeHost() {
    const r = this.room;
    const host = r?.host && r.host !== r.you ? this.lobbyNameOf(r.host) : null;
    this.welcome?.setHost(host);
    // the pitch first (2.1.2, the Arriving board): its name, scene and who is on a side
    if (!this.welcome?.setPitch || !r?.doc) return;
    let scene = "day";
    try {
      scene = sceneId(optionsOf(r.doc).scene);
    } catch {
      scene = "day";
    }
    const l = lobbyOf(r.doc);
    const here = new Set(r.members.map((m) => m.id));
    const people = [];
    for (const side of ["A", "B"])
      for (const id of l.teams[side])
        if (id !== r.you && (here.has(id) || isSeat(id)))
          people.push({
            name: isSeat(id) ? this.seatName(id) : this.lobbyNameOf(id),
            side,
            face: this.faceOf(id),
          });
    // the pitch behind the card in the pitch's scene, as behind the lobby (QA
    // 2026-12-10: it stood in Park, whatever the pitch's scene)
    if (this.welcomeClose) this.game.showScene?.(scene);
    this.welcome.setPitch({
      // a Quick Pitch's head says so, never its tag (the States board)
      name: this.record?.quick ? LOBBY_TEXT.quick : this.pitchTitle(),
      scene,
      sceneName: sceneName(scene),
      people,
      pin: this.record?.pin === true || !!r.pinOn,
    });
  }

  // JOIN THE GAME: the lobby, where a side is picked.
  endWelcome() {
    if (!this.welcoming) return;
    this.welcoming = false;
    this.welcomeClose?.();
    if (this.mode === "lobby") {
      this.lobby.show();
      this.renderLobby();
    }
  }

  // ---------- the PIN (src/ui/pin.js; PROTOCOL.md 4c) ----------

  // The pitch refused the join for its PIN: needed, wrong or wait. The gate stands over
  // the page until a join with the right PIN is taken (onReady closes it).
  askPin({ why, retry, pitch }) {
    clearTimeout(this.stuckTimer);
    // the link carried the PIN: join with it once, and ask only if it was not it
    if (why === "needed" && this.linkPin && !this.pinGateUi) {
      const pin = this.linkPin;
      this.linkPin = null;
      if (this.room) {
        this.room.joinWithPin(pin);
        return;
      }
    }
    if (this.pinGateUi) {
      this.pinGateUi.ask(why, retry);
      return;
    }
    this.welcomeClose?.();
    const gate = pinGate(this.ui, {
      pitch: pinPitchShown(pitch, (a) =>
        this.game.engine.call("names.check", a),
      ),
      game: this.game,
      onJoin: (digits) => this.room?.joinWithPin(digits),
      // a player may watch instead; watching asks for the PIN too
      onWatch: this.observe ? null : () => this.justWatch(),
      onCancel: () => this.home(),
    });
    this.pinGateUi = gate;
    // the page under it is inert while it stands (as the other sheets)
    this.pinInert = [...this.ui.children].filter(
      (c) => c !== gate.el && !c.inert,
    );
    for (const c of this.pinInert) c.inert = true;
    if (why !== "needed") gate.ask(why, retry);
  }

  // welcome: show the welcome card after (a join taken), not after a failed one
  closePinGate({ welcome = true } = {}) {
    if (!this.pinGateUi) return;
    this.pinGateUi.close();
    this.pinGateUi = null;
    for (const c of this.pinInert ?? []) c.inert = false;
    this.pinInert = null;
    if (welcome && this.welcoming) this.showWelcome();
  }

  // The host's PIN: sent to the pitch and kept in memory on this device only, to show
  // here for the life of the pitch (never stored)
  setPin(pin) {
    if (!this.room?.isHost()) return;
    if (!this.room.setPin(pin)) return;
    this.pinDigits = pin;
  }

  // JUST WATCH: the same link as an observer (docs/OBSERVER.md). The page joined as a
  // player behind the welcome (to say who invited it); that member leaves the pitch
  // first, so the visitor is one member, the observer, and not also a player left
  // behind away (QA play-through 2026-12-02: "Plucky Poplar, Plucky Poplar II").
  justWatch() {
    this.switchRole(true);
  }

  // JOIN THIS PITCH (an observer): the same link without ?observe=1, the lobby. The
  // observer member leaves first, as above.
  joinPitch() {
    this.switchRole(false);
  }

  // The same link as an observer or not: this page's member leaves the pitch for good
  // (`leave`, PROTOCOL.md: the member is forgotten), then the page loads as the other.
  switchRole(observe) {
    this.welcoming = false;
    this.room?.leave();
    const u = new URL(location.href);
    if (observe) u.searchParams.set("observe", "1");
    else u.searchParams.delete("observe");
    goTo(u.toString());
  }

  joinFailed(err) {
    // a join refused after the PIN (full, no-pitch): the notice is the visitor's to
    // read, not under the gate
    this.closePinGate({ welcome: false });
    clearTimeout(this.stuckTimer);
    clearInterval(this.timer);
    clearInterval(this.aimTimer);
    if (this.mode === "gone") return;
    this.mode = "gone";
    this.lobby?.hide();
    if (err instanceof PitchError && err.code === "lookup") {
      return this.cards.notice({
        kicker: `PITCH ${this.code}`,
        title: "Could not open this pitch",
        text: "The pitch could not be looked up. Try this link again.",
        actions: [
          ["TRY AGAIN", reload, "go"],
          ["HOME", this.home],
        ],
        test: "join-lookup",
      });
    }
    let code = err instanceof PitchError ? err.code : "error";
    if (code === "house") return this.toHouseCopy(err.go);
    if (code === "bad-pitch" || code === "bad-member") code = "bad-room";
    // the host took this browser off the pitch (now, or before: it is refused again)
    if (code === "replaced" && (err.kicked || this.room?.kicked))
      code = "kicked";
    // an observer refused for a pitch with nobody on it: a kept match may still be
    // there to watch
    if (code === "no-pitch" && this.observe) return this.nothingToWatch();
    if (code === "faded")
      return this.showGone(
        err.pitch?.quick || this.record?.quick ? "quick" : "faded",
        err.pitch ?? null,
      );
    // a dead link (the Join board): what happened, and a game to play instead
    if (code === "no-pitch") return this.showGone("closed");
    // the States board's lines (the same on the web and iPhone)
    const text = {
      full: "This pitch is full. Watch it: a watcher can take a seat when one opens.",
      "bad-room":
        "That is not a pitch's link. Pitch links come from Start a pitch on the home page.",
      "no-pitch":
        "No pitch with that code. It may have closed: a pitch closes 30 days after its last game.",
      replaced: "This pitch is open in another tab or window of this browser.",
      kicked: "The host took you off this pitch.",
      update:
        "This pitch plays on a newer Throwing Wood. Reload to get it, then join again.",
    }[code];
    this.cards.notice({
      kicker: `PITCH ${this.code}`,
      title:
        code === "full"
          ? "This pitch is full"
          : code === "bad-room" || code === "no-pitch"
            ? "No such pitch"
            : code === "replaced"
              ? "Open somewhere else"
              : code === "kicked"
                ? "Taken off this pitch"
                : code === "update"
                  ? "Update needed"
                  : "Could not join",
      text:
        text ||
        `Something went wrong joining the pitch (${String(err?.message || err)}).`,
      actions:
        code === "kicked"
          ? [["HOME", this.home, "go"]]
          : [
              code === "replaced"
                ? ["USE IT HERE", reload, "go"]
                : code === "update"
                  ? ["RELOAD", reload, "go"]
                  : code === "full" && !this.observe
                    ? ["WATCH", () => this.switchRole(true), "go"]
                    : code === "no-pitch" || code === "bad-room"
                      ? // the States board: JOIN ANOTHER, Join with a code (2.1.2)
                        ["JOIN ANOTHER", () => this.joinAnother(), "go"]
                      : ["START A PITCH", () => goTo(START_PITCH), "go"],
              ["HOME", this.home],
            ],
      test: `join-${code}`,
    });
  }

  // A dead link (the Join board, "A dead link"): a pitch the pitch server closed (30
  // days with no game), a 3.0 pitch whose record faded (90 days with no game, or its
  // maker pulled up stakes; PROTOCOL.md 4d), or a Quick Pitch a day after its last
  // player left. One line on what happened, then the Backyard and the top two of the
  // ranked list, and PICK A PITCH; its maker sees OPEN AGAIN instead.
  async showGone(why, pitch = null) {
    const base = this.accountUrl ?? null;
    // a faded pitch's refusal names only its name and scene: its maker is known from
    // the record, read here with the sign-in when the page has not read it yet
    if (why === "faded" && !this.record && base)
      try {
        const answer = await apiCall({
          base,
          call: `pitch/${encodeURIComponent(this.code)}`,
          credentials: "same-origin",
        });
        if (answer?.pitch) this.record = answer.pitch;
      } catch {
        // not known: the list, as for anyone
      }
    const rec = this.record;
    const scene = sceneId(pitch?.scene ?? rec?.scene ?? "day");
    this.game.showScene?.(scene);
    const mine = why === "faded" && rec?.mine === true && !!base;
    const solo = prefs.get("solo", null);
    const card = goneCard({
      scene,
      why,
      backyard: {
        href: "/p/?solo=1&play=1",
        scene: solo?.scene ?? "day",
        line: [
          sceneName(sceneId(solo?.scene ?? "day")),
          solo?.computer ? `you vs ${botName(solo.computer)}` : "you vs a bot",
        ].join(" · "),
      },
      onBack: () => this.home(),
      onPick: () => this.home(),
      openAgain: mine
        ? async () => {
            // the pitch card's call (src/net/finding.js openAgain)
            await findingApi({ base }).openAgain(this.code);
            location.reload();
          }
        : null,
      sceneName: (id) => sceneName(sceneId(id)),
      house: houseNames(this.game.engine),
    });
    this.cards.show(card.el, this.game, { modal: true });
    if (mine || !base) return;
    apiCall({ base, call: "pitches/list", query: listQuery({ filter: "all" }) })
      .then((answer) => card.setRows(readList(answer).pitches))
      .catch(() => {});
  }

  // ---------- a shared match ----------

  // A match against the computer shared from a winner card (docs/CHECKS.md, backend/api
  // `share`) is a sealed pitch: it is watched, never joined. Its page shows the finished
  // match from the api's kept replay, as a browser arriving after a pitch's end sees it:
  // the result, WATCH REPLAY, the score sheet and EMBED. No lobby, seats or rematch.
  // join: an observer at a finished pitch the pitch server has since wiped (not sealed,
  // nobody on it; nothingToWatch) sees its kept match the same way, with JOIN THIS PITCH
  // (the lobby, where a new match can start) in place of a rematch.
  async showSealed({ join = false } = {}) {
    this.mode = "sealed";
    this.sealedJoin = join;
    this.holler?.hide(true);
    if (this.keptBeforeJoin?.expired) return this.showExpired({ join });
    const r = replayFrom(this.keptBeforeJoin, (r) => this.keptCheck(r));
    if (this.mode !== "sealed") return;
    // a kept match that will not play here: an observer hears there is no game
    if (!r && join) {
      this.mode = "lobby";
      return this.noGame();
    }
    // A kept snapshot can only be restored on its own engine. An engine
    // download that fails can be retried from the same card as a missing replay.
    const why = r && this.replayIssue(r);
    let engine;
    if (r && !why) {
      try {
        engine = await engineFor(this.engines, r.engine, this.game.engine);
      } catch (error) {
        this.note("engine-failed", r.engine, String(error));
      }
      if (this.mode !== "sealed") return;
    }
    if (!r || (!why && !engine)) {
      this.mode = "gone";
      this.cards.notice({
        kicker: `PITCH ${this.code}`,
        title: "Could not show the match",
        text: "This pitch is a shared match, and it could not be loaded just now. Try again in a moment.",
        actions: [
          ["TRY AGAIN", reload, "go"],
          ["HOME", this.home],
        ],
        test: "sealed-missing",
      });
      return;
    }
    // a shared match made on an engine the site no longer carries (or with a name
    // the game did not make): the one sentence (docs/ENGINES.md "Looking back at a
    // match")
    if (why) {
      this.mode = "gone";
      this.note("sealed-refused", why);
      this.arrivedOver = r.n;
      this.cards.notice({
        kicker: `PITCH ${this.code}`,
        title: "Cannot replay this match",
        text: problemText(why),
        actions: [["HOME", this.home, "go"]],
        test: "sealed-old",
      });
      return;
    }
    this.sealed = r;
    this.arrivedOver = r.n;
    this.note("sealed", r.n);
    this.game.whoActs = () => null;
    this.cards.who = () => null;
    this.game.onNeed = (need) => {
      if (this.mode === "sealed" && need?.kind === "over")
        this.sealedCard(need);
    };
    this.game.useEngine(engine);
    this.adoptSnap(r.snap, r.n);
  }

  // A kept match past the replay window (src/replay/window.js; the api answers
  // `expired` and the match's `result`, its names checked there): the result, the day
  // it ended and one sentence. No engine is loaded and nothing is played.
  showExpired({ join = false } = {}) {
    const kept = this.keptBeforeJoin;
    this.mode = "gone";
    this.note("expired", kept.sealed ? "sealed" : "kept");
    const n = Number.isInteger(kept.n) ? kept.n : null;
    if (n !== null) this.arrivedOver = n;
    this.cards.notice({
      kicker: `PITCH ${this.code}`,
      title: expiredTitle(kept.result),
      text: EXPIRED_REPLAY,
      actions: [
        ...(join ? [["JOIN THIS PITCH", () => this.joinPitch(), "go"]] : []),
        ["HOME", this.home, join ? "" : "go"],
      ],
      test: "replay-expired",
    });
  }

  sealedCard(need) {
    const r = this.sealed;
    this.cards.winner(need, {
      rematch: this.sealedJoin ? () => this.joinPitch() : null,
      again: "JOIN THIS PITCH",
      sheet: this.sheet ? () => this.openSheet() : null,
      home: this.home,
      replay: () => this.watch(r),
      embed: () => this.showEmbed(),
      link: this.link,
      first: true,
      // the kept replay passed names.check whole (replayIssue above)
      teams: teamsLine(r.players, (_, k, name) => name ?? playerDefault(k + 1)),
      botLevel: botLevelOf(r.start),
    });
  }

  solo() {
    const u = new URL(location.href);
    u.searchParams.set("solo", "1");
    goTo(u.toString());
  }

  // ---------- writing the document ----------

  // The lobby document through fn, compare-and-set (pitch.update), with the errors
  // turned into a word in the lobby; resolves the result or null.
  async write(fn) {
    try {
      return await this.room.update(fn);
    } catch (err) {
      this.note("write", err.code);
      if (err.code === "uncertain" || err.code === "busy") this.room.resync();
      else if (this.lobby?.shown) this.lobby.say(plainError(err));
      return null;
    }
  }

  // ---------- the lobby ----------

  // A name picked in the lobby's name row: kept on the device, which tells
  // nameChanged.
  setName(text) {
    if (text == null) return;
    this.game.setPlayerName(text);
  }

  // The device's name changed (MENU, or picked in the lobby).
  nameChanged(v) {
    const name = v;
    this.lobby?.setName(name);
    this.welcome?.setName(name);
    if (name === this.name) return;
    this.name = name;
    const w = this.wireName(this.ownName(name));
    if (w === this.sentName) return;
    this.sentName = w;
    this.room?.setMe({ name: w });
  }

  // This player's own name on the pitch: their card's when signed in (PROTOCOL.md 3b,
  // typed or made), else the device's.
  ownName(name = this.name) {
    return this.cardName ?? name;
  }

  // ---------- names and the 1.13 engine (src/net/pitch-names.js) ----------

  // May a name with a themed word (engine 2.1) go on this pitch now: the next match's
  // engine has them and so does every other member. False until the pitch is open.
  themesSafe() {
    const r = this.room;
    if (!r || r.status !== "open") return false;
    return themesSafe({
      engine: this.roomEngine().engine,
      members: r.members,
      you: r.you,
      carriedOf: (m) => carriedBy(m.me),
    });
  }

  // The device's name as this browser sends it onto the pitch: in classic words
  // (names.fallback) unless themesSafe.
  wireName(text, kind = "player") {
    return pitchSafeName(
      this.names,
      kind,
      text,
      this.themesSafe(),
      this.typedSafe(),
    );
  }

  // May a typed name (3.0) go on this pitch now: the next match's engine and every
  // other member's take typed names (pitch-names.js typedSafe).
  typedSafe() {
    const r = this.room;
    if (!r || r.status !== "open") return false;
    return typedSafe({
      engine: this.roomEngine().engine,
      members: r.members,
      you: r.you,
      carriedOf: (m) => carriedBy(m.me),
    });
  }

  // Send the name again when what the pitch may take changed (a member on 1.13 came or
  // went, the next match's engine moved): only when it differs from what this page last
  // sent itself (`sentName`, from the join on).
  sayName() {
    const room = this.room;
    if (!room || this.observe || this.name == null) return;
    const w = this.wireName(this.ownName());
    if (w === this.sentName) return;
    this.sentName = w;
    room.setMe({ name: w });
  }

  // ---------- the pitch's own name (2.1, only while accounts are on) ----------

  // The name the lobby shows: a house pitch's fixed one, else the document's when the
  // engine takes it.
  pitchName() {
    if (!namesOn()) return null;
    return pitchNameOf(this.room?.doc ?? null);
  }

  // Its tag (3.0, the engine's `pitchTag`, from the record), or null. Only a tag in its
  // one form: a document is anyone's to write, and before 3.0's record the pitch server
  // does not judge pitchTag, so other text never stands in for the pitch's name.
  pitchTag() {
    if (!namesOn()) return null;
    const t = this.room?.doc?.pitchTag;
    return readTag(t) === t ? t : null;
  }

  // The tag of the game on screen once the api has kept it (a replay's `tag`, else the
  // pitch's games line for the last game), or null while it is being played: for an
  // error report (src/game/error-game.js), the game's own tag, never a player's.
  gameTag() {
    const n = this.replay?.data?.n ?? this.local?.n;
    const t =
      this.replay?.data?.tag ??
      (n ? this.pitchGames?.find?.((l) => l.n === n)?.tag : null);
    return readTag(t) === t ? t : null;
  }

  // What the pitch goes by: its name, else its tag, else null.
  pitchTitle() {
    return this.pitchName() ?? this.pitchTag();
  }

  // The person's throw changed (Settings, MENU, the lobby): me.throw, null for Standard
  // (a merge: the field goes when it is null).
  throwChanged(t) {
    this.lobby?.setThrow?.(t);
    this.room?.setMe({ throw: t === "standard" ? null : t });
  }

  async pickTeam(side) {
    const doc = this.room.doc;
    const full = side && lobbyOf(doc).teams[side].length >= 6;
    const r = await this.write((d) => joinTeam(d, this.you, side));
    if (!r && full) this.lobby.say(`Team ${side} is full.`);
    this.renderLobby();
  }

  // ---------- computer seats (engine 0.17; docs/MULTIPLAYER.md "Computer players") ----------
  // The host's: a seat added, re-levelled, moved or removed is a document write like a
  // team change, through the engine's reducers; each says what it did once to a screen
  // reader (docs/SYSTEM.md "Computer seats").

  async addSeat(side, level = "club") {
    if (!this.room?.isHost() || this.mode !== "lobby") return;
    // no name and no seed (engine 3.0.3): the seat has none in the document, and the
    // lineup names it ("Club Bot", or a generated name while a member takes none)
    let id = null;
    const r = await this.write((d) => {
      const before = new Set(Object.keys(lobbyOf(d).computers ?? {}));
      const out = addComputer(d, side, level);
      id = out
        ? (Object.keys(out.computers ?? {}).find((k) => !before.has(k)) ?? null)
        : null;
      return out;
    });
    if (!r) {
      if (lobbyOf(this.room.doc).teams[side]?.length >= 6)
        this.lobby.say(`Team ${side} is full.`);
      return;
    }
    this.renderLobby();
    if (id) this.lobby.announce(SEAT_SAYS.add(this.seatName(id), side, level));
  }

  async seatLevel(id, level) {
    if (!this.room?.isHost() || this.mode !== "lobby") return;
    const r = await this.write((d) => setComputerLevel(d, id, level));
    this.renderLobby();
    if (r) this.lobby.announce(SEAT_SAYS.level(this.seatName(id), level));
  }

  async moveSeat(id, side, index, how) {
    if (!this.room?.isHost() || this.mode !== "lobby") return;
    const r = await this.write((d) => moveComputer(d, id, side, index));
    this.renderLobby();
    if (!r) return;
    const name = this.seatName(id);
    this.lobby.announce(
      how === "across" ? SEAT_SAYS.across(name, side) : SEAT_SAYS[how]?.(name),
    );
  }

  async removeSeat(id) {
    if (!this.room?.isHost() || this.mode !== "lobby") return;
    const name = this.seatName(id);
    const r = await this.write((d) => removeComputer(d, id));
    this.renderLobby();
    if (r) this.lobby.announce(SEAT_SAYS.remove(name));
  }

  // A seat's name as the lobby shows it: the lineup's (engine 3.0.3: "Club Bot" by its
  // level, a kept generated name, or one rolled from the seat while a member takes no
  // bot names), when it passes the engine's check; else the level's bot words.
  seatName(id) {
    const p = (this.lobbyLineup()?.players?.[this.seatSide(id)] ?? []).find(
      (x) => x.cpu && x.id === id,
    );
    const n = p?.name;
    // "Computer" (a 1.13 or 2.1 pitch's seat with no name) is shown as its level's bot
    if (
      typeof n === "string" &&
      n !== "Computer" &&
      (this.names.isBot(n) || this.names.passes("player", n))
    )
      return n;
    return botName(this.room?.doc?.computers?.[id]?.level);
  }

  seatSide(id) {
    const t = lobbyOf(this.room?.doc).teams ?? {};
    return t.A?.includes(id) ? "A" : "B";
  }

  // The lineup as the lobby shows it and START takes it (pitch.lineup, engine 3.0.3):
  // every member on the pitch, watchers too, as the pitch has them (not speakAs's
  // copy), on the next match's engine. Kept while the document, members and engine are
  // the same.
  lobbyLineup() {
    const r = this.room;
    if (!r?.doc) return null;
    const engine = this.roomEngine().engine ?? null;
    const k = this.lineupKey;
    if (k && k.doc === r.doc && k.members === r.members && k.engine === engine)
      return k.value;
    let value = null;
    try {
      value = lineup(r.doc, r.members, engine);
    } catch {
      value = null;
    }
    this.lineupKey = { doc: r.doc, members: r.members, engine, value };
    return value;
  }

  async setOption(k, v) {
    // the scene is the pitch's, chosen when it was made (2.1.2; src/ui/make-pitch.js)
    if (!this.room.isHost() || k === "scene") return;
    const mm = this.roomEngine().engine ?? ENGINE;
    // The options on screen belong to the negotiated engine. A new page can
    // still host a match on an older engine when a teammate carries only that one.
    // A common row can be picked while that engine is loading.
    try {
      if (!(await this.engineOf(mm))) return;
    } catch (err) {
      this.note("engine-failed", mm, String(err?.message || err));
      this.lobby.say(
        "This pitch's engine could not be loaded. Try again in a moment.",
      );
      return;
    }
    prefs.set("pitchOptions", {
      ...prefs.get("pitchOptions", {}),
      [k]: v,
    });
    // before engine 3.0 every write names the scene (0.14): the engine holds the
    // surface and set to it; 3.0 is sent the game's options alone (gameOptions)
    return this.write((d) => {
      // Someone can join or leave between a pick and its compare-and-set.
      // A stale pick must not change the new catalogue's options.
      if (!this.room.isHost() || (this.roomEngine().engine ?? ENGINE) !== mm)
        return;
      return setOptions(
        d,
        gameOptions({ [k]: v }, sceneId(optionsOf(d, mm).scene), mm),
        mm,
      );
    });
  }

  // The host keeps the open games list in step with the document: { seats, state }
  // on every change (the pitch server counts who is on it and says it again while
  // listed). Anyone else sends nothing.
  publishOpen() {
    const room = this.room;
    if (!room || !room.isHost() || room.status !== "open") return;
    const listed = openListing(room.doc, room.members, {
      over:
        this.mode === "replay" ||
        (this.mode === "match" && this.game.need?.kind === "over"),
    });
    const info = listed ? { seats: listed.seats, state: listed.state } : null;
    if (info) this.sawOpen = true;
    else if (!this.sawOpen) return; // never open here: nothing to take off
    const key = JSON.stringify(info);
    if (key === this.openKey) return;
    if (room.setOpen(info)) this.openKey = key;
  }

  // SHARE in the lobby (the Join board, "The owner shares"): the sheet with the message,
  // and for the owner of a pitch with a PIN, "Let the link skip the PIN"
  // (src/ui/share-pitch.js).
  share() {
    const rec = this.record;
    const owner = rec ? rec.mine === true : !!this.room?.isHost?.();
    const hasPin = rec?.pin === true || !!this.room?.pinOn;
    const digits = owner ? (rec?.pinCode ?? this.pinDigits ?? null) : null;
    openSharePitch(this.ui, {
      name: rec?.quick ? null : this.pitchTitle(),
      link: linkOrigin() + location.pathname,
      pin: digits ?? (hasPin ? true : null),
      owner: !!digits,
      maker: owner ? null : (rec?.maker?.name ?? null),
    });
  }

  // A member's name as this page shows it (docs/MULTIPLAYER.md "Names"): their
  // presence's name when it is a generated name or a default, else the default for
  // their place, "Player n" (n their place on their team, as the engine's lineup
  // numbers a player with no name; a watcher, their place on the pitch). Never the
  // text that failed. Kept per members, document and match.
  nameOf(id) {
    if (!id) return "";
    return this.shownNames().plain.get(id) ?? "Someone";
  }

  // The same in the lobby, where two members with one name are told apart: the
  // second shows "II" (src/game/names.js apartNames). Never a changed name.
  lobbyNameOf(id) {
    if (!id) return "";
    return this.shownNames().apart.get(id) ?? "Someone";
  }

  // The engine's verdict on the pitch's document and members (names.check, since
  // 0.13.4): the places of every name that passes (a generated name or a default),
  // kept per document and members. Its places are the engine's paths
  // (`members[i].me.name`, `teamNames.A`, `match.players.A[k].name`); a name that is
  // not among them is shown as the default for its place.
  docNames() {
    const r = this.room;
    const members = r?.members ?? [];
    const doc = r?.doc ?? null;
    const c = this.docCheck;
    if (c && c.members === members && c.doc === doc) return c.passing;
    const passing = new Set();
    try {
      const out = this.game.engine.call("names.check", {
        document: doc ?? {},
        members: members.map((m) => ({ id: m.id, me: m.me ?? {} })),
      });
      const refused = new Set((out.refused ?? []).map((x) => x.from));
      for (const n of out.names ?? [])
        if ((n.ok || n.default) && !refused.has(n.from)) passing.add(n.from);
    } catch {
      // nothing passes: every name shows its default
    }
    this.docCheck = { members, doc, passing };
    return passing;
  }

  shownNames() {
    const r = this.room;
    const members = r?.members ?? [];
    const doc = r?.doc ?? null;
    const c = this.shownCache;
    if (c && c.members === members && c.doc === doc && c.match === this.match)
      return c;
    const passing = this.docNames();
    const teams = doc ? lobbyOf(doc).teams : { A: [], B: [] };
    const placeOf = (id, i) => {
      for (const s of ["A", "B"]) {
        const k = teams[s].indexOf(id);
        if (k >= 0) return k + 1;
      }
      return i + 1;
    };
    const plain = new Map();
    members.forEach((m, i) => {
      const n = m?.me?.name;
      // a signed-in member is their card's name (Jamie, 2026-12-10: "All account holders
      // use their username"), never the classic stand-in their me.name may carry
      const own = this.cardNameOf(m);
      if (own) plain.set(m.id, own);
      else if (
        typeof n === "string" &&
        n &&
        passing.has(`members[${i}].me.name`)
      )
        plain.set(m.id, n);
      else plain.set(m.id, playerDefault(placeOf(m.id, i)));
    });
    // a player of the match who has left: the match's own name for them, as checked
    for (const s of ["A", "B"])
      (this.match?.players?.[s] ?? []).forEach((p, k) => {
        if (p?.id && !plain.has(p.id))
          plain.set(p.id, this.headerName(s, k, p.name));
      });
    const apart = apartNames([...plain].map(([id, name]) => ({ id, name })));
    this.shownCache = { members, doc, match: this.match, plain, apart };
    return this.shownCache;
  }

  // A member's card name (PROTOCOL.md 3b), when they have a card and this page's engine
  // takes the name: one the game makes, or (3.0) a typed name in the engine's shape. The
  // pitch server let it through from a signed card; the api judged it. Else null.
  cardNameOf(m) {
    const n = cardOf(m)?.name;
    if (typeof n !== "string" || !n) return null;
    if (this.names.passes("player", n)) return n;
    return this.names.typed("player", n)?.ok ? n : null;
  }

  // A player of the match header as shown: the document's verdict on it when the
  // header is the document's, else its default ("Player n").
  headerName(side, k, name) {
    const header = this.room?.doc?.match;
    const ok =
      header?.players?.[side]?.[k]?.name === name &&
      this.docNames().has(`match.players.${side}[${k}].name`);
    return ok ? name : playerDefault(k + 1);
  }

  // A side's team name as the lobby shows it: the document's when the engine passes
  // it (a generated team name), else "Team A" / "Team B".
  teamNameOf(side) {
    const t = this.room?.doc?.teamNames?.[side];
    return typeof t === "string" && this.docNames().has(`teamNames.${side}`)
      ? t
      : teamDefault(side);
  }

  // The host picks a side's team name in the lobby (a side of several plays under it).
  setTeamName(side, text) {
    if (!this.room?.isHost() || !this.names.valid("team", text).ok) return;
    const t = this.wireName(text, "team");
    this.write((d) => setTeamName(d, side, t));
  }

  // The host, in the lobby: a side of several with no team name gets one rolled, once,
  // so everyone sees what it will play as (docs/MULTIPLAYER.md "Names").
  rollTeamNames() {
    const r = this.room;
    if (!r?.isHost() || this.mode !== "lobby" || r.status !== "open") return;
    const l = lobbyOf(r.doc);
    const ids = new Set(r.members.map((m) => m.id));
    for (const side of ["A", "B"]) {
      // people and computer seats together (a team of three computers plays under a
      // team name too)
      const several =
        l.teams[side].filter((id) => ids.has(id) || isSeat(id)).length > 1;
      const has = r.doc?.teamNames?.[side];
      if (several && !this.names.valid("team", has).ok) {
        // one write at a time, and a few tries at most should writes fail
        if (this.rollingTeam || (this.teamRolls ?? 0) >= 3) return;
        const text = this.names.roll("team").text;
        this.rollingTeam = true;
        this.teamRolls = (this.teamRolls ?? 0) + 1;
        this.write((d) => setTeamName(d, side, text)).then((ok) => {
          this.rollingTeam = false;
          if (ok) this.teamRolls = 0;
          this.renderLobby();
        });
        return;
      }
    }
  }

  // The lineup with every name checked (pitch-names.js checkedLineup): a typed name
  // stays when the engine passed it on its member, as the lobby shows it.
  checkedLineup(lu) {
    const cards = this.cardNames();
    return checkedLineup(withCardNames(lu, cards), {
      members: this.room?.members ?? [],
      passing: this.docNames(),
      passes: (name) => this.names.passes("player", name),
      bot: (name) => this.names.isBot(name),
      fallback: playerDefault,
      cards,
    });
  }

  // The members' card names (cardNameOf), by member id.
  cardNames() {
    const out = new Map();
    for (const m of this.room?.members ?? []) {
      const n = this.cardNameOf(m);
      if (n) out.set(m.id, n);
    }
    return out;
  }

  // The lineup with every name in classic words (names.fallback): for a match on an
  // engine before 2.1. A classic name, a default and a seat's rolled name stay as they are.
  classicLineup(lu) {
    if (!lu) return lu;
    const players = {};
    for (const s of ["A", "B"])
      players[s] = (lu.players[s] ?? []).map((p) => {
        const name = this.names.classic("player", p.name);
        return name === p.name ? p : { ...p, name };
      });
    return { ...lu, players };
  }

  renderLobby() {
    if (!this.lobby || this.mode !== "lobby") return;
    const r = this.room;
    if (this.welcoming) this.welcomeHost();
    this.lobby.setHead?.(this.headOf());
    this.lobby.hollersShown?.(!this.observe && this.hollersShown());
    this.lobby.update({
      you: r.you,
      host: r.host,
      members: r.members,
      doc: r.doc,
      status: r.status,
      nameOf: (id) => this.lobbyNameOf(id),
      // the pitch's own name (a typed one, or a house pitch's) and its tag (3.0): a
      // pitch with no name goes by its tag (Jamie, 2026-12-10)
      pitchName: this.pitchName(),
      pitchTag: this.pitchTag(),
      pitchRecord: this.record,
      teamName: (side) => this.teamNameOf(side),
      seatName: (id) => this.seatName(id),
      // the name says Bot itself ("Club Bot", engine 3.0.3): no bot mark beside it
      seatIsBot: (id) => this.names.isBot(this.seatName(id)),
      // 2.1: the others' cards and the bot mark (socialOn("pitches"))
      bots: !!this.pitches,
      cardOf: this.pitches ? (id) => this.cardShown(id) : null,
      // a card's line on its seat card: "Beach king · Göteborg, Sweden"
      cardLine: this.pitches
        ? (card) => cardLine(card, this.kingNamesOf())
        : null,
      // the picture before each name (3.0): a card's avatar, a guest's grey mark
      faceOf: this.pitches ? (id) => this.faceOf(id) : null,
      // MUTE HOLLERS on a player's card, while hollers show (never with emotes)
      mutedOf: this.hollersShown() ? (id) => !!this.muted?.has(id) : null,
      // the next match's engine: its options are the rows (the computer's level on 0.9)
      engine: this.roomEngine().engine,
      // the owner may change the scene between games (3.0, server 32)
      ownScene: !!this.owned,
    });
    this.lobbyEngine();
    this.rollTeamNames();
    this.startAgain();
  }

  // ---------- the room's engine (docs/ENGINES.md "Playing together") ----------

  // What this browser announces while the room's engine is `engine` (null: not known):
  // since engine 3.0.3 { engine: "3.0.3+engines", engines, features: ["botNames"] }, so
  // every `me` (on join and each speak) says it takes bot names, with the whole version.
  announcement(engine) {
    return announce(this.carries, engine) ?? { engine: ENGINE };
  }

  // Say it to the room when it changed.
  speak(engine) {
    const room = this.room;
    if (!room) return;
    const a = this.announcement(engine);
    const me = room.me || {};
    if (
      me.engine === a.engine &&
      JSON.stringify(me.engines ?? null) ===
        JSON.stringify(a.engines ?? null) &&
      JSON.stringify(me.features ?? null) === JSON.stringify(a.features ?? null)
    )
      return;
    room.setMe(a);
    this.note("announce", a.engine);
  }

  // The room's engine, kept while the document, the members and the host are the same:
  // { engine, missing, unknown } for the next match (the host and the lineup's players,
  // this browser among them only when it plays or hosts), and `speak`, the engine this
  // browser announces, which counts it either way.
  roomEngine() {
    const r = this.room;
    const k = this.roomKey;
    if (
      k &&
      k.doc === r.doc &&
      k.members === r.members &&
      k.host === r.host &&
      k.you === r.you
    )
      return k.value;
    const mine = roomEngineFor(r.doc, r.members, r.host, r.you, this.carries);
    const counted = r.isHost() || !!sideOf(r.doc, r.you);
    const room = counted ? mine : roomEngineFor(r.doc, r.members, r.host);
    const value = { ...room, speak: mine.engine };
    this.roomKey = {
      doc: r.doc,
      members: r.members,
      host: r.host,
      you: r.you,
      value,
    };
    return value;
  }

  // In the lobby: announce the room's engine, fetch its bundle ahead of START, and say
  // what keeps the next match from starting when the players share no engine.
  lobbyEngine() {
    const r = this.room;
    if (!this.lobby || this.mode !== "lobby" || r.status !== "open") return;
    const e = this.roomEngine();
    this.speak(e.speak);
    this.sayName();
    this.prefetch(e.engine);
    this.keepTogo(e.engine);
    const text = e.engine ? null : this.blockedText(e);
    this.lobby.setEngine(text);
    const key = text && JSON.stringify([e.missing, e.unknown]);
    if (key && key !== this.blockedKey) {
      this.note("engine-blocked", e.missing.length, e.unknown.length);
      // the players share no version: this tab may be the one left open across a
      // deploy, so it asks now rather than at its next ten minutes (src/net/freshness.js)
      this.freshness?.check?.(true);
    }
    this.blockedKey = key;
  }

  // Whether the room's engine (or the one named) has the throw to go (engine 1.4).
  takesTogo(mm = undefined) {
    try {
      return (engineConstants(mm).MATCH_OPTIONS || []).some(
        ([k]) => k === "togo",
      );
    } catch {
      return false;
    }
  }

  // The host keeps the throw to go's setting in the document (engine 1.4): the engine's
  // own default is off, the game's is on, and a write by an engine before 1.4 (an
  // iPhone host before this one) drops it. Written once a document while the next
  // match's engine has it, nobody has started, and it is missing.
  keepTogo(mm) {
    const r = this.room;
    if (!r?.isHost() || !mm || !this.takesTogo(mm)) return;
    const doc = r.doc;
    if (!doc || doc.started || doc.settings?.togo) return;
    if (this.togoKept === doc) return;
    this.togoKept = doc;
    const saved = prefs.get("pitchOptions", {});
    const togo = this.togoOff || saved?.togo === "off" ? "off" : "on";
    this.write((d) =>
      d.settings?.togo
        ? null
        : setOptions(
            d,
            gameOptions({ togo }, sceneId(optionsOf(d, mm).scene), mm),
            mm,
          ),
    );
  }

  // Load a carried engine before it is needed (the room's, ahead of START).
  prefetch(mm) {
    const reg = this.engines;
    if (!mm || !reg?.has(mm) || reg.loaded(mm) || this.prefetching === mm)
      return;
    this.prefetching = mm;
    reg.loadEngine(mm).then(
      () => {
        this.prefetching = null;
        // the lobby's rows are the room engine's: drawn again now it is in
        this.renderLobby();
      },
      (err) => {
        this.prefetching = null;
        this.note("prefetch", mm, String(err?.message || err));
      },
    );
  }

  // The engine a match on major.minor `mm` is played with here: null when the page does
  // not carry it. A promise while it loads.
  async engineOf(mm) {
    const reg = this.engines;
    if (!reg?.newest) return mm === ENGINE ? this.newestEngine : null;
    if (!reg.has(mm)) return null;
    return reg.loaded(mm) ?? (await reg.loadEngine(mm));
  }

  // The lobby's words when no engine is carried by the host and every player: who stands
  // in the way and what to do, in a player's words. The site plays the newest engine
  // and the live older ones (docs/ENGINES.md), so a player on an engine older than all
  // of them is told to update, and this page, when it is the older one, to reload. No
  // version numbers: "the newest" says what to get.
  blockedText(e) {
    const r = this.room;
    const byId = new Map(r.members.map((m) => [m.id, m]));
    const carriedOf = (id) =>
      id === r.you ? this.carries : carriedBy(byId.get(id)?.me);
    const missing = [...new Set([...e.missing, ...e.unknown])];
    const mine = this.carries[0];
    const lines = [];
    if (missing.includes(r.you))
      lines.push(
        "This pitch needs the newest version of the game. Reload the page to update.",
      );
    const older = [];
    const newer = [];
    for (const id of missing) {
      if (id === r.you) continue;
      const list = carriedOf(id);
      if (list.length && compareEngines(list[0], mine) > 0) newer.push(id);
      else older.push(id);
    }
    const who = (ids) => namesLine(ids.map((id) => this.nameOf(id)));
    const has = (ids) => (ids.length > 1 ? "have" : "has");
    // kindly (docs/VERSIONS.md "What a pitch says"): the host hears who, everyone else
    // that a player needs to update
    if (older.length)
      lines.push(
        r.isHost()
          ? UPDATE_WORDS.host(older.map((id) => this.nameOf(id)))
          : UPDATE_WORDS.someone(older.length),
      );
    if (newer.length && !missing.includes(r.you))
      lines.push(
        `${who(newer)} ${has(newer)} a newer version of the game than this page. Reload the page to update, or ${who(newer)} can watch.`,
      );
    return lines.join(" ") || null;
  }

  // The card for an engine that is not the pitch's (mayPlay's refusal). The pitch can
  // still be watched: WATCH closes it.
  showVersion(p, after = null) {
    const v = versionNotice(p.engine, p.match, p.why);
    this.note("engine", p.why, p.match ?? null);
    const close = this.cards.notice({
      kicker: `PITCH ${this.code}`,
      title: v.title,
      text: v.text,
      actions: [
        ...(v.reload ? [["RELOAD", reload, "go"]] : []),
        [
          "WATCH",
          () => {
            close();
            after?.();
          },
          v.reload ? "" : "go",
        ],
      ],
      test: "engine-differs",
    });
  }

  // The host forgets members who left the room for good, between matches.
  pruneLater() {
    clearTimeout(this.pruneTimer);
    this.pruneTimer = setTimeout(() => {
      if (!this.room.isHost() || this.mode !== "lobby") return;
      const ids = this.room.members.map((m) => m.id);
      this.write((d) => pruneTeams(d, ids));
    }, 300);
  }

  // START (the host): the match is made here, on the room's engine, then committed. The
  // write checks the room's engine and the lineup again on the document it goes on: a
  // member who joined, left or changed seat meanwhile changes them, and START begins
  // again from there (a few times at most).
  async start(tries = 0) {
    const room = this.room;
    if (!room.isHost() || this.mode !== "lobby" || this.starting) return;
    const doc = room.doc;
    // every name the match takes passes the check here first, so an honest host never
    // starts a match the pitch server would refuse (docs/MULTIPLAYER.md "Names")
    const e = this.roomEngine();
    // the seats with no kept name are named by the lineup (engine 3.0.3), on the
    // match's engine, from every member on the pitch
    let lu = this.checkedLineup(lineup(doc, room.members, e.engine));
    if (!lu) {
      this.lobby.say("Nobody is on a team yet.");
      return;
    }
    if (!e.engine) {
      this.note("start-refused", e.missing.length, e.unknown.length);
      this.lobbyEngine();
      return;
    }
    const mm = e.engine;
    // the room's engine first: startCheck is that engine's own call, and an older one
    // answers only once it has loaded (the lobby's prefetch may not be done, or failed)
    let engine = null;
    this.starting = true;
    try {
      engine = await this.engineOf(mm);
    } catch (err) {
      this.note("engine-failed", mm, String(err?.message || err));
    } finally {
      this.starting = false;
    }
    if (!engine) {
      this.lobby.say(
        "This match's version of Throwing Wood did not load. Reload the page to try again.",
      );
      return;
    }
    if (!room.isHost() || this.mode !== "lobby") return;
    // the room moved while the engine loaded: from the top
    if (room.doc !== doc) return tries < 3 ? this.start(tries + 1) : undefined;
    // a match on an engine without the themed words (1.13) takes every name in classic
    // words, whatever a member last sent (src/net/pitch-names.js)
    if (!themedEngine(mm)) lu = this.classicLineup(lu);
    // an engine before 3.0 takes no typed name: its stand-in
    else lu = lineupFor(lu, mm, this.names);
    const ok = startCheck(
      lu.players,
      speakAs(room.members, mm),
      room.you,
      mm,
      doc,
    );
    if (!ok.ok && ok.why) {
      // the lineup itself (engine 0.17): no person plays, a team over six, a seat's
      // level; the engine's own sentence
      this.lobby.say(ok.text);
      this.note("start-refused", ok.why);
      return;
    }
    if (!ok.ok) {
      const who = [...ok.differ, ...ok.unknown].map((id) => this.nameOf(id));
      this.lobby.say(UPDATE_WORDS.host(who));
      this.note("start-refused", ok.differ.length, ok.unknown.length);
      return;
    }
    const now = new Date();
    const opts = matchOptions(
      doc,
      lu,
      {
        seed: Math.floor(Math.random() * 2 ** 31),
        start: startStamp(now),
      },
      mm,
    );
    // the blind throw to go (engine 1.5.0): the match's engine has it, so every player
    // has it (mayPlay), and the option is in the start, so every member's engine plays
    // commit and reveal. An older match engine plays the open form.
    if (opts.togo && pitchFeatures(mm).togoBlind) opts.togoBlind = true;
    // a side of several plays under the team name the host picked in the lobby (or
    // one rolled now); a side of one under its player's name (matchOptions)
    for (const s of ["A", "B"]) {
      const t = opts.teams?.[s];
      if (!t || lu.cpu === s || (lu.players[s] ?? []).length < 2) continue;
      const picked = doc?.teamNames?.[s];
      const name = this.names.valid("team", picked).ok
        ? picked
        : this.names.roll("team").text;
      t.name = themedEngine(mm) ? name : this.names.classic("team", name);
    }
    const n = lobbyOf(doc).n + 1;
    this.match = { players: lu.players, cpu: lu.cpu };
    this.matchMm = mm;
    this.refused = null;
    this.clearOutOfStep();
    this.game.forgetBlind?.();
    this.local = { n, seq: 0 };
    this.mode = "match";
    this.lobby.hide();
    this.game.useEngine(engine);
    this.control = this.controlHere();
    this.game.seat = this.seatFor(this.control);
    this.game.newMatch(opts);
    const { snap, hash } = this.game.engine.snapshotWithHash();
    this.speak(mm);
    this.note("start-on", mm);
    // The document gets the match's header (who plays, the computer, the host, the
    // engine) and its number; the snapshot, the hash and `meta` (what a replay needs
    // besides the log) go beside it in the start (PROTOCOL.md `start`), never in it.
    const full = startMatch(
      doc,
      {
        snap,
        hash,
        players: lu.players,
        cpu: lu.cpu,
        host: room.you,
        setup: opts,
        members: speakAs(room.members, mm),
      },
      mm,
    );
    if (!full) {
      this.mode = "lobby";
      this.toLobby();
      this.lobby.say("The match could not start. Try again.");
      return;
    }
    const fm = full.match;
    const header = {
      ...full,
      match: {
        n: fm.n,
        players: fm.players,
        cpu: fm.cpu ?? null,
        host: fm.host,
        engine: fm.engine,
      },
    };
    // `engine` is the match's major.minor (what picks the engine to replay it on);
    // `version` the full one it was started on, for the records (the old rider's `e`).
    const meta = {
      v: 1,
      setup: fm.setup,
      engine: fm.engine,
      version: engine.version ?? null,
      players: fm.players,
      cpu: fm.cpu ?? null,
    };
    this.match = header.match;
    // the host gets no `start` frame of its own (onStart): its faces are taken here
    this.takeFaces(header.match);
    this.newLog(n, hash, meta);
    let r = null;
    try {
      r = await room.start({ doc: header, n, h: hash, snap, meta });
    } catch (err) {
      this.note("start", err.code);
    }
    if (!r) {
      // someone wrote first (a member joined or changed side): from the top on the
      // newer document, a few times at most
      this.note("start-lost", tries + 1);
      if (this.mode === "match" && this.local.n === n) this.toLobby();
      if (tries < 3 && room.doc && !lobbyOf(room.doc).started)
        return this.start(tries + 1);
      room.resync();
      return;
    }
    // the host's own start is not entered from the pitch's news: counted here
    if (this.mode === "match" && this.local.n === n)
      this.countMatch({ n, fresh: true }, mm);
    if (this.mode === "match") this.afterEnter();
  }

  // PLAY AGAIN or NEXT GAME (any player, engine 1.13.1): back to the lobby with the
  // same teams and this match's winner, counted in a series, and `again`, which the
  // host's browser answers by starting the next match (startAgain). LOBBY (`again`
  // false): back to the lobby to change teams or options. `win` is the side this
  // browser's own engine saw win.
  rematch(again = true) {
    this.moment?.close?.(true);
    const win = this.game?.need?.kind === "over" ? this.winSide() : null;
    this.write((d) => backToLobby(d, this.local.n, win, again));
  }

  // The side that won the match on screen ("A" or "B"), or null.
  winSide() {
    const s = this.game?.need?.winner?.winner;
    return s === "A" || s === "B" ? s : null;
  }

  // The host, between matches: PLAY AGAIN asked (the document's `again`) is answered
  // with START, once a match number, so a start the engine refuses (a player on another
  // version) is said once and left to the host's START.
  startAgain() {
    const r = this.room;
    if (!r?.isHost() || this.mode !== "lobby" || r.status !== "open") return;
    if (this.starting || !r.doc?.again) return;
    const l = lobbyOf(r.doc);
    if (!l.again || this.againFor === l.n) return;
    this.againFor = l.n;
    this.note("again", l.n);
    this.start();
  }

  // A new match's log, kept here so its replay can be watched at its end without asking
  // the api; null when this browser has not seen every action.
  newLog(n, h0, meta) {
    // Take the signed-in baseline before verification can count this game.
    this.badgeStart =
      this.badges &&
      !this.observe &&
      profileId() &&
      !this.kidHere() &&
      engineHasBadges(this.matchMm)
        ? { n, owner: profileId(), self: momentSelf(this.badges.api, true) }
        : null;
    // a new match: the last one's badge moment, if still up, goes (no winner card after)
    this.moment?.close?.(true);
    this.acts = [];
    this.emotesHere = [];
    this.actAt = Date.now();
    this.h0 = h0;
    this.meta = meta;
    this.head = { seq: 0, h: h0 };
    this.overSnap = null;
    this.local = { n, seq: 0 };
  }

  // ---------- the match ----------

  // Who acts now, for the seats (src/net/seats.js): one object while the match, the
  // host and the members are the same, so the seats' answers are kept between changes
  // and the render loop never crosses to the engine for them.
  ctx() {
    const r = this.room;
    const members = r?.members || [];
    const host = r?.host;
    const k = this.ctxKey;
    if (k && k.members === members && k.host === host && k.match === this.match)
      return k.ctx;
    const ctx = {
      players: this.match?.players || NO_PLAYERS,
      cpu: this.match?.cpu ?? null,
      host,
      connected: members.filter((m) => m.connected).map((m) => m.id),
    };
    this.ctxKey = { members, host, match: this.match, ctx };
    return ctx;
  }

  // This browser's control: none while its engine may not play this match (mayPlay).
  controlHere() {
    // a throw to go's need says whose baton this browser throws (engine 1.4)
    const n = this.game?.need;
    return this.refused || this.observe || this.outOfStep || this.rebuildWait
      ? NO_CONTROL
      : controlFor(this.ctx(), this.you, n?.kind === "togo" ? n : null);
  }

  seatFor(control) {
    return {
      sides: control.sides,
      cpu: control.cpu,
      ...(Array.isArray(control.togo) ? { togo: control.togo } : {}),
      mayAct: (need) =>
        this.mode === "match" &&
        !this.refused &&
        !this.observe &&
        !this.outOfStep &&
        !this.rebuildWait &&
        mayAct(need, this.ctx(), this.you),
    };
  }

  // Seats are recomputed when members or the host change, and on the
  // controller's clock; never in the middle of a playback.
  refreshSeat() {
    const game = this.game;
    // never in the middle of a playback or a watched raise (src/game/lift.js)
    if (this.mode !== "match" || game.phase === "play" || game.phase === "lift")
      return;
    const c = this.controlHere();
    game.localSide = this.sideHere();
    this.syncView();
    if (!sameControl(c, this.control)) {
      const gotCpu = c.cpu && !this.control?.cpu;
      this.control = c;
      game.setSeat(this.seatFor(c));
      // the new host takes over a computer's throw the old host was holding
      if (gotCpu && game.need?.cpu && !this.busy())
        game.adopt(game.engine.snapshot());
      return;
    }
    // a raise or punishment kubb that has become (or stopped being) ours
    if (["wait", "raise", "punish"].includes(game.phase)) {
      const may = game.mayAct();
      if (may !== (game.phase !== "wait")) game.enter(game.engine.view());
    }
  }

  busy() {
    return this.pending > 0 || this.queue.length > 0;
  }

  // An action taken here: committed at once (PROTOCOL.md `act`: the action, the hash
  // and snapshot after it), and play goes on without waiting for the answer. The pitch
  // client sends it again after a reconnect until the pitch answers; a refusal (someone
  // else was first) brings the whole pitch back (onRefused).
  onAction(action, snap, hash) {
    if (
      this.mode !== "match" ||
      this.refused ||
      this.observe ||
      this.outOfStep ||
      this.rebuildWait ||
      snap == null
    )
      return;
    const engine = this.game.engine;
    const limit = this.room.limits?.snapBytes ?? SNAPSHOT_BYTES;
    const wireSnap =
      engine.has?.("snapshotTransfer") && utf8.encode(snap).byteLength > limit
        ? engine.snapshotTransfer(snap)
        : snap;
    const n = this.local.n;
    const seq = this.local.seq + 1;
    this.local.seq = seq;
    this.head = { seq, h: hash };
    this.acts?.push({ a: action, h: hash, ts: Date.now() });
    this.actAt = Date.now();
    let over = false;
    try {
      over = engine.need()?.kind === "over";
    } catch {
      // no need to read: not the end
    }
    if (over) this.overSnap = snap;
    this.room.act({ n, seq, a: action, h: hash, snap: wireSnap, over });
    this.note("commit", seq);
    // a baton to go is kept until the pitch takes it: both sides release at once, so
    // the other's may take this seq first (onRefused)
    if (action?.type === "togo") this.togoSent = { n, seq, a: action };
  }

  onOk({ seq, dup }) {
    this.note("ok", seq, dup ? "dup" : "");
  }

  // Someone else committed this seq first: their action is on its way, or already here;
  // the whole pitch is asked for and its snapshot taken (onState).
  onRefused({ seq, why }) {
    this.note("refused", seq, why);
    this.queue.length = 0;
    // our baton to go lost the race for its seq to the other side's: it is thrown
    // again here once the pitch's state is in (retryTogo), not lost
    const t = this.togoSent;
    if (t && t.n === this.local.n && seq <= t.seq) this.togoRetry = t;
    this.togoSent = null;
    this.room.resync();
  }

  // After the pitch's state is taken: the baton to go the pitch refused, applied again
  // and committed as the next action, while the match still owes it.
  retryTogo() {
    const t = this.togoRetry;
    if (!t) return;
    this.togoRetry = null;
    if (this.mode !== "match" || this.local.n !== t.n) return;
    if (this.game.reapplyTogo(t.a)) this.note("togo again", t.a.side);
  }

  // ---------- the pitch's news ----------

  // `joined` (every connect) and `state` (a resync): the lobby document and the match
  // as the pitch holds them. A whole match (`full`) comes with the snapshot at its head;
  // a resume only with the header, its missed actions following as `acts`.
  onState({ doc, match }) {
    if (this.mode === "gone" || this.mode === "sealed") return;
    if (this.mode === "replay" || this.engineWait) {
      this.stale = true; // looked at again when the replay ends or the engine is in
      return;
    }
    const started = !!doc?.started && !!doc?.match && !!match;
    if (!started) {
      if (this.mode === "match") this.toLobby();
      this.onMembers();
      this.renderLobby();
      return;
    }
    if (match.full) {
      const m = { ...doc.match, ...match, hash: match.h, snap: match.snap };
      if (this.mode === "match" && this.local.n === match.n) {
        // the same match: in step unless the head moved past this browser, or its hash
        // is not the head's. This browser's own actions not answered yet (the pitch
        // client sends them again now) may stand between the head and here: then here
        // is the head with them played, and nothing is taken.
        const own = this.ownAhead(match);
        const behind = this.local.seq !== match.seq + own.length;
        let differs = false;
        try {
          differs = this.game.engine.hash().hash !== (own.at(-1)?.h ?? match.h);
        } catch {
          differs = true;
        }
        if (this.outOfStep) {
          // out of step: the match stays where it last agreed (a new match clears it)
        } else if (this.trusted()) {
          // engine 1.5.0: a head is never taken on trust. pitch.decide with verify says
          // "rebuild" where it said "adopt"; "same" with another hash is made again too
          const d = decide(
            { n: this.local.n, seq: this.local.seq - own.length },
            {
              started: true,
              match: { n: match.n, seq: match.seq, snap: match.snap ?? "" },
            },
            null,
            false,
            { verify: true },
          );
          if (d.kind !== "same" || differs) {
            this.note(
              "rebuild",
              match.seq,
              d.kind,
              d.why ?? (differs ? "hash" : ""),
            );
            this.rebuildMatch(m);
          }
        } else if (behind || differs) {
          this.note("adopt", match.seq, behind ? "behind" : "hash");
          this.adoptMatch(m);
        }
      } else {
        // joined or reloaded mid-match: the faces of the players here now (a resync of
        // the same match keeps the ones taken before)
        this.takeFaces(m);
        this.enterMatch(m);
      }
    } else if (this.mode !== "match" || this.local.n !== match.n) {
      // a resume of a match this page is not in (it cannot be, but be safe)
      this.room.resync();
    }
    this.retryTogo();
    this.onMembers();
  }

  // This browser's actions after the head `match` that the pitch has not answered, as
  // { seq, h }, when they follow on from it one by one; [] otherwise.
  ownAhead(match) {
    const out = [];
    let seq = match.seq;
    const mine = (this.room.pending ?? [])
      .filter((p) => p.n === match.n && p.seq > match.seq)
      .sort((x, y) => x.seq - y.seq);
    for (const p of mine) {
      if (p.seq !== seq + 1) return [];
      seq = p.seq;
      out.push({ seq: p.seq, h: p.msg?.h });
    }
    return out;
  }

  // A lobby write (ours or anyone's). A rematch takes the pitch back to the lobby; a
  // new match comes as its own `start`.
  onDoc({ doc }) {
    if (this.mode === "gone" || this.mode === "sealed") return;
    if (this.mode === "replay" || this.engineWait) {
      this.stale = true;
      return;
    }
    if (!doc?.started && this.mode === "match") this.toLobby();
    this.renderLobby();
    this.catchUpScene();
  }

  // The host started a match.
  onStart({ doc, n, h, snap, meta }) {
    if (this.mode === "gone" || this.mode === "sealed") return;
    if (this.mode === "replay" || this.engineWait) {
      this.stale = true;
      return;
    }
    this.newLog(n, h, meta);
    this.takeFaces(doc.match);
    // READY is for one game: off again as it starts
    if (this.room?.me?.ready) this.room.setMe({ ready: null });
    this.enterMatch({
      ...doc.match,
      n,
      seq: 0,
      hash: h,
      snap,
      over: false,
      fresh: true,
    });
  }

  // Actions others committed, in order. Each must be the next after this browser's;
  // a gap (something missed) asks for the whole pitch.
  onActs(acts) {
    if (this.mode === "replay" || this.engineWait) {
      this.stale = true;
      return;
    }
    // a rebuild being computed in slices (engine 1.7.0): what comes in meanwhile is held
    // as it came and taken once the rebuilt head is this browser's (rebuildMatch), so its
    // sequence and log follow on from that head
    if (this.rebuilding && this.game.engine.job) {
      this.rebuilding.held.push(...acts);
      return;
    }
    if (this.rebuilding) this.rebuildDropped();
    // out of step, nothing more is played; waiting for a head's log, what comes after
    // the head is in the next state (the pitch sends the log before any later frame)
    if (this.mode !== "match" || this.outOfStep || this.rebuildWait) return;
    const now = Date.now();
    for (const a of acts) {
      if (a.n !== this.local.n || a.seq <= this.local.seq) continue;
      if (a.seq !== this.local.seq + 1) {
        this.note("gap", this.local.seq, a.seq);
        this.queue.length = 0;
        this.room.resync();
        return;
      }
      this.local.seq = a.seq;
      this.head = { seq: a.seq, h: a.h };
      this.acts?.push({ a: a.a, h: a.h, ts: a.ts });
      this.actAt = Date.now();
      // a throw is drawn after its aim has played out on this screen (src/net/aim.js)
      const due =
        now + (a.a?.type === "throw" ? this.aimIn.holdFor(a.ts, now) : 0);
      this.queue.push({
        seq: a.seq,
        action: a.a,
        hash: a.h,
        due,
        over: a.over,
        // who sent it, and the host as of its frame (every host of the match for one
        // replayed in a resume): engine 1.5's applyFrom
        from: a.from ?? null,
        host: a.host ?? null,
        hosts: a.hosts ?? null,
      });
    }
    this.drain();
  }

  // Play the queued actions, one playback at a time; each must end on the committed
  // hash, or the whole pitch is asked for (its snapshot is the head's). Held, like a
  // playback, while a raise is watched (`lift`, src/game/lift.js): the Game would only
  // queue the action and answer nothing; the raise's own end drains again (onNeed), and
  // what waits here hurries the watched raise (game.backlog).
  drain() {
    const game = this.game;
    game.backlog ??= () => this.queue.length;
    // a head waiting for its log to be made again, or a match out of step: nothing is
    // applied (rebuildMatch drains once it is in step)
    // (a rebuild or an action computed in slices, engine 1.7.0: what comes after waits
    // for it, as it waits for a playback; its completion drains again)
    // (a rebuild dropped with the session it ran on, a match adopted over it, is over)
    if (this.rebuilding && !game.engine.job) return this.rebuildDropped();
    if (this.rebuildWait || this.outOfStep || this.rebuilding) return;
    while (
      this.queue.length &&
      game.phase !== "play" &&
      game.phase !== "lift" &&
      !game.engine.job
    ) {
      const e = this.queue[0];
      if (e.due > Date.now()) {
        clearTimeout(this.drainTimer);
        this.drainTimer = setTimeout(() => this.drain(), e.due - Date.now());
        return;
      }
      this.queue.shift();
      const trusted = this.trusted();
      // an older match engine (1.4, 1.0) has no applyFrom: the sender is checked here
      // first, with what those engines have (senderMay over pitch.mayAct)
      if (!trusted && this.matchMm !== undefined && this.senderRefused(e))
        return;
      let r;
      try {
        r = game.applyRemote(
          e.action,
          trusted ? { from: e.from, ctx: this.trustCtx(e) } : null,
          // a throw computed in slices (engine 1.7.0): judged once it is complete
          (full) => {
            if (this.applied(e, trusted, full)) this.drain();
          },
        );
      } catch (err) {
        r = { ok: false, why: String(err?.message || err) };
      }
      if (r?.inFlight) return;
      if (!this.applied(e, trusted, r)) return;
    }
  }

  // An incoming action's answer `r` from the Game (applyRemote): refused, out of step;
  // off the committed hash, a resync; else in step. Returns whether to go on.
  applied(e, trusted, r) {
    const game = this.game;
    // engine 1.5.0: a refused action is not a resync: the match is out of step,
    // on the last good state, the one before it
    if (trusted && r && r.ok === false) {
      this.local.seq = e.seq - 1;
      this.goOutOfStep({
        why: r.why ?? null,
        refused: r.refused ?? "engine",
        seq: e.seq,
        from: e.from,
      });
      return false;
    }
    const ok = r && r.ok !== false && game.engine.hash().hash === e.hash;
    this.note("apply", e.seq, ok ? "ok" : "resync");
    if (!ok) {
      this.queue.length = 0;
      this.room.resync();
      return false;
    }
    if (e.over) this.overSnap = game.engine.snapshot();
    return true;
  }

  // The match's own engine (docs/ENGINES.md "Playing together"): a carried one not loaded
  // yet holds the pitch's news until it has (waitFor); one this page does not carry is
  // watched, never played, and says so. `m`: the header with n, seq, hash, snap, over.
  enterMatch(m) {
    const mm = majorMinor(m.engine);
    const reg = this.engines?.newest ? this.engines : null;
    const carried = reg ? reg.has(mm) : mm === ENGINE;
    const failed = this.engineFailed === mm;
    if (carried && reg && !failed && !reg.loaded(mm)) return this.waitFor(mm);
    // a match whose snapshot holds a name or line the game did not make (a forged
    // start: an honest host checks its names, and so does the pitch server, but the
    // snapshot is opaque to the server) is not shown: the engine judges the whole
    // snapshot (names.check, since 0.13.4), and every adopt below goes through its
    // strict door too
    if (carried && !this.snapAllowed(m.snap, mm, m.players))
      return this.refuseNames(m.n);
    // another match than the one out of step: it starts afresh
    if (this.outOfStep && this.outOfStep.n !== m.n) this.clearOutOfStep();
    if (this.local.n !== m.n) {
      this.game.forgetBlind?.();
      this.restoreBlind(m.n);
    }
    this.mode = "match";
    this.arrivedOver = m.over ? m.n : null;
    this.match = {
      players: m.players,
      cpu: m.cpu ?? null,
      host: m.host,
      engine: m.engine,
    };
    if (!m.fresh) {
      // arrived part way (or after the end): the log so far is not here
      this.acts = null;
      this.meta = m.meta ?? null;
      this.h0 = m.h0 ?? null;
    }
    this.local = { n: m.n, seq: m.seq };
    this.head = { seq: m.seq, h: m.hash };
    this.overSnap = m.over ? m.snap : null;
    this.queue.length = 0;
    this.aimIn.clear();
    this.lobby?.hide();
    this.cards.close();
    this.game.shownCards.clear();
    // Check every member before giving out control: a watcher can become host and
    // run the computer too. A refused engine never takes either side or the CPU.
    const permission = failed
      ? { ok: false, why: "load", engine: ENGINE, match: mm }
      : carried
        ? mayPlay(mm, m, mm)
        : mayPlay(ENGINE, m);
    this.refused = permission.ok ? null : permission;
    this.matchMm = this.refused ? undefined : mm;
    this.enteredHost = this.room.host; // checkRefusedHost: a host that changes after
    this.game.useEngine(
      this.refused ? this.newestEngine : (reg?.loaded(mm) ?? this.newestEngine),
    );
    this.control = this.controlHere();
    this.game.seat = this.seatFor(this.control);
    this.game.localSide = this.sideHere();
    this.syncView();
    this.countMatch(m, mm);
    // a match on an engine this page does not carry (docs/ENGINES.md) is
    // watched at most: its snapshot is drawn when this engine can read it, and the card
    // says why it is not played; one it cannot read is not drawn at all
    if (!carried) {
      try {
        this.game.adopt(m.snap); // the strict door: a refusal is not drawn either
      } catch (err) {
        this.note("adopt-refused", mm, String(err?.message || err));
      }
      this.note("start", m.n, m.seq);
      this.showVersion(this.refused);
      this.afterEnter();
      return;
    }
    // engine 1.5.0: the head is never taken on trust. The match is made again from its
    // start and the pitch's log and the head verified against it (rebuildMatch); until
    // the log is in, nothing is drawn of it and nothing is sent. An older engine has no
    // rebuild: its head is adopted, as before (docs/MULTIPLAYER.md "On a mixed pitch").
    if (this.trusted()) {
      this.overSnap = null;
      this.rebuildMatch(m);
      if (this.mode !== "match") return;
    } else if (!this.adoptSnap(m.snap, m.n)) return;
    // a match that ended with no `over` on its last action: the engine says so, after
    // the winner card went up, so it goes up again as an arrival's
    if (
      !m.over &&
      !this.rebuildWait &&
      !this.outOfStep &&
      this.game.engine.need().kind === "over"
    ) {
      this.arrivedOver = m.n;
      this.overSnap = m.snap;
      if (this.game.need?.kind === "over") this.onNeed(this.game.need);
    }
    this.note("start", m.n, m.seq);
    if (!this.refused) this.speak(mm);
    if (this.refused) this.showVersion(this.refused);
    else if (!this.game.localSide && this.arrivedOver !== m.n) {
      // a watcher arriving at a match under way; never at one that is over
      this.watchNoteUntil = Date.now() + tune.watchNoteMs;
    }
    this.afterEnter();
  }

  // The counts of a match on the pitch (docs/ANALYTICS.md), once a match: its screen,
  // and its start for a player here who saw it start; a Kid match (the lobby's Kid
  // match, `computer` "kid") counts only its start and its end.
  kidHere(mm = this.matchMm) {
    try {
      return optionsOf(this.room.doc, mm)?.computer === "kid";
    } catch {
      return false;
    }
  }

  // Your online games (src/net/history.js): a game this device plays a side in, kept
  // on the device with its link; a reload keeps the same line.
  keepGame(m, mm) {
    const side = this.sideHere();
    if (!side || this.refused) return;
    let sr = null;
    try {
      sr = seriesOf(this.room?.doc, null, mm);
    } catch {
      sr = null;
    }
    gameStarted({
      code: this.code,
      n: m.n,
      side,
      names: { A: this.sideName(m, "A"), B: this.sideName(m, "B") },
      of: sr?.of ?? 1,
      game: sr?.game ?? null,
    });
  }

  countMatch(m, mm) {
    if (this.countedMatch === m.n) return;
    this.countedMatch = m.n;
    const kid = this.kidHere(mm);
    counter().setKid(kid);
    counter().screen("/online/match");
    this.keepGame(m, mm);
    if (!m.fresh || !this.sideHere() || this.refused) return;
    if (kid) return counter().action("match_started_kid");
    counter().action("match_started_online");
    let scene = null;
    try {
      scene = sceneAction(sceneId(optionsOf(this.room.doc, mm)?.scene));
    } catch {
      scene = null;
    }
    if (scene) counter().action(scene);
  }

  // A match's carried engine is loading: the pitch's news waits, then the whole pitch is
  // asked for afresh.
  waitFor(mm) {
    if (this.engineWait === mm) return;
    this.engineWait = mm;
    this.note("engine-wait", mm);
    this.engines.loadEngine(mm).then(
      () => {
        this.engineWait = null;
        this.catchUp(true);
      },
      (err) => {
        this.engineWait = null;
        this.engineFailed = mm;
        this.note("engine-failed", mm, String(err?.message || err));
        this.catchUp(true);
      },
    );
  }

  // The pitch's news was held (a replay, an engine loading): the whole pitch again.
  catchUp(always = false) {
    if (!this.stale && !always) return;
    this.stale = false;
    this.room.resync();
  }

  afterEnter() {
    this.holler.hide(!this.mayHoller() || !this.hollersShown());
    this.aimOut.reset();
  }

  // ---------- engine 1.5.0: checked move by move ----------

  // Whether this match is played under engine 1.5's checks: the match's own engine has
  // applyFrom and rebuild (features, never versions), and this page plays it.
  trusted() {
    const e = this.game?.engine;
    return (
      this.mode === "match" &&
      !this.refused &&
      this.matchMm !== undefined &&
      !!e?.has?.("applyFrom") &&
      !!e.has("rebuild")
    );
  }

  // Every member who has been host during this match (the socket keeps them with the
  // log), else the host now.
  matchHosts() {
    const L = this.room?.log;
    const hosts = L && L.n === this.local.n ? (L.start?.hosts ?? []) : [];
    const now = this.room?.host;
    return now && !hosts.includes(now) ? [...hosts, now] : [...hosts];
  }

  // applyFrom's ctx for a queued action: the host as of its frame, or every host of the
  // match for one replayed in a resume; the match's players (read only for a start
  // whose players carry no key).
  trustCtx(e) {
    return {
      host: e.host ?? e.hosts ?? this.matchHosts(),
      players: this.match?.players ?? NO_PLAYERS,
    };
  }

  // A match on an engine before 1.5.0: an action whose sender may not send it is
  // refused before it is applied (senderMay, the same rule as 1.5's), and the match is
  // out of step. Returns whether it was refused.
  senderRefused(e) {
    let need = null;
    try {
      need = this.game.engine.need();
    } catch {
      return false;
    }
    const ctx = { ...this.ctx(), host: e.host ?? e.hosts ?? this.matchHosts() };
    let may = false;
    try {
      may = senderMay(e.action, need, ctx, e.from, this.matchMm);
    } catch (err) {
      this.note("sender-check", String(err?.message || err));
      return false;
    }
    if (may) return false;
    this.local.seq = e.seq - 1;
    this.goOutOfStep({
      why: "not a sender of this action",
      refused: "sender",
      seq: e.seq,
      from: e.from,
    });
    return true;
  }

  // The match made again from its start and the pitch's log (engine 1.5.0's rebuild),
  // and the offered head `m` (its seq, hash and snapshot) verified against it, never
  // taken. Verified: in step on the rebuilt state, the log whole here. Otherwise the
  // match is out of step and stays on the last good state. Waits for the log when it
  // is not here yet (the socket's `log` pages follow a full state; onLog).
  rebuildMatch(m) {
    const L = this.room?.log;
    const acts = L && L.n === m.n ? L.acts.filter((x) => x.seq <= m.seq) : null;
    if (!acts || acts.length !== m.seq) return this.waitForLog(m);
    this.cancelRebuildWait();
    const engine = this.game.engine;
    const start = L.start ?? {};
    const failed = (err) => ({
      ok: false,
      applied: 0,
      snap: null,
      why: String(err?.message || err),
    });
    // made again in slices where the engine has them (engine 1.7.0), a page that is
    // drawn: nothing is applied or sent until it completes (`rebuilding`)
    const token = { m, held: [] };
    let r;
    try {
      r = engine.rebuild(
        {
          ...(start.snap
            ? { start: start.snap }
            : { setup: start.meta?.setup ?? this.meta?.setup }),
          h0: start.h0 ?? m.h0 ?? undefined,
          log: acts.map((x) => ({ a: x.a, from: x.m ?? null, h: x.h })),
          ctx: { host: this.matchHosts(), players: this.match?.players },
          check: true,
          head: { h: m.hash, ...(m.snap ? { snap: m.snap } : {}) },
        },
        this.game.sliceable?.()
          ? (full) => {
              if (this.rebuilding !== token) return;
              this.rebuilding = null;
              this.rebuilt(m, acts, start, full);
              if (token.held.length) this.onActs(token.held);
            }
          : null,
      );
    } catch (err) {
      r = failed(err);
    }
    if (r?.inFlight) {
      this.rebuilding = token;
      return;
    }
    this.rebuilt(m, acts, start, r);
  }

  // A sliced rebuild whose job went with its session (a match adopted over it): it is
  // over, and what came in meanwhile is taken as it would have been.
  rebuildDropped() {
    const held = this.rebuilding?.held ?? [];
    this.rebuilding = null;
    if (held.length) this.onActs(held);
    else this.drain();
  }

  // The rest of rebuildMatch, with rebuild's answer `r`.
  rebuilt(m, acts, start, r) {
    // what came in after this head stays queued; what it covers is in the rebuild
    this.queue = this.queue.filter((e) => e.seq > m.seq);
    // r.ok: every action of the log was taken, every hash agreed, the start was h0.
    // A head whose snapshot is not the rebuilt one (a forged "Team A won" uploaded with
    // an honest action) is not taken: the rebuilt match is, and it is in step with the
    // log, which every member made.
    const good = r.ok === true;
    if (good && r.verified !== true) this.note("head-refused", m.seq);
    this.local.seq = good ? m.seq : (r.applied ?? 0);
    this.head = { seq: this.local.seq, h: r.hash ?? null };
    if (!good) {
      this.note("rebuild-refused", r.refusedAt ?? r.differsAt ?? null, r.why);
      this.goOutOfStep({
        why: r.why ?? "the head is not the match made again",
        refused: r.refused ?? null,
        seq: (r.refusedAt ?? r.differsAt ?? r.applied ?? 0) + 1,
        from: r.refusedAt != null ? (acts[r.refusedAt]?.m ?? null) : null,
      });
    } else {
      // the log is whole here now: the replay at the end needs no api
      this.acts = acts.map((x) => ({ a: x.a, h: x.h, ts: x.ts ?? null }));
      this.h0 = start.h0 ?? this.h0;
      this.meta = start.meta ?? this.meta;
      this.note("rebuilt", m.seq);
    }
    if (r.snap) {
      this.overSnap = r.over ? r.snap : null;
      if (!this.adoptSnap(r.snap, m.n)) return;
    }
    if (good) this.drain();
  }

  // The head's log is on its way (or the pitch could not send it now): nothing is
  // applied or sent meanwhile; asked for again every few seconds, a few times, and the
  // match is out of step if it never comes.
  waitForLog(m) {
    const w = this.rebuildWait;
    if (w) {
      w.m = m;
      return;
    }
    this.note("rebuild-wait", m.seq);
    const wait = { m, tries: 0, timer: null };
    const again = () => {
      if (this.rebuildWait !== wait) return;
      if (++wait.tries > tune.logTries) {
        this.cancelRebuildWait();
        return this.goOutOfStep({
          why: "the match's log did not come",
          refused: null,
          seq: wait.m.seq,
          from: null,
        });
      }
      this.room.resync();
      wait.timer = setTimeout(again, tune.logWaitMs);
    };
    wait.timer = setTimeout(again, tune.logWaitMs);
    this.rebuildWait = wait;
    if (this.control !== NO_CONTROL && this.mode === "match") {
      this.control = NO_CONTROL;
      this.game.seat = this.seatFor(NO_CONTROL);
    }
  }

  cancelRebuildWait() {
    if (!this.rebuildWait) return;
    clearTimeout(this.rebuildWait.timer);
    this.rebuildWait = null;
  }

  // The socket has the match's log (after a full state): the head waiting for it.
  onLog() {
    const w = this.rebuildWait;
    if (!w || this.mode !== "match") return;
    this.rebuildMatch(w.m);
    if (!this.rebuildWait && !this.outOfStep) this.refreshSeat();
  }

  // The match cannot go on as it is: one calm card, the last good state kept, nothing
  // more sent for it, the host offered TAKE OFF, NEW MATCH and LEAVE.
  goOutOfStep(info) {
    if (this.outOfStep) return;
    this.outOfStep = { ...info, n: this.local.n };
    this.queue.length = 0;
    clearTimeout(this.drainTimer);
    this.cancelRebuildWait();
    this.note("out-of-step", info.seq ?? null, info.refused ?? null, info.why);
    this.control = NO_CONTROL;
    if (this.mode === "match") this.game.setSeat(this.seatFor(NO_CONTROL));
    this.showOutOfStep();
    this.renderNet();
  }

  showOutOfStep() {
    const o = this.outOfStep;
    if (!o || this.mode !== "match") return;
    const r = this.room;
    const host = !!r?.isHost();
    this.outOfStepHost = host;
    this.closeOutOfStep?.();
    const from = o.from;
    const kick =
      host && from && from !== r.you && r.members.some((x) => x.id === from)
        ? { name: this.nameOf(from), go: () => this.kickNow(from) }
        : null;
    this.closeOutOfStep = outOfStepCard(this.cards, {
      code: this.code,
      host,
      kick,
      newMatch: host
        ? () => {
            this.closeOutOfStep?.();
            this.rematch();
          }
        : null,
      leave: this.home,
    });
  }

  clearOutOfStep() {
    this.cancelRebuildWait();
    if (!this.outOfStep) return;
    this.outOfStep = null;
    this.closeOutOfStep?.();
    this.closeOutOfStep = null;
  }

  // A blind throw to go's sealed batons (Game.blindKept), kept on this device with the
  // match's number, before the commitment is sent: a page reloaded between its
  // commitment and its reveal reveals once it is back (restoreBlind), or the round
  // would wait for good (the engine takes no second commitment for a side). Only this
  // pitch's newest match is kept, in localStorage (beside the member's key, never in
  // its `kubb.pitch.` slots, which the socket prunes).
  blindKey() {
    return `kubb.blind.${this.code}`;
  }

  keepBlind(kept) {
    try {
      // one pitch's at a time: a reveal is only of use in the round it was sealed in
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (k?.startsWith("kubb.blind.") && k !== this.blindKey())
          localStorage.removeItem(k);
      }
      localStorage.setItem(
        this.blindKey(),
        JSON.stringify({ n: this.local.n, kept: [...kept] }),
      );
    } catch {
      // no storage: the reveal lives as long as the page
    }
  }

  restoreBlind(n) {
    let saved = null;
    try {
      saved = JSON.parse(localStorage.getItem(this.blindKey()) || "null");
    } catch {
      saved = null;
    }
    if (saved?.n === n && Array.isArray(saved.kept))
      this.game.blindKept = new Map(saved.kept);
    else
      try {
        localStorage.removeItem(this.blindKey());
      } catch {
        // nothing kept
      }
  }

  // The host's TAKE OFF (the lobby's member row): asked first, then the pitch's `kick`.
  askKick(id) {
    if (!this.room?.isHost() || id === this.you) return;
    kickCard(this.cards, {
      pitch: this.pitchName() ?? this.pitchTag() ?? null,
      name: this.nameOf(id),
      go: () => this.kickNow(id),
      // the question took the lobby's place: it comes back
      done: () => {
        if (this.mode !== "lobby") return;
        this.lobby.show();
        this.renderLobby();
      },
    });
  }

  kickNow(id) {
    const sent = this.room?.kick(id);
    this.note("kick", id, sent ? "sent" : "not sent");
    // the out-of-step card again, without the member taken off
    if (this.outOfStep) {
      this.outOfStep = { ...this.outOfStep, from: null };
      this.showOutOfStep();
    }
  }

  adoptMatch(m) {
    this.queue.length = 0;
    this.local.seq = m.seq;
    this.head = { seq: m.seq, h: m.hash };
    // the log here is no longer whole: the replay comes from the api
    this.acts = null;
    if (m.over) this.overSnap = m.snap;
    this.adoptSnap(m.snap, m.n);
  }

  // Is a pitch's snapshot one the engine would show? names.check on the match's own
  // engine (the newest when it is not loaded): every name and line in it, both copies.
  // A typed name passes names.check on its shape alone (engine 3.0), so one in the
  // snapshot must also be a name of the match header's players, which the pitch server
  // checked against the members' signed cards (PROTOCOL.md "Typed names"); the snapshot
  // itself is opaque to the server, so a forged start could carry any typed name.
  snapAllowed(snap, mm, players) {
    const e =
      this.engines?.loaded?.(mm) ?? this.newestEngine ?? this.game.engine;
    try {
      const r = e.call("names.check", { snap });
      return r.allowed === true && typedFromPlayers(r, players);
    } catch {
      return false;
    }
  }

  // Every snapshot from outside is adopted through the engine's strict door
  // (Game.adopt, restoreChecked). A refusal changes nothing in the Game, and the page
  // says the match cannot be shown. Returns whether it was adopted.
  adoptSnap(snap, n = this.local?.n ?? null) {
    // a later snapshot of the match (a resync, its winner card) names no typed name its
    // header's players do not (snapAllowed); the strict door judges the rest
    if (this.match?.players) {
      let r = null;
      try {
        r = this.game.engine.call("names.check", { snap });
      } catch {}
      if (r && !typedFromPlayers(r, this.match.players)) {
        this.refuseNames(n);
        return false;
      }
    }
    try {
      this.game.adopt(snap);
      return true;
    } catch (err) {
      if (!(err instanceof NamesRefused)) throw err;
      this.refuseNames(n);
      return false;
    }
  }

  // A match whose names the game did not make: not shown. The engine's places are for
  // a developer's log only; the player sees one sentence.
  refuseNames(n) {
    if (this.namesRefused === n) return;
    this.namesRefused = n;
    this.note("names-refused", n);
    if (this.mode === "match") this.mode = "gone";
    this.lobby?.hide();
    this.cards.notice({
      kicker: `PITCH ${this.code}`,
      title: "Cannot show this match",
      text: NAMES_REPLAY,
      actions: [["HOME", this.home, "go"]],
      test: "names-refused",
    });
  }

  toLobby() {
    this.clearOutOfStep();
    this.mode = "lobby";
    this.match = null;
    this.matchMm = undefined;
    this.engineFailed = null; // the next match tries its engine again
    this.refused = null;
    this.local = { n: null, seq: 0 };
    this.head = null;
    this.queue.length = 0;
    this.aimIn.clear();
    this.control = null;
    this.cards.close();
    this.cards.clearPanel();
    this.game.seat = this.seatFor({ sides: [], cpu: false });
    const next = this.roomEngine().engine;
    const engine = this.engines?.loaded?.(next) ?? this.newestEngine;
    this.game.useEngine(engine);
    const mm = majorMinor(engine.version);
    this.game.newPractice(previewOptions(optionsOf(this.room.doc, mm), mm));
    this.holler.hide(true);
    this.syncView();
    this.lobby.show();
    counter().setKid(false);
    counter().screen("/online/lobby");
    this.renderLobby();
    this.lobby.setReplay(false);
    this.lookForReplay();
  }

  // The finished match's replay as this browser saw it: every action from the start,
  // with the start's info and the snapshot it ended on. null when any part is missing.
  replayHere() {
    const n = this.local.n;
    if (!this.acts || !this.meta || this.acts.length !== this.local.seq)
      return null;
    const snap = this.overSnap ?? this.game.engine.snapshot();
    const r = {
      ...this.meta,
      n,
      h0: this.h0,
      log: this.acts.map((e) => ({ a: e.a, h: e.h, ts: e.ts ?? null })),
      snap,
      hash: this.head?.h ?? null,
    };
    if (!isReplay(r)) return null;
    // the emotes seen here, as the pitch keeps them (beside the log, never in it)
    return this.emotesHere?.length ? { ...r, emotes: this.emotesHere } : r;
  }

  onNeed(need) {
    setTimeout(() => this.drain(), 0);
    this.renderNet();
    if (this.mode !== "match" || need.kind !== "over") return;
    // (the last action may be ours and on its way: the card does not wait for it, as
    // play never waits for `ok`; a refusal brings the pitch's own end back)
    this.overSnap ??= this.game.engine.snapshot();
    const arrived = this.arrivedOver === this.local.n;
    const data = this.replayHere();
    const m = { ...this.match, n: this.local.n, hash: this.head?.h ?? null };
    if (this.sideHere() && !this.refused) {
      const won = need.winner?.winner;
      gameEnded({
        code: this.code,
        n: m.n,
        winner: won === "A" || won === "B" ? won : null,
      });
    }
    if (this.sideHere() && !this.refused && !arrived) this.keepGuest(need, m);
    // the winner card of a match this device played in, once a match
    // (never an arrival at a match already over: a reload of its result is no finish)
    if (
      this.sideHere() &&
      !this.refused &&
      !arrived &&
      this.countedOver !== m.n
    ) {
      this.countedOver = m.n;
      counter().action(
        this.kidHere() ? "match_finished_kid" : "match_finished_online",
      );
    }
    // the badge moment first, then the winner card, once a match (the MatchEnd board;
    // docs/CLIENT.md "Badges"); the winner card at once when there is no moment
    const winner = () => {
      // still this match's end (not the lobby, not the next match)
      if (this.mode === "match" && this.local.n === m.n)
        this.winnerCard(need, m, data, arrived);
    };
    if (arrived) winner();
    else this.badgeMoment(need, m, data, winner);
    // `/p/<code>#<n>` opened on a pitch whose last match is over and not yet back in
    // the lobby (everyone left at the winner card): game n's replay, as in the lobby
    if (arrived) this.openHashGame();
    // arrived part way or after the end: the replay is the api's, offered when it is
    // this match and ends on the same hash
    if (!data) this.lookForKept(need, m);
  }

  async lookForKept(need, m, tries = 0) {
    if (!this.apiUrl) return;
    const r = await fetchReplay({
      ...this.apiOpts(),
      code: this.code,
      check: (r) => this.keptCheck(r),
    });
    const still =
      this.mode === "match" &&
      this.local.n === m.n &&
      this.game.need?.kind === "over";
    if (!still) return;
    if (!r || r.n !== m.n || (m.hash && r.hash !== m.hash)) {
      // the api may not have made it whole yet (the last pushes are on their way)
      if (tries < 3)
        setTimeout(
          () => this.lookForKept(need, m, tries + 1),
          1500 * (tries + 1),
        );
      return;
    }
    this.note("kept", m.n);
    this.winnerCard(need, m, r, this.arrivedOver === m.n);
  }

  // A side's name in match `m`: a side of one plays under its player's name, a side of
  // several under its team name.
  sideName(m, side) {
    const w = this.game?.need?.winner;
    if (w?.winner === side && w.winnerName)
      return w.winnerName === "Computer" ? this.botName() : w.winnerName;
    const ps = m?.players?.[side] ?? [];
    if (ps.length === 1) return this.headerName(side, 0, ps[0].name);
    return m?.cpu === side ? this.botName() : this.teamNameOf(side);
  }

  // The side the game plays, by the match's bot level: "Club Bot" (src/ui/bot-words.js).
  botName(mm = this.matchMm) {
    return botName(this.botLevel(mm));
  }

  botLevel(mm = this.matchMm) {
    try {
      return optionsOf(this.room.doc, mm)?.computer ?? null;
    } catch {
      return null;
    }
  }

  // The winning side's pictures, by the match's players (3.0), or null.
  winnerFaces(need, m) {
    const side = need?.winner?.winner;
    if (!this.pitches || (side !== "A" && side !== "B")) return null;
    if (m?.cpu === side) return [{ bot: this.botLevel() ?? "club" }];
    const ps = m?.players?.[side] ?? [];
    const out = ps
      .map((p) =>
        p?.cpu && !p?.id
          ? { bot: p.level ?? this.botLevel() ?? "club" }
          : this.faceOf(p?.id, p?.level ?? null),
      )
      .filter(Boolean);
    return out.length ? out : null;
  }

  winnerCard(need, m, data, arrived) {
    // PLAY AGAIN is every player's (engine 1.13.1; before, the host's REMATCH): the
    // host's browser starts the match. An observer only watches. One card in place of
    // three since the 3.0 polish (the MatchEnd board, src/ui/end-card.js): HOME and the
    // score sheet are on MENU above it; LOBBY stays for a player, the way back to the
    // lobby without starting the next game.
    const player = !this.observe;
    const me = this.sideHere();
    const shareOpts = {
      embed: data ? () => this.showEmbed(m.n) : null,
      link: this.linkFor(m.n),
    };
    const rec = this.record;
    const house = !!this.room?.doc?.house;
    const label = rec?.quick ? END_TEXT.quick : this.pitchTitle();
    this.endCardN = m.n;
    this.endCard = this.cards.end({
      need,
      me,
      sides: this.endSides(m),
      head: label ? { label } : null,
      share: () => openShareCard(this.ui, shareOpts),
      replay: data ? () => this.watch(data) : null,
      lead: arrived && data ? "replay" : "again",
      again: player ? { run: () => this.rematch(true) } : null,
      extra: player
        ? [["LOBBY", () => this.rematch(false), "winner-lobby"]]
        : [],
      home: this.home,
      note: player ? null : "The players start the next game.",
      teams: arrived
        ? teamsLine(m.players, (s, k, name) => this.headerName(s, k, name))
        : null,
    });
    // FOLLOW: signed in, on a lasting pitch they do not follow yet (only on a tap,
    // Jamie, 2026-12-11), never a house pitch, a Quick Pitch or one that faded
    if (
      this.signedIn &&
      this.finding &&
      rec &&
      !rec.quick &&
      !house &&
      rec.faded == null &&
      label
    )
      this.offerFollow(this.endCard, label);
  }

  // FOLLOW by the pitch's name on the end card, once the api says it is not followed.
  async offerFollow(card, label) {
    let list = null;
    try {
      list = await this.finding.watching();
    } catch {
      return;
    }
    if (this.endCard !== card) return;
    if (list.some((w) => w.code === this.code)) return;
    card.setFollow(() => this.finding.watch(this.code), label);
  }

  // The sides of match m as the end card shows them: each player's name and face, a
  // bot as "<Level> Bot"; a tap opens their sheet (openPlayer).
  endSides(m) {
    const out = { A: [], B: [], names: {} };
    const members = this.room?.members ?? [];
    for (const side of ["A", "B"]) {
      const ps = m?.players?.[side] ?? [];
      ps.forEach((p, k) => {
        if (!p) return;
        const bot = (p.cpu && !p.id) || m?.cpu === side || isSeat(p.id);
        const level = p.level ?? this.botLevel() ?? "club";
        const card = bot ? null : cardOf(members.find((x) => x.id === p.id));
        const name = bot
          ? saysBot(p.name)
            ? p.name
            : botName(level)
          : (card?.name ?? this.headerName(side, k, p.name));
        out[side].push({
          name,
          // an account's first name in the headline ("Kai wins"); a made name whole
          short: card?.name ? String(card.name).split(" ")[0] : null,
          face: bot
            ? { bot: level }
            : (this.faceOf(p.id, p.level ?? null) ?? {}),
          open: p.id
            ? () =>
                this.openPlayer(p.id, {
                  side,
                  level: bot ? level : null,
                  page: true,
                })
            : null,
        });
      });
      out.names[side] =
        m?.cpu === side ? this.botName() : this.sideName(m, side);
    }
    return out;
  }

  // A guest's seat in game m (signed out, accounts on): kept on this device for Your
  // games and claimed for the account once they sign in (src/net/guest-games.js), with
  // the seat's proof worked out now from the member key.
  async keepGuest(need, m) {
    if (profileSignedIn() === true || !this.room?.key) return;
    const me = this.sideHere();
    const w = need?.winner?.winner;
    const sides = this.endSides(m);
    const them = me === "A" ? "B" : "A";
    let proof = null;
    try {
      proof = await seatProof(this.code, m.n, this.room.key);
    } catch {
      proof = null;
    }
    const rec = this.record;
    keepGuestGame({
      kind: "pitch",
      code: this.code,
      n: m.n,
      proof,
      won: w === "A" || w === "B" ? w === me : null,
      vs: sides[them].map((p) => p.name),
      with: sides[me]
        .filter((p) => p.name !== this.lobbyNameOf(this.you))
        .map((p) => p.name),
      pitch: {
        name: rec?.quick ? null : this.pitchName(),
        tag: this.pitchTag(),
        scene: rec?.scene ?? this.room?.doc?.scene ?? null,
      },
    });
  }

  // ---------- the badge levels on the end card (docs/CLIENT.md "Badges") ----------

  // At a match's end the end card shows at once (the MatchEnd board) and the badge
  // levels this match made new fill its row when the facts are in
  // (src/game/badge-flow.js badgesOnCard); a guest sees the wood strip that signs in and
  // keeps the match. Only for a player of a match this browser saw whole, on an engine
  // with badges (2.1: never on a 1.13 match), never a Kid match, never an observer; once
  // a match.
  badgeMoment(need, m, data, winner) {
    winner();
    const b = this.badges;
    if (!b || !data || this.observe || this.refused) return;
    if (!engineHasBadges(this.matchMm) || this.kidHere()) return;
    if (!this.sideHere()) return;
    // the card made again (REPLAY, then BACK TO THE PITCH): what the first one had
    if (this.momentFor === m.n) return this.endExtrasAgain(m.n);
    this.momentFor = m.n;
    if (!this.endCard) return;
    // what the badges call puts on this match's card, kept for a card made again
    const extras = (this.endExtras = { n: m.n, guest: null, badges: null });
    const card = () =>
      this.endExtras === extras && this.endCardN === m.n ? this.endCard : null;
    const strip = () => {
      if (extras.guest || !card()) return;
      extras.guest = async () => {
        if (!(await b.signIn())) return null;
        const r = await this.claimMatch(m.n);
        return r?.pending
          ? "Kept. Your badges are counted in a moment."
          : "Kept. This game is yours.";
      };
      card().setGuest(extras.guest);
    };
    if (profileSignedIn() === false) strip();
    badgesOnCard(
      ({ open }) => this.runMoment(m, data, b, open),
      (changes, list, me) => {
        if (!card()) return;
        if (me.guest) return strip();
        extras.badges = [
          changes,
          {
            open: (id) =>
              openBadges(this.ui, { list, mine: me.after ?? {}, start: id }),
          },
        ];
        card().setBadges(...extras.badges);
      },
    );
  }

  // Match n's end card made again: its badge row, or the guest's strip (not once
  // signed in), as the badges call left them on the first.
  endExtrasAgain(n) {
    const x = this.endExtras;
    const card = this.endCardN === n ? this.endCard : null;
    if (!x || x.n !== n || !card) return;
    if (x.badges) card.setBadges(...x.badges);
    else if (x.guest && profileSignedIn() !== true) card.setGuest(x.guest);
  }

  async runMoment(m, data, b, openMoment) {
    // guest or not from the account, never from a failed badges call (momentSelf)
    const start = this.badgeStart;
    if (start?.n === m.n && start.owner !== profileId()) return null;
    const self = await (start?.n === m.n
      ? start.self
      : momentSelf(b.api, profileSignedIn()));
    if (start?.n === m.n && start.owner !== profileId()) return null;
    if (!self) return null;
    const mine = self.mine;
    const members = this.room?.members ?? [];
    const players = [];
    for (const side of ["A", "B"])
      (m.players?.[side] ?? []).forEach((p, i) => {
        if (!p || p.cpu) return;
        const me = p.id === this.you;
        const card = members.find((x) => x.id === p.id)?.card ?? null;
        players.push({
          side,
          seat: i + 1,
          name: card?.name ?? p.name,
          king: card?.king ?? null,
          me,
          guest: me ? self.guest : !card,
          known: me && mine ? knownFrom(mine) : knownFrom(card?.badges),
        });
      });
    const meSeat = players.find((p) => p.me);
    // signed in, but the pitch has no card of ours (a revision 2 join): the match is kept
    // for the account by the seat's proof, quietly (backend/api/API.md "Claiming a match")
    if (mine && meSeat && !members.find((x) => x.id === this.you)?.card)
      this.claimMatch(m.n).catch(() => {});
    this.moment = await runBadgeMoment({
      root: this.ui,
      call: b.call,
      inputs: {
        ...(data.start ? { start: data.start } : { setup: data.setup }),
        h0: data.h0 ?? undefined,
        log: data.log.map((x) => ({ a: x.a, h: x.h ?? undefined })),
        players: data.players ?? undefined,
        // the best of this match is a game of (a 2.0 host's; no badge reads it since 2.1.2)
        series:
          momentSeries(this.room?.doc?.series, m.n, this.winSide()) ??
          undefined,
      },
      where: "pitch",
      players,
      // still this match's end once the facts are in (not the lobby, not the next match)
      open: (root, o) =>
        this.mode === "match" && this.local.n === m.n
          ? openMoment(root, o)
          : null,
      keep: async () => {
        if (!(await b.signIn())) return null;
        const r = await this.claimMatch(m.n);
        return r?.pending
          ? "Kept. Your badges are counted in a moment."
          : "Kept. These are yours.";
      },
    });
    return this.moment;
  }

  // This seat of match n kept for the signed-in account (POST account/claim), with the
  // proof of the member key this browser holds for the pitch. The match may not be kept
  // whole yet (its last pushes on their way): asked again a few times.
  async claimMatch(n, tries = 0) {
    const b = this.badges;
    const key = this.room?.key;
    if (!b || !key) return null;
    const proof = await seatProof(this.code, n, key);
    try {
      return await b.api.claim({ pitch: this.code, n, proof });
    } catch (err) {
      if (err?.code === "not-yet" && tries < 4) {
        await new Promise((r) => setTimeout(r, 1500 * (tries + 1)));
        return this.claimMatch(n, tries + 1);
      }
      if (err?.code === "claimed") return { claimed: true };
      throw err;
    }
  }

  // ---------- a replay ----------

  // Why a kept match will not play here: "old" (made on an engine the site no longer
  // carries), "names" (a name the game did not make) or null (src/replay/player.js).
  replayIssue(r) {
    return replayProblem(r, {
      engines: this.engines?.newest ? this.engines : null,
      engine: this.newestEngine,
    });
  }

  // A kept replay as the api answers it: one this engine reads, or one made on an
  // engine the site no longer carries (shown with the one sentence, never played).
  keptCheck(r) {
    return this.replayIssue(r) === "old" || isReplay(r);
  }

  // The one sentence for a kept match that will not play, over whatever is up.
  replayRefused(why) {
    this.note("replay-refused", why);
    const close = this.cards.notice({
      kicker: `PITCH ${this.code}`,
      title: "Cannot replay this match",
      text: problemText(why),
      actions: [
        [
          "OK",
          () => {
            close();
            // back to what was up: the lobby, or the winner card
            if (this.mode === "lobby") this.lobby?.show();
            else if (this.game.need?.kind === "over")
              this.onNeed(this.game.need);
          },
          "go",
        ],
      ],
      test: "replay-refused",
    });
  }

  // WATCH REPLAY (the winner card) or WATCH THE LAST MATCH (the lobby): the match
  // played again here (src/replay/player.js), read only. The pitch stays joined; its
  // news is looked at again at BACK TO THE PITCH.
  watch(data) {
    if (
      this.mode !== "match" &&
      this.mode !== "lobby" &&
      this.mode !== "sealed"
    )
      return;
    const why = this.replayIssue(data);
    if (why) return this.replayRefused(why);
    // the match's own engine: at once when it is loaded (the newest always is), else
    // once it has loaded, if the page is still where it was
    const from = this.mode;
    return withEngineFor(
      this.engines,
      data.engine,
      this.game.engine,
      (engine) => {
        if (this.mode === from) this.playReplay(data, engine);
      },
    );
  }

  playReplay(data, engine) {
    this.replayFrom = this.mode;
    this.mode = "replay";
    counter().screen("/replay");
    this.lobby?.hide();
    this.cards.close();
    this.cards.clearPanel?.();
    this.holler.hide(true);
    this.syncView();
    this.replay = new ReplayPlayer({
      game: this.game,
      root: this.ui,
      data,
      home: this.home,
      menu: this.menu,
      close: () => this.endReplay(),
      embed: () => this.showEmbed(data.n),
      link: this.linkFor(data.n, data.tag),
      engine,
    });
    this.replay.start();
    this.note("replay", data.n);
  }

  // SCORE SHEET (the winner card, MENU): the match on screen, from the Game's engine,
  // which is the match's own while it is on screen (docs/ENGINES.md).
  openSheet() {
    return this.sheet?.();
  }

  // EMBED: the HTML that shows this pitch's match on another site.
  // n: one game of the pitch (its replay's embed), else the pitch's last
  showEmbed(n = null) {
    openEmbed(this.ui, { game: this.game, code: this.code, n });
  }

  // The pitch's address, as its share card gives it.
  get link() {
    return `${EMBED_ORIGIN}/p/${this.code}`;
  }

  // One game's address: its tag's page when the game has a tag (3.0: the replay's
  // `tag`, else its line in the pitch's games), else the pitch's with `#<n>`
  // (src/replay/games.js).
  linkFor(n, tag = null) {
    const t =
      tag ?? (n ? this.pitchGames?.find?.((l) => l.n === n)?.tag : null);
    return tagLink(EMBED_ORIGIN, t) ?? (n ? `${this.link}#${n}` : this.link);
  }

  endReplay() {
    const p = this.replay;
    if (!p) return;
    this.replay = null;
    p.destroy();
    const from = this.replayFrom;
    this.mode = from;
    if (from === "sealed") {
      this.adoptSnap(this.sealed.snap, this.sealed.n); // the winner card again (sealedCard)
      return;
    }
    if (from === "match") {
      // back where the match was (the snapshot the Game held is the engine's now: the
      // replay played on it), then the pitch as it is now
      this.holler.hide(!this.mayHoller() || !this.hollersShown());
      this.syncView();
      if (this.overSnap) this.adoptSnap(this.overSnap);
      this.catchUp(true);
      return;
    }
    if (from === "lobby") this.toLobby();
    this.catchUp(true);
  }

  // The words for the others when the member whose turn it is has gone (QA,
  // 2026-11-22: a dropped player's turn just waited, with nobody told). The engine's
  // seats say who may act (pitch/seats.lua actorsFor): a throw goes to its owner, else
  // the first connected teammate, else the host; a raise or punishment kubb to any
  // connected member of the side, else the host. So the line says who throws now, or
  // that everyone waits (the host is away too: the pitch hands the host on after 15 s).
  // Empty when nobody is away, and for the one who is.
  awayLine(need = this.game?.need) {
    if (this.mode !== "match" || !need || need.kind === "over") return "";
    if (need.cpu) return "";
    const ctx = this.ctx();
    const here = (id) => ctx.connected.includes(id);
    const up = (s) => s.toUpperCase();
    const owner = need.kind === "throw" ? need.setup?.thrower?.key : null;
    const actor = shownActor(need, ctx);
    if (!actor || actor === "cpu") return "";
    const gone = owner && !here(owner) ? owner : !here(actor) ? actor : null;
    if (!gone || gone === this.you) return "";
    const away = AWAY_WORDS.away(up(this.nameOf(gone)));
    if (!here(actor)) return `${away} ${AWAY_WORDS.waiting}`;
    if (actor === this.you) return `${away} ${AWAY_WORDS.you(need.kind)}`;
    return `${away} ${AWAY_WORDS.other(up(this.nameOf(actor)), need.kind)}`;
  }

  // Who acts, for the HUD and the engine's cards: the words, (3.0) the picture of whoever
  // acts (actorFace) for the whose-turn line, and the throw owner's (ownerFace) for the
  // header, which names the owner.
  who(need) {
    const w = this.whoWords(need);
    if (!w) return w;
    const face = this.actorFace(need);
    const ownerFace = this.actorFace(need, { owner: true });
    return face || ownerFace ? { ...w, face, ownerFace } : w;
  }

  whoWords(need) {
    if (this.mode !== "match" || !need || need.kind === "over") return null;
    // the throw to go (engine 1.4): this browser's own baton, else the teams still
    // owing theirs (Game.drawStill says the same while it waits)
    if (need.kind === "togo") {
      if (need.side && this.game.mayAct(need))
        return { text: "YOUR THROW TO GO", mine: true };
      const owe = (need.owe || []).map((s) =>
        (need.teams?.[s] || `Team ${s}`).toUpperCase(),
      );
      return owe.length
        ? { text: `WAITING FOR ${owe.join(" AND ")}`, mine: false }
        : null;
    }
    const ctx = this.ctx();
    const actor = shownActor(need, ctx);
    if (actor === "cpu") {
      // a computer player in a team (engine 0.17): its name and level
      // (a side the computer plays whole still says COMPUTER THROWS)
      const th = need.setup?.thrower;
      if (th?.cpu && ctx.cpu !== need.side) {
        const who =
          (th.key && this.nameOf(th.key)) || th.name || bot("COMPUTER");
        // "CLUB BOT THROWS": a name that says Bot carries no mark (engine 3.0.3)
        return {
          text: (saysBot(who)
            ? `${who} THROWS`
            : `${who} THROWS · ${bot("COMPUTER")} · ${LEVEL_WORD[th.level] ?? th.level ?? ""}`
          ).toUpperCase(),
          mine: false,
          cpu: true,
        };
      }
      return { text: bot("COMPUTER THROWS"), mine: false };
    }
    const mine = !this.refused && mayAct(need, ctx, this.you);
    const up = (s) => s.toUpperCase();
    if (need.kind === "throw") {
      const owner = need.setup?.thrower?.key;
      if (mine)
        return {
          text:
            owner && owner !== this.you
              ? `YOUR THROW FOR ${up(this.nameOf(owner))}`
              : "YOUR THROW",
          mine,
        };
      return { text: `${up(this.nameOf(actor))} THROWS`, mine };
    }
    const team = up(
      need.team || need.teams?.[need.side] || `TEAM ${need.side}`,
    );
    const verb = need.kind === "raise" ? "RAISES" : "PLACES A KUBB";
    if (mine)
      return {
        text: need.kind === "raise" ? "YOUR RAISE" : "PLACE YOUR KUBB",
        mine,
      };
    const many = ctx.players[need.side]?.length > 1;
    return { text: `${many ? team : up(this.nameOf(actor))} ${verb}`, mine };
  }

  // ---------- members, the host, casts ----------

  onStatus() {
    const s = this.room.status;
    crumb("net", s); // an error report's breadcrumb and connection (src/net/crumbs.js)
    this.openKey = null; // a new connection (or a new host) says it again
    // joined, the first time or after a drop that asked for the PIN again: the gate goes
    // (onReady covers only the first)
    if (s === "open") this.closePinGate({ welcome: !this.ready });
    // back after a drop: a PIN set meanwhile by another host would not be known here, so
    // the digits this device remembered are not shown as the pitch's any more
    if (s === "open" && this.ready && this.pinDigits) {
      this.pinDigits = null;
      this.pinUi?.update();
    }
    if (s === "replaced")
      return this.joinFailed(
        new PitchError(this.room.kicked ? "kicked" : "replaced", ""),
      );
    this.renderNet();
    this.renderLobby();
  }

  onMembers() {
    // someone whose turn it is has gone, or come back (awayLine)
    this.renderNet();
    if (this.room.host !== this.openHost) {
      this.openHost = this.room.host;
      this.openKey = null;
    }
    this.refreshSeat();
    this.checkRefusedHost();
    // out of step and the host has changed: the card says what this browser can do now
    if (this.outOfStep && !!this.room.isHost() !== this.outOfStepHost)
      this.showOutOfStep();
    this.renderLobby();
  }

  // The host runs the computer's turns on the match's engine. A browser that may not
  // play the match and becomes host mid-match (the host before it left) cannot: say so
  // once a match, with the way out (another member hosts once this one leaves).
  checkRefusedHost() {
    const r = this.room;
    if (this.mode !== "match" || !this.refused || !r.isHost()) return;
    if (r.host === this.enteredHost) return; // host from the start: its card says it
    if (!this.match?.cpu || r.match?.over || this.hostCard === this.local.n)
      return;
    this.hostCard = this.local.n;
    this.note("host-refused", this.local.n);
    const close = this.cards.notice({
      kicker: `PITCH ${this.code}`,
      title: "You are the host now",
      text: bot(
        "This browser cannot play this match's version of Throwing Wood, so the computer cannot take its turns from here. Leave the pitch and another player becomes the host, or reload to get the newest version.",
      ),
      actions: [
        ["LEAVE THE PITCH", this.home, "go"],
        ["RELOAD", reload],
        ["WATCH", () => close()],
      ],
      test: "host-refused",
    });
  }

  onCast(e) {
    const d = e.d;
    if (!d || typeof d !== "object") return;
    if (d.t === "aim" && this.mode === "match") this.aimIn.push(e, Date.now());
    else if (d.t === "shout" && !this.emotesOn()) {
      // only a phrase or emoji on the list is drawn; anything else is dropped
      // (with emotes on, a holler is never shown: docs/EMOTES.md "No more Holler")
      const said = hollerOf(d);
      if (said) this.showShout(e.from, said);
    }
  }

  // Someone else's aim for this frame (Game.remoteFeed): drawn about 100 ms behind,
  // between their samples (src/net/aim.js); null when it has not changed.
  remoteAim() {
    if (this.mode !== "match") return null;
    const before = this.aimIn.drawn;
    const s = this.aimIn.at(Date.now());
    return s && s !== before ? s : null;
  }

  tick() {
    const room = this.room;
    if (!room || this.mode === "gone") return;
    this.drain();
    this.refreshSeat();
    this.publishOpen();
    this.renderNet();
    this.hollerFrame();
    this.emoteFrame();
  }

  // May this browser's aim go out now: its own throw in a match.
  aiming() {
    const game = this.game;
    return (
      this.mode === "match" &&
      this.room?.status === "open" &&
      game.phase === "aim" &&
      game.need?.kind === "throw" &&
      game.mayAct()
    );
  }

  // While it is this browser's throw: its aim, up to 15 a second, when it changed.
  castAim() {
    if (!this.aiming()) return;
    let st;
    try {
      st = this.game.aimState();
    } catch {
      return;
    }
    const d = this.aimOut.sample(st, performance.now());
    if (d) this.room.cast(d);
  }

  // The throw went (Game.onRelease): the aim as it stood just before, sent to every
  // watcher whatever the rate (`all`), so each sees the swing let go.
  castRelease(pre) {
    if (!this.aiming()) return;
    let st = pre;
    if (!st) {
      try {
        st = this.game.aimState();
      } catch {
        return;
      }
    }
    const d = this.aimOut.sample(st, performance.now(), { force: true });
    if (d) this.room.cast(d, true);
    this.aimOut.reset();
  }

  // The side this browser plays in the match: none for an observer or a refused engine.
  sideHere() {
    return this.refused || this.observe
      ? null
      : playingSide(this.ctx(), this.you);
  }

  // Anyone with no side in the match watches it with the watcher's view: the wide view
  // and the free camera (src/ui/watch-view.js, docs/OBSERVER.md). Players keep theirs.
  syncView() {
    const on = this.mode === "match" && !this.game.localSide;
    if (!on && !this.view) return;
    this.view ??= new WatchView({
      game: this.game,
      ui: this.ui,
      menu: this.menu,
    });
    if (on) this.view.on();
    else this.view.off();
  }

  // ---------- the HUD: connection, HOLLER ----------

  buildHud() {
    this.net = h("div.hud.net", { "data-test": "net", hidden: true });
    // hollers (the Hollers board): HOLLER and its sheet, the moment row after a throw,
    // and each holler popping from its sender's name at the top
    this.pops = new HollerPops();
    this.holler = new HollerBar({
      ui: this.ui,
      send: (item) => this.shout(item),
    });
    this.momentRow = new MomentRow({
      send: (item) => this.shout(item),
      more: () => this.holler.openSheet(),
    });
    this.hollerWait = []; // hollers heard while this browser aims, shown at its release
    this.muted ??= new Set(); // members whose hollers this browser does not show
    // the watchers' hollers, at the head of the pops (2.1.2, the crowd hollers)
    this.crowd = new CrowdLine();
    this.pops.el.prepend(this.crowd.el);
    this.ui.append(this.net, this.holler.bar, this.momentRow.el, this.pops.el);
    // emotes (3.0, docs/CLIENT.md "Emotes"): the button where HOLLER was, for a
    // signed-in member, and the three places they play, with their sounds through the
    // game's (src/game/emote-sound.js)
    this.emotePlaces = new EmotePlaces({ sound: this.game?.sound ?? null });
    this.emoteBar = new EmoteBar({
      ui: this.ui,
      mine: () => this.emoteMine,
      send: (id) => this.sendEmote(id),
    });
    this.ui.append(this.emotePlaces.el, this.emoteBar.bar);
  }

  // ---------- emotes (3.0; docs/EMOTES.md, docs/CLIENT.md "Emotes") ----------

  // Shown while the switch is on (or the account sees them first) on a pitch with
  // revision 3 and accounts
  emotesOn() {
    return !!this.pitches && !!this.accounts && emotesSwitch();
  }

  // Once, as the pitch starts: the account's emotes for the picker, the preview asked
  // when the switch is off, and a new card after a purchase in the shop
  startEmotes() {
    this.emoteMine = null;
    this.emotesWere = this.emotesOn();
    // the switch or the preview turned on or off while here: joined again, so the
    // pitch sends emotes to this connection or stops
    this.stopEmotesGate = onEmotesGate(() => {
      if (this.emotesOn() !== this.emotesWere) {
        this.emotesWere = this.emotesOn();
        if (!this.emotesWere) this.emotePlaces?.clearAll();
        else this.loadEmoteMine();
        this.room?.rejoin();
      }
    });
    this.stopEmotesBought = onEmotesBought(() => this.emoteCardAgain(true));
    this.stopEmotesFav = onEmotesFavSaved((mine) => {
      if (mine && this.emotesOn()) this.emoteMine = mine;
    });
    if (!this.pitches || !this.accounts || !this.accountUrl) return;
    if (!socialOn("emotes"))
      learnPreview({
        base: this.accountUrl,
        ...(this.fetch ? { fetch: this.fetch } : {}),
      });
    if (this.emotesOn()) this.loadEmoteMine();
  }

  // The account's emotes: what is owned, the favorites and the counts (the picker's
  // order); the quick eight fetched ahead
  async loadEmoteMine() {
    // only the newest ask counts (the account may change while one is out)
    const n = (this.emoteMineAsk = (this.emoteMineAsk ?? 0) + 1);
    if (!this.accountUrl || !this.emotesOn()) return;
    try {
      const mine = await emotesApi({
        base: this.accountUrl,
        ...(this.fetch ? { fetch: this.fetch } : {}),
      }).mine();
      if (n !== this.emoteMineAsk) return;
      this.emoteMine = mine;
      if (mine) {
        await emoteCatalog().load();
        prefetchQuick(emoteCatalog(), mine, {
          sounds: !!this.game?.sound && !this.game.sound.muted,
        });
      }
    } catch {
      // the free eight until it answers
    }
  }

  // A card that knows what this player owns: after a purchase (bought), or when the
  // pitch said an emote is not owned or there is no card. At most once in 10 seconds
  // for a refusal, so a card that still does not own it is not asked for again and again.
  async emoteCardAgain(bought = false) {
    if (!this.cardKeep) return;
    const now = Date.now();
    if (!bought && now - (this.emoteCardAt ?? 0) < tune.emoteCardGapMs) return;
    this.emoteCardAt = now;
    let token = null;
    try {
      token = await this.cardKeep.renew();
    } catch {
      token = null;
    }
    if (token) this.room?.rejoin();
    this.loadEmoteMine();
  }

  // May this browser send emotes now: a signed-in member (a card) of a match, joined
  // at revision 3. The match's end card is part of it (mode "match" until the next
  // game or the lobby): between games an emote is tallied, not kept (docs/EMOTES.md)
  mayEmote() {
    return (
      this.emotesOn() &&
      this.mode === "match" &&
      !!this.cardKeep?.get() &&
      (this.room?.rev ?? 0) >= REVISION_CARDS &&
      !!this.room?.joined
    );
  }

  // Each frame: the button while it may send, through your own aim too (web 3.0.28);
  // quiet while a card, sheet or the menu covers the pitch
  emoteFrame() {
    if (!this.emoteBar) return;
    this.emoteBar.show(this.mayEmote());
    this.emoteBar.quiet(coveredByCard(this.ui));
    if (this.mode !== "match") this.emotePlaces?.clearAll();
  }

  sendEmote(id) {
    if (!this.mayEmote() || this.emoteBar.resting()) return;
    // a tap: the game's sound may start (browsers ask for a gesture)
    this.game?.sound?.unlock();
    if (!this.room.sendEmote(id)) return;
    this.note("emote", id);
    this.emoteBar.rest();
    // the sender's own plays here at once (the pitch does not echo it)
    this.playEmote(this.you, id);
    this.keepEmote(this.you, id);
  }

  // Someone else's (PROTOCOL.md section 5 "emote"): in a match, at their place
  onEmote(e) {
    if (!this.emotesOn() || this.mode !== "match") return;
    if (!emoteCatalog().current()?.byId.has(e.id) && emoteCatalog().current())
      return; // an id this page does not know
    this.playEmote(e.from, e.id);
    this.keepEmote(e.from, e.id);
  }

  // An emote kept for the replay offered at the match's end, as the pitch keeps it
  // (PROTOCOL.md section 5 "Kept with the game"): after action s, d ms on, by a side
  // or "w". While the log here is whole and the match runs, at most emotesKept a match.
  keepEmote(from, id) {
    if (!this.acts || !this.emotesHere) return;
    // the match is over: the pitch tallies it, it is not in the game's replay
    if (this.game?.need?.kind === "over") return;
    if (this.emotesHere.length >= emoteTune.kept) return;
    const side = this.isWatcher(from) ? null : playingSide(this.ctx(), from);
    this.emotesHere.push({
      s: this.acts.length,
      d: Math.max(0, Date.now() - (this.actAt ?? Date.now())),
      by: side === "A" || side === "B" ? side : "w",
      id,
    });
  }

  // Where a member's emote plays: a watcher's in the crowd's bubble, a player's on
  // the near side when theirs is at the bottom of this view, else the far
  emotePlace(from) {
    if (this.isWatcher(from)) return "crowd";
    const side = playingSide(this.ctx(), from);
    return placeOf(side ?? "w", this.nearSide());
  }

  // The side at the bottom of this view: yours, or for a watcher (or a replay) the
  // wide view's Team A, or the thrower's side in the thrower's view
  nearSide() {
    const mine = this.sideHere();
    if (mine) return mine;
    if (this.game?.wide) return "A";
    const s = this.game?.need?.side;
    return s === "A" || s === "B" ? s : "A";
  }

  playEmote(from, id) {
    const place = this.emotePlace(from);
    this.emotePlaces?.play(
      place,
      id,
      from === this.you ? null : this.nameOf(from),
    );
  }

  // May this browser holler: a player, or a watcher at revision 3 on a pitch that has
  // not refused the crowd's hollers (PROTOCOL.md section 5 "cast")
  mayHoller() {
    if (!this.observe) return true;
    return !this.crowdRefused && (this.room?.rev ?? 0) >= REVISION_CARDS;
  }

  // Is this member a watcher (an observer: their hollers go in the Crowd line)
  isWatcher(id) {
    if (id === this.you) return !!this.observe;
    return this.room?.members?.some(
      (m) => m.id === id && m.role === "observer",
    );
  }

  // Hollers On in Settings (the device's choice; on unless turned off)
  // With emotes on, never: they replace the Holler (docs/EMOTES.md "No more Holler")
  hollersShown() {
    if (this.emotesOn()) return false;
    return this.hollersOn ? this.hollersOn() !== false : true;
  }

  // item: { phrase } or { emoji } from src/net/hollers.json
  shout(item) {
    const now = Date.now();
    const gap = this.observe ? tune.crowdGapMs : tune.shoutGapMs;
    if (now - this.lastShout < gap) return;
    if (!this.mayHoller() || !this.room || !this.hollersShown()) return;
    this.lastShout = now;
    this.aimOut.spend(performance.now());
    // all: a holler is never thinned from the observer feed as an aim sample can be
    this.room.cast(hollerCast(item), true);
    this.showShout(this.you, item);
  }

  // A holler heard (or sent): in the lobby on its sender's row; in a match from the
  // sender's name at the top, held while this browser aims; never from a muted member,
  // nor with Hollers off.
  showShout(from, item) {
    if (!this.hollersShown() || this.muted?.has(from)) return;
    if (this.mode !== "match") {
      this.lobby?.holler?.(from, item);
      return;
    }
    // a watcher's: the Crowd line, never over the players' names (nor held: it is
    // not over the throw)
    if (this.isWatcher(from)) {
      this.crowd.add(this.nameOf(from), item, Date.now(), this.faceOf(from));
      return;
    }
    if (from !== this.you && this.aiming()) {
      // the newest few, each for a while: a long aim does not save up a flood
      this.hollerWait.push([from, item, Date.now()]);
      if (this.hollerWait.length > tune.hollerWaitMax) this.hollerWait.shift();
      return;
    }
    this.pops.pop(from, this.nameOf(from), item, this.faceOf(from));
  }

  // Each frame: quiet while this browser aims (no HOLLER, no moment row); what was held
  // shows once the throw is let go; a throw that landed offers its moment row.
  hollerFrame() {
    if (!this.holler) return;
    // Settings' Hollers turned off or on (the in-game menu too): at once
    const on = this.hollersShown();
    if (on !== this.hollersWere) {
      if (this.hollersWere !== undefined)
        this.holler.hide(!on || !this.mayHoller() || this.mode !== "match");
      this.hollersWere = on;
      this.lobby?.hollersShown?.(on && !this.observe);
      if (!on) this.momentRow.hide();
    }
    // how many watch, for the Crowd line
    this.crowd.setWatching(
      this.room?.members?.filter((m) => m.role === "observer" && m.connected)
        .length ?? 0,
    );
    const aiming = this.aiming();
    this.holler.quiet(aiming);
    if (aiming) this.momentRow.hide();
    else if (this.hollerWait.length) {
      const now = Date.now();
      const held = this.hollerWait.splice(0);
      for (const [from, item, at] of held)
        if (now - at <= tune.hollerWaitMs) this.showShout(from, item);
    }
    const game = this.game;
    if (this.mode !== "match") {
      this.momentRow.hide();
      return;
    }
    // the match is over (a king's throw lands before the need says so): no row over
    // the winner card
    if (game.need?.kind === "over") this.momentRow.hide();
    // who aims the throw in flight: the name the moment row says
    const need = game.need;
    if (need?.kind === "throw" && game.phase === "aim") {
      this.aimer = this.throwerName(need);
      this.aimerFace = this.actorFace(need, { owner: true });
    }
    const r = game.result;
    if (!r || r === this.landedSeen) return;
    this.landedSeen = r;
    this.onLanded(r);
  }

  throwerName(need) {
    const th = need?.setup?.thrower;
    if (!th) return null;
    if (th.key) return this.nameOf(th.key);
    if (th.cpu) return th.name || botName(th.level);
    return th.name ?? null;
  }

  // A throw came to rest: three hollers that fit it for everyone but the next thrower
  onLanded(r) {
    if (!this.mayHoller() || this.refused || !this.hollersShown()) return;
    if (this.holler.hiddenBy) return; // no HOLLER here (a refused engine, the crowd's)
    if (this.game.need?.kind === "over" || this.aiming()) return;
    const kind = momentKind({ flag: r.flag, king: r.king, inkast: r.inkast });
    if (!kind) return;
    const who = (this.aimer ?? "").toUpperCase();
    this.momentRow.show({
      kicker: [who, MOMENT_WORDS[kind]].filter(Boolean).join(" "),
      face: this.aimer ? this.aimerFace : null,
      items: HOLLER_MOMENTS[kind].map(itemOf),
    });
  }

  renderNet() {
    const s = this.room?.status;
    let text = "";
    if (this.mode === "match") {
      if (this.outOfStep) text = OUT_OF_STEP_WORDS.line;
      else if (s === "reconnecting" || s === "connecting")
        text = "RECONNECTING";
      else if ((text = this.awayLine())) {
        // someone whose turn it is is away (awayLine)
      } else if (
        Date.now() < this.watchNoteUntil &&
        // a match that is over is not under way (QA play-through 2026-12-02: a
        // fresh device opening a resigned pitch had the line over the winner card)
        this.game.need?.kind !== "over"
      )
        text = this.observe
          ? "YOU ARE WATCHING THIS MATCH."
          : "THE MATCH IS UNDER WAY: YOU ARE WATCHING. PICK A SIDE FOR THE NEXT ONE.";
    }
    if (this.net.textContent !== text) {
      this.net.textContent = text;
      this.net.hidden = !text;
      this.net.classList.toggle("warn", text === "RECONNECTING");
    }
  }

  note(...what) {
    this.log.push([Date.now(), ...what]);
    if (this.log.length > 200) this.log.shift();
  }

  // For tests (window.__kubb.pitch).
  state() {
    const g = this.game;
    return {
      mode: this.mode,
      you: this.you,
      host: this.room?.host,
      status: this.room?.status,
      local: { ...this.local },
      pending: this.pending,
      queued: this.queue.length,
      v: this.room?.v,
      docSeq: this.room?.match?.seq ?? null,
      docHash: this.room?.match?.h ?? null,
      // (not while a job is in flight: asking would finish it)
      hash: g.mode === "match" && !g.engine.job ? g.engine.hash().hash : null,
      phase: g.phase,
      side: sideOf(this.room?.doc, this.you),
      open: lobbyOf(this.room?.doc).open,
      members: this.room?.members.length ?? 0,
      playing: this.mode === "match" ? playingSide(this.ctx(), this.you) : null,
      control: this.control,
      mayAct: this.mode === "match" ? g.mayAct() : false,
      who: g.whoActs?.(g.need) ?? null,
      // the engines (docs/ENGINES.md): the Game's, the match's, and what this browser says
      engine: g.engine?.version ?? null,
      matchEngine: this.room?.doc?.match?.engine ?? null,
      aimSent: this.aimOut.k,
      aimHeard: this.aimIn.samples.length,
      announced: this.room?.me?.engine ?? null,
      // the watcher's view (docs/OBSERVER.md)
      observe: this.observe,
      observing: g.observing,
      wide: g.viewName,
      camMoved: g.freeCam?.moved ?? false,
      // engine 1.5.0's checks (docs/MULTIPLAYER.md "Checked move by move")
      trusted: this.trusted(),
      outOfStep: this.outOfStep ? { ...this.outOfStep } : null,
      rebuildWait: !!this.rebuildWait,
      blind: !!g.need?.blind,
    };
  }
}

// "Mighty Maple, Lucky Larch  v  Brave Birch" for the winner card of a match this
// browser arrived at after its end, each name as `shown(side, k, name)` gives it: the
// engine's verdict on the document's header (Pitch.headerName), or a kept replay's
// names, which replayProblem's names.check has passed whole.
function teamsLine(players, shown) {
  if (!players) return null;
  const side = (s) =>
    (players[s] || []).map((p, k) => shown(s, k, p?.name)).join(", ");
  const a = side("A") || bot("The computer");
  const b = side("B") || bot("The computer");
  return `${a}  v  ${b}`;
}

// "Hanna", "Hanna and Ola", "Hanna, Ola and Per".
function namesLine(names) {
  if (names.length < 2) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

function plainError(err) {
  const c = err?.code;
  if (c === "rate") return "Give the pitch a moment, then try again.";
  if (c === "too-big") return "That was too big for the pitch.";
  if (c === "closed") return "The connection to the pitch is closed.";
  // a lobby write while a match is played is the host's alone (PROTOCOL.md `set`)
  // the game's options are the host's on every pitch (3.0, PROTOCOL.md 4d)
  if (c === "not-host") return "Only the host can change that.";
  // a 3.0 pitch keeps the scene and name it was made with (PROTOCOL.md 4d)
  if (c === "fixed")
    return "This pitch keeps the name and scene it was made with.";
  return "The pitch did not take that. Try again.";
}
