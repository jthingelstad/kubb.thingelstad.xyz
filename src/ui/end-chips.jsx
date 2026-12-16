// The end card's chips row (web 3.1.8; the MEnd board) as a Preact component
// (docs/CLIENT.md "Preact"): the chip's picture, what this match paid and the balance
// after. src/ui/end-card.js puts it in the h()-built card through the bridge's
// element() and renders it again when the api's answer comes (setChips):
//
//   <div class="end-chips" data-test="end-chips">
//     <img class="end-chip-art"> <b class="end-chips-paid">+40 chips</b>
//     <span class="end-chips-balance">1,240</span></div>
//
// paid: null hides the row (nothing known, or nothing paid).

import { CountUp } from "./look/count-up.jsx";

export const CHIP_ART = "/art/emotes/chips/counter.png";

const count = (n) => Number(n || 0).toLocaleString("en-US");
export const CHIPS_TEXT = {
  paid: (n) => `+${count(n)} chips`,
  balance: count,
};

// Only the receipt returned with this recording can identify its payment.
export function matchPayment(reward) {
  if (
    !Number.isSafeInteger(reward?.amount) ||
    reward.amount <= 0 ||
    !Number.isSafeInteger(reward.balance) ||
    reward.balance < 0
  )
    return null;
  return { amount: reward.amount, balance: reward.balance };
}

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
          <CountUp
            cls="end-chips-balance"
            test="end-chips-balance"
            value={paid.balance}
            from={paid.balance - paid.amount}
            format={CHIPS_TEXT.balance}
          />
        </>
      ) : null}
    </div>
  );
}
