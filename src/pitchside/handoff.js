// Keep the match and any live connection in their original tab. The new tab
// consumes its own private copy of the score before it starts the reader.
export const STATS_PATH = "/pitchside/stats/";
const scoreKey = "kubb:pitchside:incoming";

export function openScore(text) {
  const tab = window.open("about:blank", "_blank");
  if (!tab) throw new Error("The browser blocked the stats tab.");
  try {
    tab.opener = null;
    // A newly opened same-origin tab can inherit a copy of the game tab’s storage.
    tab.sessionStorage.clear();
    tab.sessionStorage.setItem(scoreKey, text);
    const link = tab.document.createElement("a");
    link.href = new URL(STATS_PATH, window.location.origin).href;
    link.referrerPolicy = "no-referrer";
    tab.document.body.append(link);
    link.click();
  } catch (error) {
    tab.close();
    throw error;
  }
}

export function takeScore() {
  const text = sessionStorage.getItem(scoreKey);
  sessionStorage.removeItem(scoreKey);
  return text;
}
