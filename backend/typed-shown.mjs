// A typed name (Throwing Wood 3.0) as what the servers draw may show it: a link's preview
// (backend/pages) and a shared match's check (backend/reels). Jamie, 2026-12-10: "All account
// holders use their username", so a signed-in player's typed name goes there too.
//
// Only a name an account vouches for reaches here: the pitch server takes a typed name
// only from a player's signed card (the api judged it before signing; core.mjs typedOf
// and badNames), and a shared match carries one only as the share's api vouched for it.
// So it is held to the outline and the never-fine words once more, never asked about.
//
//   typedShown("Anna Smith")   true
//   typedShown(" Anna")        false (the outline)
import { typedOutline } from "./pitch-server/names.mjs";
import { badWord } from "./api/typed-names.mjs";

export const typedShown = (text) => typedOutline(text) && !badWord(text);
