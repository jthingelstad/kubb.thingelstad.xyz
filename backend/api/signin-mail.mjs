// The sign-in mail (API.md "Accounts"): the link and the six-digit code, in plain text
// and in HTML dressed as the site is (public/style.css, the Throwing Wood 1.0 system):
// ink and paper, the ink rail with the name, a card with a 3 px ink line and a hard
// shadow, one marigold button with ink type in capitals, the code large on paper.
//
// Built for mail readers, not browsers: tables for layout, every style inline, nothing
// fetched. No image, no web font, no tracking: the site's fonts are named first and
// a reader that has neither falls back to a heavy system face (Londrina Solid) or the
// system's sans (Inter). The <style> block only adds what inline styles cannot say:
// a narrow screen, and a dark palette for readers that honour prefers-color-scheme
// (Apple Mail, iOS) or Outlook.com's data-ogsc/data-ogsb attributes. A reader that
// inverts on its own (Gmail's app) gets the light mail inverted, which stays legible
// because every colour is set on an element, never left to the default.
//
// The code is written as two spans with no space between them, so it copies (and iOS
// offers it to the code field) as six digits while it reads as two groups of three.

export const MAIL_COLOURS = {
  ink: "#16130f",
  paper: "#f7f0de",
  baton: "#fbf6ea",
  marigold: "#f2b705",
  muted: "#5b4a2c",
  // the dark palette: ink becomes the ground, wood the line
  darkGround: "#16130f",
  darkCard: "#241d15",
  darkLine: "#c79a58",
  darkText: "#f7f0de",
  darkMuted: "#ecd09a",
};

const DISPLAY = `'Londrina Solid', 'Arial Black', 'Helvetica Neue', Helvetica, Arial, sans-serif`;
const BODY = `Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif`;

const escape = (s) =>
  String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

export function signinMail({ link, code }) {
  if (!/^[0-9]{6}$/.test(code)) throw new Error("the code is six digits");
  const first = code.slice(0, 3);
  const last = code.slice(3);
  const spaced = `${first} ${last}`;
  const subject = "Sign in to Throwing Wood";
  const text = [
    "Sign in to Throwing Wood with this link:",
    "",
    link,
    "",
    `Or type this code: ${spaced}`,
    "",
    "The link and the code work for 15 minutes, once.",
    "If you did not ask to sign in, ignore this mail: nothing happens without it.",
    "",
    "Throwing Wood",
    "https://throwingwood.com",
  ].join("\n");

  const c = MAIL_COLOURS;
  const href = escape(link);
  const html = `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${subject}</title>
<style>
:root { color-scheme: light dark; supported-color-schemes: light dark; }
body { margin: 0; padding: 0; }
a.tw-button:hover { background: #f6c52e !important; }
@media (max-width: 560px) {
  .tw-pad { padding-left: 20px !important; padding-right: 20px !important; }
  .tw-code { font-size: 34px !important; }
}
@media (prefers-color-scheme: dark) {
  .tw-ground { background: ${c.darkGround} !important; }
  .tw-card { background: ${c.darkCard} !important; border-color: ${c.darkLine} !important; box-shadow: 5px 5px 0 ${c.darkLine} !important; }
  .tw-text { color: ${c.darkText} !important; }
  .tw-muted { color: ${c.darkMuted} !important; }
  .tw-codebox { background: ${c.darkGround} !important; border-color: ${c.darkLine} !important; }
  .tw-link { color: ${c.darkMuted} !important; }
  .tw-rail { border-bottom: 3px solid ${c.darkLine} !important; }
  a.tw-button { box-shadow: 3px 3px 0 ${c.darkLine} !important; }
}
[data-ogsb] .tw-ground { background: ${c.darkGround} !important; }
[data-ogsb] .tw-card { background: ${c.darkCard} !important; border-color: ${c.darkLine} !important; }
[data-ogsb] .tw-codebox { background: ${c.darkGround} !important; border-color: ${c.darkLine} !important; }
[data-ogsc] .tw-text { color: ${c.darkText} !important; }
[data-ogsc] .tw-muted, [data-ogsc] .tw-link { color: ${c.darkMuted} !important; }
</style>
</head>
<body class="tw-ground" style="margin:0;padding:0;background:${c.paper};color:${c.ink};-webkit-text-size-adjust:100%;">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:${c.paper};opacity:0;">Your code is ${spaced}. It works for 15 minutes, once.</div>
<table role="presentation" class="tw-ground" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${c.paper};">
<tr><td align="center" style="padding:0;">
<table role="presentation" class="tw-rail" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${c.ink};">
<tr><td align="center" style="padding:0;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">
<tr><td class="tw-pad" style="padding:14px 28px;font-family:${DISPLAY};font-weight:900;font-size:22px;line-height:1.2;letter-spacing:0.02em;color:${c.paper};">Kubb: Throwing Wood</td></tr>
</table>
</td></tr>
</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">
<tr><td class="tw-pad" style="padding:32px 28px 40px;">
<table role="presentation" class="tw-card" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${c.baton};border:3px solid ${c.ink};border-radius:8px;box-shadow:5px 5px 0 ${c.ink};">
<tr><td style="padding:28px 28px 8px;font-family:${BODY};">
<h1 class="tw-text" style="margin:0 0 12px;font-family:${DISPLAY};font-weight:900;font-size:32px;line-height:1.05;letter-spacing:0.01em;color:${c.ink};">Sign in to Throwing Wood</h1>
<p class="tw-text" style="margin:0 0 20px;font-size:17px;line-height:1.5;color:${c.ink};">Sign in with this button:</p>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 28px;">
<tr><td style="border-radius:6px;background:${c.marigold};">
<a class="tw-button" href="${href}" style="display:inline-block;padding:14px 32px;background:${c.marigold};color:${c.ink};border:3px solid ${c.ink};border-radius:6px;box-shadow:3px 3px 0 ${c.ink};font-family:${DISPLAY};font-weight:900;font-size:22px;line-height:1.1;letter-spacing:0.02em;text-transform:uppercase;text-decoration:none;">Sign in</a>
</td></tr>
</table>
<p class="tw-text" style="margin:0 0 10px;font-size:17px;line-height:1.5;color:${c.ink};">Or type this code:</p>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 24px;">
<tr><td class="tw-codebox" style="padding:12px 22px;background:${c.paper};border:3px solid ${c.ink};border-radius:6px;">
<span class="tw-code tw-text" style="font-family:${BODY};font-weight:800;font-size:40px;line-height:1.1;letter-spacing:0.08em;font-variant-numeric:tabular-nums;color:${c.ink};"><span>${first}</span><span style="padding-left:0.35em;">${last}</span></span>
</td></tr>
</table>
<p class="tw-muted" style="margin:0 0 16px;font-size:15px;line-height:1.5;color:${c.muted};">The link and the code work for 15 minutes, once. If you did not ask to sign in, ignore this mail: nothing happens without it.</p>
<p class="tw-muted" style="margin:0 0 20px;font-size:14px;line-height:1.5;color:${c.muted};word-break:break-all;">If the button does not work, open this link: <a class="tw-link" href="${href}" style="color:${c.muted};text-decoration:underline;">${href}</a></p>
</td></tr>
</table>
<p class="tw-muted" style="margin:28px 0 0;font-family:${BODY};font-size:14px;line-height:1.5;color:${c.muted};">Throwing Wood &middot; <a class="tw-link" href="https://throwingwood.com" style="color:${c.muted};text-decoration:underline;">throwingwood.com</a></p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>
`;
  return { subject, text, html };
}
