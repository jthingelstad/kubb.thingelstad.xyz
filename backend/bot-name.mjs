// "<Level> Bot" for the computer's side in what the servers draw and write (Throwing
// Wood 2.1.2, the plan's "Club Bot" everywhere): the pitch page and its share card
// (backend/pages) and the bot's side of a shared match (backend/reels). The engine still names a side
// the computer plays alone "Computer" (its default, which names.check takes, and which a
// shared match against the computer must carry: backend/reels/check.mjs); only the words
// shown change.
//
//   botName("club")   "Club Bot"; "Bot" for a level it does not know
//   botTeam("Computer", "pro")   "Pro Bot"; any other name as it is

export const COMPUTER_NAME = "Computer";

const LEVEL_WORDS = Object.freeze({
  beginner: "Beginner",
  club: "Club",
  pro: "Pro",
});

export const botName = (level) =>
  Object.hasOwn(LEVEL_WORDS, level) ? `${LEVEL_WORDS[level]} Bot` : "Bot";

export const botTeam = (name, level) =>
  name === COMPUTER_NAME ? botName(level) : name;

// A shown bot name, so a check that passes only generated names lets it by.
export const isBotName = (name) =>
  typeof name === "string" &&
  (name === "Bot" ||
    Object.values(LEVEL_WORDS).some((w) => name === `${w} Bot`));
