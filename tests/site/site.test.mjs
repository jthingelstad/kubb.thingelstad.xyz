// The site's own pieces: the viewer request function, the pitch code, the
// templates, the delivery plan and the api bundle's zip.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import zlib from "node:zlib";
import { loadViewerRequest, cloudfrontRequest } from "../../tools/preview.mjs";
import { cacheControl, prepareObject } from "../../tools/delivery-plan.mjs";
import { expectedTemplate, withPlayHost } from "../../tools/site-template.mjs";
import { zipOne } from "../../tools/api-bundle.mjs";
import {
  PITCH_ORIGINS,
  PLAYDATE_SITE,
  contentSecurityPolicy,
  embedSecurityPolicy,
  handoffSecurityPolicy,
} from "../../src/site/csp.mjs";
import { contentHash, zipFiles } from "../../tools/pages-bundle.mjs";
import { COLLECTOR as COUNTS_COLLECTOR } from "../../src/net/counts.js";
import { pitchCode } from "../../src/site/config.js";
import {
  CODE_ALPHABET,
  CODE_LENGTH,
  NEWSLETTER_ACTION,
  NEWSLETTER_ORIGIN,
  NEWSLETTER_REFER,
  NEWSLETTER_URL,
  PITCH_URL,
  APP_STORE_ID,
  APP_STORE_URL,
  APPLE_TV_IN_STORE,
  VISION_IN_STORE,
  PITCHSIDE_APP_STORE_ID,
  SUPPORT_EMAIL,
  SUPPORT_PAGES,
  PITCHSIDE_APP_STORE_URL,
  PITCHSIDE_TESTFLIGHT_URL,
  TESTFLIGHT_URL,
  ref,
  WEEKLY,
  WEEKLY_BUILD_ISSUE,
  TURNSTILE_ORIGIN,
} from "../../src/site/site.mjs";
import { NEWSLETTER_PAGES, signup } from "../../src/site/newsletter.mjs";
import { REPLAY_DAYS } from "../../src/replay/window.js";
import {
  CRAWL_BLOCKED,
  PREVIEW_AGENTS,
  robotsTxt,
  playRobotsTxt,
} from "../../src/site/robots.mjs";
import { PITCH_CODE } from "../../backend/pitch-server/core.mjs";
import { PITCH_CODE as API_CODE } from "../../backend/api/checks.mjs";
import { releaseOf } from "../../tools/build.mjs";
import { carriedEngines } from "../../tools/lua-bundle.mjs";
import {
  NAV,
  LOADING,
  footNav,
  footer,
  gamePage,
} from "../../src/site/layout.mjs";
import {
  LOVE,
  GOLDEN_COUNT,
  PLAYDATE_BUILD,
  PLAY_NOW,
  HOME_COUNTS,
  SCENE_TILES,
  appleTvVision,
  iosBeta,
  iosJoin,
  playNow,
  platforms,
  playdateBuildVersion,
  storeLink,
  storeSections,
} from "../../src/site/landing.mjs";
import { PAGES } from "../../src/site/pages.mjs";
import {
  PITCHSIDE_PAGES,
  PITCHSIDE_SHARE,
  pitchsideStore,
} from "../../src/site/pitchside.mjs";
import { STEPS as HOWTO_STEPS } from "../../src/ui/howto.js";
import { ONLINE_NOTE } from "../../src/site/versions.mjs";

const json = async (file) => JSON.parse(await fs.readFile(file, "utf8"));
const viewer = await loadViewerRequest();
const request = (address) =>
  viewer({ request: cloudfrontRequest(new URL(address, "https://x")) });

test("the game page paints its loading card before the client arrives", () => {
  // On a slow phone the bundle takes seconds: the page itself carries the card, so
  // the first paint is not a bare green field (QA, 2026-11-22). With no script the
  // noscript block hides it.
  const html = gamePage({
    path: "/practice/",
    title: "t",
    description: "d",
    config: {},
    script: "/assets/main.js",
  });
  assert.ok(html.includes(`<div id="ui">${LOADING}</div>`));
  assert.match(LOADING, /data-test="loading"/);
  assert.match(LOADING, /Setting out the pitch/);
  assert.match(
    html,
    /<noscript>\s*<style>\.loading \{ display: none; \}<\/style>/,
  );
});

test("the throw page and HOW TO THROW name the controls the game has", () => {
  // the 1.0 design: SIDE VIEW is no longer a button (ARC open is the side view), the
  // menu's button is FEEDBACK, the meter's rows are in Settings, and ARC, TILT and
  // STAND are plates of the tray at the screen's edge, not sliders beside the meter.
  // The controls are on /throw/ (content/throw.md) since web 1.28.0.
  const rules = PAGES.find((p) => p.path === "/throw/").render({ config: {} });
  for (const gone of ["SIDE VIEW", "SEND FEEDBACK", "MENU, Meter"])
    assert.ok(!rules.includes(gone), `rules: ${gone}`);
  assert.match(rules, /ARC open, or hold Shift/);
  assert.match(rules, /THROW.*POWER.*RELEASE/s);
  assert.doesNotMatch(rules, /hold Space|pull back/i);
  // a tap on the meter throws nothing (the nudge counts it as a fumble): the circle
  // starting on a good target is what the old line meant
  assert.ok(!rules.includes("only touch the meter"));
  const words = JSON.stringify(HOWTO_STEPS);
  assert.ok(!/beside the (dial|meter)/.test(words), "how-to: beside the meter");
  // one word for the round meter, the one Settings uses: the clock
  assert.ok(!/\bdial/i.test(words), "how-to: dial");
});

test('no page or card sends a player to "the web game\'s page"', async () => {
  // since the 1.0 design / is the landing page and the game's page with it: the
  // words say the home page (QA, 2026-11-22)
  for (const f of ["src/ui/lobby.js", "src/net/pitch.js", "src/site/pages.mjs"])
    assert.ok(!(await fs.readFile(f, "utf8")).includes("web game’s page"), f);
});

test("a pitch at any code is the one game page", () => {
  assert.equal(request("/p/abcd2345").uri, "/pitch/index.html");
  assert.equal(request("/p/abcd2345/").uri, "/pitch/index.html");
  assert.equal(request("/p/abcd2345?solo=1").uri, "/pitch/index.html");
  assert.equal(request("/p/abcd2345?watch=1").uri, "/pitch/index.html");
  // Not a pitch code: on to the 404 by the ordinary routes.
  assert.equal(request("/p/ABCDEFGH").statusCode, 301);
  assert.equal(request("/p/abc").statusCode, 301);
});

test("the old address and www move to throwingwood.com, path and query kept", () => {
  for (const old of [
    "https://kubb.thingelstad.xyz",
    "https://www.throwingwood.com",
  ]) {
    for (const path of [
      "/",
      "/p/abcd2345?solo=1",
      "/e/abcd2345",
      "/og/abcd2345.png?v=3",
      "/practice/",
    ]) {
      const result = request(old + path);
      assert.equal(result.statusCode, 301, old + path);
      assert.equal(
        result.headers.location.value,
        "https://throwingwood.com" + path,
      );
    }
  }
  // the new address, and any other host (the preview), are served as before
  assert.equal(
    request("https://throwingwood.com/p/abcd2345").uri,
    "/pitch/index.html",
  );
  assert.equal(
    request("http://127.0.0.1:4322/p/abcd2345").uri,
    "/pitch/index.html",
  );
});

test("the certificate, aliases and records cover throwingwood.com, www and the old address, and play. with PlayHost", async () => {
  const site = await json("infra/site.json");
  const R = site.Resources;
  const names = [
    "throwingwood.com",
    "www.throwingwood.com",
    "kubb.thingelstad.xyz",
  ];
  const play = "play.throwingwood.com";
  // off by default: one host, as before; on adds the game's host everywhere
  assert.equal(site.Parameters.PlayHost.Default, "off");
  assert.deepEqual(site.Conditions.HasPlay, {
    "Fn::Equals": [{ Ref: "PlayHost" }, "on"],
  });
  const either = (value) => {
    assert.equal(value["Fn::If"][0], "HasPlay");
    return { on: value["Fn::If"][1], off: value["Fn::If"][2] };
  };
  const aliases = either(R.Distribution.Properties.DistributionConfig.Aliases);
  assert.deepEqual(aliases.off, names);
  assert.deepEqual(aliases.on, [...names, play]);
  const cert = R.Certificate.Properties;
  const sans = either(cert.SubjectAlternativeNames);
  assert.deepEqual([cert.DomainName, ...sans.off], names);
  assert.deepEqual([cert.DomainName, ...sans.on], [...names, play]);
  const valid = either(cert.DomainValidationOptions);
  assert.deepEqual(
    valid.off.map((o) => o.DomainName),
    names,
  );
  assert.deepEqual(
    valid.on.map((o) => o.DomainName),
    [...names, play],
  );
  assert.deepEqual(valid.on.at(-1).HostedZoneId, {
    "Fn::ImportValue": "projects-dns-zone-throwingwood-com",
  });
  const records = (condition) =>
    Object.values(R)
      .filter(
        (r) =>
          r.Type === "AWS::Route53::RecordSet" && r.Condition === condition,
      )
      .map((r) => `${r.Properties.Name} ${r.Properties.Type}`)
      .sort();
  assert.deepEqual(
    records(undefined),
    names.flatMap((n) => [`${n}. A`, `${n}. AAAA`]).sort(),
  );
  assert.deepEqual(records("HasPlay"), [`${play}. A`, `${play}. AAAA`]);
  // the viewer request function: the file as it is, or with the game's host named
  const code = either(R.ViewerRequestFunction.Properties.FunctionCode);
  assert.equal(code.off, await fs.readFile("infra/viewer-request.js", "utf8"));
  assert.equal(code.on, withPlayHost(code.off));
  assert.ok(code.on.includes(`var PLAY = "${play}";`));
  assert.ok(code.on.length < 10240, "CloudFront Functions' 10 KB");
});

