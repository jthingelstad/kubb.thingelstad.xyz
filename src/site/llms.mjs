// llms.txt (llmstxt.org), written by tools/build.mjs: the site in a page of Markdown for
// language models and the assistants that read for people. Every claim here is one a
// reading page already makes; change them together. The rules in brief are /rules/'s
// own cards (RULES), so the two can never disagree. Announce nothing that is not live.
import {
  APP_STORE_URL,
  APPLE_TV_IN_STORE,
  VISION_IN_STORE,
  GAME_READY,
  NEWSLETTER_URL,
  ORIGIN,
  OWNER,
  PITCHSIDE_APP_STORE_URL,
  PITCHSIDE_TESTFLIGHT_URL,
  ENGINE_REPO,
  SITE_TITLE,
} from "./site.mjs";
import { RULES } from "./pages.mjs";

// gameOrigin: where the game's pages are served (play.throwingwood.com in the deploy
// build once it is live, else this site).
export function llmsTxt({ gameOrigin = ORIGIN } = {}) {
  const play = gameOrigin === ORIGIN ? `${ORIGIN}/#play` : `${gameOrigin}/`;
  const store = APP_STORE_URL
    ? `free on the [App Store](${APP_STORE_URL})`
    : "in beta on TestFlight";
  const rules = RULES.map(
    (card, i) => `${i + 1}. **${card.title}.** ${card.text.join(" ")}`,
  ).join("\n");
  return `# ${SITE_TITLE}

> Kubb is the lawn game where you throw wooden batons at the other team's kubbs. Knock them all down, then topple the king. Kubb: Throwing Wood plays by the U.S. National Kubb Championship rules, with real physics deciding where the wood goes. You can play it in your browser, on iPhone and iPad (${APP_STORE_URL ? "free on the App Store" : "in beta"}), on Apple TV (${APPLE_TV_IN_STORE ? "free on the App Store" : "in beta"}), on Apple Vision Pro (${VISION_IN_STORE ? "free on the App Store" : "in beta"}) and on Playdate (a free test build). All of them run one engine, the Kubb Engine. ${GAME_READY ? "There are no accounts and no ads, and nothing to download on the web." : "The game is still being built. The pages are up, but a pitch does not play yet."}

${
  GAME_READY
    ? `## Play

- [Play in your browser](${play}): a full match against the computer at Kid, Beginner, Club or Pro, in nine scenes; a pitch with friends on a link, up to six a side, where the computer can fill an empty side; the practice pitch, where nothing counts; or the computer playing itself.
- [The practice pitch](${gameOrigin}/practice/): throw batons, no match around it.
- A pitch is shared by its link, at ${gameOrigin}/p/<code>. Those pages are one group's game and are not indexed.
- The throw in the browser: press on the pitch and pull back for distance, let go to start the swing, then tap as the knob crosses the solid mark. The keyboard works too (Space).

`
    : ""
}## The rules in brief

${rules}

A Kid match is gentler for both sides: three base kubbs a side, a line two metres closer to throw from, and nobody loses for knocking the king down early.

## Pages

- [Home](${ORIGIN}/): what the game is, the ways to start, and the newsletter.
- [What is kubb?](${ORIGIN}/kubb/): the game in a minute, what you need, where it is played, and the words players use.
- [How to play](${ORIGIN}/rules/): the rules of kubb in five short cards, then in full, and a Kid match.
- [How the throw works](${ORIGIN}/throw/): pull, let go, tap; Easy, Standard and Hard; aim, arc and tilt; and the physics after you let go.
- [Playing with friends](${ORIGIN}/play-together/): a pitch on a link, computer players, watching, replays, highlight reels and embeds.
- [The nine scenes](${ORIGIN}/scenes/): Park, Beach, Camping, Tournament, Court, Snow, Black & White, Techno and Mars, and how each ground changes the wood.
- [Questions](${ORIGIN}/faq/): is it free, which rules, phones and browsers together, Kid matches, the computer's levels, who makes it.
- [iPhone and iPad](${ORIGIN}/ios/): the app, ${store}. A phone and a browser can share one match. New versions can be tested early on TestFlight.
- [Playdate](${ORIGIN}/playdate/): the Playdate game, where it began, thrown with the crank. A free test build, not in a store.
- [The Kubb Engine](${ORIGIN}/engine/): the one engine every game runs, and how it was checked against 150 scored tournament games, video of real play and a second physics program.
- [What's new](${ORIGIN}/changelog/): every release of the web game, the apps and the engine.
- [Kubb sites we love](${ORIGIN}/love/): USA Kubb, the Kubb World Championship, Minnesota Kubb, Planet Kubb and JP's Backyard Games.
- [Kubb: Pitchside](${ORIGIN}/pitchside/): an iPhone app for keeping score of real games of kubb, played on grass. It comes with fourteen real games from the Planet Kubb archive, and keeps each finished game on the phone and in the scorer's own iCloud Drive; nothing is sent to us. On the [App Store](${PITCHSIDE_APP_STORE_URL}), with a [public beta on TestFlight](${PITCHSIDE_TESTFLIGHT_URL}). Its [support](${ORIGIN}/pitchside/support/) and [privacy](${ORIGIN}/pitchside/privacy/) pages are its own.
- [Support](${ORIGIN}/support/): how to reach ${OWNER.name}, who makes the game, and quick answers.
- [Privacy](${ORIGIN}/privacy/): what the game keeps, on the web and on iPhone.
- [Newsletter](${NEWSLETTER_URL}): news when there is something new to throw, sent by Buttondown.
- [Press kit](${ORIGIN}/press/): the game in a line and a paragraph, the facts, and pictures.

## Related

- [${OWNER.name}](${OWNER.url}), who makes the game
- [Kubb: Throwing Wood on the Playdate games site](https://playdate.thingelstad.xyz/throwing-wood/)
- [The Kubb Engine's source](${ENGINE_REPO})
`;
}
