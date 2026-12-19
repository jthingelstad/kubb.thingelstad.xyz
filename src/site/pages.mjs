// Every page of the site: the path it is served at, the file it is built to,
// and its HTML. The game pages take the build's runtime config and assets.
import { esc, gamePage, page } from "./layout.mjs";
import {
  APP_STORE_ID,
  APP_STORE_URL,
  SITE_TITLE,
  SUPPORT_EMAIL,
} from "./site.mjs";
import { LANDING_PAGES } from "./landing.mjs";
import { PITCHSIDE_PAGES } from "./pitchside.mjs";
import { CHANGELOG_PAGES } from "./changelog.mjs";
import { MARKDOWN_PAGES, fragment } from "./markdown.mjs";
import { signup } from "./newsletter.mjs";

// HOW TO PLAY, the Playdate game's six cards (throwingwood-playdate
// source/core/howtoplay.lua), in sentence case. The sixth card (the score
// sheet and the Playdate's games list) is left out: the web game keeps no
// games list yet.
export const RULES = [
  {
    title: "The pitch",
    text: [
      "Two teams, one at each end of a patch of lawn 8 m long and 5 m wide.",
      "Each team has five kubbs standing on its baseline. The king stands in the middle.",
      "Knock down all of their kubbs, then the king, and you win.",
    ],
  },
  {
    title: "Batons",
    text: [
      "On your turn you get six batons to throw at their kubbs.",
      "Throw them underarm so they turn end over end. One that spins flat like a helicopter doesn’t count.",
      "In the 2-4-6 opening the first turn gets two and the second four.",
    ],
  },
  {
    title: "Throw them back in",
    text: [
      "Every kubb you knock down, they throw back into your half.",
      "You stand them up where they land. Now they’re field kubbs.",
      "If one lands out they throw it again. Out twice, you pick the spot.",
    ],
  },
  {
    title: "Field kubbs first",
    text: [
      "Their field kubbs come first, then the ones on their baseline.",
      "Hit a base kubb too soon and it just gets stood back up.",
      "Leave any standing and next turn they step up and throw from the one nearest the middle.",
    ],
  },
  {
    title: "The king last",
    text: [
      "Once all their kubbs are down, go for the king from your baseline. Knock him over and you win.",
      "Knock the king over too early and you lose. Same if a kubb you throw in knocks him over.",
    ],
  },
];

// The web game's page, /web/, was folded into the landing page by the 1.0 design
// (src/site/landing.mjs): its buttons and the open games are on / under #play,
// and /web/ answers 301 to /#play (infra/viewer-request.js).

function rules({ tinylytics, config = {} }) {
  const cards = RULES.map(
    (card, i) => `<li class="card">
    <h3 class="card__title"><span class="card__n">${i + 1}</span> ${esc(card.title)}</h3>
    ${card.text.map((p) => `<p>${esc(p)}</p>`).join("\n    ")}
  </li>`,
  ).join("\n  ");
  const body = `<section class="frame intro">
  <h1 class="display">How to play</h1>
  <p class="lede">Kubb in five short cards, the way a friend explains it on the lawn. The game uses the U.S. National Kubb Championship rules.</p>
</section>
<section class="frame" aria-labelledby="rules">
  <h2 class="display visually-hidden" id="rules">The rules</h2>
  <ol class="cards">
  ${cards}
  </ol>
</section>
<section class="frame prose article" aria-labelledby="the-rules-in-full">
${fragment("rules-in-full", config)}
</section>
<section class="frame prose" aria-labelledby="throw">
  <h2 class="display" id="throw">How to throw</h2>
  <p>Tap THROW, tap in the stripes for POWER and tap on the solid mark for RELEASE. <a href="/throw/">How the throw works</a> has the whole of it: the keyboard, aim, arc and tilt, and what the physics does after you let go. New to kubb? Start with <a href="/kubb/">What is kubb?</a></p>
</section>
${signup()}`;
  return page({
    path: "/rules/",
    title: `How to play Kubb · ${SITE_TITLE}`,
    description:
      "How to play kubb: the rules in five short cards, then in full, from the 2-4-6 opening to the king shot.",
    body,
    tinylytics,
    app: APP_STORE_URL ? APP_STORE_ID : null,
    release: config.release?.text,
  });
}