test("with the game's own host: the game moves to play., the reading pages stay", async () => {
  const fn = vm.runInNewContext(
    `${withPlayHost(await fs.readFile("infra/viewer-request.js", "utf8"))}\nhandler;`,
    {},
  );
  const at = (address) => fn({ request: cloudfrontRequest(new URL(address)) });
  const moved = (address, to) => {
    const r = at(address);
    assert.equal(r.statusCode, 301, address);
    assert.equal(r.headers.location.value, to, address);
  };
  const served = (address, uri) => {
    const r = at(address);
    assert.equal(r.statusCode, undefined, address);
    assert.equal(r.uri, uri, address);
  };
  const SITE = "https://throwingwood.com";
  const PLAY = "https://play.throwingwood.com";
  // the game's pages on throwingwood.com go to play., path and query kept: a pitch's
  // link made before the links moved still arrives
  moved(`${SITE}/p/abcd2345`, `${PLAY}/p/abcd2345`);
  moved(`${SITE}/p/abcd2345?observe=1`, `${PLAY}/p/abcd2345?observe=1`);
  moved(`${SITE}/p/?solo=1`, `${PLAY}/p/?solo=1`);
  moved(`${SITE}/p`, `${PLAY}/p`);
  moved(`${SITE}/e/abcd2345`, `${PLAY}/e/abcd2345`);
  moved(`${SITE}/practice/`, `${PLAY}/practice/`);
  moved(`${SITE}/practice`, `${PLAY}/practice`);
  moved(`${SITE}/settings/`, `${PLAY}/settings/`);
  moved(`${SITE}/signin/`, `${PLAY}/signin/`);
  moved(`${SITE}/pitch/`, `${PLAY}/pitch/`);
  moved(`${SITE}/embed/`, `${PLAY}/embed/`);
  moved(`${SITE}/play/`, `${PLAY}/`);
  // the reading pages, the files, the share images and the score reader stay
  served(`${SITE}/`, "/index.html");
  served(`${SITE}/ios/`, "/ios/index.html");
  served(`${SITE}/playdate/`, "/playdate/index.html");
  served(`${SITE}/pitchside/`, "/pitchside/index.html");
  served(`${SITE}/pitchside/stats/`, "/pitchside/stats/index.html");
  served(`${SITE}/handoff/`, "/handoff/index.html");
  served(`${SITE}/og/abcd2345.png`, "/share/kubb.png");
  served(`${SITE}/versions.json`, "/versions.json");
  served(`${SITE}/names-words.json`, "/names-words.json");
  served(`${SITE}/look.json`, "/look.json");
  served(`${SITE}/hollers.json`, "/hollers.json");
  served(`${SITE}/assets/main-abc.js`, "/assets/main-abc.js");
  // on play.: / is the launcher, the game's pages and every file are served
  served(`${PLAY}/`, "/play/index.html");
  served(`${PLAY}/p/abcd2345`, "/pitch/index.html");
  served(`${PLAY}/e/abcd2345`, "/embed/index.html");
  served(`${PLAY}/practice/`, "/practice/index.html");
  served(`${PLAY}/settings/`, "/settings/index.html");
  served(`${PLAY}/signin/`, "/signin/index.html");
  served(`${PLAY}/pitchside/stats/`, "/pitchside/stats/index.html");
  served(`${PLAY}/og/abcd2345.png`, "/share/kubb.png");
  served(`${PLAY}/assets/main-abc.js`, "/assets/main-abc.js");
  served(`${PLAY}/game.css`, "/game.css");
  served(`${PLAY}/names-words.json`, "/names-words.json");
  served(`${PLAY}/look.json`, "/look.json");
  served(`${PLAY}/hollers.json`, "/hollers.json");
  // play.'s robots.txt is its own; throwingwood.com's is the site's
  served(`${PLAY}/robots.txt`, "/robots-play.txt");
  served(`${SITE}/robots.txt`, "/robots.txt");
  served(
    `${PLAY}/.well-known/apple-app-site-association`,
    "/.well-known/apple-app-site-association",
  );
  assert.equal(at(`${PLAY}/p/`).statusCode, 302);
  assert.match(at(`${PLAY}/p/`).headers.location.value, /^\/p\/[a-z2-9]{12}$/);
  // and the reading pages on play. go home
  moved(`${PLAY}/rules/`, `${SITE}/rules/`);
  moved(`${PLAY}/ios/?ref=x`, `${SITE}/ios/?ref=x`);
  moved(`${PLAY}/pitchside/`, `${SITE}/pitchside/`);
  moved(`${PLAY}/handoff/`, `${SITE}/handoff/`);
  moved(`${PLAY}/play/`, "/");
  // the moved hosts and the preview are as they were
  moved(`https://www.throwingwood.com/p/abcd2345`, `${SITE}/p/abcd2345`);
  served("http://127.0.0.1:4322/p/abcd2345", "/pitch/index.html");
  served("http://127.0.0.1:4322/practice/", "/practice/index.html");
  // and the file the preview runs names no host: one host, as before
  assert.equal(request(`${SITE}/practice/`).uri, "/practice/index.html");
  assert.equal(request(`${SITE}/p/abcd2345`).uri, "/pitch/index.html");
});

test("/p and /p/ go on to a new pitch, keeping the query", () => {
  for (const address of ["/p", "/p/", "/p/?solo=1", "/p/?watch=1"]) {
    const result = request(address);
    assert.equal(result.statusCode, 302);
    const location = result.headers.location.value;
    assert.match(location, /^\/p\/[2-9a-hjkmnp-z]{12}(\?(solo|watch)=1)?$/);
    assert.equal(location.includes("solo=1"), address.includes("solo"));
    assert.equal(location.includes("watch=1"), address.includes("watch"));
    assert.equal(request(location).uri, "/pitch/index.html");
  }
});

test("no address redirects to another site", async () => {
  // https://throwingwood.com//example.com/x answered 301 to //example.com/x/, a link a
  // browser follows to example.com; /\example.com/x the same (a browser reads "/\" as
  // "//"). The function sees the path as CloudFront hands it over, so build it by hand.
  const raw = (fn, uri, host = "throwingwood.com") =>
    fn({
      request: { uri, querystring: {}, headers: { host: { value: host } } },
    });
  const off = viewer;
  const on = vm.runInNewContext(
    `${withPlayHost(await fs.readFile("infra/viewer-request.js", "utf8"))}\nhandler;`,
    {},
  );
  for (const fn of [off, on])
    for (const host of ["throwingwood.com", "play.throwingwood.com"])
      for (const uri of [
        "//example.com/x",
        "///example.com/x",
        "/\\example.com/x",
        "/\\/example.com/x",
        "/\t/example.com/x",
        "//example.com",
        "//p/abcd2345",
      ]) {
        const r = raw(fn, uri, host);
        const location = r.headers?.location?.value;
        if (location === undefined) {
          assert.match(r.uri, /^\/[^/\\]/, `${host}${uri}`);
          continue;
        }
        const to = new URL(location, `https://${host}/`);
        assert.ok(
          to.hostname.endsWith("throwingwood.com"),
          `${host}${JSON.stringify(uri)} -> ${location}`,
        );
      }
  // the ordinary pages are as they were
  assert.equal(raw(off, "/rules").headers.location.value, "/rules/");
  assert.equal(raw(off, "/rules/").uri, "/rules/index.html");
});

test("an embed and a share image at any code, each with the code as ?pitch=", () => {
  for (const [address, uri, code] of [
    ["/p/abcd2345", "/pitch/index.html", "abcd2345"],
    ["/p/abcd2345/?solo=1", "/pitch/index.html", "abcd2345"],
    ["/e/abcd2345", "/embed/index.html", "abcd2345"],
    ["/e/abcd2345/", "/embed/index.html", "abcd2345"],
    ["/og/abcd2345.png", "/share/kubb.png", "abcd2345"],
    ["/og/abcd2345.png?v=12", "/share/kubb.png", "abcd2345"],
  ]) {
    const result = request(address);
    assert.equal(result.uri, uri, address);
    assert.equal(result.querystring.pitch.value, code, address);
  }
  // a viewer's own ?pitch= never names another pitch
  assert.equal(
    request("/e/abcd2345?pitch=zzzzzzzz").querystring.pitch.value,
    "abcd2345",
  );
  // not a code: the ordinary routes, on to the 404
  assert.equal(request("/e/ABCDEFGH").statusCode, 301);
  assert.equal(request("/og/abcd2345.jpg").uri, "/og/abcd2345.jpg");
  assert.equal(request("/og/ABCDEFGH.png").uri, "/og/ABCDEFGH.png");
  assert.equal(request("/embed/").uri, "/embed/index.html");
});

test("directories serve index.html; other paths get the slash", () => {
  assert.equal(request("/").uri, "/index.html");
  assert.equal(request("/rules/").uri, "/rules/index.html");
  assert.equal(request("/style.css").uri, "/style.css");
  const moved = request("/rules?ref=x");
  assert.equal(moved.statusCode, 301);
  assert.equal(moved.headers.location.value, "/rules/?ref=x");
  // the landing site's pages, with and without the slash
  for (const page of ["ios", "playdate", "engine", "love"]) {
    assert.equal(request(`/${page}/`).uri, `/${page}/index.html`);
    const bare = request(`/${page}`);
    assert.equal(bare.statusCode, 301);
    assert.equal(bare.headers.location.value, `/${page}/`);
  }
});

test("/web/ was folded into /: it answers 301 to /#play, keeping the query", () => {
  for (const [address, location] of [
    ["/web/", "/#play"],
    ["/web", "/#play"],
    ["/web/index.html", "/#play"],
    ["/web/?pitchserver=ws://x", "/?pitchserver=ws://x#play"],
  ]) {
    const result = request(address);
    assert.equal(result.statusCode, 301, address);
    assert.equal(result.headers.location.value, location, address);
    assert.equal(request(location).uri, "/index.html");
  }
  // the old address goes to throwingwood.com first, then here
  assert.equal(
    request("https://kubb.thingelstad.xyz/web/").headers.location.value,
    "https://throwingwood.com/web/",
  );
  // no page is built there any more, and nothing links it
  assert.ok(!PAGES.some((p) => p.path === "/web/"));
  for (const p of PAGES) {
    const html = p.render({ config: {}, assets: { main: "/m.js" } });
    assert.ok(!html.includes('href="/web/"'), `${p.path} links /web/`);
  }
});

test("one pitch code alphabet everywhere, and the pitch server and api accept its codes", async () => {
  assert.equal(CODE_ALPHABET.length, 31);
  assert.doesNotMatch(CODE_ALPHABET, /[ilo01]/);
  const start = await fs.readFile("public/js/start.js", "utf8");
  const fn = await fs.readFile("infra/viewer-request.js", "utf8");
  assert.ok(start.includes(`"${CODE_ALPHABET}"`), "start.js");
  assert.ok(fn.includes(`"${CODE_ALPHABET}"`), "viewer-request.js");
  assert.ok(start.includes(`LENGTH = ${CODE_LENGTH}`));
  assert.ok(
    fn.includes(`i < ${CODE_LENGTH};`),
    "viewer-request.js makes CODE_LENGTH",
  );
  for (const c of CODE_ALPHABET) {
    assert.match(
      c.repeat(CODE_LENGTH),
      PITCH_CODE,
      `the pitch server refuses ${c}`,
    );
    assert.match(c.repeat(CODE_LENGTH), API_CODE, `the api refuses ${c}`);
  }
  assert.equal(pitchCode("/p/abcd2345"), "abcd2345");
  assert.equal(pitchCode("/practice/"), null);
});

test("infra/site.json carries the viewer request function and the CSP", async () => {
  assert.equal(
    await expectedTemplate(),
    await fs.readFile("infra/site.json", "utf8"),
    "run node tools/site-template.mjs",
  );
  const csp = contentSecurityPolicy();
  assert.match(csp, /script-src 'self' 'wasm-unsafe-eval'/);
  assert.doesNotMatch(csp, /'unsafe-eval'/);
  assert.ok(csp.length < 1700, "CloudFront's CSP header limit");
  // connect-src: 'self' (the api at /api/*), the pitch server's WebSocket and its https
  // origin (the open games list), Tinylytics; no longer the old rooms WebSocket through
  // throwingwood.com/ws or its execute-api fallback
  assert.equal(PITCH_URL, "wss://pitch.throwingwood.workers.dev");
  assert.deepEqual(PITCH_ORIGINS, [
    "wss://pitch.throwingwood.workers.dev",
    "https://pitch.throwingwood.workers.dev",
  ]);
  for (const policy of [csp, embedSecurityPolicy()]) {
    const connect = policy
      .split("; ")
      .find((d) => d.startsWith("connect-src "))
      .split(" ")
      .slice(1);
    assert.deepEqual(connect, [
      "'self'",
      ...PITCH_ORIGINS,
      "https://tinylytics.app",
    ]);
    assert.doesNotMatch(policy, /wss:\/\/throwingwood\.com/);
    assert.doesNotMatch(policy, /execute-api/);
  }
});

