/** Offline canvas renderer for emote artwork. The game consumes the exported PNGs. */
(() => {
  const ink = "#211a12";
  const pale = "#f2d39d";
  const wood = "#b8894f";
  const clamp = (x) => Math.max(0, Math.min(1, x));
  const ease = (x) => {
    const t = clamp(x);
    return t * t * (3 - 2 * t);
  };
  const mix = (a, b, u) => a + (b - a) * u;
  const deg = (x) => (x * Math.PI) / 180;
  function frame(keys, time, fallback = [0, 0, 1, 0, 1, 1]) {
    const complete = (key) => fallback.map((v, i) => key[i + 1] ?? v);
    if (time <= keys[0][0]) return complete(keys[0]);
    const next = keys.findIndex((key) => time <= key[0]);
    if (next < 0) return complete(keys.at(-1));
    const a = keys[next - 1],
      b = keys[next];
    const u = ease((time - a[0]) / (b[0] - a[0]));
    const target = complete(b);
    return complete(a).map((v, i) => mix(v, target[i], u));
  }
  function ellipse(c, x, y, rx, ry, fill, stroke, width = 3) {
    c.beginPath();
    c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    c.fillStyle = fill;
    c.fill();
    if (stroke) {
      c.strokeStyle = stroke;
      c.lineWidth = width;
      c.stroke();
    }
  }
  function line(c, points, color = ink, width = 4) {
    c.beginPath();
    c.moveTo(...points[0]);
    for (const p of points.slice(1)) c.lineTo(...p);
    c.strokeStyle = color;
    c.lineWidth = width;
    c.lineCap = "round";
    c.lineJoin = "round";
    c.stroke();
  }
  function poly(c, points, fill, stroke = ink, width = 3) {
    c.beginPath();
    c.moveTo(...points[0]);
    for (const p of points.slice(1)) c.lineTo(...p);
    c.closePath();
    c.fillStyle = fill;
    c.fill();
    if (stroke) {
      c.strokeStyle = stroke;
      c.lineWidth = width;
      c.lineJoin = "round";
      c.stroke();
    }
  }
  function rounded(c, x, y, w, h, r, fill, stroke, width = 3) {
    c.beginPath();
    c.roundRect(x, y, w, h, r);
    c.fillStyle = fill;
    c.fill();
    if (stroke) {
      c.strokeStyle = stroke;
      c.lineWidth = width;
      c.stroke();
    }
  }
  const palette = {
    sweden: ["#16688e", "#efc649", "#f7d66a"],
    minnesota: ["#507ca5", "#8dc1d7", "#f0f5ed"],
    warm: ["#d5866c", "#9a492e", "#f0c08e"],
  };
  const shapes = {
    // Props are drawn in the same 100-unit local coordinates as the wood pieces.
    lips(c) {
      filled(
        c,
        "M-64 -55 Q-12 -102 0 -76 Q19 -103 63 -55 Q-2 19 -64 -55Z",
        "#ef4940",
        ink,
        5,
      );
      filled(c, "M-54 -54 Q-24 -61 0 -54 Q32 -62 53 -55 Q0 -32 -54 -54Z", ink);
      arc(c, -12, -31, 13, 5, "#ffa288", 6);
    },
    pinch(c) {
      filled(
        c,
        "M-20 -4 L-29 -32 L-51 -62 Q-55 -76 -41 -74 L-33 -88 Q-25 -93 -17 -89 Q-13 -101 -1 -96 L24 -65 L37 -72 Q53 -73 43 -56 L26 -19 L19 -5Z",
        "#f7bb58",
        ink,
        5,
      );
      line(
        c,
        [
          [-38, -74],
          [-20, -55],
        ],
        ink,
        4,
      );
      line(
        c,
        [
          [-16, -87],
          [1, -66],
        ],
        ink,
        4,
      );
      arc(c, 13, -45, 12, -12, ink, 4);
      rounded(c, -25, -22, 49, 19, 5, "#ef6643", ink, 4);
    },
    victory(c) {
      filled(
        c,
        "M-26 -4 L-34 -39 Q-40 -55 -23 -52 L-33 -87 Q-32 -103 -20 -96 L-3 -57 L11 -93 Q21 -108 29 -94 L17 -56 Q32 -59 30 -45 L36 -38 L26 -6Z",
        "#ffcb63",
        ink,
        5,
      );
      filled(
        c,
        "M-28 -46 Q-8 -55 4 -39 Q9 -28 -15 -32 L-5 -24",
        "#ffca61",
        ink,
        4,
      );
      line(
        c,
        [
          [15, -52],
          [13, -37],
        ],
        ink,
        4,
      );
      rounded(c, -28, -17, 55, 16, 4, "#ee6746", ink, 4);
    },
    note(c, o) {
      ellipse(c, -22, -20, 25, 18, o.fill, ink, 6);
      filled(
        c,
        "M-8 -26 L-8 -93 Q35 -93 40 -50 L6 -65 L6 -21Z",
        o.fill,
        ink,
        6,
      );
    },
    violin(c) {
      rounded(c, -6, -92, 12, 68, 3, "#8b4b25", ink, 4);
      rounded(c, -10, -98, 20, 14, 5, "#d9903d", ink, 4);
      filled(
        c,
        "M-19 -38 C-37 -63 -9 -73 0 -63 C12 -73 32 -59 18 -39 C16 -31 33 -36 29 -16 Q27 6 0 -3 Q-28 5 -29 -15 Q-32 -32 -19 -38Z",
        "#dc702b",
        ink,
        4,
      );
      line(
        c,
        [
          [0, -85],
          [0, -16],
        ],
        ink,
        5,
      );
      line(
        c,
        [
          [-11, -31],
          [11, -31],
        ],
        cream,
        4,
      );
      for (const s of [-1, 1]) ellipse(c, s * 15, -21, 3, 6, ink);
    },
    bow(c) {
      line(
        c,
        [
          [-4, -6],
          [-4, -92],
          [4, -96],
          [4, -6],
        ],
        ink,
        6,
      );
      line(
        c,
        [
          [3, -90],
          [3, -9],
        ],
        cream,
        4,
      );
    },
    spotlight(c) {
      const beam = c.createLinearGradient(0, -98, 0, 0);
      beam.addColorStop(0, "#ffda36e6");
      beam.addColorStop(1, "#ffdc4c33");
      poly(
        c,
        [
          [-8, -96],
          [9, -96],
          [43, -8],
          [-43, -8],
        ],
        beam,
        null,
      );
      ellipse(c, 0, -8, 43, 7, "#f6c54191");
      rounded(c, -13, -100, 26, 10, 3, ink);
    },
    mic(c) {
      poly(
        c,
        [
          [-14, -56],
          [13, -56],
          [7, -3],
          [-7, -3],
        ],
        "#465461",
        ink,
        5,
      );
      ellipse(c, 0, -73, 26, 25, "#8794a0", ink, 5);
      for (let j = -1; j <= 1; j++)
        line(
          c,
          [
            [j * 10 + 5, -88],
            [j * 10 - 4, -65],
          ],
          "#4f5969",
          3.5,
        );
      line(
        c,
        [
          [-23, -80],
          [20, -66],
        ],
        ink,
        4,
      );
      line(
        c,
        [
          [-9, -45],
          [10, -45],
        ],
        "#ff7351",
        6,
      );
    },
    halfHeart(c) {
      filled(
        c,
        "M0 -82 C-18 -110 -56 -86 -43 -55 Q-40 -41 0 -7 L-9 -42 L5 -50 L-11 -61Z",
        "#eb4c43",
        ink,
        4,
      );
      arc(c, -27, -74, 8, -13, "#ffb599", 5);
    },
    storm(c) {
      filled(
        c,
        "M-46 -18 C-93 -23 -75 -69 -45 -67 C-36 -101 13 -105 20 -74 Q53 -88 56 -54 C92 -48 75 -10 51 -16 Q21 -7 8 -14 Q-8 -4 -46 -18Z",
        "#606988",
        ink,
        5,
      );
      arc(c, -14, -68, 21, -26, "#afb9d5", 6);
    },
    bolt(c) {
      poly(
        c,
        [
          [-8, -98],
          [28, -97],
          [5, -60],
          [29, -60],
          [-19, -3],
          [-8, -46],
          [-30, -46],
        ],
        "#ffdd32",
        ink,
        5,
      );
    },
    cap(c) {
      filled(
        c,
        "M-56 -35 Q-60 -72 -32 -76 Q-21 -107 10 -89 Q42 -95 48 -64 Q65 -51 57 -24 L40 -19 L33 -1 L21 -28 Q3 -13 -9 -25 L-23 -8 L-30 -25 Q-54 -18 -56 -35Z",
        "#e6faff",
        ink,
        5,
      );
      arc(c, 3, -35, 14, 7, "#82cee9", 6);
    },
    handle(c) {
      arc(c, 0, -58, 48, -69, ink, 16);
      arc(c, 0, -58, 48, -69, "#97512b", 7);
    },
    kit(c) {
      rounded(c, -92, -71, 184, 67, 20, "#a94c2f", ink, 5);
      ellipse(c, 0, -67, 83, 12, "#442918", ink, 4);
      rounded(c, -35, -43, 70, 33, 6, "#f1b453", ink, 4);
      for (const s of [-1, 1]) {
        rounded(c, s * 53 - 6, -63, 12, 56, 3, "#e38b50", ink, 4);
        line(
          c,
          [
            [s * 14, -36],
            [-s * 14, -20],
          ],
          ink,
          6,
        );
      }
    },
    again(c) {
      filled(
        c,
        "M-31 -36 A35 35 0 1 0 -28 -74 L-14 -62 L-52 -59 L-48 -97 L-39 -86 A49 49 0 1 1 -44 -25Z",
        "#55b8c3",
        ink,
        4,
      );
    },
    cup(c) {
      ellipse(c, 39, -48, 24, 22, cream, ink, 5);
      ellipse(c, 40, -48, 12, 10, "#d6e7e8", ink, 4);
      filled(
        c,
        "M-55 -79 L45 -79 Q43 -9 -2 -10 Q-52 -9 -55 -79Z",
        "#e3f6fa",
        ink,
        5,
      );
      ellipse(c, -5, -79, 50, 10, "#9f4929", ink, 5);
      line(
        c,
        [
          [-29, -72],
          [-29, -49],
        ],
        ink,
        3,
      );
      rounded(c, -38, -53, 18, 19, 3, "#e84738", ink, 3);
      rounded(c, -60, -16, 115, 12, 6, "#8ec6cb", ink, 4);
    },
    steam(c) {
      path(
        c,
        () => {
          c.moveTo(0, -8);
          c.bezierCurveTo(-41, -42, 40, -51, 0, -95);
        },
        "#967c63",
        8,
      );
    },
    card(c) {
      rounded(c, -35, -97, 70, 94, 8, "#ed382a", ink, 5);
      line(
        c,
        [
          [-23, -73],
          [-23, -85],
          [5, -85],
        ],
        "#ff9073",
        6,
      );
    },
    whistle(c) {
      rounded(c, -62, -75, 78, 34, 5, "#93a8b3", ink, 6);
      ellipse(c, 26, -46, 40, 39, "#c0d5df", ink, 6);
      ellipse(c, 26, -46, 19, 19, "#687680", ink, 4);
    },
    chalkLine(c) {
      line(
        c,
        [
          [23, -90],
          [-20, -10],
        ],
        "#5a8039",
        21,
      );
      line(
        c,
        [
          [23, -90],
          [-20, -10],
        ],
        cream,
        8,
      );
    },
    cross(c) {
      for (const weight of [31, 17])
        for (const side of [-1, 1])
          line(
            c,
            [
              [side * 32, -81],
              [-side * 32, -17],
            ],
            weight > 20 ? ink : "#ef4539",
            weight,
          );
    },
    target(c) {
      for (const r of [46, 32, 16])
        ellipse(
          c,
          0,
          -50,
          r,
          r * 0.35,
          r === 32 ? cream : "#ed5640",
          r === 46 ? ink : null,
          3,
        );
    },
    trail(c, o) {
      for (const [i, len] of [37, 68, 46].entries())
        line(
          c,
          [
            [0, -26 - i * 24],
            [-len, -26 - i * 24],
          ],
          o.fill ?? "#b78549",
          7,
        );
    },
    wisp(c) {
      filled(
        c,
        "M-34 -4 L-34 -66 C-35 -108 33 -109 33 -67 L34 -5 L17 -18 L1 -4 L-16 -17Z",
        "#eafcff",
        ink,
        4,
      );
      arc(c, 1, -73, 15, -14, "#a1dde6", 4);
    },
    puff(c, o) {
      filled(
        c,
        "M-49 -28 Q-18 -32 -18 -53 Q-50 -74 -19 -82 Q-7 -111 13 -90 Q38 -101 39 -80 Q63 -63 41 -52 Q44 -28 15 -34 Q-6 -38 -13 -26 L-46 -16 Z",
        o.fill ?? "#fff7df",
        ink,
        3.6,
      );
      arc(c, 21, -70, 11, -12, "#e6bb8b", 4);
    },
    twinkle(c) {
      c.translate(0, -50);
      star(c, 48, "#ffe648");
      star(c, 23, cream);
    },
    lens(c, o) {
      line(
        c,
        [
          [15, -32],
          [42, -4],
        ],
        ink,
        14,
      );
      line(
        c,
        [
          [15, -32],
          [42, -4],
        ],
        "#b97346",
        7,
      );
      ellipse(c, 0, -60, 35, 35, "#82c9d9", ink, 5);
      ellipse(c, 0, -60, 29, 29, cream, ink, 2);
      if (o.blink) {
        arc(c, 0, -58, 23, 9, ink, 7);
      } else {
        ellipse(c, o.gaze, -59, 13, 17, ink);
        ellipse(c, o.gaze - 5, -67, 5, 5, cream);
        path(
          c,
          () => {
            c.moveTo(-24, -75);
            c.quadraticCurveTo(-9, -93, 13, -85);
          },
          "#fff",
          5,
        );
        line(
          c,
          [
            [-23, -79],
            [23, -70],
          ],
          ink,
          6,
        );
      }
    },
    sleep(c) {
      line(
        c,
        [
          [-27, -78],
          [31, -78],
          [-27, -20],
          [31, -20],
        ],
        ink,
        28,
      );
      line(
        c,
        [
          [-27, -78],
          [31, -78],
          [-27, -20],
          [31, -20],
        ],
        "#9ed6ec",
        14,
      );
    },
    tooth(c) {
      filled(
        c,
        "M-39 -84 Q-8 -100 32 -87 Q44 -77 32 -24 Q21 0 10 -27 Q0 -52 -10 -23 Q-22 0 -31 -24 Z",
        cream,
        ink,
        7,
      );
    },
    shades(c) {
      rounded(c, -49, -67, 45, 33, 12, ink);
      rounded(c, 3, -67, 45, 33, 12, ink);
      line(
        c,
        [
          [-53, -67],
          [52, -67],
        ],
        ink,
        6,
      );
      for (const x of [-30, 22])
        line(
          c,
          [
            [x - 6, -45],
            [x + 6, -58],
          ],
          "#afdaea",
          5,
        );
    },
    gust(c) {
      path(
        c,
        () => {
          c.moveTo(-44, -50);
          c.lineTo(22, -50);
          c.bezierCurveTo(54, -50, 42, -79, 25, -69);
          c.moveTo(-22, -39);
          c.lineTo(12, -39);
          c.bezierCurveTo(35, -40, 30, -15, 14, -24);
        },
        "#447e91",
        5,
      );
    },
    bang(c) {
      filled(
        c,
        "M-47 -45 L-17 -64 L-22 -98 L6 -78 L30 -99 L27 -70 L49 -61 L21 -50 L29 -14 L0 -38 L-27 -21 L-18 -45 Z",
        "#ffd045",
        ink,
        4,
      );
    },
    mad(c) {
      for (let i = 0; i < 4; i++) {
        c.save();
        c.translate(0, -50);
        c.rotate((i * Math.PI) / 2);
        path(
          c,
          () => {
            c.moveTo(-9, -42);
            c.quadraticCurveTo(-9, -9, -42, -9);
          },
          ink,
          15,
        );
        path(
          c,
          () => {
            c.moveTo(-9, -42);
            c.quadraticCurveTo(-9, -9, -42, -9);
          },
          "#f0442c",
          8,
        );
        c.restore();
      }
    },
    wave(c) {
      filled(
        c,
        "M-26 -9 L-41 -49 Q-48 -67 -35 -63 L-24 -48 L-27 -79 Q-27 -94 -15 -88 L-10 -59 L-8 -94 Q-6 -107 4 -96 L6 -61 L14 -87 Q23 -96 27 -84 L19 -51 L31 -67 Q43 -73 41 -59 L26 -13 Z",
        "#f7c263",
        ink,
        4.4,
      );
      rounded(c, -26, -22, 52, 18, 6, "#d8472a", ink, 4);
      arc(c, -1, -35, 12, -15, "#ad6626", 4);
    },
    halo(c) {
      path(
        c,
        () => c.ellipse(0, -52, 46, 14, -0.2, 0, Math.PI * 2),
        "#bd7e22",
        3,
      );
      for (const [x, y] of [
        [-40, -52],
        [0, -36],
        [36, -68],
      ]) {
        c.save();
        c.translate(x, y);
        star(c, 18, "#ffce37");
        c.restore();
      }
    },
    stake(c) {
      poly(
        c,
        [
          [-8, 0],
          [-9, -92],
          [0, -100],
          [9, -91],
          [8, 0],
        ],
        wood,
        ink,
        4,
      );
      line(
        c,
        [
          [0, -89],
          [1, -5],
        ],
        "#eac494",
        4,
      );
    },
    baton(c, o) {
      const paint = palette[o.set];
      rounded(c, -12, -99, 24, 99, 10, paint?.[0] ?? pale, ink, 4);
      ellipse(c, 0, -94, 9, 4, paint?.[2] ?? "#f7dda9", ink, 2.1);
      line(
        c,
        [
          [-6, -86],
          [-6, -13],
        ],
        paint?.[1] ?? "#bd8d57",
        3,
      );
      if (paint)
        line(
          c,
          [
            [-8, -17],
            [8, -17],
          ],
          paint[2],
          5,
        );
    },
    heart(c, o) {
      c.beginPath();
      c.moveTo(0, -11);
      c.bezierCurveTo(-12, -25, -44, -49, -43, -70);
      c.bezierCurveTo(-41, -96, -12, -101, 0, -79);
      c.bezierCurveTo(13, -101, 43, -96, 44, -70);
      c.bezierCurveTo(46, -49, 14, -25, 0, -11);
      c.fillStyle = o.fill ?? "#b45345";
      c.fill();
      c.lineWidth = 4;
      c.strokeStyle = ink;
      c.stroke();
      path(
        c,
        () => {
          c.moveTo(-31, -70);
          c.quadraticCurveTo(-30, -82, -18, -83);
        },
        "#f6b69c",
        6,
      );
    },
    mitten(c, o) {
      poly(
        c,
        [
          [-33, -4],
          [-34, -58],
          [-49, -68],
          [-48, -85],
          [-37, -89],
          [-25, -73],
          [-23, -95],
          [-9, -100],
          [18, -96],
          [33, -80],
          [34, -31],
          [21, -5],
        ],
        o.fill,
        ink,
        5,
      );
      rounded(c, -34, -26, 59, 23, 5, "#d8e3e9", ink, 4);
    },
    sand(c, o) {
      poly(
        c,
        [
          [-58, -8],
          [-49, -22],
          [-29, -37],
          [-12, -50],
          [15, -45],
          [35, -32],
          [63, -10],
          [57, -2],
          [-55, -2],
        ],
        o.fill,
        ink,
        3,
      );
      for (const [x, y, r] of [
        [-29, -19, 3],
        [-12, -27, 2],
        [12, -21, 2],
        [31, -13, 4],
      ])
        ellipse(c, x, y, r, r, "#b17e50");
    },
    ice(c) {
      poly(
        c,
        [
          [-60, -4],
          [-49, -15],
          [-12, -21],
          [41, -18],
          [63, -5],
          [48, 0],
          [-48, 0],
        ],
        "#d9edf0",
        "#638ba3",
        3,
      );
      line(
        c,
        [
          [-33, -11],
          [-11, -8],
          [7, -13],
        ],
        "#83b5ce",
        3,
      );
    },
    kite(c, o) {
      poly(
        c,
        [
          [0, -100],
          [-31, -58],
          [0, -24],
          [35, -60],
        ],
        o.fill,
        ink,
        4,
      );
      line(
        c,
        [
          [0, -93],
          [0, -28],
        ],
        "#edd3a0",
        3,
      );
      line(
        c,
        [
          [-28, -58],
          [31, -59],
        ],
        "#edd3a0",
        3,
      );
      path(
        c,
        () => {
          c.moveTo(0, -25);
          c.quadraticCurveTo(-19, -13, 18, -1);
        },
        ink,
        3,
      );
      poly(
        c,
        [
          [-17, -9],
          [-4, -5],
          [-14, 4],
        ],
        "#568397",
        ink,
        2,
      );
    },
    drop(c) {
      c.beginPath();
      c.moveTo(0, -100);
      c.bezierCurveTo(-27, -58, -37, -35, -26, -16);
      c.bezierCurveTo(-14, 8, 21, 5, 29, -18);
      c.bezierCurveTo(41, -41, 19, -74, 0, -100);
      c.fillStyle = "#4cb5d4";
      c.fill();
      c.strokeStyle = "#284f56";
      c.lineWidth = 5;
      c.stroke();
      ellipse(c, -11, -30, 5, 15, "#c7eff4");
    },
    cheese(c) {
      poly(
        c,
        [
          [-47, -24],
          [-46, -51],
          [4, -92],
          [48, -53],
          [47, -25],
          [11, -7],
        ],
        "#ffca59",
        "#342216",
        4,
      );
      poly(
        c,
        [
          [-46, -51],
          [13, -38],
          [48, -53],
          [47, -25],
          [11, -7],
          [-47, -24],
        ],
        "#e5a13a",
        "#342216",
        3,
      );
      for (const [x, y, r] of [
        [-19, -40, 4],
        [3, -61, 6],
        [25, -49, 6],
        [17, -23, 5],
      ])
        ellipse(c, x, y, r, r, "#9e6230");
    },
    chip(c) {
      poly(
        c,
        [
          [-26, -8],
          [-29, -66],
          [18, -92],
          [29, -44],
          [12, -5],
        ],
        "#ebbd72",
        ink,
        4,
      );
      line(
        c,
        [
          [-9, -20],
          [10, -67],
        ],
        "#b38146",
        4,
      );
    },
    question(c) {
      path(
        c,
        () => {
          c.moveTo(-19, -69);
          c.bezierCurveTo(-20, -108, 30, -104, 24, -74);
          c.bezierCurveTo(21, -57, 2, -58, 2, -37);
        },
        ink,
        10,
      );
      ellipse(c, 2, -19, 6, 6, ink);
    },
  };
  function path(c, draw, color = ink, width = 4) {
    c.beginPath();
    draw();
    c.strokeStyle = color;
    c.lineWidth = width;
    c.lineCap = "round";
    c.stroke();
  }

  // A unit is one percent of the character height. Keep the middle of the
  // wood clear for moving eyes and mouths, retaining the original silhouettes.
  const portrait = {
    "gasp-kubb": { top: 20, bottom: 63, center: -5.8, eyes: -65, scale: 1 },
    "side-eye-king": {
      top: 35.4,
      bottom: 61,
      center: -4.8,
      eyes: -53,
      scale: 0.8,
    },
    "crying-baton": {
      top: 14,
      bottom: 50,
      center: -0.6,
      eyes: -71,
      scale: 0.87,
    },
  };
  function woodBody(c, img, style) {
    const w = (100 * img.width) / img.height;
    const { top, bottom } = style;
    // The clear strip above the original eyebrows spans the whole front plane.
    c.drawImage(
      img,
      0,
      0,
      img.width,
      (img.height * top) / 100,
      -w / 2,
      -100,
      w,
      top + 0.3,
    );
    c.drawImage(
      img,
      0,
      Math.floor((img.height * top) / 100),
      img.width,
      1,
      -w / 2,
      top - 100,
      w,
      bottom - top + 0.4,
    );
    c.drawImage(
      img,
      0,
      (img.height * bottom) / 100,
      img.width,
      img.height * (1 - bottom / 100),
      -w / 2,
      bottom - 100,
      w,
      100 - bottom,
    );
  }
  const cream = "#fff8e6";
  const blush = "#e87553";
  function filled(c, d, fill, stroke = ink, width = 1.8) {
    const outline = new Path2D(d);
    c.fillStyle = fill;
    c.fill(outline);
    if (stroke) {
      c.strokeStyle = stroke;
      c.lineWidth = width;
      c.stroke(outline);
    }
  }
  function arc(c, x, y, w, bend, color = ink, weight = 1.9) {
    path(
      c,
      () => {
        c.moveTo(x - w, y);
        c.quadraticCurveTo(x, y + bend, x + w, y);
      },
      color,
      weight,
    );
  }
  function eye(c, side, mood, look, t) {
    c.save();
    c.translate(side * 8, 0);
    const white = "#fff9e8";
    const wide = mood === "shock" || mood === "panic";
    if (mood === "stars") {
      c.rotate(t * 0.006);
      star(c, 8.6, "#ffd331");
      star(c, 3, cream);
    } else if (mood === "spiral") {
      ellipse(c, 0, 0, 7, 7, white, ink, 1.6);
      c.rotate(t * 0.014);
      path(
        c,
        () => {
          for (let i = 0; i < 45; i++)
            c.lineTo(
              Math.cos(i * 0.24) * i * 0.123,
              Math.sin(i * 0.24) * i * 0.123,
            );
        },
        ink,
        1.45,
      );
    } else if (mood === "chips") {
      poly(
        c,
        [
          [-7, -2],
          [-3, -7],
          [4, -7],
          [7, -3],
          [7, 3],
          [3, 7],
          [-4, 7],
          [-7, 3],
        ],
        "#ffcb52",
        ink,
        1.9,
      );
      arc(c, 0, 0, 3, -5, "#92451a", 1.5);
      arc(c, 1, 0, 2, 4, "#92451a", 1.5);
    } else if (mood === "love") {
      c.scale(0.175, 0.175);
      c.translate(0, 58);
      shapes.heart(c, { fill: "#e1453e" });
    } else if (mood === "ko") {
      line(
        c,
        [
          [-4, -4],
          [4, 4],
        ],
        ink,
        2.8,
      );
      line(
        c,
        [
          [-4, 4],
          [4, -4],
        ],
        ink,
        2.8,
      );
    } else if (mood === "sleep" || mood === "blink" || mood === "sigh") {
      arc(c, 0, 0, 5, 4, ink, 2.4);
    } else if (mood === "joy" || (mood === "wink" && side === 1)) {
      arc(c, 0, 1, 5, -7, ink, 2.7);
    } else if (mood === "squeeze") {
      line(
        c,
        [
          [side * 4, -4],
          [-side * 4, 0],
          [side * 4, 3],
        ],
        ink,
        2.6,
      );
    } else if (mood === "shades") {
      filled(c, "M-8 -4 L8 -4 L6 2 Q1 9 -5 4 Z", ink);
      line(
        c,
        [
          [-4, 1],
          [-1, -2],
        ],
        "#aec4cb",
        1.6,
      );
    } else if (mood === "sad" || mood === "plead") {
      ellipse(c, 0, 0.5, 6, 6.8, white, ink, 1.65);
      ellipse(c, look * 1.7, -0.6, 4.8, 5.3, ink);
      ellipse(c, look * 1.7 - 1.9, -2.6, 1.9, 1.9, white);
      ellipse(c, 1.7, 2.8, 1, 1, white);
      line(
        c,
        [
          [-4 * side, -11],
          [4 * side, -8],
        ],
        ink,
        2.5,
      );
      if (mood === "plead") arc(c, 0, 5, 5, 2.8, "#4fbad5", 2.6);
    } else if (
      ["dry", "sleepy", "squint", "smug", "suspicious"].includes(mood)
    ) {
      c.rotate(mood === "squint" ? -0.23 * side : 0);
      const lid = mood === "sleepy" ? 1 : -2;
      filled(
        c,
        "M-6 " + lid + " L6 " + lid + " Q5 9 -3 5 Q-6 4 -6 " + lid,
        white,
        ink,
        1.7,
      );
      ellipse(c, look * 2.7, lid + 1.8, 2.6, 2.6, ink);
      line(
        c,
        [
          [-6.7, lid],
          [6.7, lid],
        ],
        ink,
        2.2,
      );
      if (mood === "suspicious" || mood === "smug") {
        if (side === -1) arc(c, -0.5, -8, 5, -4, ink, 2.4);
        else
          line(
            c,
            [
              [-4, -5],
              [4, -7],
            ],
            ink,
            2.2,
          );
      }
    } else {
      const big = wide ? 8.2 : 6.3;
      ellipse(c, 0, 0, big, big * 1.15, white, ink, 1.75);
      const pupil = wide ? 2.1 : mood === "anger" ? 2.6 : 3.3;
      ellipse(
        c,
        look * 2.7,
        mood === "shock" ? -3 : 0,
        pupil,
        pupil * 1.19,
        ink,
      );
      if (!wide) ellipse(c, look * 2.7 - 0.9, -1.5, 0.95, 0.95, white);
      if (mood === "anger" || mood === "fierce") {
        filled(
          c,
          side === 1
            ? "M-7 -10 L7 -10 L7 -5 L-7 0 Z"
            : "M7 -10 L-7 -10 L-7 -5 L7 0 Z",
          "#f4cf94",
          null,
        );
        line(
          c,
          [
            [side * 6, -6],
            [-side * 6, -0.5],
          ],
          ink,
          3.5,
        );
      } else if (mood === "worry" || mood === "panic") {
        line(
          c,
          [
            [side * 5, -8],
            [-side * 4, -12],
          ],
          ink,
          2.4,
        );
      } else if (mood === "shock" || mood === "eager") {
        arc(c, 0, wide ? -11 : -9, 4.3, -4, ink, 2.4);
      }
    }
    c.restore();
  }
  function mouth(c, pose) {
    c.save();
    c.translate(0, 13);
    switch (pose) {
      case "raspberry":
        filled(c, "M-13 -1 Q0 4 13 -1 L10 9 C10 30 -9 31 -10 11Z", ink);
        filled(
          c,
          "M-9 7 Q1 3 9 7 L11 18 C10 30 -9 31 -10 17Z",
          "#ef615e",
          ink,
          2,
        );
        line(
          c,
          [
            [0, 8],
            [0, 16],
          ],
          "#ab3436",
          2,
        );
        break;
      case "beam":
      case "howl":
      case "laugh":
        if (pose === "beam") c.scale(0.85, 0.7);
        if (pose === "howl") c.scale(0.8, 1.22);
        filled(
          c,
          pose === "howl"
            ? "M-12 9 C-12 -13 12 -13 12 9 Q12 16 9 16 Q0 11 -9 16 Q-12 16 -12 9 Z"
            : "M-13 -3 Q0 2 13 -3 C12 20 -11 20 -13 -3 Z",
          ink,
        );
        if (pose !== "howl")
          filled(c, "M-11 -1 Q0 3 11 -1 L10 2 Q0 6 -10 2 Z", cream, null);
        filled(
          c,
          pose === "howl"
            ? "M-10 13 C-8 1 7 1 10 13 Q0 9 -10 13"
            : "M-7 10 Q-4 6 0 8 Q5 5 7 9 Q0 17 -7 10",
          "#ef795d",
          null,
        );
        break;
      case "grin":
      case "grit":
      case "gap":
        if (pose === "grit") c.scale(0.9, -1);
        filled(
          c,
          "M-14 -2 Q-2 1 14 -3 Q12 10 0 9 Q-12 10 -14 -2",
          cream,
          ink,
          2.2,
        );
        arc(c, 0, 2, 12, 3, ink, 1.1);
        if (pose === "gap") rounded(c, 1, -1, 5, 5, 0.6, ink);
        break;
      case "smirk":
        path(
          c,
          () => {
            c.moveTo(-8, 2);
            c.quadraticCurveTo(4, 6, 10, -3);
            c.moveTo(8, -3);
            c.lineTo(12, -2);
          },
          ink,
          2.6,
        );
        break;
      case "gasp":
      case "yawn":
      case "oh":
        if (pose === "oh") c.scale(0.48, 0.45);
        if (pose === "yawn") c.scale(1.08, 1.35);
        ellipse(c, 0, 5, 8, 10, ink);
        ellipse(c, 0, 10, 4.8, 3, "#d96f57");
        break;
      case "kiss":
        path(
          c,
          () => {
            c.moveTo(-2, -4);
            c.quadraticCurveTo(8, -3, 1, 0);
            c.quadraticCurveTo(8, 4, -2, 4);
          },
          ink,
          2.5,
        );
        break;
      case "puff":
        ellipse(c, -10, 0, 6, 4, "#eb9767");
        ellipse(c, 10, 0, 6, 4, "#eb9767");
        arc(c, -13, -3, 3, -4);
        arc(c, 13, -3, 3, -4);
        ellipse(c, 0, 2, 3, 2.4, ink);
        break;
      case "flat":
        line(
          c,
          [
            [-6, 1],
            [6, 1],
          ],
          ink,
          2.3,
        );
        break;
      case "quiver":
        line(
          c,
          [
            [-8, 2],
            [-4, -1],
            [0, 2],
            [4, -1],
            [8, 2],
          ],
          ink,
          2.3,
        );
        break;
      case "sad":
        arc(c, 0, 3, 5.8, -6, ink, 2.4);
        break;
      case "tongue":
        arc(c, 0, 0, 9, 3);
        filled(c, "M0 2 Q5 2 9 0 Q11 12 4 10 Q0 9 0 2", "#f17768");
        break;
      default:
        arc(c, 0, 0, 7, 7, ink, 2.5);
    }
    c.restore();
  }
  function expression(c, beat, t) {
    const [, mood, lips, look = 0, accent] = beat;
    if (accent === "blush" || mood === "love") {
      for (const side of [-1, 1]) ellipse(c, side * 12, 8, 4.8, 2.9, blush);
    }
    if (mood === "shades")
      line(
        c,
        [
          [-18, -4],
          [18, -4],
        ],
        ink,
        2.5,
      );
    if (mood === "ko") c.rotate(0.08 * Math.sin(t * 0.025));
    eye(c, -1, mood, look, t);
    eye(c, 1, mood, look, t);
    mouth(c, lips);
  }
  function perform(c, layer, t, img) {
    const style = portrait[layer.asset];
    const beat = layer.beats.findLast((k) => k[0] <= t);
    const [, mood] = beat;
    const king = layer.asset === "side-eye-king";
    const heat = layer.heat ? frame(layer.heat, t)[0] : 0;
    woodBody(c, img, style);
    if (heat) {
      c.save();
      c.globalAlpha *= heat;
      filled(
        c,
        "M-23 -85 L12 -83 L12 -8 L-23 -10 Z",
        layer.ash ? "#554541" : "#f04423",
        null,
      );
      c.restore();
    }
    if (layer.band) {
      const colors = palette[layer.band];
      const flap = 4 * Math.cos(t / 65);
      if (layer.band === "minnesota") {
        filled(
          c,
          "M-27 -85 Q-26 -109 -7 -106 Q24 -107 26 -82 Z",
          colors[0],
          ink,
          2.1,
        );
        ellipse(c, -8, -106, 7, 6, "#eaf4ff", ink, 2);
        rounded(c, -26, -90, 52, 9, 3, colors[1], ink, 2);
      } else {
        if (layer.band === "warm") {
          poly(
            c,
            [
              [20, -87],
              [43, -99 + flap],
              [39, -91 + flap],
              [45, -86 + flap],
              [22, -82],
            ],
            "#db4831",
            ink,
            2,
          );
          poly(
            c,
            [
              [21, -84],
              [41, -72 + flap],
              [35, -72 + flap],
              [35, -66 + flap],
              [20, -78],
            ],
            "#ca3921",
            ink,
            2,
          );
        }
        filled(
          c,
          "M-26 -91 L12 -89 L25 -95 L25 -84 L12 -78 L-26 -80 Z",
          layer.band === "warm" ? "#e95336" : colors[0],
          ink,
          1.9,
        );
        line(
          c,
          [
            [-23, -86],
            [10, -84],
            [23, -89],
          ],
          colors[1],
          2.6,
        );
        if (layer.band === "sweden")
          line(
            c,
            [
              [-10, -89],
              [-10, -80],
            ],
            colors[1],
            3.4,
          );
      }
    }
    if (layer.cheese) {
      c.save();
      c.translate(-3, -77);
      c.scale(0.45, 0.32);
      shapes.cheese(c);
      c.restore();
    }
    if (layer.snow && t > layer.snow) {
      filled(
        c,
        "M-26 -79 Q-33 -94 -20 -97 Q-10 -112 0 -104 Q16 -108 20 -98 Q31 -96 27 -80 Q26 -69 19 -77 Q12 -85 8 -76 Q1 -74 -2 -81 Q-13 -77 -18 -82 Q-24 -72 -26 -79 Z",
        "#eefcff",
        ink,
        2,
      );
    }
    if (layer.tint) {
      const [opacity] = frame(layer.tint, t);
      c.save();
      c.globalAlpha *= opacity;
      rounded(c, -13, -96, 26, 91, 7, layer.color, null);
      c.restore();
    }
    c.save();
    const lift = mood === "shock" ? -1.5 : mood === "sleep" ? 2 : 0;
    c.translate(style.center, style.eyes + lift);
    c.transform(1, 0.043, 0, 1, 0, 0);
    c.scale(style.scale, style.scale);
    if (king && mood === "shock") c.scale(0.94, 0.94);
    expression(c, beat, t);
    c.restore();
  }

  function actor(c, layer, t, images) {
    const [x, y, h, a, stretch, opacity] = frame(layer.keys, t);
    if (opacity <= 0.001 || h < 1) return;
    c.save();
    c.globalAlpha *= opacity;
    c.translate(x, y);
    c.rotate(deg(a));
    c.scale(layer.mirror ? -1 : 1, stretch);
    if (layer.spin) c.translate(0, h / 2);
    if (layer.shape) {
      c.scale(h / 100, h / 100);
      if (layer.asset === "lens") {
        const [gaze] = frame(layer.look, t);
        shapes.lens(c, { gaze, blink: t > 1330 && t < 1440 });
      } else shapes[layer.asset](c, layer);
      if (layer.face) {
        c.translate(0, -60);
        c.scale(1.5, 1.5);
        expression(
          c,
          layer.face.findLast((k) => k[0] <= t),
          t,
        );
      }
    } else {
      const img = images[layer.asset];
      if (layer.beats) {
        c.scale(h / 100, h / 100);
        if (layer.mono) c.filter = "grayscale(1)";
        perform(c, layer, t, img);
      } else {
        const w = (h * img.width) / img.height;
        c.drawImage(img, -w / 2, -h, w, h);
        if (layer.machine) {
          c.scale(h / 100, h / 100);
          c.translate(32, -38);
          c.scale(1.15, 0.97);
          rounded(c, -21, -14, 42, 43, 7, "#f8b34d", ink, 2.2);
          expression(
            c,
            layer.machine.findLast((k) => k[0] <= t),
            t,
          );
        }
      }
    }
    c.restore();
  }
  function star(c, size, color) {
    poly(
      c,
      [
        [0, -size],
        [size * 0.28, -size * 0.32],
        [size * 0.9, 0],
        [size * 0.27, size * 0.28],
        [0, size],
        [-size * 0.25, size * 0.25],
        [-size * 0.91, 0],
        [-size * 0.28, -size * 0.29],
      ],
      color,
      ink,
      0.65,
    );
  }
  const colors = {
    stars: ["#f6cd60", "#f9e7a9"],
    marks: ["#af8048", "#e9c686"],
    dust: ["#dba769", "#efce97"],
    sand: ["#cca066", "#eace9f"],
    snow: ["#e5f0ed", "#afcddb"],
    "mars-dust": ["#ca795c", "#e7a382"],
    neon: ["#7fd8dc", "#6e93dc"],
    chalk: ["#fff0c6", "#ddca9d"],
    pixel: ["#211a12", "#eee5d2"],
    leaf: ["#74945c", "#a4ad69"],
    chip: ["#d8a362", "#f0c073"],
    confetti: ["#b3453e", "#e9ad4f", "#4c8499", "#f0e1b3"],
    ember: ["#e17432", "#efab41"],
    ring: ["#ad703f", "#e4b365"],
  };
  const hash = (n) => {
    const v = Math.sin(n * 97.147 + 41.388) * 15597.554;
    return v - Math.floor(v);
  };
  function effect(c, o, t) {
    const count = o.count ?? 5;
    const spread = o.style === "ring" ? 10 : o.style === "pixel" ? 35 : 20;
    for (let i = 0; i < count; i++) {
      const u = (t - o.start - i * 21) / (o.speed ?? 670);
      if (u < 0 || u >= 1) continue;
      const along = 1 - (1 - u) * (1 - u);
      const dx = (o.dx ?? 8) + (hash(i + 1) - 0.5) * spread;
      const dy = (o.dy ?? -16) + (hash(i + 18) - 0.5) * spread;
      const size = (o.size ?? 4) * (0.58 + hash(i + 5) * 0.56);
      c.save();
      c.translate(
        o.x + dx * along,
        o.y + dy * along + u * u * (o.style === "ember" ? 0 : 9),
      );
      c.rotate(deg((hash(i + 12) - 0.5) * 150 + u * 40));
      c.globalAlpha *= Math.min(1, u / 0.09, (1 - u) / 0.27);
      const swatches = colors[o.style],
        color = o.color ?? swatches[i % swatches.length];
      switch (o.style) {
        case "stars":
          star(c, size, color);
          break;
        case "marks":
        case "chalk":
          line(
            c,
            [
              [-size * 0.6, 2],
              [size * 0.65, -1],
            ],
            color,
            size * 0.47,
          );
          break;
        case "dust":
        case "mars-dust":
        case "sand":
        case "snow":
          ellipse(c, 0, 0, size * 0.8, size * 0.56, color);
          break;
        case "ring":
          path(
            c,
            () => {
              c.ellipse(
                0,
                0,
                size * (0.2 + u),
                size * (0.15 + u * 0.46),
                0,
                -0.42,
                1.48,
              );
            },
            color,
            1.4,
          );
          break;
        case "pixel":
          c.fillStyle = color;
          c.fillRect(-size / 2, -size / 2, size, size);
          break;
        default:
          poly(
            c,
            [
              [-size * 0.66, -size * 0.13],
              [-size * 0.15, -size * 0.45],
              [size * 0.53, -size * 0.17],
              [size * 0.31, size * 0.39],
            ],
            color,
            ink,
            0.55,
          );
      }
      c.restore();
    }
  }
  function adaptedProof(c, l, t, images) {
    if (l.kind === "sprite")
      return actor(c, { asset: l.sprite, keys: l.keyframes }, t, images);
    if (l.kind === "emphasis" && t > l.fromMs && t < l.toMs) {
      c.save();
      c.globalAlpha *= Math.sin(
        (Math.PI * (t - l.fromMs)) / (l.toMs - l.fromMs),
      );
      for (const stroke of l.strokes) line(c, stroke, "#a67844", 2);
      c.restore();
    }
    if (l.kind === "tear") {
      const u = (t - l.fromMs) / (l.toMs - l.fromMs),
        v = 1 - u;
      if (u <= 0 || u >= 1) return;
      const [x, y] = [0, 1].map(
        (i) => v * v * l.start[i] + 2 * v * u * l.peak[i] + u * u * l.end[i],
      );
      actor(
        c,
        {
          asset: "drop",
          shape: true,
          keys: [
            [
              0,
              x,
              y,
              l.size * (0.55 + 0.45 * ease(3 * u)) * 1.3,
              l.angle,
              1,
              Math.min(1, u / 0.12, (1 - u) / 0.18),
            ],
          ],
        },
        t,
        images,
      );
    }
  }
  function kiteString(c, layers, time) {
    const [bx, by, bh, angle] = frame(layers[0].keys, time);
    const [kx, ky, kh, rotation, , alpha] = frame(layers[1].keys, time);
    const endX = kx + Math.sin(deg(rotation)) * kh * 0.25;
    const endY = ky - Math.cos(deg(rotation)) * kh * 0.25;
    const startX = bx + Math.sin(deg(angle)) * bh * 0.24;
    const startY = by - Math.cos(deg(angle)) * bh * 0.24;
    c.save();
    c.globalAlpha *= alpha;
    path(
      c,
      () => {
        c.moveTo(startX, startY);
        c.quadraticCurveTo(
          (startX + endX) / 2,
          (startY + endY) / 2 + 11 * (1 - ease(time / 840)),
          endX,
          endY,
        );
      },
      ink,
      1.3,
    );
    c.restore();
  }
  function popcorn(c, l, t, images) {
    const [x, y, a, sy, open, look] = frame(l.body, t);
    c.save();
    c.translate(x, y);
    c.rotate(deg(a));
    c.scale(1, sy);

    const h = 57;
    const chewing = t > 1340 && t < 1920;
    const mood =
      open > 0.58 ? "shock" : chewing ? "squeeze" : t > 1900 ? "smug" : "eager";
    const lips = chewing
      ? open > 0.19
        ? "oh"
        : "puff"
      : open > 0.5
        ? "gasp"
        : t > 1900
          ? "smirk"
          : "smile";
    c.scale(h / 100, h / 100);
    perform(
      c,
      { asset: "gasp-kubb", beats: [[0, mood, lips, look * 2 - 1]] },
      t,
      images["gasp-kubb"],
    );
    c.restore();
    const [bx, by, ba] = frame(l.bucket, t);
    actor(
      c,
      { asset: "popcorn-tub", keys: [[0, bx - 3, by, 36, ba]] },
      t,
      images,
    );
    const kernel = (kx, ky, size, angle, opacity = 1) => {
      c.save();
      c.translate(kx, ky);
      c.rotate(angle);
      c.scale(size / 12, size / 12);
      c.globalAlpha *= opacity;
      c.beginPath();
      c.moveTo(-5, 2);
      c.bezierCurveTo(-8, -0.6, -4.9, -5, -2.3, -4);
      c.bezierCurveTo(-0.8, -8, 4, -6, 4.2, -2.9);
      c.bezierCurveTo(8, -2.7, 7.5, 2, 5.1, 3.8);
      c.bezierCurveTo(2.2, 6.2, -3.6, 5, -5, 2);
      c.closePath();
      c.fillStyle = "#f4c754";
      c.fill();
      c.strokeStyle = ink;
      c.lineWidth = 1.55;
      c.stroke();
      ellipse(c, -0.9, -0.9, 2.4, 1.6, "#ffec9f");
      c.restore();
    };
    if (t >= 270 && t < 560) {
      const [kx, ky] = frame(
        [
          [270, 40, 64],
          [390, 50, 52],
          [560, 56, 62],
        ],
        t,
      );
      kernel(kx, ky, 6, t / 500);
    }
    if (t >= 780 && t < 1340) {
      const [kx, ky, s, a] = frame(l.toss, t);
      kernel(kx, ky, s, a);
    }
    if (t >= 1340 && t < 1630) {
      const u = (t - 1340) / 290;
      for (const [dx, dy, s] of [
        [19, -13, 3],
        [25, -4, 4],
        [9, -19, 3],
      ])
        kernel(
          83 + dx * u,
          59 + dy * u + 7 * u * u,
          s,
          u * 4,
          Math.sin(Math.PI * u),
        );
    }
  }
  function cloth(c, img, x, y, w, h, t, intensity) {
    const ripple = (u) => Math.sin(u * 6.1 - 0.01 * t) * u * intensity;
    const top = [],
      bottom = [],
      steps = 40;
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      top.push([x + w * u, y + ripple(u)]);
      bottom.unshift([x + w * u, y + h + ripple(u)]);
    }
    const outline = [...top, ...bottom];
    poly(c, outline, "#f7d64c", ink, 2.2);
    c.save();
    c.clip();
    const sw = img.width / steps;
    for (let i = 0; i < steps; i++) {
      const u = (i + 0.5) / steps,
        col = w / steps,
        dy = ripple(u);
      c.drawImage(
        img,
        i * sw,
        0,
        sw,
        img.height,
        x + i * col - 0.14,
        y + dy - 0.58,
        col + 0.34,
        h + 1.2,
      );
      const shade = Math.sin(u * 6.1 - 0.01 * t + 1.1) * u;
      if (shade > 0) {
        c.fillStyle = "rgba(25,16,10," + shade * 0.12 + ")";
        c.fillRect(x + i * col, y + dy - 0.6, col, h + 1.2);
      }
    }
    c.restore();
    line(c, [...outline, outline[0]], ink, 1.85);
  }
  function flagBearer(c, l, t, images) {
    const [px, py, fx, fy, fh, fa, fw, wave] = frame(
      [
        [0, 44, 87, 64, 86, 39, -5, 28, 1],
        [260, 45, 89, 66, 88, 38, -4, 32, 2],
        [440, 48, 81, 65, 82, 45, 1, 42, 3.5],
        [640, 54, 82, 72, 87, 51, 21, 58, 6.8],
        [880, 57, 83, 75, 87, 51, 23, 62, 7.3],
        [1080, 57, 84, 74, 87, 51, 22, 61, 7],
        [1250, 52, 85, 67, 87, 47, 9, 52, 5],
        [1550, 47, 86, 66, 86, 43, -5, 40, 3],
        [1840, 44, 87, 64, 86, 39, -5, 28, 1],
      ],
      t,
      [0, 0, 0, 0, 1, 0, 1, 0],
    );
    actor(c, l.bearer, t, images);
    const waveFlag = images["flag-" + l.country],
      aspect = waveFlag.width / waveFlag.height;
    const flagW = Math.min(fw, 42 * aspect),
      flagH = flagW / aspect;
    line(
      c,
      [
        [px + 5, py - 18],
        [px + 11, py - 17],
        [fx + Math.sin(deg(fa)) * 17, fy - 16],
      ],
      ink,
      2.35,
    );
    c.save();
    c.translate(fx, fy);
    c.rotate(deg(fa));
    poly(
      c,
      [
        [-2, 1],
        [-2.4, -fh + 4],
        [0, -fh],
        [2.4, -fh + 4],
        [2, 1],
      ],
      "#bd8545",
      ink,
      1.7,
    );
    cloth(c, waveFlag, 2, -fh + 5, flagW, flagH, t, wave);
    ellipse(c, 0, -fh, 3, 3, "#ffce49", ink, 1.4);
    c.restore();
  }
  function shellButton(c) {
    c.translate(1, 0);
    const form = () => {
      c.beginPath();
      c.moveTo(5, 3);
      c.lineTo(29, 3);
      c.quadraticCurveTo(33, 3, 33, 7);
      c.lineTo(33, 22);
      c.quadraticCurveTo(33, 26, 29, 26);
      c.lineTo(16, 26);
      c.lineTo(10, 32);
      c.lineTo(10, 26);
      c.lineTo(5, 26);
      c.quadraticCurveTo(2, 26, 2, 22);
      c.lineTo(2, 7);
      c.quadraticCurveTo(2, 3, 5, 3);
      c.closePath();
    };
    c.save();
    c.translate(1, 1.5);
    form();
    c.fillStyle = ink;
    c.fill();
    c.restore();
    form();
    c.fillStyle = "#fff6e0";
    c.fill();
    c.lineWidth = 2;
    c.strokeStyle = ink;
    c.stroke();
  }
  globalThis.createEmoteRenderer = async ({ sprites, artboard, playback }) => {
    const images = Object.fromEntries(
      await Promise.all(
        Object.entries(sprites).map(async ([key, src]) => {
          const img = new Image();
          img.src = src;
          await img.decode();
          return [key, img];
        }),
      ),
    );
    const m = artboard.masterScale,
      f = artboard.exportScale;
    const width = artboard.width,
      height = artboard.height;
    const master = new OffscreenCanvas(width * m, height * m),
      c = master.getContext("2d");
    c.scale(m, m);
    const delivery = new OffscreenCanvas(width * f, height * f),
      d = delivery.getContext("2d");
    d.imageSmoothingQuality = "high";
    function render(recipe, t, rgbaCheck = false) {
      c.clearRect(0, 0, width, height);
      c.save();
      c.globalAlpha =
        1 - ease((t - playback.exitStartMs) / playback.exitFadeMs);
      ellipse(c, 54, 88.5, recipe.layers.length > 5 ? 28 : 21, 2.1, "#e7d3a9");
      if (recipe.kiteString) kiteString(c, recipe.layers, t);
      for (const l of recipe.layers) {
        if (recipe.proof) adaptedProof(c, l, t, images);
        else if (l.kind === "actor") actor(c, l, t, images);
        else if (l.kind === "effect") effect(c, l, t);
        else if (l.kind === "flag-bearer") flagBearer(c, l, t, images);
        else if (l.kind === "popcorn") popcorn(c, l, t, images);
      }
      c.restore();
      d.clearRect(0, 0, delivery.width, delivery.height);
      d.drawImage(master, 0, 0, delivery.width, delivery.height);
      if (rgbaCheck) {
        for (const [x, y, w, h] of [
          [0, 0, delivery.width, 1],
          [0, delivery.height - 1, delivery.width, 1],
          [0, 0, 1, delivery.height],
          [delivery.width - 1, 0, 1, delivery.height],
        ]) {
          const bytes = d.getImageData(x, y, w, h).data;
          for (let i = 3; i < bytes.length; i += 4)
            if (bytes[i] > 30)
              throw new Error("Canvas edge at " + t + "ms, " + x + "," + y);
        }
      }
      return delivery;
    }
    async function png(layer) {
      const blob = await layer.convertToBlob({ type: "image/png" });
      return String(
        await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onerror = reject;
          reader.onload = () => resolve(reader.result);
          reader.readAsDataURL(blob);
        }),
      ).split(",")[1];
    }
    return {
      render,
      async capture(recipe, times) {
        const frames = [];
        for (const t of times) frames.push(await png(render(recipe, t, true)));
        return frames;
      },
      async button() {
        const chip = new OffscreenCanvas(120, 108),
          b = chip.getContext("2d");
        b.scale(3, 3);
        shellButton(b);
        return png(chip);
      },
    };
  };
})();