// The privacy policy (Jamie, 2026-11-18: "appropriately scaled for a hobby
// project where there is no company, it's just me"). The iPhone app's App Store
// listing links here, so it covers both the website and the app. Keep it in step
// with what the game keeps: AGENTS.md "Recorded games", "Reports", "Replays",
// "Analytics", "The site" (the newsletter) and throwingwood-apple
// docs/DISTRIBUTION.md and docs/ANALYTICS.md (the apps' anonymous counts, 2026-12-02); the match against the computer kept on the device
// (src/game/solo-save.js, throwingwood-apple docs/MATCH.md), and the footer's photo,
// the shared owner's avatar from avatars.micro.blog (src/site/layout.mjs footer, the
// CSP's img-src), shown on every page but the game's own. Accounts (on for everyone on
// the web, Jamie, 2026-12-09): docs/CLIENT.md "Accounts" and backend/api/API.md
// "Accounts" (the mail through SES, Turnstile, the 15 minutes, the 14 and 90 days, the
// city to 0.1 degree, Open-Meteo, the newsletter only once the link or code is used).
// A pitch's place and Pitches near me use a point to 0.01 degree (API.md "Pitch places",
// src/net/where.js). The apps (2.1): sign-in by the code with no Turnstile token, the
// session in the Keychain, error reports and the iPhone's MetricKit crashes
// (throwingwood-apple docs/DISTRIBUTION.md "From 2.1", API.md "An error report from an app").
function privacy({ tinylytics, config = {} }) {
  const body = `<section class="frame intro">
  <h1 class="display">Privacy</h1>
  <p class="lede">Kubb: Throwing Wood is a hobby project. There is no company behind it, just me, Jamie Thingelstad, making a Kubb game for fun. Accounts are optional, there are no ads, and nothing is ever sold. This page says what the game keeps and why, on this website and in the apps for iPhone, iPad, Apple TV and Apple Vision Pro.</p>
</section>
<section class="frame prose" aria-labelledby="yours">
  <h2 class="display" id="yours">What stays with you</h2>
  <p>Your settings, such as sound, haptics and how you throw, stay in your browser or on your phone. So does a random number that lets you rejoin a pitch after a refresh; it is not tied to who you are. Practice stays on your device unless you choose to send feedback from it. A match you play against a bot is kept on your device while you play it, so you can carry on where you left off. If you play as a guest, the game keeps a list of your games on this device. If you sign in later that day, the game tries to add today’s guest games to your account.</p>
</section>
<section class="frame prose" aria-labelledby="pitch">
  <h2 class="display" id="pitch">Playing a match</h2>
  <p>The game makes names from its own lists of words, such as Mighty Maple or The Lumberjacks. It picks one for you the first time you play, and you can change it whenever you like. Without an account, you pick your name from those words and never type one, so a name says nothing about who you are.</p>
  <p>Signed in, you may type your own name, and the name of a pitch you make. A name you type is checked by Claude, an AI from Anthropic, to keep the game family friendly; only the name is sent. The game keeps the answer for 30 days, so the same name is not checked twice. Everyone who sees your profile or your pitch sees the name, so pick one that is fine for anyone to see.</p>
  <p>A match on a pitch runs through the game’s own server. It gets what the match needs: your name, your team, your throws, the score, and that random number. Everyone on the pitch sees your name and team. The server takes only names the game made or checked: any other name, such as one typed into an older test build of the iPhone app, is not passed on, and that player is shown as Player 1, Player 2 and so on. Live online play passes through Cloudflare on its way between players.</p>
  <p>When you make a lasting pitch, you can give it a four-digit PIN to share with friends. I keep the PIN with the pitch so you can look it up on your pitch card. New players need it to join.</p>
  <p>Matches are recorded to help make the game better. A record holds the throws and the players’ names. I keep records privately. They are never published or shared. Practice is not recorded.</p>
  <p>When a match ends, anyone with the pitch’s link or the game’s tag can watch its replay for 28 days, names included. After that, until a year after the match, the link shows only how it ended: the team names, who won and in how many turns. If you’ve played together while signed in, the game counts you as friends. Pick a pitch can show you which friends are there now. They can see you there too.</p>
  <p>The game no longer makes highlight reels, the short videos of a match it used to make, and the ones it made are deleted. A video downloaded or posted elsewhere before then is out of my hands.</p>
  <p>A replay of a match you play against a bot is shared only if you choose to share it from its end card (GET THE LINK on the website, SHARE AND MAKE THE REEL in the apps), and only that match, each time you choose to. What is sent is how the match started (including the day and time it began), every throw, and the name shown on that card for your side; the other side is the bot. Nothing else about you or your device goes with it, and it is not linked to any private record of the match. A shared match is kept for a year under its own link, like a pitch: anyone with the link can watch its replay for 28 days, and see its result for the year.</p>
  <p>If you send feedback from the game’s menu, about a throw that looked wrong or anything else, what you type (and any pieces you mark) and the game as it stood are kept privately in the same way, and never published. The game as it stood can include the names of the players in that match.</p>
</section>
<section class="frame prose" aria-labelledby="account">
  <h2 class="display" id="account">If you make an account</h2>
  <p>An account is optional. You can play as a guest and start a Quick Pitch. Sign in to make a lasting pitch. You make one on the website or in the iPhone and iPad app (an Apple TV signs in with a code you confirm on a signed-in phone): you type your email address, and the game sends a link and a six-digit code to it; both work for 15 minutes. The mail is sent through Amazon’s email service (Amazon SES). On the website, before any mail is sent, Cloudflare Turnstile checks that a person is asking, not a program. The game keeps your address only to sign you in, and for the newsletter if you tick its box. No other player ever sees it.</p>
  <p>An account has a profile: a name you pick from the game’s words or type yourself, one of the nine kings and, if you like, a city you pick from a search. The city is kept only to about 10 km. The words you type to find it go to Open-Meteo, which answers with places; nothing else about you goes with them.</p>
  <p>On a pitch, the others see your profile’s name, its king and your country. With badges, they see your badges too. Anyone can open your profile from your tag: it shows its name, king, badges, the open pitches you play on and your city, if your profile has one. You can remove your city from your profile at any time. Never your address.</p>
  <p>When you are signed in, a match you finish against a bot is sent to the game server when it ends, from the website and from the apps, so your badges can count it; anyone with that game’s tag can look up the result and your player name. I keep the recording private unless you share it. If you play as a guest in the app, it stays on your device until you sign in or choose to share it.</p>
  <p>When you play signed in, on a pitch or against a bot, the game keeps what your seat did in that match: how many kubbs each throw knocked down, the result, the date, and the level of any bot. Your badges are counted from those. Signed in, the game also keeps your device’s time zone with your account, so a day in the game ends at your own midnight. It keeps your chips, the emotes you own and your favorites, and counts the emotes you send, for Most used on your profile and on the pitch. The emotes sent in a match are kept with its replay.</p>
  <p>The game keeps which pitches you follow: only the ones you choose to follow. When you stop following one, it keeps that too. Signed in, it also keeps the games you play or watch on a pitch, and who played in them, so you can look back at your games and see who you played with. On an iPhone or iPad it keeps the address Apple gives the app for its notifications. A notification names the pitch and how many are waiting, never who.</p>
  <p>A pitch you start can have a name, where it is and, if you choose, a place on the list of pitches near you. Where it is comes from your device’s location, only when you press USE MY LOCATION, or from a town you pick, and it is kept only to about 1 km. Anyone who can open a pitch sees who made it and the signed-in players who play there. A listed pitch shows its name, how far away it is and how often it is played, never its exact spot.</p>
  <p>Pitches near me, on the game’s home, uses your device’s location only when you press USE MY LOCATION or have already allowed it for this site; otherwise, signed in, it uses your profile’s city. The location goes to the game server rounded to about 1 km, only to find the pitches near it, and is not kept.</p>
  <p>On the website, signing in keeps a cookie in your browser so you stay signed in. In the apps for iPhone, iPad and Apple TV, the sign-in is kept in your device’s Keychain instead. Either lasts 14 days from when you last played and 90 days at most. You are signed in on one device at a time: signing in on another signs you out on the first, though an Apple TV you sign in from your phone stays signed in. SIGN OUT EVERYWHERE ends every one of them.</p>
  <p>On your profile, DOWNLOAD MY DATA gives you everything kept about your account, and DELETE ACCOUNT removes your address, your profile and everything kept with them (your badges, the pitches you follow and your devices among them), and takes your address off the newsletter if your account put it there. Games you’ve already played on a pitch can still show the name you used in a replay.</p>
</section>
<section class="frame prose" aria-labelledby="visits">
  <h2 class="display" id="visits">Visiting the website</h2>
  <p>The website counts visits with Tinylytics, a small, privacy-minded counter. There are no advertising trackers. The game’s own pages, at play.throwingwood.com, are not counted as visits: they count only as the next section says. Embedded replays count nothing.</p>
  <p>The iPhone app asks this website, a few times a day, which version of the game is the newest, so it can tell you when there is an update. The question carries nothing about you, and nothing is kept about it.</p>
  <p>The foot of each page here has my photo beside my name. Your browser loads it from Micro.blog, where it is kept, as it would any picture on the web. The game’s own pages don’t show it.</p>
  <p>The site’s hosting keeps a log of requests without IP addresses, for two years. The game server keeps error logs for 30 days, and keeps the error reports below for good.</p>
  <p>When the game in your browser runs into an error of its own, it tells the game server, so I can fix it: the error’s message and where in the game’s code it happened, the game’s version, the part of the game you were in (such as practice or a match against a bot) and the kind of device and browser (such as iPhone and Safari). It also says what led up to the error, so I can find the cause and play the match again to that moment: the last screens you opened and buttons you pressed (by the game’s own name for each, never their words), whether the game was in the background or offline, the screen’s size and the device’s memory, and the match or practice itself with every team and player name replaced by “Team A” or “Player A1”. Never your name, a pitch’s link, the page’s address or anything you type. A browser sends at most a few a day. They go into those error logs, kept for 30 days, and each report is also kept privately for good, like feedback, so I can see which errors come up most and fix them. A report from a match can also carry the match’s tags, the pitch’s and the game’s, never yours: a tag leads to the match and the players in it, so I can find where it went wrong.</p>
  <p>The apps for iPhone, iPad, Apple TV and Apple Vision Pro tell the game server about their own errors in the same way: the error and where in the app’s code it happened, the app’s and the game engine’s versions, the kind of device (such as iPhone or Apple TV) and the part of the game you were in. On an iPhone or iPad, if the app crashed, it says so the next time it opens: only what kind of crash it was, never what was on the screen. Never your name, a pitch’s link or anything you type. An app sends at most a few a day. They go into the same error logs, kept for 30 days, and are kept privately for good in the same way. On an iPhone or iPad a report from a match can carry the match’s tags too.</p>
</section>
<section class="frame prose" aria-labelledby="app-counts">
  <h2 class="display" id="app-counts">Counting in the game</h2>
  <p>The game, in your browser and in the apps for iPhone, iPad, Apple TV and Apple Vision Pro, counts how often its screens are opened and a few things are done, such as a match started or finished, a scene picked or a pitch made. When an account is made, it counts that one was made, never whose. Now and then it sends those counts to Tinylytics: names from a fixed list and how many of each, with the kind of device (web browser, iPhone, iPad, Mac, Apple TV or Apple Vision Pro) and, from the apps, the app’s version. Never your name, a team, a pitch’s link or the page’s address, a score or anything you type.</p>
  <p>Nothing ties the counts to you or your device. Each day the game makes up a new random number, kept only while it runs (in a browser, while the page is open), so Tinylytics can tell roughly how many devices played that day; Tinylytics does not keep it. The counts are used only to see which parts of the game are played, and they are not used for advertising or tracking.</p>
</section>
<section class="frame prose" aria-labelledby="newsletter">
  <h2 class="display" id="newsletter">The newsletter</h2>
  <p>You can sign up for news on this site. If you do, your email address goes to Buttondown. Buttondown keeps the list and sends the mail. I use your address only for this newsletter. Every mail has a link to stop it.</p>
  <p>You can also tick “Send me the Throwing Wood newsletter” when you make an account. The box starts unticked. Your address goes to Buttondown only after you use the link or code, so nobody can sign up someone else.</p>
  <p>This website keeps nothing about a sign-up on its form and counts nothing about it.</p>
</section>
<section class="frame prose" aria-labelledby="who">
  <h2 class="display" id="who">Who sees it</h2>
  <p>I’m the only person who looks after the game. I keep account and match records on Amazon Web Services in the United States. Cloudflare runs the live pitches, Buttondown keeps the newsletter list and Tinylytics counts visits and game activity. Sign-in mail is sent through Amazon SES, and on the website Cloudflare Turnstile checks that a person, not a program, is asking for it. I don’t sell, rent or trade any of it, and I don’t share it with anyone for advertising or anything else.</p>
  <p>You can play without telling me your email address. If you make an account, you can leave your city blank. Your name is one you pick from the game’s words or, signed in, one you type. The newsletter asks only for your email address.</p>
</section>
<section class="frame prose" aria-labelledby="ask">
  <h2 class="display" id="ask">Questions, or taking a match out</h2>
  <p>If you want a match taken out of the records, or have a question, <a href="https://www.thingelstad.com/contact/">get in touch</a>. Send the pitch’s link if you have it, and I’ll remove its records.</p>
  <p>If the game starts keeping something new, this page will say so first.</p>
  <p class="foot__small">Last updated 18 December 2026.</p>
</section>`;
  return page({
    path: "/privacy/",
    title: `Privacy · ${SITE_TITLE}`,
    description:
      "What Kubb: Throwing Wood keeps, on the web and on iPhone, and why. A hobby project by one person: accounts optional, no ads, nothing sold.",
    body,
    tinylytics,
    release: config.release?.text,
  });
}