test("the site stack: edge web ACL, logs, no /ws route, and /api/*", async () => {
  const site = await json("infra/site.json");
  const config = site.Resources.Distribution.Properties.DistributionConfig;
  assert.deepEqual(config.WebACLId, {
    "Fn::ImportValue": "edge-waf-WebAclArn",
  });
  assert.equal(site.Resources.AccessLogGroup.Properties.RetentionInDays, 731);
  const fields = site.Resources.AccessLogDelivery.Properties.RecordFields;
  assert.ok(!fields.some((f) => /c-ip|cs-uri-query/.test(f)), "IP-free log");
  const behaviour = (path) =>
    config.CacheBehaviors.map((b) => b["Fn::If"]).find(
      (b) => b?.[1]?.PathPattern === path,
    );
  // The old rooms WebSocket's /ws went with its stack on 2026-11-21.
  assert.equal(behaviour("/ws"), undefined);
  assert.ok(!JSON.stringify(config.Origins).includes('"rooms"'));
  // The api function's /api/* (docs/PITCH-SERVER.md section 12): off by default, never
  // cached (CachingDisabled), every viewer header but Host to the function URL
  // (AllViewerExceptHostHeader; AWS managed policies).
  const api = behaviour("/api/*");
  assert.equal(api[0], "HasApi");
  assert.equal(api[1].TargetOriginId, "api");
  assert.equal(api[1].CachePolicyId, "4135ea2d-6df8-44a3-9df3-4b5a84be39ad");
  assert.equal(
    api[1].OriginRequestPolicyId,
    "b689b0a8-53d0-40ab-baf2-68738e2966ac",
  );
  assert.equal(site.Parameters.ApiDomain.Default, "");
  // No em dash in any name or description.
  assert.doesNotMatch(JSON.stringify(site), /\u2014/);
  assert.doesNotMatch(
    JSON.stringify(await json("infra/delivery.json")),
    /\u2014/,
  );
});

test("the edge's headers: a Permissions-Policy everywhere, the api's errors its own", async () => {
  const site = await json("infra/site.json");
  const R = site.Resources;
  const { PERMISSIONS_POLICY, SITE_PERMISSIONS_POLICY } =
    await import("../../infra/embed-response.mjs");
  // the site's pages may ask for location (self only); the embed may not
  assert.match(SITE_PERMISSIONS_POLICY, /geolocation=\(self\)/);
  assert.match(PERMISSIONS_POLICY, /geolocation=\(\)/);
  assert.deepEqual(
    R.Headers.Properties.ResponseHeadersPolicyConfig.CustomHeadersConfig.Items,
    [
      {
        Header: "Permissions-Policy",
        Value: SITE_PERMISSIONS_POLICY,
        Override: true,
      },
    ],
  );
  const code = R.EmbedResponseFunction.Properties.FunctionCode;
  const handler = new Function(`${code}; return handler;`)();
  const out = handler({ response: { statusCode: 200, headers: {} } }).headers;
  assert.equal(out["permissions-policy"].value, PERMISSIONS_POLICY);
  const config = R.Distribution.Properties.DistributionConfig;
  // the site's 404 page only for a 404: a 403 (the api's origin gate, the WAF) keeps
  // its own answer, so an api refusal reaches the apps as the api's JSON. The bucket
  // answers a missing page 404 itself (CloudFrontListsWebsiteForTrue404s).
  assert.deepEqual(
    config.CustomErrorResponses.map((e) => e.ErrorCode),
    [404],
  );
  const api = config.CacheBehaviors.map((b) => b["Fn::If"]?.[1] ?? b).find(
    (b) => b.PathPattern === "/api/*",
  );
  assert.deepEqual(api.ResponseHeadersPolicyId, { Ref: "Headers" });
});

test("only /e/ may be framed; every other route keeps DENY and 'none'", async () => {
  const site = await json("infra/site.json");
  const R = site.Resources;
  const policy = (name) =>
    R[name].Properties.ResponseHeadersPolicyConfig.SecurityHeadersConfig;
  assert.equal(policy("Headers").FrameOptions.FrameOption, "DENY");
  assert.match(
    policy("Headers").ContentSecurityPolicy.ContentSecurityPolicy,
    /frame-ancestors 'none'$/,
  );
  // the embed's headers: the site's security headers, frame-ancestors *, and no
  // frame options, set by its viewer response function on either origin
  const code = R.EmbedResponseFunction.Properties.FunctionCode;
  const handler = new Function(`${code}; return handler;`)();
  const out = handler({
    response: {
      statusCode: 200,
      headers: { "x-frame-options": { value: "DENY" } },
    },
  }).headers;
  assert.equal(out["x-frame-options"], undefined);
  assert.equal(out["content-security-policy"].value, embedSecurityPolicy());
  assert.equal(out["x-content-type-options"].value, "nosniff");
  assert.equal(
    out["referrer-policy"].value,
    policy("Headers").ReferrerPolicy.ReferrerPolicy,
  );
  assert.equal(
    out["strict-transport-security"].value,
    `max-age=${policy("Headers").StrictTransportSecurity.AccessControlMaxAgeSec}; includeSubDomains`,
  );
  assert.equal(
    policy("Headers").StrictTransportSecurity.IncludeSubdomains,
    true,
  );
  assert.match(embedSecurityPolicy(), /frame-ancestors \*$/);
  // the embed's policy is the site's in every other directive but form-action
  // (it carries no form, so it keeps 'self' alone) and the Playdate games
  // site's images and media, which it never shows
  assert.equal(
    embedSecurityPolicy()
      .replace("frame-ancestors *", "")
      .replace("form-action 'self'", ""),
    contentSecurityPolicy()
      .replace("frame-ancestors 'none'", "")
      .replace(`form-action 'self' ${NEWSLETTER_ORIGIN}`, "")
      .replaceAll(` ${PLAYDATE_SITE}`, "")
      .replaceAll(` ${TURNSTILE_ORIGIN}`, ""),
  );
  // Turnstile (the sign-in sheet's check): scripts and frames on the site, never in
  // the embed or /handoff/, which sign nobody in
  assert.match(
    contentSecurityPolicy(),
    /script-src 'self' 'wasm-unsafe-eval' https:\/\/tinylytics\.app https:\/\/challenges\.cloudflare\.com;/,
  );
  for (const p of [embedSecurityPolicy(), handoffSecurityPolicy()])
    assert.ok(!p.includes(TURNSTILE_ORIGIN), p);
  const config = R.Distribution.Properties.DistributionConfig;
  assert.deepEqual(config.DefaultCacheBehavior.ResponseHeadersPolicyId, {
    Ref: "Headers",
  });
  const behaviors = Object.fromEntries(
    config.CacheBehaviors.filter((b) => b.PathPattern).map((b) => [
      b.PathPattern,
      b,
    ]),
  );
  assert.deepEqual(Object.keys(behaviors).sort(), [
    "/e/*",
    "/handoff/*",
    "/og/*",
    "/p/*",
  ]);
  // /handoff/ (the game's host takes a browser's settings from it once): the bucket's
  // page, the embed's response function, whose policy there lets only play. frame it
  const handoff = behaviors["/handoff/*"];
  delete behaviors["/handoff/*"];
  assert.equal(handoff.TargetOriginId, "website");
  assert.equal(handoff.ResponseHeadersPolicyId, undefined);
  assert.deepEqual(handoff.AllowedMethods, ["GET", "HEAD"]);
  assert.equal(
    handoff.FunctionAssociations[0].FunctionARN["Fn::GetAtt"][0],
    "ViewerRequestFunction",
  );
  assert.equal(
    handoff.FunctionAssociations[1].FunctionARN["Fn::GetAtt"][0],
    "EmbedResponseFunction",
  );
  const framed = handler({
    request: { uri: "/handoff/index.html" },
    response: {
      statusCode: 200,
      headers: { "x-frame-options": { value: "DENY" } },
    },
  }).headers;
  assert.equal(framed["x-frame-options"], undefined);
  assert.equal(
    framed["content-security-policy"].value,
    handoffSecurityPolicy(),
  );
  assert.match(
    handoffSecurityPolicy(),
    /frame-ancestors https:\/\/play\.throwingwood\.com$/,
  );
  assert.equal(
    handler({
      request: { uri: "/embed/index.html" },
      response: { statusCode: 200, headers: {} },
    }).headers["content-security-policy"].value,
    embedSecurityPolicy(),
  );
  // every page may frame throwingwood.com's /handoff/ and nothing else outside
  assert.match(
    contentSecurityPolicy(),
    /frame-src 'self' https:\/\/throwingwood\.com https:\/\/challenges\.cloudflare\.com;/,
  );
  for (const [path, b] of Object.entries(behaviors)) {
    if (path === "/e/*") {
      assert.equal(b.ResponseHeadersPolicyId, undefined);
      assert.deepEqual(b.FunctionAssociations[1], {
        EventType: "viewer-response",
        FunctionARN: {
          "Fn::GetAtt": [
            "EmbedResponseFunction",
            "FunctionMetadata.FunctionARN",
          ],
        },
      });
    } else assert.deepEqual(b.ResponseHeadersPolicyId, { Ref: "Headers" });
    // the pages function when it is there, the static pages when it is not
    assert.deepEqual(b.TargetOriginId, {
      "Fn::If": ["HasPages", "pages-or-static", "website"],
    });
    assert.deepEqual(b.AllowedMethods, ["GET", "HEAD"]);
    assert.equal(
      b.FunctionAssociations[0].FunctionARN["Fn::GetAtt"][0],
      "ViewerRequestFunction",
    );
  }
  // a failing function falls over to the static page
  const group = config.OriginGroups["Fn::If"][1].Items[0];
  assert.deepEqual(
    group.Members.Items.map((m) => m.OriginId),
    ["pages", "website"],
  );
  assert.ok(group.FailoverCriteria.StatusCodes.Items.includes(502));
  // the cache key: the code and the image's version, nothing from the viewer
  const key =
    R.PagesCachePolicy.Properties.CachePolicyConfig
      .ParametersInCacheKeyAndForwardedToOrigin;
  assert.deepEqual(key.QueryStringsConfig.QueryStrings, ["pitch", "v"]);
  assert.equal(key.CookiesConfig.CookieBehavior, "none");
  assert.equal(key.HeadersConfig.HeaderBehavior, "none");
});

test("the pages function reads its two tables and nothing else; only the distribution invokes it", async () => {
  const site = await json("infra/site.json");
  const R = site.Resources;
  // a statement behind a condition (Fn::If, else nothing) counts as itself
  const statements =
    R.PagesRole.Properties.Policies[0].PolicyDocument.Statement.map(
      (s) => s["Fn::If"]?.[1] ?? s,
    );
  const actions = statements.flatMap((s) => [s.Action].flat());
  assert.deepEqual(actions.sort(), [
    "dynamodb:GetItem",
    "dynamodb:GetItem",
    "logs:CreateLogStream",
    "logs:PutLogEvents",
  ]);
  // the pitches table and the accounts table (the pitch's record), pitch#* keys alone
  const reads = statements.filter((s) => s.Action === "dynamodb:GetItem");
  assert.deepEqual(
    reads.map((s) => s.Resource["Fn::Sub"].split("table/")[1]).sort(),
    ["${AccountsTable}", "${PitchTable}"],
  );
  for (const s of reads)
    assert.deepEqual(s.Condition, {
      "ForAllValues:StringLike": { "dynamodb:LeadingKeys": ["pitch#*"] },
    });
  assert.ok(!JSON.stringify(R.PagesRole).includes("s3:"), "no bucket");
  const grant = R.PagesAccess.Properties.PolicyDocument.Statement;
  assert.equal(grant.length, 1);
  assert.equal(grant[0].Principal.Service, "cloudfront.amazonaws.com");
  assert.equal(grant[0].Action, "lambda:InvokeWebFunctionEndpoint");
  assert.match(
    grant[0].Condition.StringEquals["aws:SourceArn"]["Fn::Sub"],
    /:distribution\/\$\{Distribution\}$/,
  );
  assert.equal(R.PagesEndpoint.Properties.AuthType, "IamAuth");
  const read = R.CodeBucketPolicy.Properties.PolicyDocument.Statement.find(
    (s) => s.Sid === "LambdaReadsPagesRevisions",
  );
  assert.match(read.Resource["Fn::Sub"], /\/pages\/\*$/);
  for (const name of [
    "PagesRole",
    "PagesFunction",
    "PagesRevision",
    "PagesEndpoint",
    "PagesAccess",
    "PagesOriginAccess",
  ])
    assert.equal(R[name].Condition, "HasPages", name);
});

