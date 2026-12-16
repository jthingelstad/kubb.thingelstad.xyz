// The signed-in player's profile name, for this page (Jamie, 2026-12-10: "once a player
// actually has an account and a name, they should not see the shuffle name selector or
// any of that stuff. That's only for anonymous players that do not have an account.").
//
// While accounts are on, the page asks the api once who is signed in (loadProfile,
// never waited on by a match), and the Settings card's account rows tell it again when
// they sign in, sign out or save a profile (setProfile). Signed in with a profile, the
// player's name in this page is the profile's (typed or made): Settings becomes a section
// of the profile, and the solo card, the lobby and the welcome card show that name with
// no picker. Signed out, or without a profile yet, it is the device's generated name
// (src/game/player-name.js), which this never changes: it is the guest's name, and it is
// there again on signing out.
//
//   profileName()                 the profile's name, or null
//   profileKing()                 the profile's king (its avatar), or null
//   profileSignedIn()             true signed in, false signed out, null not known yet
//                                 (the api not asked, or it did not answer)
//   setProfile(account)           an account answer (account.card.name), or null
//   onProfile(f)                  f(name|null) on each change; returns the way to stop
//   onSignedIn(f)                 f(account) each time the page learns someone is
//                                 signed in who was not known to be (a sign-in, or the
//                                 page's first answer); returns the way to stop
//   loadProfile(api)              api.me() once (src/net/account.js); a failure is null
//   playedName(names, profile, device)
//                                 the name a solo match is started with

let name = null;
let king = null;
let signedIn = null;
let id = null;

export function profileId() {
  return id;
}
const watch = new Set();
const arrivals = new Set();

export function profileName() {
  return name;
}

export function profileKing() {
  return king;
}

export function profileSignedIn() {
  return signedIn;
}

export function setProfile(account) {
  const was = signedIn;
  const previous = id;
  id = account?.id ?? null;
  signedIn = !!account;
  if (signedIn && (was !== true || previous !== id))
    for (const f of [...arrivals]) f(account);
  const k = account?.card?.king;
  king = typeof k === "string" && k ? k : null;
  const n = account?.card?.name;
  const next = typeof n === "string" && n.trim() ? n : null;
  if (next === name) return;
  name = next;
  for (const f of [...watch]) f(name);
}

export function onSignedIn(f) {
  arrivals.add(f);
  return () => arrivals.delete(f);
}

export function onProfile(f) {
  watch.add(f);
  return () => watch.delete(f);
}

// Asked once at the page's start. An api that does not answer leaves the page signed out
// (the guest's view), never stuck.
export async function loadProfile(api) {
  if (!api) return name;
  try {
    setProfile((await api.me()) ?? null);
  } catch {
    // no answer: the guest's view
  }
  return name;
}

// The name a match against the computer starts with on this page's engine: the profile's
// when the engine takes it (a generated name always; a typed one from engine 3.0.1, whose
// names.typed checks the shape the api already judged), else the device's name, as a
// guest would play. names: src/game/names.js.
export function playedName(names, profile, device) {
  if (typeof profile !== "string" || !profile) return device;
  try {
    if (names.passes("player", profile)) return profile;
    const t = names.typed("player", profile);
    if (t?.ok && typeof t.text === "string" && t.text) return t.text;
  } catch {
    // an engine without the calls: the device's name
  }
  return device;
}