// The support page (the owner, 2026-11-22: "Approved: build
// throwingwood.com/support/"): the App Store listing's Support URL, the footer's
// Support link and where /ios/#support points. The site's one support text, and
// the one page with an address on it (SUPPORT_EMAIL). Each answer is held to the
// game and to the privacy page; when one of them changes, change it here too:
// - MENU, FEEDBACK opens the "Send feedback" card in a match and in practice, on
//   the web (src/ui/menu.js, AGENTS.md "Reports") and in the iPhone app
//   (throwingwood-apple MatchCards.swift MenuGrid and PracticeMenu, ThrowReport.swift).
//   A report has no contact field (src/net/report.js), so nothing can be answered.
// - Start a pitch and SHARE THE LINK are the web's words (src/site/landing.mjs,
//   src/ui/lobby.js); PLAY ONLINE, START A PITCH and SHARE the iPhone's
//   (MatchCards.swift, OnlineCards.swift). The app and the web share a match only
//   on the same engine (docs/ENGINES.md), hence "up to date".
// - Names: AGENTS.md "Names". HOW TO THROW is in MENU on both.
// - What is kept says no more than /privacy/ does ("Playing a match", "If you make an
//   account", "Questions, or taking a match out"). SIGN IN, DELETE ACCOUNT and
//   DOWNLOAD MY DATA are the web's words (src/ui/account.js) and the iPhone's
//   (throwingwood-apple Account.swift: SIGN IN on home's masthead, the account card).
// - The game's error reports: AGENTS.md "Reports", kept for good as /privacy/ says
//   ("Visiting the website").
// Nothing here names the App Store or the TestFlight: /ios/ is where the app is got.
function support({ tinylytics, config = {} }) {
  const mail = `<a href="mailto:${esc(SUPPORT_EMAIL)}">${esc(SUPPORT_EMAIL)}</a>`;
  const body = `<section class="frame intro">
  <h1 class="display">Support</h1>
  <p class="lede">Kubb: Throwing Wood is made by one person, Jamie Thingelstad, in his spare time. If something in the game is wobbly, or you have an idea, he wants to hear it.</p>
</section>
<section class="frame prose" aria-labelledby="reach">
  <h2 class="display" id="reach">Reach Jamie</h2>
  <p>In the game, open MENU and pick FEEDBACK. That opens Send feedback. Say a throw looked wrong, or anything else. It is there in a match and in practice, in the iPhone app and on the web.</p>
  <p>Feedback sent from the game has no return address, so Jamie can’t write back. For a question, email him at ${mail}.</p>
</section>
<section class="frame prose" aria-labelledby="answers">
  <h2 class="display" id="answers">Quick answers</h2>
  <h3>Do I need an account?</h3>
  <p>No. You can play as a guest and start a Quick Pitch. Sign in to make a lasting pitch. An account also keeps your profile, games and badges. Press SIGN IN at the top of the game’s home, on the web or in the iPhone and iPad app, and enter your email; the game sends a link and a six-digit code.</p>
  <h3>How do I delete my account?</h3>
  <p>On the web or in the iPhone and iPad app, tap your name at the top of the home screen to open your profile. Press DELETE ACCOUNT and confirm. It removes your email, your profile and everything kept with them. DOWNLOAD MY DATA, beside it, gives you a copy first.</p>
  <h3>How do I play a friend?</h3>
  <p>Choose Start a pitch on the <a href="/#play">home page</a> or NEW PITCH in the game, then share the pitch link. If you set a PIN, send that too. You can look it up on your pitch card. On older apps, tap PLAY ONLINE, then START A PITCH, then SHARE. Your friend opens the link and picks a side. The iPhone app and the web can share one match, as long as the app is up to date.</p>
  <h3>Can I change my name?</h3>
  <p>As a guest, you can shuffle your name in Settings. Signed in, you can pick a name or type your own on your profile. The game checks a typed name to keep it family friendly, and offers names close to it if it can't be used.</p>
  <h3>Where are the rules?</h3>
  <p>On <a href="/rules/">How to play</a>: kubb in five short cards. Stuck on the throw? MENU has HOW TO THROW.</p>
  <h3>What does the game keep?</h3>
  <p>Matches are recorded to help make the game better. Practice is not. Jamie keeps the records to himself. When a match on a pitch ends, anyone with its link can watch the replay for 28 days, and see how it ended for a year. Want a match taken out? Email Jamie the pitch’s link and he will remove its records. If you make an account, your email address is kept to sign you in, and no other player ever sees it. When the game hits an error of its own, it sends Jamie a report so he can fix it; it never carries your name or email, only the tags of the match you were in, and he keeps it for good, like feedback. The <a href="/privacy/">privacy page</a> has the rest.</p>
</section>
<section class="frame prose" aria-labelledby="more">
  <h2 class="display" id="more">More</h2>
  <ul>
    <li><a href="/rules/">How to play</a>: the rules of kubb, and how to throw.</li>
    <li><a href="/privacy/">Privacy</a>: what the game keeps and who sees it.</li>
    <li><a href="/ios/">iPhone and iPad</a>: the app.</li>
  </ul>
</section>`;
  return page({
    path: "/support/",
    title: `Support · ${SITE_TITLE}`,
    description:
      "How to reach Jamie Thingelstad, who makes Kubb: Throwing Wood, and quick answers about playing on the web and on iPhone.",
    body,
    tinylytics,
    release: config.release?.text,
  });
}