test("the pages zip is the same bytes every time and lists its files", () => {
  const entries = [
    { name: "index.js", data: Buffer.from("export {};\n") },
    { name: "package.json", data: Buffer.from('{"type":"module"}\n') },
  ];
  const a = zipFiles(entries);
  assert.deepEqual(a, zipFiles([...entries].reverse()));
  assert.equal(a.readUInt32LE(a.length - 22), 0x06054b50);
  assert.equal(a.readUInt16LE(a.length - 22 + 10), 2);
  // named by its contents, in any order, and by nothing else
  assert.equal(contentHash(entries), contentHash([...entries].reverse()));
  assert.notEqual(
    contentHash(entries),
    contentHash([entries[0], { ...entries[1], name: "package.jso" }]),
  );
  assert.match(contentHash(entries), /^[0-9a-f]{64}$/);
});

test("the delivery role trusts only main of this repository", async () => {
  const delivery = await json("infra/delivery.json");
  const trust = JSON.stringify(
    delivery.Resources.DeploymentRole.Properties.AssumeRolePolicyDocument,
  );
  // Both names while the repository is renamed to throwingwood-web; the old
  // one goes once the rename is done.
  assert.ok(trust.includes("repo:jthingelstad@5351/kubb.thingelstad.xyz@"));
  assert.ok(trust.includes("repo:jthingelstad@5351/throwingwood-web@"));
  assert.equal(trust.match(/ref:refs\/heads\/main/g).length, 4);
  assert.doesNotMatch(trust, /pull_request|environment:/);
  const deployment = await json("infra/deployment.json");
  assert.equal(deployment.stackTags.Project, "kubb-xyz");
  assert.equal(
    deployment.stackTags.Repository,
    "jthingelstad/kubb.thingelstad.xyz",
  );
});

