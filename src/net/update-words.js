// What a pitch says when a player there has an older Throwing Wood than the rest, so the
// players share no version of the game (docs/VERSIONS.md "What a pitch says"). Kind and
// plain: nobody is at fault for an app they have not updated yet, so everyone hears that
// a player needs to update, and only the host, who can wait or start without them, hears
// who. No version numbers. The iPhone app says the same (its VersionWords.swift).
// While the iPhone version that plays online with the web is in TestFlight and not yet
// on the App Store, both lines add one sentence saying so (ONLINE_NOTE,
// src/site/versions.mjs), so nobody is sent to a store that cannot help yet.
import { ONLINE_NOTE } from "../site/versions.mjs";

// "Hanna", "Hanna and Ola", "Hanna, Ola and Per" (as src/net/pitch.js says names).
const namesLine = (names) =>
  names.length < 2
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

const withNote = (line, note) => (note ? `${line} ${note}` : line);

export const UPDATE_WORDS = Object.freeze({
  // what everyone but the host reads in the lobby
  someone: (n, note = ONLINE_NOTE) =>
    withNote(
      n > 1
        ? "Some players here need to update Throwing Wood before this pitch can start."
        : "A player here needs to update Throwing Wood before this pitch can start.",
      note,
    ),
  // what the host reads: who, by the names the lobby shows
  host: (names, note = ONLINE_NOTE) =>
    withNote(
      `${namesLine(names)} ${names.length > 1 ? "need" : "needs"} to update Throwing Wood before this pitch can start.`,
      note,
    ),
  // the card over a match on a version this page no longer plays
  olderMatch:
    "This match is on an older version of Throwing Wood, which this page no longer plays. You can watch it, and play the next one once everyone has updated.",
  // a tab left open across a deploy that changed the versions it plays
  // (src/ui/update.js): this page is the one behind
  reload: "A new version is out: reload to keep playing with friends",
});