function notFound({ tinylytics, config = {} }) {
  return page({
    path: "/404.html",
    title: `Not found · ${SITE_TITLE}`,
    description: "There is no page at this address.",
    noindex: true,
    body: `<section class="frame intro">
  <h1 class="display">Out of bounds</h1>
  <p class="lede">There is no page at this address.</p>
  <p><a class="button" href="/">Back to the start</a></p>
</section>`,
    tinylytics,
    release: config.release?.text,
  });
}

// The build passes { tinylytics, config, assets }: config is the runtime
// config shared by both game pages, assets the hashed client files.
const GAME_PAGES = {
  practice: {
    path: "/practice/",
    title: `Practice · ${SITE_TITLE}`,
    description:
      "The practice pitch: throw batons and drill kubbs, no match around it.",
  },
  pitch: {
    path: "/pitch/",
    title: `A pitch · ${SITE_TITLE}`,
    description:
      "A pitch of Kubb: Throwing Wood. Open the link to join the match.",
  },
  // the device's settings (src/ui/settings.js), the same rows as the game's MENU
  settings: {
    path: "/settings/",
    title: `Settings · ${SITE_TITLE}`,
    description: "Your name, your throw and the sound, kept in this browser.",
  },
  // where a sign-in mail's link lands (accounts, src/ui/signin.js): the token is in
  // the fragment, so this one page serves every link
  signin: {
    path: "/signin/",
    title: `Sign in · ${SITE_TITLE}`,
    description: "Sign in to Kubb: Throwing Wood.",
    pwa: false,
    // no screen of its own (docs/ANALYTICS.md has no name for it), but the counter is
    // on: an account made from the mail's link counts account_created here
  },
  // /tv/#<code> (3.0, src/ui/tv-signin.js): a phone signs in an Apple TV; the code is in
  // the fragment, so this one page serves every TV
  tv: {
    path: "/tv/",
    title: `Sign in a TV · ${SITE_TITLE}`,
    description: "Sign in an Apple TV to Kubb: Throwing Wood.",
    pwa: false,
    // the address carries the TV's code: nothing counted here
    counts: false,
  },
  // /t/<TAG> (3.0, src/ui/tag-page.js): what a tag names. CloudFront serves this one
  // page for every tag (infra/viewer-request.js); the page reads the tag from its address
  tag: {
    path: "/tag/",
    title: `A tag · ${SITE_TITLE}`,
    description:
      "A player, a pitch or a game of Kubb: Throwing Wood, found by its tag.",
    pwa: false,
  },
};

