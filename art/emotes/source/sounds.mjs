// One short score per motion. All offsets are in ms from the first APNG frame.
// Keep the most recognizable hit on the drawn contact, then leave space.
// Helpers are built in tools/sound-studio.mjs. Pitch paths are in Hz.
export function score(id, desk) {
  const {
    hit,
    tone,
    voice: v,
    plink: p,
    pop,
    crunch,
    glint,
    laugh,
    kiss,
    thump,
    finish,
    rand,
  } = desk;
  const tick = (t, f = 620, g = 0.4) => {
    hit(t, 2, 1.62, g);
    p(t, f, g * 0.53, 118);
  };
  const gulp = (t) => {
    v(t, 157, "uum", [238, 176, 131], 0.29);
    pop(t + 107, 255, 0.61, 153);
    hit(t + 136, 5, 0.84, 0.29);
  };
  const risingVowel = (t, d = 248, f = 318) => {
    v(t + 31, d * 0.85, "aei", [f * 0.68, f, f * 1.48], 0.39, 0.01);
  };
  const fallingVowel = (t, d = 490) => {
    v(t, d * 0.75, "aou", [302, 237, 154, 124], 0.35);
  };
  const tumble = (t, g = 0.72) => {
    thump(t, g);
    hit(t + 135, 7, 0.91, g * 0.58);
    hit(t + 225, 9, 1.15, g * 0.34);
  };
  const bells = (t, notes, dt = 98, g = 0.35) =>
    notes.forEach((f, i) => p(t + i * dt, f, g, 342, true));
  const rattle = (t, count, dt = 66, g = 0.4) => {
    for (let i = 0; i < count; i++)
      hit(
        t + i * dt,
        1 + ((i * 5) % 9),
        0.82 + rand() * 0.54,
        g * (0.48 + 0.52 * rand()),
      );
  };
  const clap = (t) => {
    hit(t, 3, 1.02, 0.58);
    hit(t + 14, 6, 1.44, 0.31);
  };
  const spin = (t, d, f = 720, g = 0.5) => {
    tone(
      t + 8,
      d - 12,
      [f * 0.56, f * 0.92, f * 0.78, f * 0.38],
      g * 0.25,
      "round",
      0.085,
    );
  };
  switch (id) {
    case "crying-baton":
      // A small whimper, a big wavering sob and a wet hiccup.
      v(108, 183, "im", [310, 475, 392], 0.35, 0.07);
      v(
        305,
        951,
        "uaaaeo",
        [269, 453, 472, 425, 375, 344, 251, 189],
        0.83,
        0.087,
      );
      pop(348, 833, 0.22);
      pop(453, 1020, 0.19);
      pop(1080, 609, 0.34, 128);
      pop(1210, 789, 0.41);
      pop(1460, 424, 0.28);
      v(1655, 339, "emu", [354, 458, 276, 210], 0.41, 0.09);
      break;
    case "side-eye-king":
      hit(355, 2, 0.74, 0.29);
      v(391, 449, "mmu", [138, 131, 164, 239], 0.54, 0.012);
      tick(776, 466, 0.32);
      v(1270, 266, "umm", [190, 147, 114], 0.45, 0.009);
      return finish(0.84);
    case "laughing-kubb":
      for (const [t, f, g, d] of [
        [171, 207, 0.46, 164],
        [415, 243, 0.72, 198],
        [770, 265, 0.83, 392],
        [1440, 181, 0.43, 192],
      ])
        laugh(t, f, g, d);
      for (const t of [410, 710, 1350, 1870]) hit(t, 4, 0.89, 0.25);
      break;
    case "my-bad":
      v(184, 305, "ou", [228, 335, 210], 0.45);
      rattle(392, 5, 96, 0.33);
      p(1165, 332, 0.21, 190);
      p(1370, 395, 0.26, 202);
      v(1720, 283, "emm", [235, 197, 149], 0.56, 0.03);
      break;
    case "crown-tip":
      hit(678, 2, 0.81, 0.48);
      p(761, 393, 0.32, 327);
      p(1095, 587, 0.27, 229);
      glint(1360, 1175, 0.42);
      break;
    case "pitch-wave":
      tick(342);
      pop(528, 341, 0.51);
      v(649, 495, "aei", [249, 413, 454, 368], 0.53);
      break;
    case "close-one":
      risingVowel(292, 280);
      tone(530, 598, [261, 370, 390, 413], 0.29, "reed", 0.04);
      hit(1575, 5, 1.14, 0.58);
      fallingVowel(1660, 444);
      break;
    case "heartwood":
      p(460, 523, 0.27);
      p(773, 660, 0.33);
      kiss(988);
      pop(1270, 781, 0.28);
      pop(1560, 982, 0.18);
      break;
    case "popcorn-kubb":
      crunch(229, 0.28, 6, 76);
      pop(421, 461, 0.42, 97);
      crunch(538, 0.39, 8, 65);
      pop(783, 470, 0.82, 140);
      tone(
        799,
        527,
        [571, 812, 1015, 1087, 991, 745, 474],
        0.18,
        "round",
        0.009,
      );
      pop(1342, 265, 0.72, 106);
      crunch(1378, 0.59, 13, 93);
      crunch(1618, 0.49, 10, 78);
      gulp(1834);
      break;
    case "on-fire":
      thump(1260, 0.59);
      v(1800, 202, "ou", [180, 244, 172], 0.23);
      break;
    case "steaming-kubb":
      rattle(210, 8, 55, 0.29);
      v(230, 592, "mmee", [142, 184, 211, 228], 0.48, 0.079);
      for (const t of [801, 1220]) {
        tone(t + 30, 365, [840, 1178, 1090], 0.16, "whistle", 0.025);
      }
      break;
    case "head-in-sand":
      thump(682, 0.67);
      crunch(686, 0.43, 32, 368);
      pop(1620, 422, 0.36);
      tick(1986, 991, 0.32);
      break;
    case "wood-on-wood":
      hit(622, 1, 0.92, 0.92);
      hit(647, 7, 1.35, 0.73);
      for (const t of [943, 1242, 1480]) {
        laugh(t, 203, 0.4);
        laugh(t + 85, 310, 0.31, 178);
      }
      break;
    case "youve-got-this":
      v(135, 368, "mmu", [183, 139], 0.42);
      hit(745, 5, 0.92, 0.51);
      hit(953, 8, 1.23, 0.39);
      v(1110, 386, "mao", [172, 250, 219], 0.44);
      bells(1450, [392, 493.88, 587.33], 107, 0.23);
      break;
    case "kubb-gasp":
      pop(311, 585, 0.63);
      pop(382, 830, 0.58);
      risingVowel(485, 425, 370);
      hit(1054, 3, 0.55, 0.68);
      v(1121, 445, "ooo", [221, 169, 119], 0.46);
      break;
    case "no-pressure":
      for (const t of [115, 511, 846]) {
        thump(t, 0.34);
        thump(t + 103, 0.18);
      }
      tone(1030, 471, [388, 484, 571], 0.18, "round", 0.064);
      pop(1510, 341, 0.56, 191);
      gulp(1780);
      break;
    case "phew":
      v(366, 368, "mm", [202, 273], 0.32);
      fallingVowel(835, 861);
      tone(861, 586, [586, 430, 318, 260], 0.18);
      tick(1830, 489, 0.22);
      return finish(0.87);
    case "thinking-kubb":
      v(210, 421, "mmm", [161, 169, 212], 0.38);
      hit(565, 3, 1.15, 0.31);
      p(917, 440, 0.38);
      p(1160, 659, 0.45);
      v(1470, 352, "um", [232, 200, 285], 0.44);
      break;
    case "pixel-meltdown":
      for (let i = 0; i < 12; i++)
        tone(161 + i * 56, 47, [187 + i * i * 3, 217 + i * i * 3], 0.3, "reed");
      for (let i = 0; i < 14; i++) {
        const f = 130 + rand() * 1160;
        tone(790 + i * 33, 31, [f, f], 0.32, "brass");
      }
      thump(1508, 0.61);
      tone(1694, 80, [329, 329], 0.22);
      tone(1810, 213, [164, 81], 0.32);
      break;
    case "still-sliding":
      hit(233, 1, 1.21, 0.39);
      tone(308, 852, [530, 858, 953, 624, 272], 0.28, "whistle");
      v(643, 543, "ao", [368, 450, 291, 150], 0.45);
      thump(1190, 0.51);
      crunch(1192, 0.41, 17, 215);
      pop(1773, 650, 0.31);
      break;
    case "sawdust-sneeze":
      risingVowel(541, 210);
      v(793, 310, "aeu", [315, 505, 310, 153], 0.74);
      crunch(980, 0.33, 17, 140);
      v(1658, 182, "iu", [500, 248], 0.4);
      break;
    case "still-standing":
      spin(95, 433);
      hit(513, 1, 0.73, 0.95);
      hit(597, 8, 1.37, 0.37);
      tick(1265, 390, 0.44);
      glint(1470, 1109);
      break;
    case "big-stretch":
      v(405, 989, "uoaau", [152, 227, 326, 291, 180, 114], 0.61, 0.032);
      v(1586, 404, "mm", [124, 142, 99], 0.26, 0.087);
      break;
    case "wood-chipper":
      tone(302, 735, [85, 129, 94, 70], 0.32, "reed", 0.05);
      rattle(491, 12, 47, 0.54);
      crunch(607, 0.44, 30, 480);
      gulp(831);
      thump(1050, 0.76);
      v(1060, 447, "uoa", [156, 200, 125, 78], 0.61, 0.119);
      crunch(1130, 0.53, 30, 518);
      p(1831, 630, 0.23, 144);
      break;
    case "king-of-the-woods":
      crunch(636, 0.47, 17, 197);
      pop(835, 331, 0.66, 158);
      bells(891, [391.995, 493.88, 587.33, 783.99], 72, 0.33);
      glint(1161, 1046, 0.22);
      tick(1541, 462, 0.26);
      v(1710, 226, "em", [217, 157], 0.29);
      break;
    case "double-take":
      tick(229, 587);
      tick(449, 784);
      pop(796, 332, 0.56);
      pop(840, 466, 0.51);
      v(848, 363, "ua", [186, 337, 300], 0.48);
      v(883, 339, "oa", [280, 449, 392], 0.4);
      hit(1391, 4, 0.94, 0.62);
      hit(1415, 7, 1.31, 0.47);
      break;
    case "mind-the-king":
      spin(56, 437, 838);
      hit(495, 8, 1.17, 0.51);
      p(503, 978, 0.69, 584, true);
      p(527, 1246, 0.26, 643, true);
      v(1258, 481, "mmm", [146, 128, 119], 0.46, 0.041);
      break;
    case "kubb-sandwich":
      hit(364, 6, 0.9, 0.52);
      hit(569, 3, 1.2, 0.48);
      tone(567, 501, [260, 358, 467, 572], 0.36, "reed", 0.046);
      pop(1082, 314, 0.86, 193);
      v(1120, 421, "ai", [316, 506, 643], 0.36);
      tumble(1678, 0.38);
      break;
    case "under-review":
      hit(293, 4, 1.1, 0.36);
      tick(561, 423);
      pop(698, 435, 0.42);
      tone(737, 531, [357, 718, 565, 750], 0.2, "round", 0.018);
      v(1473, 509, "mmm", [161, 208, 142], 0.59, 0.015);
      break;
    case "timber":
      rattle(480, 7, 68, 0.29);
      tone(527, 558, [704, 610, 404, 168], 0.27);
      tumble(1110, 0.88);
      crunch(1132, 0.36, 18, 396);
      bells(1550, [831, 659, 932], 113, 0.21);
      break;
    case "splinter":
      tick(407, 1318, 0.53);
      risingVowel(518, 187, 380);
      v(704, 757, "aaeeu", [345, 599, 513, 496, 262], 0.76, 0.064);
      v(1745, 324, "mm", [239, 168], 0.32, 0.06);
      break;
    case "rally-clap":
      clap(540);
      clap(1377);
      break;
    case "blame-the-wind":
      spin(445, 936, 620, 0.34);
      v(920, 613, "oaie", [176, 281, 501, 330], 0.56, 0.077);
      break;
    case "cheese-grin":
      glint(752, 1110, 0.4);
      p(961, 1661, 0.21, 340, true);
      pop(1384, 713, 0.72);
      tick(1611, 1070, 0.46);
      tick(1755, 957, 0.31);
      tick(1840, 881, 0.21);
      break;
    case "ready":
      hit(418, 1, 1.4, 0.42);
      v(556, 254, "mm", [135, 188], 0.4);
      hit(955, 3, 0.98, 0.43);
      hit(1282, 7, 1.07, 0.51);
      p(1613, 392, 0.29);
      break;
    case "king-shot":
      spin(46, 408);
      hit(454, 7, 0.76, 0.8);
      p(479, 392, 0.37, 417, true);
      tone(610, 561, [254, 228, 295, 149], 0.26, "round", 0.13);
      tumble(1210);
      bells(1420, [989, 1318, 1109, 1480], 128, 0.26);
      break;
    case "chefs-kiss":
      tick(369, 833, 0.22);
      kiss(971);
      bells(1292, [783.99, 987.77, 1174.66], 94, 0.22);
      break;
    case "missed-me":
      spin(46, 411, 734, 0.65);
      hit(415, 3, 0.81, 0.32);
      v(859, 217, "mm", [219, 260], 0.29);
      for (let i = 0; i < 13; i++)
        tone(1284 + 39 * i, 32, [241 - i * 6, 116 - i * 3], 0.49, "brass");
      pop(1835, 403, 0.36);
      break;
    case "last-baton":
      for (let i = 0; i < 5; i++) {
        const t = 90 + i * 158;
        hit(t, i + 1, 1.08 + 0.084 * i, 0.38);
      }
      tick(1036, 288, 0.74);
      v(1180, 203, "iu", [308, 211], 0.27);
      pop(1602, 600, 0.27);
      gulp(1773);
      break;
    case "cant-watch":
      risingVowel(93, 197);
      hit(384, 7, 0.85, 0.47);
      hit(412, 4, 0.96, 0.42);
      tone(913, 369, [430, 648, 780], 0.19, "round", 0.043);
      v(972, 379, "mu", [208, 349, 293], 0.35);
      hit(1570, 1, 1.03, 0.67);
      break;
    case "pretty-please":
      hit(331, 2, 1.33, 0.34);
      v(379, 754, "uuii", [239, 308, 335, 452, 486], 0.58, 0.045);
      p(1280, 660, 0.27, 410);
      pop(1668, 548, 0.43, 158);
      v(1786, 225, "mm", [387, 295], 0.33, 0.062);
      break;
    case "tiny-violin":
      for (const [t, d, notes] of [
        [244, 397, [489, 524, 519]],
        [610, 350, [524, 494, 490]],
        [938, 274, [489, 465, 462]],
        [1198, 716, [455, 440, 437, 420, 378]],
      ])
        tone(t, d, notes, 0.39, "bow", 0.021);
      tick(1942, 621, 0.15);
      break;
    case "wrong-end":
      spin(129, 844, 767);
      v(646, 292, "ao", [249, 447, 203], 0.37);
      thump(995, 0.87);
      hit(1015, 4, 0.68, 0.64);
      bells(1166, [1174, 880, 1046, 784], 186, 0.24);
      break;
    case "two-for-one":
      spin(75, 506);
      hit(568, 2, 0.93, 0.74);
      hit(653, 5, 1.19, 0.81);
      thump(932, 0.39);
      thump(1040, 0.42);
      bells(1233, [523.25, 784], 182, 0.4);
      glint(1402, 1046, 0.19);
      break;
    case "happy-dance":
      for (const [i, f] of [
        392, 493.88, 587.33, 784, 659.25, 587.33, 784, 987.77,
      ].entries()) {
        const t = 209 + i * 206;
        p(t, f, i % 2 ? 0.37 : 0.54, 229);
        hit(t, i + 1, i % 2 ? 1.41 : 0.95, 0.29);
      }
      laugh(1010, 310, 0.41, 205);
      glint(1812, 1174, 0.19);
      break;
    case "hang-on":
      hit(574, 7, 0.91, 0.74);
      hit(708, 6, 1.01, 0.75);
      v(800, 502, "ou", [238, 398, 254, 188], 0.55);
      break;
    case "kubberwheel":
      thump(465, 0.67);
      hit(465, 8, 1.08, 0.6);
      tone(488, 677, [466, 743, 834, 797, 639, 258], 0.2, "round", 0.049);
      tumble(1190, 0.75);
      hit(1706, 9, 1.32, 0.22);
      glint(1770, 932, 0.23);
      break;
    case "mic-drop":
      tick(812, 403, 0.35);
      glint(1050, 1130, 0.21);
      thump(1340, 0.95);
      hit(1345, 6, 0.69, 0.59);
      tone(1351, 225, [93, 81, 68], 0.56);
      hit(1610, 2, 0.88, 0.39);
      hit(1792, 7, 1.19, 0.17);
      break;
    case "heartbreak":
      bells(205, [523, 659, 784], 168, 0.28);
      hit(879, 5, 1.31, 0.83);
      crunch(876, 0.63, 17, 140);
      p(897, 482, 0.34, 288);
      p(910, 509, 0.25, 330);
      v(1042, 811, "oaau", [312, 477, 385, 248, 148], 0.61, 0.071);
      break;
    case "thundercloud":
      tone(338, 734, [133, 89], 0.17, "reed", 0.065);
      clap(1205);
      thump(1218, 0.98);
      rattle(1304, 5, 58, 0.33);
      tick(1700, 957, 0.23);
      tick(1929, 853, 0.28);
      break;
    case "cold-snap":
      rattle(159, 16, 71, 0.42);
      v(396, 835, "iiuu", [281, 393, 269, 395], 0.32, 0.118);
      risingVowel(1187, 219, 378);
      v(1347, 274, "aeu", [340, 493, 160], 0.62);
      crunch(1511, 0.29, 18, 253);
      glint(1930, 1053, 0.21);
      break;
    case "jackpot":
      p(199, 785, 0.51, 358, true);
      p(418, 1050, 0.52, 399, true);
      bells(698, [523, 659, 784, 1046, 1318, 1568], 87, 0.36);
      for (let i = 0; i < 22; i++) {
        const t = 1014 + rand() * 959;
        p(t, 620 + rand() * 1270, 0.12 + rand() * 0.14, 166, true);
        hit(t, 1 + (i % 9), 1.63, 0.12);
      }
      laugh(1443, 268, 0.33, 190);
      laugh(1697, 307, 0.33, 214);
      break;
    case "pack-it-in":
      thump(793, 0.57);
      pop(1260, 414, 0.37);
      v(1330, 261, "mu", [176, 269], 0.36);
      hit(1750, 5, 0.68, 0.59);
      break;
    case "run-it-back":
      spin(43, 736, 668);
      spin(162, 594, 929, 0.31);
      hit(774, 4, 1.07, 0.9);
      hit(795, 6, 0.87, 0.56);
      tone(948, 830, [293, 490, 689, 794, 630, 460, 594], 0.21, "round", 0.01);
      laugh(1670, 259, 0.45, 223);
      break;
    case "tea-time":
      p(546, 949, 0.29, 328, true);
      hit(658, 8, 0.99, 0.22);
      tone(799, 531, [431, 525, 666, 729], 0.13, "round", 0.07);
      for (let i = 0; i < 9; i++)
        pop(815 + i * 59, 342 + rand() * 262, 0.19, 67);
      gulp(1443);
      v(1705, 336, "mm", [172, 220, 143], 0.43);
      p(1849, 1081, 0.21, 278, true);
      break;
    case "red-card":
      risingVowel(173, 232, 224);
      tone(394, 488, [1153, 1568, 1552, 1529, 1322], 0.23, "whistle", 0.013);
      hit(1110, 5, 1.5, 0.54);
      v(1292, 350, "aae", [224, 305, 145], 0.38);
      return finish(0.8);
    case "nailed-it":
      for (const [t, f] of [
        [650, 541],
        [1320, 799],
      ]) {
        thump(t, 0.74);
        hit(t, 2, 1.12, 0.87);
        p(t + 6, f, 0.37, 241, true);
      }
      v(1543, 452, "mmm", [199, 137, 166], 0.49, 0.061);
      break;
    case "truce":
      hit(206, 2, 0.85, 0.34);
      hit(452, 5, 1.27, 0.32);
      v(510, 419, "om", [182, 143], 0.31);
      hit(1052, 7, 0.75, 0.47);
      v(1100, 581, "aum", [245, 324, 211], 0.39);
      v(1147, 476, "aum", [184, 243, 157], 0.32);
      bells(1395, [392, 494, 587], 151, 0.21);
      break;
    case "crowd-goes-wild":
      hit(254, 3, 0.94, 0.49);
      hit(475, 6, 0.84, 0.56);
      for (let i = 0; i < 13; i++) {
        const f = 169 + rand() * 240;
        v(
          574 + rand() * 276,
          787 + rand() * 461,
          "uaai",
          [f * 0.68, f * 1.38, f * 1.25, f],
          0.13,
          0.04,
        );
      }
      for (const t of [896, 1069, 1264, 1448, 1668, 1853]) clap(t);
      break;
    case "group-hug":
      spin(46, 714);
      hit(757, 3, 0.91, 0.66);
      hit(809, 6, 1.14, 0.58);
      thump(851, 0.41);
      for (const [i, f] of [196, 247, 293.66].entries())
        v(967 + 57 * i, 552, "aoom", [f * 0.8, f * 1.14, f], 0.32);
      pop(1212, 556, 0.26);
      pop(1596, 721, 0.34);
      laugh(1633, 243, 0.28);
      break;
    case "bad-bounce":
      spin(16, 506, 576);
      thump(535, 0.74);
      glint(682, 1046, 0.36);
      hit(893, 2, 1.31, 0.69);
      tone(908, 548, [416, 712, 569, 184], 0.28);
      v(1030, 446, "ao", [234, 459, 148], 0.43);
      thump(1478, 0.59);
      break;
    case "out-twice":
      for (const [i, t] of [590, 1590].entries()) {
        spin(t - 531, 499, 718 + i * 77);
        hit(t, 6, 0.93, 0.61);
        tone(t + 15, 214, [236 - i * 32, 164 - i * 41], 0.34, "reed", 0.036);
      }
      v(1710, 453, "aau", [423, 353, 166], 0.51, 0.072);
      pop(2050, 680, 0.27);
      break;
    case "dead-stop":
      spin(60, 765);
      hit(847, 1, 0.76, 0.76);
      thump(851, 0.83);
      tick(1091, 429, 0.23);
      tick(1232, 509, 0.17);
      glint(1449, 1164, 0.37);
      break;
    case "inkast":
      spin(42, 563, 576);
      hit(620, 3, 0.84, 0.84);
      hit(658, 7, 1.15, 0.59);
      hit(1036, 5, 0.86, 0.45);
      v(1174, 283, "um", [163, 238], 0.42);
      laugh(1724, 220, 0.35, 185);
      break;
    case "nice-raise":
      hit(222, 2, 0.84, 0.42);
      tone(314, 770, [168, 226, 288, 345, 433], 0.23, "reed", 0.027);
      hit(1080, 5, 0.9, 0.7);
      glint(1482, 979, 0.29);
      fallingVowel(1590, 446);
      break;
    case "soul-left":
      risingVowel(144, 189);
      thump(739, 0.85);
      v(832, 1141, "uooi", [246, 467, 493, 629, 554], 0.39, 0.046);
      glint(1140, 791, 0.18);
      glint(1552, 1047, 0.17);
      risingVowel(1815, 239, 441);
      break;
    // All six flags share the pole tap. The bearer supplies the personality.
    case "flag-se":
    case "flag-us":
    case "flag-be":
    case "flag-ch":
    case "flag-de":
    case "flag-cz":
      hit(444, 6, 1.08, 0.45);
      if (id === "flag-se") {
        p(440, 523, 0.36);
        glint(780, 1047, 0.31);
        laugh(1269, 277, 0.36, 165);
      }
      if (id === "flag-us") {
        v(478, 908, "uaei", [218, 438, 416, 317], 0.65, 0.042);
        clap(1470);
        clap(1718);
      }
      if (id === "flag-be") {
        hit(615, 2, 0.78, 0.42);
        bells(754, [294, 370, 440, 587], 149, 0.39);
        laugh(1456, 182, 0.36);
      }
      if (id === "flag-ch") {
        pop(581, 673, 0.36);
        kiss(1190);
      }
      if (id === "flag-de") {
        thump(751, 0.75);
        hit(765, 5, 1.09, 0.43);
        bells(971, [392, 494, 784], 149, 0.36);
        glint(1506, 987, 0.2);
      }
      if (id === "flag-cz") {
        pop(448, 329, 0.46);
        glint(870, 1109, 0.38);
        glint(1223, 1320, 0.27);
        p(1669, 882, 0.24);
      }
      break;
    default:
      throw new Error("Missing emote score for " + id);
  }
  // Balance a few outliers after listening alongside the full reel.
  const trimDb = {
    "mic-drop": 3,
    "flag-de": 2.5,
    thundercloud: 2.5,
    "dead-stop": 2,
    "wrong-end": 1.6,
    "happy-dance": 1.5,
    "king-shot": 1.5,
    "steaming-kubb": -3.8,
    "tiny-violin": -2.7,
    "crowd-goes-wild": -1.7,
    "flag-cz": -1,
    "flag-be": -1,
  };
  return finish(10 ** ((trimDb[id] ?? 0) / 20));
}
