/* Local art-review controls. Read the static review snapshot under file:// as well. */
(() => {
  const catalog = window.THROWING_WOOD_EMOTES;
  const base = "../../../public/art/emotes/";
  const find = (id) => catalog.emotes.find((emote) => emote.id === id);
  const q = (selector) => document.querySelector(selector);
  const storageKey = "throwing-wood-emote-launch-notes";
  let serial = 0,
    active;
  let notes;
  try {
    notes = JSON.parse(localStorage.getItem(storageKey)) || {};
  } catch {
    notes = {};
  }
  const remember = () => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(notes));
    } catch {}
  };
  const button = (label) => {
    const e = document.createElement("button");
    e.type = "button";
    e.textContent = label;
    return e;
  };
  const link = (label, href) => {
    const e = document.createElement("a");
    e.textContent = label;
    e.href = href;
    return e;
  };
  function shellFor(emote, role) {
    return (
      base +
      (catalog.bubbleShellsByTier?.[emote.tier]?.[role] ??
        catalog.bubbleShells[role])
    );
  }
  function images(emote, role) {
    const shell = new Image(),
      foreground = new Image();
    shell.className = "shell";
    foreground.className = "foreground";
    shell.alt = "";
    foreground.alt = "";
    if (role) shell.src = shellFor(emote, role);
    return [shell, foreground];
  }
  function stage(
    element,
    emote,
    role,
    play,
    animationUrl = base + emote.asset,
  ) {
    clearTimeout(element.restoreTimer);
    const current = ++serial;
    element.dataset.play = String(current);
    const shell = element.querySelector(".shell"),
      art = element.querySelector(".foreground");
    shell.src = shellFor(emote, role);
    element.classList.remove("playing");
    element.removeAttribute("aria-busy");
    element.querySelector(".retry")?.remove();
    art.src = base + emote.still;
    if (!play) {
      return;
    }
    element.setAttribute("aria-busy", "true");
    const next = new Image();
    next.alt = "";
    next.className = "foreground";
    const isCurrent = () =>
      element.isConnected && element.dataset.play === String(current);
    next.onload = () => {
      if (!isCurrent()) return;
      element.removeAttribute("aria-busy");
      art.replaceWith(next);
      element.classList.add("playing");
      if (element.id !== "match-stage") {
        element.restoreTimer = setTimeout(() => {
          if (!isCurrent()) return;
          element.classList.remove("playing");
          next.replaceWith(art);
        }, emote.durationMs + 180);
      }
    };
    next.onerror = () => {
      if (!isCurrent()) return;
      element.removeAttribute("aria-busy");
      const message = document.createElement("span");
      message.className = "retry";
      message.setAttribute("role", "alert");
      message.textContent = "Couldn’t load. Tap Play to retry.";
      element.append(message);
    };
    next.src = animationUrl + "?play=" + current;
  }
  function fillsAssets(node, emote, role = "collection") {
    node.replaceChildren(
      link("Transparent APNG", base + emote.asset),
      link("Still", base + emote.still),
      link("Bubble", shellFor(emote, role)),
      link("Motion source", "../source/motions.mjs"),
    );
  }
  const groupLabel = (emote) =>
    emote.defaultAvailable
      ? "Free default"
      : emote.country
        ? "Flag · " + emote.country
        : emote.tier[0].toUpperCase() +
          emote.tier.slice(1) +
          (emote.phase === "drill" ? " · Drill" : "");
  const matchURL = (emote) =>
    "match.html?emote=" + encodeURIComponent(emote.id);
  if (q("[data-view=gallery]")) {
    const previous = window.THROWING_WOOD_FIRST_CUT;
    q("#first-cut").hidden = !previous;
    q("#blank-button").src = base + catalog.button.asset;
    q("#summary").textContent =
      catalog.emotes.length +
      " launch picks · " +
      catalog.emotes.filter((x) => x.defaultAvailable).length +
      " free defaults · one 2.5-second play";
    const gallery = q("#gallery"),
      search = q("#search"),
      group = q("#group"),
      dialog = q("#detail");
    const params = new URLSearchParams(location.search);
    const selected = params.get("group");
    if ([...group.options].some((o) => o.value === selected))
      group.value = selected;
    // The original reactions predate the lead tag. Include visible baton props, too.
    const hasBaton = (e) =>
      e.lead === "baton" ||
      window.THROWING_WOOD_MOTIONS[e.id].layers.some((layer) =>
        ["baton", "crying-baton"].includes(layer.asset ?? layer.sprite),
      );
    const open = (emote) => {
      active = emote;
      q("#play-v1").hidden =
        !previous?.[emote.id] || previous[emote.id] === emote.asset;
      q("#detail-title").textContent = emote.name;
      q("#motion").textContent = emote.motion;
      q("#match-detail").href = matchURL(emote);
      q("#note").value = notes[emote.id] ?? "";
      const meta = q("#metadata");
      meta.replaceChildren();
      for (const [key, value] of [
        ["ID", emote.id],
        ["Feeling", emote.emotion],
        ["Collection", groupLabel(emote)],
        [
          "Scene / set",
          [emote.scene, emote.set].filter(Boolean).join(" · ") || "Any",
        ],
        ["Image", emote.width + " × " + emote.height + " px"],
        ["Timing", emote.durationMs / 1000 + " s · " + emote.plays + " play"],
        ["Size", Math.round(emote.byteLength / 1024) + " KiB"],
        ["Revision", emote.revision],
      ]) {
        const dt = document.createElement("dt"),
          dd = document.createElement("dd");
        dt.textContent = key;
        dd.textContent = value;
        meta.append(dt, dd);
      }
      fillsAssets(q("#asset-links"), emote);
      q("#recipe").textContent = JSON.stringify(
        window.THROWING_WOOD_MOTIONS[emote.id],
        null,
        2,
      );
      stage(q("#detail-stage"), emote, "collection", false);
      if (!dialog.open) dialog.showModal();
    };
    function card(emote, index) {
      const item = document.createElement("article");
      item.className = "card";
      const art = button("");
      art.className = "card-art";
      art.setAttribute("aria-label", "Animate " + emote.name);
      const frame = document.createElement("span");
      frame.className = "stage";
      frame.append(...images(emote, "collection"));
      if (index >= 6) frame.querySelector(".foreground").loading = "lazy";
      frame.querySelector(".foreground").src = base + emote.still;
      art.append(frame);
      const content = document.createElement("div");
      content.className = "card-content";
      const name = document.createElement("h3");
      name.textContent = emote.name;
      const meta = document.createElement("p");
      meta.className = "meta";
      meta.textContent =
        groupLabel(emote) + (notes[emote.id] ? " · Note saved" : "");
      const actions = document.createElement("div");
      actions.className = "card-actions";
      const play = button("Play"),
        inspect = button("Inspect");
      play.setAttribute("aria-label", "Play " + emote.name);
      inspect.setAttribute("aria-label", "Inspect " + emote.name);
      const animate = () => stage(frame, emote, "collection", true);
      play.addEventListener("click", animate);
      art.addEventListener("click", animate);
      inspect.addEventListener("click", () => open(emote));
      actions.append(play, inspect);
      content.append(name, meta, actions);
      item.append(art, content);
      return item;
    }
    function filter() {
      const term = search.value.trim().toLowerCase(),
        which = group.value;
      const subset = catalog.emotes.filter((e) => {
        const matches =
          !term ||
          [
            e.id,
            e.name,
            e.tier,
            e.scene,
            e.set,
            e.emotion,
            e.country,
            e.phase,
            e.lead,
            e.category,
            e.motion,
          ].some((v) => v?.toLowerCase().includes(term));
        const inGroup =
          !which ||
          (which === "new" && e.edition === 2) ||
          (which === "flags" && e.collection === "country-flags") ||
          (which === "drill" && e.phase === "drill") ||
          (which === "batons" && hasBaton(e)) ||
          (which === "default" && e.defaultAvailable) ||
          (which === "notes" && notes[e.id]) ||
          e.tier === which ||
          e.category === which;
        return matches && inGroup;
      });
      gallery.replaceChildren(...subset.map(card));
      q("#count").textContent = subset.length + " of " + catalog.emotes.length;
    }
    q("#close-detail").addEventListener("click", () => dialog.close());
    q("#play-detail").addEventListener("click", () => {
      if (active) stage(q("#detail-stage"), active, "collection", true);
    });
    q("#play-v1").addEventListener("click", () => {
      if (active && previous?.[active.id])
        stage(
          q("#detail-stage"),
          active,
          "collection",
          true,
          "v1/public/art/emotes/" + previous[active.id],
        );
    });
    q("#note").addEventListener("input", (event) => {
      if (!active) return;
      const text = event.target.value.trim();
      if (text) notes[active.id] = text;
      else delete notes[active.id];
      remember();
    });
    dialog.addEventListener("close", filter);
    search.addEventListener("input", filter);
    group.addEventListener("change", () => {
      filter();
      if (location.protocol.startsWith("http")) {
        const url = new URL(location.href);
        url.searchParams.delete("emote");
        if (group.value) url.searchParams.set("group", group.value);
        else url.searchParams.delete("group");
        history.replaceState(null, "", url);
      }
    });
    q("#export").addEventListener("click", () => {
      const file = new Blob(
        [
          JSON.stringify(
            { catalogRevision: catalog.catalogRevision, notes },
            null,
            2,
          ) + "\n",
        ],
        { type: "application/json" },
      );
      const href = URL.createObjectURL(file),
        download = link("Download notes", href);
      download.download = "throwing-wood-emote-review.json";
      download.click();
      window.setTimeout(() => URL.revokeObjectURL(href), 1000);
    });
    filter();
    active = find(new URLSearchParams(location.search).get("emote"));
    if (active) {
      open(active);
      if (params.has("play"))
        stage(q("#detail-stage"), active, "collection", true);
    }
  } else {
    const picker = q("#emote-pick"),
      overlay = q("#overlay"),
      sender = q("#sender"),
      view = q("#match-stage");
    q("#pitch-button img").src = base + catalog.button.asset;
    for (const emote of catalog.emotes) {
      const option = document.createElement("option");
      option.value = emote.id;
      option.textContent = emote.name;
      picker.append(option);
    }
    const params = new URLSearchParams(location.search);
    active =
      find(params.get("emote")) ?? find("popcorn-kubb") ?? catalog.emotes[0];
    picker.value = active.id;
    const role = () => q("input[name=sender]:checked").value;
    function refresh(play) {
      active = find(picker.value);
      overlay.className = "match-overlay " + role();
      sender.hidden = role() !== "spectator";
      q("#match-title").textContent = active.name;
      q("#match-motion").textContent = active.motion;
      q("#gallery-back").href = "index.html?emote=" + active.id;
      fillsAssets(q("#match-assets"), active, role());
      stage(view, active, role(), play);
      if (play && window.matchMedia("(max-width: 670px)").matches) {
        view.scrollIntoView({ block: "center", inline: "nearest" });
      }
    }
    picker.addEventListener("change", () => refresh(false));
    for (const radio of document.querySelectorAll("input[name=sender]"))
      radio.addEventListener("change", () => refresh(false));
    q("#play-match").addEventListener("click", () => refresh(true));
    q("#pitch-button").addEventListener("click", () => refresh(true));
    refresh(params.has("play"));
  }
})();