function game(mode) {
  const {
    path,
    title,
    description,
    pwa = true,
    counts = true,
  } = GAME_PAGES[mode];
  return ({ tinylytics, config, assets }) =>
    gamePage({
      path,
      title,
      description,
      config: counts ? { ...config, mode } : { ...config, mode, counts: null },
      script: assets.main,
      styles: ["/game.css", ...(assets.css ? [assets.css] : [])],
      // A pitch is one person's link: never indexed. Practice is a page.
      noindex: mode !== "practice",
      // canonical on the game's host once it is live (throwingwood.com/practice/ sends
      // a browser there)
      origin: config.gameBase || undefined,
      // never the website's counter: the game's pages count with the apps instead
      // (src/net/counts.js, docs/ANALYTICS.md), names from a fixed list and never the
      // page's address, which on /p/<code> carries the pitch's code (web 1.8.0)
      tinylytics: false,
      pwa,
    });
}

// The embed, /e/<code> (CloudFront serves /embed/index.html for every code; Jamie,
// 2026-11-16: "I would like an embed option that allows me to put a Kubb game
// played as an embed on another website"): the pitch's replay, read only, in
// another site's frame. The only page any site may frame (src/site/csp.mjs), and
// one with no analytics: its viewers are another site's readers.
function embed({ config, assets }) {
  return gamePage({
    path: "/embed/",
    title: `A pitch · ${SITE_TITLE}`,
    description:
      "A match of Kubb: Throwing Wood, played again. Open the link to see the pitch.",
    // counts and reports nothing: its viewers are another site's readers
    config: {
      ...config,
      mode: "embed",
      counts: null,
      errors: null,
      turnstile: null,
    },
    script: assets.main,
    styles: ["/game.css", ...(assets.css ? [assets.css] : [])],
    noindex: true,
    tinylytics: false,
    bodyClass: "game embed",
  });
}

