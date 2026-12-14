// `node --import ./tools/jsx-register.mjs`: Node loads .jsx modules (tools/jsx.mjs).
// tools/check.mjs runs every test with it; to run one test by hand:
//
//   node --import ./tools/jsx-register.mjs --test tests/ui/preact.test.mjs
import { registerJsx } from "./jsx.mjs";

registerJsx();
