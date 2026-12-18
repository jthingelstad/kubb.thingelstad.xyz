// The site's structured data (schema.org, as JSON-LD; layout.mjs jsonLd): what the
// game is, where it plays and who makes it, for search engines and assistants. Every
// value is one a reading page already says; announce nothing that is not live.
import { SHARE } from "./layout.mjs";
import { APP_STORE_URL, ORIGIN, OWNER, SITE_NAME } from "./site.mjs";

const author = () => ({
  "@type": "Person",
  name: OWNER.name,
  url: OWNER.url,
});
const free = { "@type": "Offer", price: "0", priceCurrency: "USD" };

// The iPhone and iPad app, while it is in the App Store.
export function iosApp() {
  if (!APP_STORE_URL) return null;
  return {
    "@type": "MobileApplication",
    "@id": `${ORIGIN}/ios/#app`,
    name: SITE_NAME,
    operatingSystem: "iOS, iPadOS",
    applicationCategory: "GameApplication",
    url: `${ORIGIN}/ios/`,
    installUrl: APP_STORE_URL,
    offers: free,
    author: author(),
  };
}

// The home page: the site, and the game on every platform it plays on today.
// gameBase: the game's host once it is live (config.gameBase), else this site.
export function homeData(gameBase = "") {
  const app = iosApp();
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebSite",
        "@id": `${ORIGIN}/#site`,
        name: SITE_NAME,
        url: `${ORIGIN}/`,
        author: author(),
      },
      {
        "@type": "VideoGame",
        "@id": `${ORIGIN}/#game`,
        name: SITE_NAME,
        url: `${ORIGIN}/`,
        description:
          "Kubb, the lawn game, with real physics and the U.S. National Kubb Championship rules. Play a bot, start a pitch and send friends the link, or practice.",
        image: `${ORIGIN}${SHARE.image}`,
        genre: ["Sports", "Lawn game"],
        gamePlatform: [
          "Web browser",
          ...(app ? ["iPhone", "iPad"] : []),
          "Android",
          "Playdate",
        ],
        playMode: ["SinglePlayer", "MultiPlayer"],
        applicationCategory: "GameApplication",
        operatingSystem: "Any (web browser)",
        // where to start playing: the game's host's launcher, else the home page's
        installUrl: gameBase ? `${gameBase}/` : `${ORIGIN}/#play`,
        offers: free,
        author: author(),
        isPartOf: { "@id": `${ORIGIN}/#site` },
      },
      ...(app ? [app] : []),
    ],
  };
}

// /ios/: the app alone.
export function iosData() {
  const app = iosApp();
  return app ? { "@context": "https://schema.org", ...app } : null;
}