// /handoff/ (throwingwood.com): the page the game's own host frames once, out of sight,
// to take the settings a browser kept here (src/net/handoff.js, public/js/handoff.js).
// Its viewer response function lets only play.throwingwood.com frame it
// (infra/embed-response.mjs). Nothing to read: a line for anyone who opens it.
function handoff({ config }) {
  return page({
    path: "/handoff/",
    title: `Settings · ${SITE_TITLE}`,
    description:
      "Brings the settings this browser kept on throwingwood.com to the game.",
    noindex: true,
    body: `<section class="frame intro">
  <h1 class="display">Nothing to see here</h1>
  <p class="lede">This page hands your settings to the game. <a href="/#play">Play kubb</a></p>
</section>`,
    tinylytics: false,
    release: config.release?.text,
    scripts: ["/js/handoff.js"],
  });
}

export const PAGES = [
  ...LANDING_PAGES,
  {
    path: "/handoff/",
    file: "handoff/index.html",
    render: handoff,
    noindex: true,
    analytics: false,
    sources: ["src/site"],
  },
  {
    path: "/rules/",
    file: "rules/index.html",
    render: rules,
    sources: ["src/site"],
  },
  {
    path: "/practice/",
    file: "practice/index.html",
    render: game("practice"),
    game: true,
    analytics: false,
    counts: true,
    sources: ["src/site", "src"],
  },
  {
    path: "/pitch/",
    file: "pitch/index.html",
    render: game("pitch"),
    game: true,
    noindex: true,
    // never the website's counter: the page's address carries the pitch's code (web
    // 1.8.0); the apps' counts, from a fixed list, never read it
    analytics: false,
    counts: true,
    sources: ["src"],
  },
  {
    path: "/settings/",
    file: "settings/index.html",
    render: game("settings"),
    game: true,
    noindex: true,
    analytics: false,
    counts: true,
    sources: ["src"],
  },
  {
    path: "/signin/",
    file: "signin/index.html",
    render: game("signin"),
    game: true,
    noindex: true,
    // never the website's counter; the game's counts for account_created alone (no
    // screen of its own: docs/ANALYTICS.md has no name for it)
    analytics: false,
    counts: true,
    sources: ["src"],
  },
  {
    path: "/tv/",
    file: "tv/index.html",
    render: game("tv"),
    game: true,
    noindex: true,
    // never the website's counter (the address carries the TV's code)
    analytics: false,
    counts: false,
    sources: ["src"],
  },
  {
    path: "/tag/",
    file: "tag/index.html",
    render: game("tag"),
    game: true,
    noindex: true,
    // never the website's counter: the page's address carries the tag; the game's
    // counts (a game's WATCH counts /replay), from a fixed list, never read it
    analytics: false,
    counts: true,
    sources: ["src"],
  },
  {
    path: "/embed/",
    file: "embed/index.html",
    render: embed,
    game: true,
    noindex: true,
    // no analytics in another site's frame
    analytics: false,
    sources: ["src"],
  },
  {
    path: "/privacy/",
    file: "privacy/index.html",
    render: privacy,
    sources: ["src/site"],
  },
  {
    path: "/support/",
    file: "support/index.html",
    render: support,
    sources: ["src/site"],
  },
  ...MARKDOWN_PAGES,
  ...CHANGELOG_PAGES,
  ...PITCHSIDE_PAGES,
  {
    path: "/404.html",
    file: "404.html",
    render: notFound,
    noindex: true,
    sources: ["src/site"],
  },
];
