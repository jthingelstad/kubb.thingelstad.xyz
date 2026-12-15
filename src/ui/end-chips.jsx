// The end card's chips row (web 3.1.3; the MEnd board) as a Preact component
// (docs/CLIENT.md "Preact"): the chip's picture, what this match paid and the balance
// after. src/ui/end-card.js puts it in the h()-built card through the bridge's
// element() and renders it again when the api's answer comes (setChips):
//
//   <div class="end-chips" data-test="end-chips">
//     <img class="end-chip-art"> <b class="end-chips-paid">+40 chips</b>
//     <span class="end-chips-balance">1,240</span></div>
//
// paid: null hides the row (nothing known, or nothing paid).

export const CHIP_ART = "/art/emotes/chips/counter.png";

const count = (n) => Number(n || 0).toLocaleString("en-US");
export const CHIPS_TEXT = {
  paid: (n) => `+${count(n)} chips`,
  balance: count,
};

export function EndChips({ paid = null }) {
  const on = !!paid && paid.amount > 0;
  return (
    <div class="end-chips" data-test="end-chips" hidden={!on}>
      {on ? (
        <>
          <img
            class="end-chip-art"
            src={CHIP_ART}
            alt=""
            width="40"
            height="40"
          />
          <b class="end-chips-paid" data-test="end-chips-paid">
            {CHIPS_TEXT.paid(paid.amount)}
          </b>
          <span class="end-chips-balance" data-test="end-chips-balance">
            {CHIPS_TEXT.balance(paid.balance)}
          </span>
        </>
      ) : null}
    </div>
  );
}