test("the optional pitch association is served directly as JSON", async (t) => {
  const { writeAssociation } = await import("../../tools/build.mjs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { startPreview } = await import("../../tools/preview.mjs");
  const root = await fs.mkdtemp(join(tmpdir(), "pitch-association-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await fs.writeFile(join(root, "404.html"), "Missing");
  const key = ".well-known/apple-app-site-association";
  assert.equal(request("/" + key).uri, "/" + key);
  assert.equal(request("/.well-known/other").statusCode, 301);
  assert.throws(() => prepareObject(".well-known/other", Buffer.alloc(0)));
  await writeAssociation(root, "");
  const preview = await startPreview({ port: 0, root });
  t.after(() => preview.close());
  const url = `http://127.0.0.1:${preview.address().port}/${key}`;
  assert.equal((await fetch(url, { redirect: "manual" })).status, 404);
  await assert.rejects(writeAssociation(root, "invalid"));
  const team = "A".repeat(10);
  await writeAssociation(root, team);
  const bytes = await fs.readFile(join(root, key));
  assert.equal(prepareObject(key, bytes).ContentType, "application/json");
  const response = await fetch(url, { redirect: "manual" });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "application/json");
  assert.deepEqual(await response.json(), {
    applinks: {
      apps: [],
      details: [{ appID: team + ".com.throwingwood.app", paths: ["/p/*"] }],
    },
  });
});

// The Tournament's live neighbours run a second engine in a Web Worker
// (src/engine/neighbours-worker.js), a same-origin hashed module the build writes under
// /assets/. The policy the site already sends lets it in: worker-src 'self' loads it,
// and the worker, under the same policy (CloudFront's default behaviour serves /assets/
// with the Headers policy), compiles wasmoon by 'wasm-unsafe-eval' and fetches the VM
// and the Lua bundle from 'self'. No inline worker, no new origin, no stack change.
test("the CSP lets the neighbours' worker in: worker-src 'self', wasm, connect 'self'", async () => {
  for (const policy of [contentSecurityPolicy(), embedSecurityPolicy()]) {
    const dir = (name) =>
      policy
        .split("; ")
        .find((d) => d.startsWith(`${name} `))
        ?.split(" ")
        .slice(1) ?? [];
    assert.ok(dir("worker-src").includes("'self'"), policy);
    assert.ok(dir("script-src").includes("'self'"));
    assert.ok(dir("script-src").includes("'wasm-unsafe-eval'"));
    assert.ok(dir("connect-src").includes("'self'"));
  }
  // the default behaviour (/assets/ among it) carries the policy, as the pages do
  const template = await json("infra/site.json");
  const dist = template.Resources.Distribution.Properties.DistributionConfig;
  assert.deepEqual(dist.DefaultCacheBehavior.ResponseHeadersPolicyId, {
    Ref: "Headers",
  });
  // the build names the worker as its own hashed entry and gives the pages its address
  const build = await fs.readFile("tools/build.mjs", "utf8");
  assert.match(build, /neighbours: "src\/engine\/neighbours-worker\.js"/);
  assert.match(build, /neighboursUrl: assets\.neighbours/);
});

test("published files are typed and cached right", () => {
  const wasm = prepareObject("assets/glue-abc.wasm", Buffer.from("x"));
  assert.equal(wasm.ContentType, "application/wasm");
  assert.equal(wasm.CacheControl, "public, max-age=31536000, immutable");
  assert.equal(
    prepareObject("landing/web-hit.webp", Buffer.from("x")).ContentType,
    "image/webp",
  );
  assert.equal(
    cacheControl("index.html"),
    "public, max-age=0, s-maxage=60, must-revalidate",
  );
  assert.equal(
    cacheControl("pitch/index.html"),
    "public, max-age=0, s-maxage=60, must-revalidate",
  );
  assert.throws(() => prepareObject("../x.html", Buffer.from("")));
  // the deployed release: never kept by CloudFront or a browser
  assert.match(cacheControl("version.json"), /no-store/);
  assert.equal(
    prepareObject("version.json", Buffer.from("{}")).ContentType,
    "application/json; charset=utf-8",
  );
});

test("the api zip is the same bytes every time and unzips", () => {
  const data = Buffer.from("export const handler = async () => ({});\n");
  const a = zipOne("index.mjs", data);
  assert.ok(a.equals(zipOne("index.mjs", data)));
  // One stored entry named index.mjs, right after the local header: the bytes
  // as they are, so the zip (and its key) is the same on every machine, where a
  // deflated one differed between CI's x86-64 and an arm64 Mac.
  assert.equal(a.readUInt32LE(0), 0x04034b50);
  assert.equal(a.readUInt16LE(8), 0, "stored, not deflated");
  const nameLength = a.readUInt16LE(26);
  assert.equal(a.subarray(30, 30 + nameLength).toString(), "index.mjs");
  const size = a.readUInt32LE(18);
  assert.equal(size, data.length);
  assert.ok(a.subarray(30 + nameLength, 30 + nameLength + size).equals(data));
  assert.equal(a.readUInt32LE(14), zlib.crc32(data));
});

test("links to Jamie's other sites carry ?ref=kubb-<placement>", () => {
  assert.equal(ref("https://x.test/", "home"), "https://x.test/?ref=kubb-home");
  assert.equal(
    ref("https://x.test/?a=1", "footer"),
    "https://x.test/?a=1&ref=kubb-footer",
  );
});

test("the Weekly Thing is linked from the footer and /engine/, each with its own ref", () => {
  assert.equal(WEEKLY.url, "https://weekly.thingelstad.com/");
  assert.ok(
    footer(null, "/").includes(
      '<a href="https://weekly.thingelstad.com/?ref=kubb-footer">Weekly Thing</a>',
    ),
  );
  const engine = PAGES.find((p) => p.path === "/engine/").render({
    config: {},
  });
  assert.ok(
    engine.includes(
      `<a href="${WEEKLY_BUILD_ISSUE}?ref=kubb-engine">Weekly Thing 356, Throwing Wood</a>`,
    ),
  );
  assert.equal(
    WEEKLY_BUILD_ISSUE,
    "https://weekly.thingelstad.com/archive/356/",
  );
});

test("the version label: package.json's version and the newest engine's, never the commit", async () => {
  const pkg = await json("package.json");
  const carried = carriedEngines();
  const sha = "a2659b744210e4c5baa5b69c672e11ec87f9bfab";
  const release = releaseOf(pkg.version, sha, carried);
  assert.equal(
    release.text,
    pkg.version === carried[0].version
      ? pkg.version
      : `${pkg.version} (${carried[0].version})`,
  );
  assert.equal(
    releaseOf("2.3.4", sha, [{ mm: "5.6", version: "5.6.7" }]).text,
    "2.3.4 (5.6.7)",
  );
  // 3.2 alone since web 3.2.0 (docs/ENGINES.md): no "Also plays"
  assert.equal(carried.length, 1);
  assert.equal(release.detail, null);
  // more than one carried (when the owner decides one is supported): "Also plays"
  const two = [carried[0], { ...carried[0], mm: "0.9", version: "0.9.0" }];
  assert.equal(releaseOf("0.2.0", sha, two).detail, "Also plays 0.9.0");
  assert.equal(release.web, sha, "the commit stays the exact identity");
  // one engine carried: no detail
  assert.equal(releaseOf("0.2.0", sha, carried.slice(0, 1)).detail, null);
  const foot = footer(release.text);
  assert.ok(foot.includes(`data-release>Version ${release.text}</p>`));
  assert.ok(!foot.includes(sha.slice(0, 7)));
});

test("the landing site: / is the game and its web game, each nav entry a page", () => {
  const paths = PAGES.map((p) => p.path);
  for (const { href, page = href } of NAV)
    assert.ok(paths.includes(page), href);
  for (const p of ["/", "/rules/", "/privacy/"])
    assert.ok(paths.includes(p), p);
  // the header sells the game (Jamie, 2026-12-04): the ways to start, every
  // platform, the scenes, the rules, the engine and the newsletter
  assert.deepEqual(
    NAV.map((n) => [n.label, n.href]),
    [
      ["Play", "/#play"],
      ["Platforms", "/#platforms"],
      ["Scenes", "/scenes/"],
      ["How to play", "/rules/"],
      ["Engine", "/engine/"],
      ["Newsletter", "/#news"],
    ],
  );
  // the footer: the reading pages, Newsletter (Buttondown's own page), Questions,
  // Support (the support page), Privacy and the press kit, then the version; the
  // current page marked
  assert.deepEqual(
    footNav().map((n) => n.label),
    [
      "iPhone, iPad, TV and Vision Pro",
      "Android 3.2 PREVIEW",
      "Playdate",
      "What is kubb",
      "Rules",
      "The throw",
      "Play together",
      "Scenes",
      "The engine",
      "What’s new",
      "Kubb sites we love",
      "Pitchside",
      "Newsletter",
      "Questions",
      "Support",
      "Privacy",
      "Press kit",
    ],
  );
  const foot = footer("0.8.0 (0.9.0)", "/love/");
  for (const { href } of footNav()) assert.ok(foot.includes(`href="${href}"`));
  assert.match(foot, /href="\/love\/" aria-current="page"/);
  assert.ok(
    foot.includes(`<a href="${NEWSLETTER_URL}" rel="noopener">Newsletter</a>`),
  );
  assert.ok(foot.includes('<a href="/support/">Support</a>'));
  assert.match(
    footer(null, "/support/"),
    /href="\/support\/" aria-current="page">Support/,
  );
  assert.ok(
    foot.indexOf("Privacy</a>") < foot.indexOf("data-release>Version"),
    "the version ends the row",
  );
});

test("/support/: how to reach Jamie, the one page with an address, nothing not live", () => {
  const html = PAGES.find((p) => p.path === "/support/").render({
    config: {},
  });
  assert.ok(!PAGES.find((p) => p.path === "/support/").noindex, "indexed");
  // the address once, as a mailto link, on the support pages alone (this one
  // and Pitchside's)
  assert.equal(html.split(`href="mailto:${SUPPORT_EMAIL}"`).length - 1, 1);
  assert.deepEqual(SUPPORT_PAGES, ["/support/", "/pitchside/support/"]);
  for (const p of PAGES.filter((p) => !SUPPORT_PAGES.includes(p.path)))
    assert.ok(
      !p
        .render({ config: {}, assets: { main: "/m.js" } })
        .includes(SUPPORT_EMAIL),
      p.path,
    );
  // who makes it, and the game's own words for the way in, on both screens
  assert.match(
    html,
    /made by one person, Jamie Thingelstad, in his spare time/,
  );
  assert.match(
    html,
    /open MENU and pick FEEDBACK\. That opens Send feedback\./,
  );
  assert.match(
    html,
    /Choose Start a pitch on the <a href="\/#play">home page<\/a> or NEW PITCH in the game, then share the pitch link/,
  );
  assert.match(html, /tap PLAY ONLINE, then START A PITCH, then SHARE\./);
  // the pages it points at
  for (const href of ["/rules/", "/privacy/", "/ios/", "/#play"])
    assert.ok(html.includes(`href="${href}"`), href);
  // it promises no reply to feedback (a report carries no contact: "Reports")
  assert.match(html, /has no return address, so Jamie can’t write back/);
  // what is kept: the privacy page's own words, no more
  const privacy = PAGES.find((p) => p.path === "/privacy/").render({
    config: {},
  });
  assert.match(html, /Matches are recorded to help make the game better\./);
  assert.match(privacy, /Matches are recorded to help make the game better\./);
  // the replay window (src/replay/window.js): replays 28 days, the result a year
  assert.match(
    html,
    new RegExp(
      `anyone with its link can watch the replay for ${REPLAY_DAYS} days, and see how it ended for a year`,
    ),
  );
  assert.match(
    privacy,
    new RegExp(`can watch its replay for ${REPLAY_DAYS} days, names included`),
  );
  assert.match(html, /he will remove its records/);
  assert.match(privacy, /I’ll remove its records/);
  // nothing that is not live: its own words name no store, no beta and no date
  const words = html.slice(html.indexOf("<main"), html.indexOf("</main>"));
  assert.ok(words.includes("<h1"), "the page's own words");
  assert.doesNotMatch(words, /App Store|TestFlight|coming|soon|20\d\d/i);
});

// Accounts on for everyone on the web (Jamie, 2026-12-09): /privacy/ and /support/ say
// what an account keeps, in the Settings words (src/ui/account.js) and the api's numbers
// (backend/api/API.md "Accounts"), and no longer that there are none.
test("/privacy/ and /support/: accounts, optional, no age question", () => {
  const render = (path) =>
    PAGES.find((p) => p.path === path).render({ config: {} });
  const privacy = render("/privacy/");
  const support = render("/support/");
  for (const html of [privacy, support])
    assert.doesNotMatch(html, /no accounts|There are no accounts/i);
  assert.match(privacy, /Accounts are optional, there are no ads/);
  assert.match(privacy, /id="account"/);
  assert.match(
    privacy,
    /a link and a six-digit code to it; both work for 15 minutes/,
  );
  assert.match(privacy, /Amazon SES/);
  assert.match(privacy, /Cloudflare Turnstile checks that a person/);
  // no age question (Jamie, 2026-12-11)
  for (const html of [privacy, support])
    assert.doesNotMatch(html, /13 or older|13 and older/);
  assert.match(privacy, /The city is kept only to about 10 km\./);
  assert.match(privacy, /Open-Meteo/);
  assert.match(
    privacy,
    /14 days from when you last played and 90 days at most/,
  );
  for (const words of [
    "SIGN OUT EVERYWHERE",
    "DOWNLOAD MY DATA",
    "DELETE ACCOUNT",
  ])
    assert.ok(privacy.includes(words), words);
  assert.match(privacy, /The box starts unticked\./);
  assert.match(privacy, /only after you use the link or code/);
  assert.match(privacy, /a hobby project.*just me, Jamie Thingelstad.*for fun/);
  assert.match(privacy, /I keep the PIN with the pitch/);
  assert.match(support, /look it up on your pitch card/);
  assert.match(privacy, /add today’s guest games to your account/);
  assert.match(privacy, /which friends are there now/);
  assert.doesNotMatch(privacy, /never the digits|never sent|never names/);
  assert.match(
    support,
    /<h3>Do I need an account\?<\/h3>\s*<p>No\. You can play as a guest and start a Quick Pitch\./,
  );
  assert.match(support, /<h3>How do I delete my account\?<\/h3>/);
  assert.match(support, /Press DELETE ACCOUNT and confirm/);
  // the 2.1 apps make accounts too (throwingwood-ios docs/DISTRIBUTION.md "From 2.1")
  assert.match(support, /on the web or in the iPhone and iPad app/);
  assert.match(privacy, /on the website or in the iPhone and iPad app/);
  assert.match(
    privacy,
    /On the website, before any mail is sent, Cloudflare Turnstile/,
  );
  assert.match(privacy, /kept in your device’s Keychain instead/);
  assert.match(privacy, /tell the game server about their own errors/);
  assert.match(
    privacy,
    /if the app crashed, it says so the next time it opens/,
  );
  assert.match(
    support,
    /your email address is kept to sign you in, and no other player ever sees it/,
  );
  assert.match(privacy, /No other player ever sees it\./);
});

// QA play-through 2026-12-02: /privacy/ did not say that a match against the computer is
// kept on the device while it is played (src/game/solo-save.js), nor that the reading
// pages' footer photo is loaded from avatars.micro.blog. Both are said, and the photo is
// on the reading pages only, never on a game's own page.
test("/privacy/: the match kept on the device and the footer photo's host", () => {
  const privacy = PAGES.find((p) => p.path === "/privacy/").render({
    config: {},
  });
  assert.match(
    privacy,
    /A match you play against a bot is kept on your device while you play it/,
  );
  assert.match(privacy, /Your browser loads it from Micro\.blog/);
  assert.ok(privacy.includes("https://avatars.micro.blog/"), "its own footer");
  for (const path of ["/pitch/", "/practice/", "/embed/"])
    assert.ok(
      !PAGES.find((p) => p.path === path)
        .render({ config: {}, assets: { main: "/assets/main.js" } })
        .includes("avatars.micro.blog"),
      path,
    );
});

test("/: the one landing page, PLAY NOW its one go button, the web game under #play", () => {
  const html = PAGES.find((p) => p.path === "/").render({
    config: { pitchUrl: "wss://x.test" },
  });
  // the h1 is the promise, playing together (the marketing design, 2026-12-15)
  assert.match(
    html,
    /<h1 class="hero__title hero__headline">Grab your friends\. Topple the king\.<\/h1>/,
  );
  assert.equal(PLAY_NOW, "?solo=1&play=1");
  const hero = html.slice(0, html.indexOf("</section>"));
  assert.ok(hero.includes(playNow()), "PLAY NOW in the hero");
  assert.match(
    playNow(),
    /^<a class="button button--start" href="\/p\/\?solo=1&amp;play=1" data-pitch="\?solo=1&amp;play=1"/,
  );
  assert.equal(html.split("button--start").length - 1, 1, "one go button");
  // the store's place: Apple's badge, and no TestFlight on the home page
  assert.ok(hero.includes(storeLink()));
  assert.match(storeLink(), /data-test="app-store"/);
  assert.ok(!html.includes("TestFlight"), "the TestFlight is on /ios/ only");
  // the sections, in the order that sells the game (2026-12-15): what's new for
  // players coming back, then the facts, playing together, the throw and the bots,
  // chips, emotes and badges, the scenes, every screen, what changed, the ways in
  const order = [
    'href="#new"',
    'class="facts"',
    'id="together"',
    'id="throw"',
    'id="rewards"',
    'id="scenes-title"',
    'id="platforms"',
    'id="new"',
    'id="play"',
    'id="open-games"',
    'href="/pitchside/"',
    'data-test="newsletter"',
  ].map((m) => html.indexOf(m));
  assert.ok(
    order.every((i, n) => i >= 0 && (n === 0 || i > order[n - 1])),
    JSON.stringify(order),
  );
  const play = html.slice(html.indexOf('id="play"'));
  // START A PITCH goes to a pitch, not to another page; who can find it is asked on
  // the pitch, when it is made (2.1.2)
  assert.match(
    play,
    /<a class="button" href="\/p\/\?make=1" data-pitch="\?make=1" data-start>Start a pitch<\/a>/,
  );
  assert.doesNotMatch(html, /data-access/);
  assert.ok(play.includes('data-pitch="?solo=1"'));
  assert.ok(play.includes('data-pitch="?watch=1"'));
  assert.ok(play.includes('href="/practice/"'));
  assert.ok(play.includes('<a href="/settings/">Settings</a>'));
  assert.ok(play.includes('data-pitchserver="wss://x.test"'));
  assert.match(html, /<script src="\/js\/start\.js" defer>/);
  assert.match(html, /<script src="\/js\/open-games\.js" defer>/);
  // the newsletter block stays (the owner, 2026-11-21: "Keep the block"), plain
  assert.match(html, /class="frame news news--big"/);
  // "meter", never "dial", on any reading page
  for (const p of PAGES.filter((q) => !q.game))
    assert.doesNotMatch(
      p.render({ config: {} }),
      /\bdial\b/i,
      `${p.path} says dial`,
    );
});

test("the store badge is one switch: APP_STORE_URL in place of the TestFlight wording", () => {
  assert.equal(
    APP_STORE_URL,
    "https://apps.apple.com/us/app/kubb-throwing-wood/id6836326990",
    "the app's store page",
  );
  assert.match(
    storeLink({ appStore: "", testflight: TESTFLIGHT_URL }),
    /data-test="testflight">Join the TestFlight<\/a>/,
  );
  const live = storeLink({ appStore: "https://apps.apple.com/app/id1" });
  assert.match(
    live,
    /^<a class="store-badge" href="https:\/\/apps\.apple\.com\/app\/id1" rel="noopener" data-test="app-store"><img src="\/landing\/app-store-badge\.svg" [^>]*alt="Download on the App Store"><\/a>$/,
  );
  assert.ok(!live.includes("TestFlight"));
  const ios = iosJoin(TESTFLIGHT_URL, "https://apps.apple.com/app/id1");
  assert.ok(ios.includes('data-test="app-store"'));
  assert.ok(!ios.includes("TestFlight"));
  // neither link: the iPhone page
  assert.match(
    storeLink({ appStore: "", testflight: "" }),
    /href="\/ios\/">iPhone and iPad/,
  );
});

test("/ios/: the support and privacy sections the store listing points at", () => {
  const html = PAGES.find((p) => p.path === "/ios/").render({ config: {} });
  // one #support, a pointer to the support page (its words live there), before #privacy
  assert.equal(html.split('id="support"').length - 1, 1, "#support");
  assert.equal(html.split('id="privacy"').length - 1, 1, "#privacy");
  assert.doesNotMatch(html, /placeholder|\[Support/);
  const support = html.slice(
    html.indexOf('id="support"'),
    html.indexOf('id="privacy"'),
  );
  assert.ok(support.includes('href="/support/"'));
  const privacy = html.slice(html.indexOf('id="privacy"'));
  assert.ok(privacy.includes('href="/privacy/"'));
});

test("/ios/: the App Store first, the TestFlight for testing new versions", () => {
  const html = PAGES.find((p) => p.path === "/ios/").render({ config: {} });
  const hero = html.slice(0, html.indexOf("</section>"));
  // the highlight: Apple's badge in the hero, and no beta wording there
  assert.ok(hero.includes(storeLink()));
  assert.ok(hero.includes(`href="${APP_STORE_URL}"`));
  assert.ok(!hero.includes("TestFlight"));
  assert.ok(!html.includes("In beta on TestFlight"));
  assert.equal(hero.split('data-test="app-store"').length - 1, 1);
  // and one more for each of Apple TV and Vision Pro once it is in the store
  const live = [APPLE_TV_IN_STORE, VISION_IN_STORE].filter(Boolean).length;
  assert.equal(html.split('data-test="app-store"').length - 1, 1 + live);
  // the second way in: one plain TestFlight button, below, in its own section
  assert.equal(html.split('data-test="testflight"').length - 1, 1);
  assert.ok(html.includes(iosBeta()));
  assert.ok(
    html.indexOf('id="beta"') > html.indexOf('data-test="app-store"'),
    "the beta comes after the store",
  );
  assert.match(
    iosBeta(),
    /<a class="button" href="https:\/\/testflight\.apple\.com\/join\/rTx8uTn1" rel="noopener" data-test="testflight">Join the TestFlight<\/a>/,
  );
  assert.ok(!html.includes("button--start"), "the badge is the highlight");
  // no TestFlight link, no section; no store link, the hero has the TestFlight
  assert.equal(iosBeta("", APP_STORE_URL), "");
  assert.equal(iosBeta(TESTFLIGHT_URL, ""), "");
});

test("/engine/ has PLAY NOW", () => {
  const html = PAGES.find((p) => p.path === "/engine/").render({ config: {} });
  assert.ok(html.includes(playNow()));
  assert.match(html, /<script src="\/js\/start\.js" defer>/);
});

test("the device's settings: /settings/ is a game page, linked from /, not indexed", () => {
  const page = PAGES.find((p) => p.path === "/settings/");
  assert.ok(page, "/settings/ is a page");
  assert.equal(page.noindex, true);
  const config = { mode: "x", release: { text: "0.7.1 (0.9.0)" } };
  const html = page.render({ config, assets: { main: "/assets/main.js" } });
  assert.match(html, /"mode":"settings"/);
  const home = PAGES.find((p) => p.path === "/").render({ config });
  assert.match(home, /<a href="\/settings\/">Settings<\/a>/);
});

test("the newsletter: a plain post to Buttondown's one list, on every page that sells the game", () => {
  assert.equal(NEWSLETTER_ORIGIN, "https://buttondown.com");
  assert.equal(NEWSLETTER_URL, "https://buttondown.com/throwing-wood");
  assert.equal(
    NEWSLETTER_ACTION,
    "https://buttondown.com/api/emails/embed-subscribe/throwing-wood",
  );
  assert.equal(NEWSLETTER_REFER, "https://buttondown.com/refer/throwing-wood");
  assert.deepEqual(NEWSLETTER_PAGES, [
    "/",
    "/ios/",
    "/playdate/",
    "/engine/",
    "/rules/",
    "/changelog/",
    "/kubb/",
    "/throw/",
    "/play-together/",
    "/scenes/",
    "/faq/",
    "/press/",
  ]);
  // never on a page for help, privacy, the game itself or another app
  for (const path of [
    "/privacy/",
    "/support/",
    "/404.html",
    "/play/",
    "/pitch/",
    "/pitchside/",
  ])
    assert.ok(!NEWSLETTER_PAGES.includes(path), path);
  for (const size of ["big", "small"]) {
    const html = signup({ size });
    assert.match(
      html,
      /<form class="news__form" action="https:\/\/buttondown\.com\/api\/emails\/embed-subscribe\/throwing-wood" method="post">/,
    );
    assert.match(
      html,
      /<label class="label" for="news-email">Your email<\/label>/,
    );
    assert.match(
      html,
      /<input [^>]*id="news-email" type="email" name="email" autocomplete="email" required/,
    );
    assert.match(
      html,
      /<button class="button" type="submit">Sign me up<\/button>/,
    );
    assert.match(
      html,
      /<a href="https:\/\/buttondown\.com\/refer\/throwing-wood" rel="noopener">Powered by Buttondown\.<\/a>/,
    );
    assert.ok(html.includes('href="/privacy/#newsletter"'));
    // no script, no new tab, no other field
    assert.doesNotMatch(html, /<script|target=|onsubmit|data-tinylytics/);
    assert.equal(html.match(/<input\b/g).length, 1);
  }
  // the CSP lets a form post here and nowhere else off the site; the embed
  // keeps 'self' alone
  assert.match(
    contentSecurityPolicy(),
    /(?:^|; )form-action 'self' https:\/\/buttondown\.com(?:;|$)/,
  );
  assert.match(embedSecurityPolicy(), /(?:^|; )form-action 'self'(?:;|$)/);
  // each page carries it or not, as NEWSLETTER_PAGES says
  for (const p of PAGES) {
    const html = p.render({ config: {}, assets: { main: "/m.js" } });
    assert.equal(
      html.includes(`action="${NEWSLETTER_ACTION}"`),
      NEWSLETTER_PAGES.includes(p.path),
      p.path,
    );
  }
  const home = PAGES.find((p) => p.path === "/").render({ config: {} });
  assert.match(home, /class="frame news news--big"/);
});

test("/ios/ without a store page: no TestFlight button until there is a link, then one", () => {
  const empty = iosJoin("", "");
  assert.ok(!empty.includes("TestFlight</a>"));
  assert.match(empty, /by invitation/);
  assert.match(empty, /href="\/#play"/);
  const set = iosJoin("https://testflight.apple.com/join/EXAMPLE1", "");
  assert.match(
    set,
    /<a class="button button--start" href="https:\/\/testflight\.apple\.com\/join\/EXAMPLE1" rel="noopener" data-test="testflight">Join the TestFlight<\/a>/,
  );
  assert.ok(!set.includes("by invitation"));
  // the site's value: Jamie's public link
  assert.equal(TESTFLIGHT_URL, "https://testflight.apple.com/join/rTx8uTn1");
  assert.match(
    iosJoin(TESTFLIGHT_URL, ""),
    /href="https:\/\/testflight\.apple\.com\/join\/rTx8uTn1"/,
  );
});

test("/love/: the five sites Jamie named, in his order", () => {
  assert.deepEqual(
    LOVE.map((s) => s.name),
    [
      "USA Kubb",
      "Kubb World Championship",
      "Minnesota Kubb",
      "Planet Kubb",
      "JP's Backyard Games",
    ],
  );
});

test("/playdate/: the reel near the top, the download and the steps, all here", () => {
  const html = PAGES.find((p) => p.path === "/playdate/").render({});
  // the same file the Playdate games site offers, by its URL there
  assert.equal(
    PLAYDATE_BUILD.url,
    "https://playdate.thingelstad.xyz/throwing-wood/downloads/ThrowingWood-3.2.0.pdx.zip",
  );
  assert.match(
    html,
    /<a class="button button--start" href="https:\/\/playdate\.thingelstad\.xyz\/throwing-wood\/downloads\/ThrowingWood-3\.2\.0\.pdx\.zip" rel="noopener" data-test="playdate-download">Download the game<\/a>/,
  );
  const warning = html.indexOf("Finish your match before updating.");
  assert.ok(warning >= 0 && warning < html.indexOf(PLAYDATE_BUILD.url));
  assert.match(html, /can’t resume a match started in 1\.7\.1/);
  // the version shown is the file's own
  assert.equal(playdateBuildVersion(), "3.2.0");
  assert.equal(
    playdateBuildVersion("https://x.test/ThrowingWood-1.2.3.pdx.zip"),
    "1.2.3",
  );
  assert.match(html, /test build 3\.2\.0\./);
  assert.match(html, /<h3>New in 3\.2\.0<\/h3>/);
  // the reel: a real video, with controls, poster and size, in the hero,
  // never autoplaying from the markup (public/js/reel.js plays it muted, and
  // only without reduced motion)
  const video = html.match(/<video\b[^>]*>/)[0];
  for (const attr of [
    'src="https://playdate.thingelstad.xyz/throwing-wood/reel/throwing-wood-3.2.0.mp4"',
    'poster="https://playdate.thingelstad.xyz/throwing-wood/reel/throwing-wood-3.2.0-poster.png"',
    'width="800"',
    'height="480"',
    "controls",
    "playsinline",
    'preload="metadata"',
    'aria-describedby="reel-about"',
  ])
    assert.ok(video.includes(attr), attr);
  assert.ok(!/\bautoplay\b/.test(video), "no autoplay in the markup");
  assert.match(html, /<figcaption>[^<]{20,80}<\/figcaption>/);
  assert.match(html, /<p id="reel-about" hidden>[^<]{40,}<\/p>/);
  assert.ok(
    html.indexOf("<video") < html.indexOf('id="what"'),
    "the reel comes before anything to read",
  );
  assert.match(html, /<script src="\/js\/reel\.js" defer><\/script>/);
  // the install steps, in order, on this page
  const steps = html.match(/<ol class="steps pd-install">(.*?)<\/ol>/s)[1];
  const order = [
    "keep it zipped",
    'href="https://play.date/account/sideload/"',
    "Game Library",
  ].map((s) => steps.indexOf(s));
  assert.ok(order.every((i, n) => i >= 0 && (n === 0 || i > order[n - 1])));
});

test("the CSP lets in the Playdate games site for images and media, nothing more", () => {
  assert.equal(PLAYDATE_SITE, "https://playdate.thingelstad.xyz");
  const directives = Object.fromEntries(
    contentSecurityPolicy()
      .split("; ")
      .map((d) => [d.split(" ")[0], d.split(" ").slice(1)]),
  );
  assert.deepEqual(directives["media-src"], [
    "'self'",
    "data:",
    "blob:",
    PLAYDATE_SITE,
  ]);
  assert.ok(directives["img-src"].includes(PLAYDATE_SITE));
  for (const [name, sources] of Object.entries(directives))
    if (!["img-src", "media-src"].includes(name))
      assert.ok(!sources.includes(PLAYDATE_SITE), name);
  assert.doesNotMatch(
    contentSecurityPolicy(),
    /thingelstad\.xyz\/|\*\.thingelstad/,
  );
  // the embed shows none of it
  assert.ok(!embedSecurityPolicy().includes(PLAYDATE_SITE));
});

test("play.'s robots.txt: crawlers take none of the game's host, link previews all of it", () => {
  const groups = playRobotsTxt()
    .trim()
    .split(/\n\n/)
    .map((g) => g.split("\n"));
  assert.deepEqual(groups, [
    ["User-agent: *", "Disallow: /"],
    [...PREVIEW_AGENTS.map((a) => `User-agent: ${a}`), "Allow: /"],
  ]);
  assert.ok(!/Sitemap/.test(playRobotsTxt()));
});

test("robots.txt: crawlers stay off per-match addresses, link previews do not", () => {
  const txt = robotsTxt("https://throwingwood.com");
  const groups = txt
    .trim()
    .split(/\n\n/)
    .map((g) => g.split("\n"));
  // the general group: exactly these paths disallowed
  assert.deepEqual(groups[0], [
    "User-agent: *",
    "Disallow: /p/",
    "Disallow: /e/",
    "Disallow: /og/",
    "Disallow: /t/",
    "Disallow: /pitch/",
    "Disallow: /embed/",
    "Disallow: /tag/",
    "Allow: /",
  ]);
  // the preview fetchers: a complete group of their own, nothing disallowed
  assert.deepEqual(groups[1], [
    ...PREVIEW_AGENTS.map((a) => `User-agent: ${a}`),
    "Allow: /",
  ]);
  for (const agent of [
    "Twitterbot",
    "facebookexternalhit",
    "LinkedInBot",
    "Slackbot-LinkExpanding",
    "Discordbot",
  ])
    assert.ok(PREVIEW_AGENTS.includes(agent), agent);
  assert.ok(
    !PREVIEW_AGENTS.includes("Applebot"),
    "Applebot is a search crawler",
  );
  assert.deepEqual(groups[2], [
    "Sitemap: https://throwingwood.com/sitemap.xml",
  ]);
  assert.equal(groups.length, 3);
  // no reading page (nor anything indexed) is caught by a Disallow prefix
  const open = [
    ...PAGES.filter((p) => !p.noindex).map((p) => p.path),
    "/practice/",
  ];
  for (const path of [
    "/",
    "/ios/",
    "/playdate/",
    "/engine/",
    "/love/",
    "/rules/",
    "/support/",
    "/privacy/",
    "/practice/",
  ])
    assert.ok(open.includes(path), path);
  for (const path of open)
    assert.ok(
      !CRAWL_BLOCKED.some((blocked) => path.startsWith(blocked)),
      `${path} is disallowed`,
    );
  // and every per-match address is
  for (const path of [
    "/p/abcd2345",
    "/p/abcd2345?watch=1",
    "/e/abcd2345",
    "/og/abcd2345.png",
  ])
    assert.ok(
      CRAWL_BLOCKED.some((b) => path.startsWith(b)),
      path,
    );
});

test("/engine/ says what is true of old matches", () => {
  // QA, 2026-11-22: it promised "last month's match still plays back just as it
  // happened", untrue: the site carries only the engines it supports (since web
  // 1.21.0 the newest alone: docs/ENGINES.md). Sources: the
  // engine's docs/VERSIONING.md "Playing together" (a match belongs to its
  // major.minor for its whole life) and "Carrying several engines" (the supported set
  // is the newest minor; a kept match from an engine no longer carried says it was
  // made on an older version and cannot be replayed: docs/ENGINES.md "Looking back at
  // a match").
  const html = PAGES.find((p) => p.path === "/engine/").render({ config: {} });
  assert.ok(!html.includes("still plays back"));
  assert.ok(!html.includes("Old matches still work"));
  assert.match(html, /can no longer be replayed/);
  assert.match(html, /New matches start on the newest version\./);
  assert.ok(!html.includes("newest version only"));
});

test("/engine/ counts the golden corpus the site vendors", () => {
  const html = PAGES.find((p) => p.path === "/engine/").render({});
  assert.deepEqual(GOLDEN_COUNT, { matches: 32, hashes: 1150 });
  assert.match(html, /We keep 1,150 hashes from 32 test matches\./);
});

const pitchsidePage = (path) =>
  PAGES.find((p) => p.path === path).render({ config: {} });
const mainOf = (html) =>
  html.slice(html.indexOf("<main"), html.indexOf("</main>"));

test("/pitchside/: its pages are indexed and use its share card", () => {
  assert.deepEqual(
    PITCHSIDE_PAGES.map((p) => p.path),
    [
      "/pitchside/",
      "/pitchside/stats/",
      "/pitchside/support/",
      "/pitchside/privacy/",
    ],
  );
  for (const { path } of PITCHSIDE_PAGES) {
    const page = PAGES.find((p) => p.path === path);
    assert.ok(page && !page.noindex, `${path} is a page, in the sitemap`);
    const html = pitchsidePage(path);
    assert.ok(
      html.includes(
        `<meta property="og:image" content="https://throwingwood.com${PITCHSIDE_SHARE.image}">`,
      ),
      `${path} share card`,
    );
    assert.match(html, /<title>[^<]*Pitchside[^<]*<\/title>/, `${path} title`);
    // the trailing slash: the bare path answers 301 to the slashed one
    const bare = request(path.slice(0, -1));
    assert.equal(bare.statusCode, 301, `${path} without its slash`);
    assert.equal(bare.headers.location.value, path);
  }
  // the game's own pages keep the game's card
  assert.ok(pitchsidePage("/ios/").includes("/share/kubb.png"));
  // The footer links it everywhere, and the home page offers it for a game on grass.
  assert.ok(footNav().some((n) => n.href === "/pitchside/"));
  assert.ok(mainOf(pitchsidePage("/")).includes('href="/pitchside/"'));
});

test("/pitchside/: the App Store leads and the public beta has its own link", () => {
  assert.equal(
    PITCHSIDE_APP_STORE_URL,
    "https://apps.apple.com/us/app/kubb-pitchside/id6838913656",
  );
  assert.equal(
    PITCHSIDE_TESTFLIGHT_URL,
    "https://testflight.apple.com/join/AeRahDVe",
  );
  const html = pitchsidePage("/pitchside/");
  const hero = html.slice(html.indexOf("<main"), html.indexOf("</section>"));
  const badge = `<a class="store-badge" href="${PITCHSIDE_APP_STORE_URL}"`;
  const beta = `<a href="${PITCHSIDE_TESTFLIGHT_URL}" rel="noopener">Try new versions early on TestFlight</a>`;
  assert.ok(hero.includes(badge));
  assert.ok(pitchsideStore("").includes(beta));
  assert.ok(!pitchsideStore("").includes("store-badge"));
  assert.ok(hero.includes(beta));
  assert.ok(hero.indexOf(badge) < hero.indexOf(beta));
  assert.match(
    hero,
    /src="\/landing\/app-store-badge\.svg" [^>]*alt="Download on the App Store"/,
  );
  assert.ok(!html.includes("button--start"), "the badge is primary");
  assert.doesNotMatch(mainOf(html), /Not in the App Store|coming|soon|20\d\d/i);
  for (const url of [APP_STORE_URL, TESTFLIGHT_URL])
    assert.ok(
      !mainOf(html).includes(url),
      "no game download on the scorekeeper page",
    );
  // the refresh of 2026-11-26: the reference games (Pitchside PR #16), iCloud Drive
  // (PR #15) and the framed half (PR #18), and never the old privacy line
  assert.match(html, /fourteen real games from the Planet Kubb archive/);
  assert.match(html, /The half you throw at fills the screen\./);
  assert.match(html, /copied to your own iCloud Drive/);
  assert.doesNotMatch(html, /stay on your phone until you share/);
  // the support and privacy pages are the app's, and the page points at both
  assert.ok(html.includes('href="/pitchside/support/"'));
  assert.ok(html.includes('href="/pitchside/privacy/"'));
});

test("/pitchside/support/: how to reach Jamie, by email, and nothing not live", () => {
  const html = pitchsidePage("/pitchside/support/");
  assert.equal(html.split(`href="mailto:${SUPPORT_EMAIL}"`).length - 1, 1);
  assert.match(
    html,
    /made by one person, Jamie Thingelstad, in his spare time/,
  );
  // the app's own words for its buttons (pitchside ScoreSheetView, HomeView)
  for (const words of ["Undo", "Score sheet PDF", "Open file"])
    assert.ok(html.includes(words), words);
  assert.ok(html.includes('href="/pitchside/privacy/"'));
  assert.match(
    mainOf(html),
    /its App Store download and its public beta on TestFlight/,
  );
  assert.doesNotMatch(mainOf(html), /coming|soon|20\d\d/i);
  // where games are kept, as the app's Games footer says it (Pitchside PR #15)
  assert.match(
    html,
    /also in the Files app, under iCloud Drive › Pitchside, in your own iCloud/,
  );
  assert.doesNotMatch(html, /leaves it only when you share/);
});

test("/pitchside/privacy/: scoring stays on the phone, the counts, and the website kept apart", () => {
  const html = mainOf(pitchsidePage("/pitchside/privacy/"));
  // Pitchside's anonymous counts (its docs/ANALYTICS.md, 2026-12-02): the page never
  // again says the app sends nothing or uses no internet
  assert.match(html, /scoring stays on your phone/);
  assert.match(html, /only anonymous counts of the screens and buttons used/);
  assert.match(
    html,
    /Scoring needs no internet, and there is no account, no sign-in, no ads and no tracking\./,
  );
  assert.match(
    html,
    /The one thing Pitchside sends is anonymous counts, to Tinylytics/,
  );
  assert.match(
    html,
    /never a team or player name, an event, a place, a score, a note or a file/,
  );
  assert.doesNotMatch(
    html,
    /sends nothing to me|does not use the internet|no analytics/,
  );
  // Pitchside PR #15: each finished game's file is copied to the scorer's own
  // iCloud Drive (HomeView's Games footer); the page must never again say a game
  // stays on the phone until it is shared
  assert.doesNotMatch(
    html,
    /sends nothing to anyone|leaves your phone only|until you share/,
  );
  assert.match(
    html,
    /iCloud Drive › Pitchside\. That is your own iCloud, under your own Apple Account\./,
  );
  assert.match(html, /On My iPhone › Kubb: Pitchside/);
  assert.match(
    html,
    /The file holds the team and player names you typed for that game/,
  );
  assert.match(html, /Your roster is never copied\./);
  assert.match(html, /It does not delete the copies in iCloud Drive/);
  // the reference games' two links open outside the app (ScoreSheetView)
  assert.match(html, /Archive file link to its file on GitHub/);
  assert.match(html, /Video link to YouTube/);
  assert.match(html, /Sharing is how a game goes to someone else/);
  // the website's counting is the website's page, never this one's claim
  assert.match(
    html,
    /This website, throwingwood\.com, is not the app\. It counts visits, and it has its own <a href="\/privacy\/">privacy page<\/a>\./,
  );
  // the app's own counter is named above; the website's services are the website's page
  assert.doesNotMatch(html, /Buttondown|Amazon Web Services|Cloudflare/);
});

// The website's counter (Tinylytics, the marketing site's id) is on the reading pages
// only. The game's pages and its launcher, on play.throwingwood.com, count with the
// apps instead (src/net/counts.js, docs/ANALYTICS.md): the deploy build's config.counts,
// never the page's address (/p/<code> carries the pitch's code, web 1.8.0).
test("analytics: the website's on the reading pages, the game's counts on the game's", () => {
  const counts = { collector: COUNTS_COLLECTOR, host: "play.throwingwood.com" };
  const render = (path, config = {}) =>
    PAGES.find((p) => p.path === path).render({
      tinylytics: true,
      config,
      assets: { main: "/assets/main.js", css: null },
    });
  assert.match(render("/rules/"), /\/js\/analytics\.js/);
  for (const path of [
    "/practice/",
    "/pitch/",
    "/settings/",
    "/play/",
    "/embed/",
  ])
    assert.doesNotMatch(render(path), /\/js\/analytics\.js/, path);
  assert.doesNotMatch(render("/pitchside/stats/"), /analytics/);
  // the game's home ("/home", counted by the client) and the game's config carry the
  // apps' collector
  assert.ok(render("/play/", { counts }).includes(COUNTS_COLLECTOR));
  assert.doesNotMatch(render("/play/", { counts }), /home-count/);
  assert.ok(render("/pitch/", { counts }).includes(COUNTS_COLLECTOR));
  for (const p of PAGES)
    assert.ok(!(p.counts && p.analytics !== false), `${p.path}: both counters`);
  assert.match(
    render("/privacy/"),
    /The game’s own pages, at play\.throwingwood\.com, are not counted as visits/,
  );
});

// Safari's Smart App Banner (Apple's "Promoting apps with Smart App Banners"): a meta
// tag Safari draws itself. The game's app on /, /ios/ and /rules/ (a pitch's page gets
// its own from the pages function, tests/pages); Pitchside's on /pitchside/ alone.
// Never on the embed, the game pages as built, the privacy or support pages.
test("the app banner: the game's on /, /ios/ and /rules/, Pitchside's on /pitchside/", () => {
  const render = (path) =>
    PAGES.find((p) => p.path === path).render({
      tinylytics: false,
      config: {},
      assets: { main: "/assets/main.js", css: null },
    });
  const banners = (html) =>
    [...html.matchAll(/<meta name="apple-itunes-app" content="([^"]*)">/g)].map(
      (m) => m[1],
    );
  assert.ok(APP_STORE_URL.endsWith(`/id${APP_STORE_ID}`));
  assert.ok(PITCHSIDE_APP_STORE_URL.endsWith(`/id${PITCHSIDE_APP_STORE_ID}`));
  for (const path of ["/", "/ios/", "/rules/"])
    assert.deepEqual(banners(render(path)), ["app-id=6836326990"], path);
  assert.deepEqual(banners(render("/pitchside/")), ["app-id=6838913656"]);
  const without = PAGES.map((p) => p.path).filter(
    (path) => !["/", "/ios/", "/rules/", "/pitchside/"].includes(path),
  );
  for (const path of [
    "/embed/",
    "/pitch/",
    "/practice/",
    "/privacy/",
    "/support/",
    "/pitchside/privacy/",
    "/pitchside/support/",
  ])
    assert.ok(without.includes(path), path);
  for (const path of without) assert.deepEqual(banners(render(path)), [], path);
  // the banner sends nothing of the page's: no script and no new origin for the CSP
  assert.doesNotMatch(contentSecurityPolicy(), /apple/);
});

// The banner cannot say which version plays online with the web, so the page does:
// while that version is in TestFlight only, /ios/ says so in its TestFlight section.
// (/ names no TestFlight: the App Store is its one way in, a test above.)
test("while the App Store's app cannot play the web online, /ios/ says so", () => {
  const html = PAGES.find((p) => p.path === "/ios/").render({
    tinylytics: false,
    config: {},
  });
  if (ONLINE_NOTE) assert.match(html, /data-test="online-note"/);
  else assert.doesNotMatch(html, /data-test="online-note"/);
});

// The apps' anonymous counts (throwingwood-ios docs/ANALYTICS.md, 2026-12-02): /privacy/
// says what they send and never again that the iPhone app counts nothing.
test("/privacy/: the apps' anonymous counts", () => {
  const privacy = PAGES.find((p) => p.path === "/privacy/").render({
    tinylytics: true,
    config: {},
    assets: { main: "/assets/main.js", css: null },
  });
  assert.doesNotMatch(privacy, /neither do the iPhone app/);
  assert.match(privacy, /id="app-counts"/);
  assert.match(
    privacy,
    /The game, in your browser and in the apps for iPhone, iPad, Apple TV and Apple Vision Pro, counts/,
  );
  assert.match(
    privacy,
    /Never your name, a team, a pitch’s link or the page’s address, a score or anything you type\./,
  );
  // accounts made are counted, never whose (account_created, docs/ANALYTICS.md)
  assert.match(
    privacy,
    /When an account is made, it counts that one was made, never whose\./,
  );
  assert.match(privacy, /Nothing ties the counts to you or your device\./);
  assert.match(privacy, /with Tinylytics/);
});

test("security.txt names the support page, never an address, and is current", async () => {
  const { SECURITY_TXT_PATH, securityTxt } =
    await import("../../src/site/security-txt.mjs");
  assert.equal(SECURITY_TXT_PATH, ".well-known/security.txt");
  const now = Date.UTC(2026, 11, 4);
  const text = securityTxt("https://throwingwood.com", now);
  const fields = Object.fromEntries(
    text
      .trim()
      .split("\n")
      .map((line) => line.split(/: (.*)/s).slice(0, 2)),
  );
  assert.equal(fields.Contact, "https://throwingwood.com/support/");
  assert.equal(
    fields.Canonical,
    "https://throwingwood.com/.well-known/security.txt",
  );
  assert.equal(fields.Expires, "2027-12-04T00:00:00Z");
  assert.ok(!text.includes("@"), "no address");
  const build = await fs.readFile("tools/build.mjs", "utf8");
  assert.ok(build.includes("securityTxt(ORIGIN)"), "the build writes it");
});

// The home page sells the game (Jamie, 2026-12-04; the marketing design, 2026-12-15):
// its numbers come from the files the game reads, and its art is the game's own.
test("/: chips, emotes and badges, numbers from the game's own files", async () => {
  const catalog = JSON.parse(
    await fs.readFile("public/art/emotes/catalog.json", "utf8"),
  );
  const chips = JSON.parse(await fs.readFile("src/chips/chips.json", "utf8"));
  assert.equal(HOME_COUNTS.emotes, catalog.emotes.length);
  assert.equal(
    HOME_COUNTS.freeEmotes,
    catalog.emotes.filter((e) => e.defaultAvailable).length,
  );
  assert.equal(HOME_COUNTS.clubWin, chips.played + chips.win.club);
  const home = PAGES.find((p) => p.path === "/").render({ config: {} });
  assert.ok(home.includes(`<h3>${HOME_COUNTS.emotes} emotes</h3>`));
  assert.ok(home.includes(`>+${HOME_COUNTS.clubWin}<`));
  assert.ok(home.includes(`first ${chips.perDay} eligible matches each day`));
  assert.doesNotMatch(home, /every match pays|chips for every match/i);
  // every picture it names is in public/
  for (const [, src] of home.matchAll(/ src="(\/(?:art|landing)\/[^"]+)"/g))
    await fs.access(`public${src}`);
  // the game's home holds signing in; emotes need an account, and the page says so
  assert.match(home, /<a class="button" href="\/play\/">Sign in<\/a>/);
  assert.match(home, /Signed in, you can send one back/);
});

test("/: the Android preview links to the published APK and its install steps", () => {
  const home = PAGES.find((p) => p.path === "/").render({ config: {} });
  const hero = home.slice(0, home.indexOf("</section>"));
  assert.match(hero, /href="#on-android">Android <span>3\.2 PREVIEW<\/span>/);
  const android = home.match(/id="on-android">([\s\S]+?)<\/li>/)[1];
  assert.match(android, /Android <span class="platform__tag">3\.2 PREVIEW</);
  assert.match(android, /64-bit device running Android 10 or newer/);
  const releases =
    "https://github.com/jthingelstad/throwingwood-android/releases";
  assert.ok(
    android.includes(
      `href="${releases}/download/v3.2.0-preview.3/Throwing-Wood-3.2.0-preview.3.apk"`,
    ),
  );
  assert.ok(android.includes(`href="${releases}/tag/v3.2.0-preview.3"`));
  assert.match(android, /Download APK \(35 MB\)/);
  assert.ok(footer().includes('href="/#on-android"'));
});

test("/: seven platforms; Apple TV and Vision Pro say In beta until each is in the store", () => {
  const beta = platforms({}, { tv: false, vision: false });
  const ids = [...beta.matchAll(/id="on-([a-z]+)"/g)].map((m) => m[1]);
  assert.deepEqual(ids, [
    "android",
    "web",
    "iphone",
    "ipad",
    "tv",
    "vision",
    "playdate",
  ]);
  assert.equal(
    beta.split('class="platform__tag">In beta').length - 1,
    2,
    "two in beta",
  );
  assert.ok(beta.includes('href="/ios/#tv"'));
  assert.ok(beta.includes('href="/ios/#vision"'));
  // the TestFlight link stays on /ios/ alone
  assert.ok(!beta.includes("testflight"), "no TestFlight link on /");
  const live = platforms({}, { tv: true, vision: true });
  assert.ok(!live.includes("In beta"), "no beta tag once released");
  assert.equal(live.split('data-test="app-store"').length - 1, 4);
  // and /ios/ has the sections the cards point at
  const ios = PAGES.find((p) => p.path === "/ios/").render({ config: {} });
  assert.ok(ios.includes('id="tv"') && ios.includes('id="vision"'));
  assert.match(
    appleTvVision({ tv: false, vision: false }),
    /data-test="beta-note"/,
  );
  assert.doesNotMatch(
    appleTvVision({ tv: true, vision: true }),
    /data-test="beta-note"/,
  );
});

test("/: the nine scenes, each a link to its part of /scenes/", () => {
  const home = PAGES.find((p) => p.path === "/").render({ config: {} });
  const scenes = PAGES.find((p) => p.path === "/scenes/").render({
    config: {},
  });
  assert.equal(SCENE_TILES.length, 9);
  for (const [file, name] of SCENE_TILES) {
    const id = name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    assert.ok(home.includes(`href="/scenes/#${id}"`), name);
    assert.ok(scenes.includes(`id="${id}"`), `/scenes/ has #${id}`);
    assert.ok(home.includes(`src="/landing/scene-${file}.webp"`), file);
  }
});

test("batons and kubbs, never sticks and blocks of wood, on any reading page", () => {
  for (const p of PAGES.filter((q) => !q.game))
    assert.doesNotMatch(
      p.render({ config: {}, assets: { main: "/m.js" } }),
      /sticks of wood|blocks of wood/i,
      p.path,
    );
});

// web error reports (2026-12-04): /privacy/ says what goes and how long it is kept
test("/privacy/: the game's error reports", () => {
  const privacy = PAGES.find((p) => p.path === "/privacy/").render({
    tinylytics: false,
    config: {},
  });
  assert.match(
    privacy,
    /runs into an error of its own, it tells the game server/,
  );
  assert.match(
    privacy,
    /Never your name, a pitch’s link, the page’s address or anything you type/,
  );
  assert.match(privacy, /kept for 30 days/);
  // version 2 (API.md "An error report"): what led up to it, the game with placeholders
  assert.match(
    privacy,
    /the last screens you opened and buttons you pressed \(by the game’s own name for each, never their words\)/,
  );
  assert.match(
    privacy,
    /every team and player name replaced by “Team A” or “Player A1”/,
  );
  // the reports themselves are kept for good, like feedback (API.md "An error report";
  // Jamie, 2026-12-18: "keep them for good, like player reports"), and /support/ says so
  assert.match(
    privacy,
    /each report is also kept privately for good, like feedback, so I can see which errors come up most and fix them\./,
  );
  // a match's tags (Jamie, 2026-12-18: "Approve match tags"; API.md "An error report"):
  // the page says a report may carry them and where they lead, and no longer promises
  // that nothing says who sent it
  assert.match(
    privacy,
    /A report from a match can also carry the match’s tags, the pitch’s and the game’s, never yours: a tag leads to the match and the players in it/,
  );
  assert.match(
    privacy,
    /On an iPhone or iPad a report from a match can carry the match’s tags too\./,
  );
  assert.doesNotMatch(privacy, /Nothing in a report says who sent it/);
  assert.match(privacy, /are kept privately for good in the same way/);
  assert.match(privacy, /keeps the error reports below for good/);
  assert.doesNotMatch(privacy, /for a year, so I can see which errors/);
  const support = PAGES.find((p) => p.path === "/support/").render({
    tinylytics: false,
    config: {},
  });
  assert.match(
    support,
    /it sends Jamie a report so he can fix it; it never carries your name or email, only the tags of the match you were in, and he keeps it for good, like feedback/,
  );
});
