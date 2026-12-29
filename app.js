(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const { esc, placeOf, niceDate, today } = App;
  const ART_W = 736;
  const CARD_W = 300, CARD_H = 450;
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  const canHover = matchMedia("(hover: hover)").matches;

  const stage = $("stage"), deck = $("deck"), modal = $("modal"), flyer = $("flyer"), veil = $("veil");

  /* the card shown as "yours" on the main menu; every other saved card lives in the gallery */
  let saved = App.current(), late = false;   // late: cards changed while one was open
  /* the King card is called whatever the guest wrote on it */
  const nameOf = (p) => (p.custom && saved?.id === p.id && saved.place) || p.name;

  /* ---------- geometry: lay a flat w×h card onto any four corners ---------- */
  function matrixFor(w, h, [[x0, y0], [x1, y1], [x2, y2], [x3, y3]]) {
    const dx1 = x1 - x2, dx2 = x3 - x2, sx = x0 - x1 + x2 - x3;
    const dy1 = y1 - y2, dy2 = y3 - y2, sy = y0 - y1 + y2 - y3;
    const det = dx1 * dy2 - dx2 * dy1;
    const g = (sx * dy2 - dx2 * sy) / det, k = (dx1 * sy - sx * dy1) / det;
    return `matrix3d(${[
      (x1 - x0 + g * x1) / w, (y1 - y0 + g * y1) / w, 0, g / w,
      (x3 - x0 + k * x3) / h, (y3 - y0 + k * y3) / h, 0, k / h,
      0, 0, 1, 0, x0, y0, 0, 1].map((n) => n.toFixed(9)).join(",")})`;
  }
  const rotate = ([x, y], a) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
  /* split a quad into centre, angle and upright shape, so a flight turns the card instead of squashing it */
  function pose(q) {
    const c = [0, 1].map((i) => (q[0][i] + q[1][i] + q[2][i] + q[3][i]) / 4);
    const up = [0, 1].map((i) => q[0][i] + q[1][i] - q[2][i] - q[3][i]);
    const a = Math.atan2(up[0], -up[1]);
    return { c, a, shape: q.map((p) => rotate([p[0] - c[0], p[1] - c[1]], -a)) };
  }
  const mix = (a, b, t) => a + (b - a) * t;

  /* ---------- deck ---------- */
  const miniFace = (p) => App.miniFace(p.letter, App.artOf(p), p.name);

  PLACES.forEach((p, i) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "card" + (p.held ? " held" : "");
    b.style.zIndex = p.z;
    b.style.setProperty("--i", i);
    b.innerHTML = `<span class="bob"><span class="mini-wrap">${miniFace(p)}</span></span>`;
    b.addEventListener("click", () => open(p));
    const say = () => { $("hint").textContent = p.custom && saved?.id === p.id ? `${nameOf(p)}.` : `${p.name}. ${p.note}`; };
    if (canHover) { b.addEventListener("mouseenter", say); b.addEventListener("mouseleave", resetHint); }
    b.addEventListener("focus", say);
    b.addEventListener("blur", resetHint);
    p.el = b;
    deck.append(b);
  });

  function layDeck() {
    const s = stage.clientWidth / ART_W;
    if (!s) return;   // hidden behind the gallery
    for (const p of PLACES) p.el.style.transform = matrixFor(CARD_W, CARD_H, p.quad.map(([x, y]) => [x * s, y * s]));
  }
  new ResizeObserver(layDeck).observe(stage);
  layDeck();

  function resetHint() {
    $("hint").textContent = !App.canSave ? (App.invite ? App.BAD_LINK : "Have a look around. Open your invite link to save a card.") : saved ? "" : `${canHover ? "Click" : "Tap"} a card to look closer.`;
  }
  function paintSaved() {
    document.body.classList.toggle("has-pick", !!saved);
    for (const p of PLACES) {
      const mine = saved?.id === p.id;
      p.el.classList.toggle("picked", mine);
      p.el.setAttribute("aria-label", nameOf(p) + (mine ? ", your card" : ""));
    }
    $("saved").hidden = !saved;
    if (saved) $("savedText").textContent = `You picked ${nameOf(placeOf(saved.id))}, ${niceDate(saved.date)}.`;
    resetHint();
  }
  $("savedOpen").addEventListener("click", () => saved && open(placeOf(saved.id)));

  /* ---------- the big card ---------- */
  const drafts = {};
  let cur = null, size = { w: 0, h: 0 }, progress = 0, frame = 0, corners = null, moving = false;

  function buildCard(p) {
    flyer.className = "flyer card-" + p.id + (p.held ? " held" : "");
    flyer.innerHTML = `
      <div class="float"><div class="halo"></div><div class="flipper">
        <section class="face front"></section>
        <section class="face back" inert></section>
      </div></div>`;
    paintFront(p);
    paintBack(p);
    flyer.querySelector(".front").insertAdjacentHTML("beforeend", miniFace(p));
  }

  function paintFront(p, warning = "") {
    const face = flyer.querySelector(".front"), mine = saved?.id === p.id;
    face.classList.toggle("is-saved", mine);
    face.querySelector(".front-in")?.remove();
    face.querySelectorAll(":scope > .index").forEach((n) => n.remove());
    face.insertAdjacentHTML("afterbegin", `
      <span class="index" aria-hidden="true">${p.letter}</span>
      <div class="front-in">
        <div class="photo"${p.photoBg ? ` style="background:${esc(p.photoBg)}"` : ""}>${p.photo ? `<img src="${esc(p.photo)}" alt="${esc(p.name)}">` : `${App.artOf(p)}${p.custom ? "<span>Anywhere you want</span>" : ""}`}</div>
        <h2 id="modalTitle">${esc(nameOf(p))}</h2>
        ${mine ? `
          <dl class="details">
            <dt>Date</dt><dd>${esc(niceDate(saved.date))}</dd>
            <dt>Dress code</dt><dd>${esc(saved.dress)}</dd>
            <dt>Your word</dt><dd>${esc(saved.word)}</dd>
          </dl>
          ${warning ? `<p class="err" role="alert">${warning}</p>` : ""}
          <button type="button" class="primary" data-do="flip">Change details</button>
          <button type="button" class="quiet" data-do="drop">Put this card back</button>`
        : `<p class="note">${esc(p.note)}</p>
          <button type="button" class="primary" data-do="flip">Pick this one</button>`}
      </div>`);
    fitFront();
  }

  /* long answers: shrink the text a little, then give up the picture, so nothing needs scrolling */
  function fitFront() {
    const box = flyer.querySelector(".is-saved .front-in");
    if (!box || !modal.open) return;
    for (const [noPhoto, smallest] of [[false, 4.2], [true, 3.4]]) {
      box.classList.toggle("no-photo", noPhoto);
      for (let s = 5; s >= smallest; s -= .2) {
        box.style.setProperty("--ds", s.toFixed(1) + "cqw");
        if (box.scrollHeight <= box.clientHeight) return;
      }
    }
  }

  function paintBack(p) {
    const v = drafts[p.id] || (saved?.id === p.id ? saved : {});
    const other = saved && saved.id !== p.id ? nameOf(placeOf(saved.id)) : "";
    flyer.querySelector(".back").innerHTML = `
      <form novalidate${p.custom ? ' class="custom"' : ""}>
        ${p.custom ? `<div><label for="f-place">Where do you want to go?</label>
          <input id="f-place" name="place" type="text" maxlength="40" autocomplete="off" value="${esc(v.place || "")}"></div>`
        : `<h2>${esc(p.name)}</h2>`}
        ${other ? `<p class="replace">Your ${esc(other)} card stays in the gallery.</p>` : ""}
        <div><label for="f-date">Date</label>
          <input id="f-date" name="date" type="date" min="${today()}" value="${esc(v.date || "")}"></div>
        <div><label for="f-dress">Dress code</label>
          <input id="f-dress" name="dress" type="text" maxlength="60" autocomplete="off" placeholder="Casual, all black, anything" value="${esc(v.dress || "")}"></div>
        <div class="grow"><label for="f-word">A please word for me</label>
          <textarea id="f-word" name="word" maxlength="240">${esc(v.word || "")}</textarea></div>
        <div class="actions">
          <button type="button" class="quiet" data-do="unflip">Back</button>
          <button type="submit" class="primary">Save my card</button>
        </div>
      </form>`;
  }

  function flip(on) {
    flyer.classList.toggle("flipped", on);
    flyer.querySelector(".front").inert = on;
    flyer.querySelector(".back").inert = !on;
    const next = flyer.querySelector(on ? "form input" : ".front .primary");
    next?.focus({ preventScroll: true });
  }

  flyer.addEventListener("click", (e) => {
    const act = e.target.closest("[data-do]")?.dataset.do;
    if (!act || !cur) return;
    if (act === "flip") flip(true);
    if (act === "unflip") flip(false);
    if (act === "drop") {
      drop(e.target.closest("button"));
    }
  });
  async function drop(button) {
    const p = cur;
    button.disabled = true;
    try { await App.deleteCard(saved.cardId); }
    catch (e) { if (cur === p) paintFront(p, App.why(e, "remove your card")); return; }
    delete drafts[p.id];
    if (cur === p) close();
  }
  flyer.addEventListener("input", (e) => {
    const f = e.target.form;
    if (!f || !cur) return;
    drafts[cur.id] = { date: f.date.value, dress: f.dress.value, word: f.word.value, place: f.place?.value };
    setError(e.target, "");
  });
  function setError(input, text) {
    const id = input.id + "-err";
    document.getElementById(id)?.remove();
    input.toggleAttribute("aria-describedby", false);
    if (!text) { input.removeAttribute("aria-invalid"); return; }
    input.setAttribute("aria-invalid", "true");
    input.setAttribute("aria-describedby", id);
    input.insertAdjacentHTML("afterend", `<p class="err" id="${id}">${text}</p>`);
  }
  flyer.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target, p = cur, button = f.querySelector("[type=submit]");
    if (!p || button.disabled) return;
    f.querySelector(".form-err")?.remove();
    const value = { id: cur.id, date: f.date.value, dress: f.dress.value.trim(), word: f.word.value.trim() };
    if (cur.custom) {
      value.place = f.place.value.trim();
      setError(f.place, value.place ? "" : "Write the place you want to go.");
    }
    setError(f.date, !value.date ? "Choose a date." : value.date < today() ? "That day has passed. Choose a later one." : "");
    setError(f.dress, value.dress ? "" : "Write a dress code. “Anything” works too.");
    setError(f.word, value.word ? "" : "Say something nice, even one word.");
    const bad = f.querySelector("[aria-invalid]");
    if (bad) { bad.focus(); return; }
    const fail = (text) => f.querySelector(".actions").insertAdjacentHTML("beforebegin", `<p class="err form-err" role="alert">${text}</p>`);
    if (!App.canSave) { fail(App.invite ? App.BAD_LINK : "Open your invite link to save a card."); return; }
    button.disabled = true;
    button.textContent = "Saving…";
    /* keep the id on the form, so trying again after a lost connection can't save the card twice */
    f.dataset.card ||= saved?.id === p.id ? saved.cardId : crypto.randomUUID();
    try {
      await App.saveCard({ ...value, place: value.place || p.name, letter: p.letter, cardId: f.dataset.card });
    } catch (err) {
      button.disabled = false;
      button.textContent = "Save my card";
      fail(App.why(err, "save your card"));
      return;
    }
    delete drafts[p.id];
    refresh();
    if (cur !== p || !f.isConnected) return;   // closed while saving
    paintFront(p);
    paintBack(p);   // a fresh form, ready for "Change details"
    flip(false);
    burst(90);
  });

  /* ---------- flight ---------- */
  function homeQuad() {
    const r = stage.getBoundingClientRect(), s = r.width / ART_W;
    return cur.quad.map(([x, y]) => [r.left + x * s, r.top + y * s]);
  }
  function openQuad() {
    const x = Math.round((innerWidth - size.w) / 2), y = Math.max(16, Math.round((innerHeight - size.h) / 2));
    return [[x, y], [x + size.w, y], [x + size.w, y + size.h], [x, y + size.h]];
  }
  function measure() {
    size.w = Math.round(Math.max(290, Math.min(384, innerWidth - 36, (innerHeight - 48) / 1.5)));
    size.h = Math.round(size.w * 1.5);
    flyer.style.width = size.w + "px";
    flyer.style.height = size.h + "px";
  }
  const ease = (t) => (t < .5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

  function place(t) {
    const from = pose(homeQuad()), to = pose(openQuad()), k = ease(t);
    const lift = Math.sin(Math.PI * k), sway = Math.sin(Math.PI * 2 * k);
    const c = [mix(from.c[0], to.c[0], k) + sway * innerWidth * .035, mix(from.c[1], to.c[1], k) - lift * innerHeight * .1];
    const a = mix(from.a, to.a, k) + sway * .13;
    corners = from.shape.map((p, i) => {
      const q = rotate([mix(p[0], to.shape[i][0], k), mix(p[1], to.shape[i][1], k)], a);
      return [q[0] + c[0], q[1] + c[1]];
    });
    flyer.style.transform = t === 1
      ? `translate(${corners[0][0]}px, ${corners[0][1]}px)`
      : matrixFor(size.w, size.h, corners);
    veil.style.opacity = k;
    $("close").style.opacity = k;
    const mini = flyer.querySelector(".front > .mini");
    if (mini) mini.style.opacity = 1 - Math.min(1, Math.max(0, (k - .45) / .4));
  }

  function fly(target, done) {
    cancelAnimationFrame(frame);
    flyer.classList.remove("landed");
    moving = true;
    const start = progress, t0 = performance.now(), ms = (calm.matches ? 1 : target ? 1250 : 850) * Math.abs(target - start);
    const step = (now) => {
      const n = ms ? Math.min(1, Math.max(0, (now - t0) / ms)) : 1;
      progress = mix(start, target, n);
      place(progress);
      if (n < 1) { frame = requestAnimationFrame(step); return; }
      moving = false;
      done();
    };
    frame = requestAnimationFrame(step);
  }

  function open(p) {
    if (cur) return;
    cur = p;
    progress = 0;
    buildCard(p);
    measure();
    modal.showModal();
    modal.scrollTop = 0;
    fitFront();
    place(0);
    p.el.classList.add("away");
    startAura();
    fly(1, () => {
      flyer.classList.add("landed");
      flyer.querySelector(".front .primary")?.focus({ preventScroll: true });
    });
  }
  function close() {
    if (!cur) return;
    flyer.classList.remove("flipped");
    flyer.querySelectorAll(".face").forEach((f) => { f.inert = true; });
    fly(0, () => {
      const el = cur.el;
      el.classList.remove("away");
      cur = null;
      modal.close();
      if (late) refresh();
      flyer.innerHTML = "";
      stopAura();
      el.focus({ preventScroll: true });
      if (!el.matches(":focus-visible")) resetHint();
    });
  }
  $("close").addEventListener("click", close);
  modal.addEventListener("cancel", (e) => { e.preventDefault(); close(); });
  modal.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); close(); } });
  modal.addEventListener("mousedown", (e) => { if (e.target === modal || e.target === veil) close(); });
  addEventListener("resize", () => {
    if (!cur) return;
    measure();
    fitFront();
    sizeAura();
    if (!moving) place(progress);
  });

  /* ---------- purple aura: sparks shed from the card's edges ---------- */
  const canvas = $("aura"), ctx = canvas.getContext("2d");
  let sparks = [], auraFrame = 0, last = 0, lastC = null;
  const sprites = ["255,120,245", "216,31,208", "138,40,255"].map((rgb) => {
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const g = c.getContext("2d"), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, `rgba(${rgb},1)`);
    r.addColorStop(.35, `rgba(${rgb},.45)`);
    r.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = r;
    g.fillRect(0, 0, 64, 64);
    return c;
  });
  function sizeAura() {
    const d = Math.min(devicePixelRatio || 1, 1.5);
    canvas.width = innerWidth * d;
    canvas.height = innerHeight * d;
    ctx.setTransform(d, 0, 0, d, 0, 0);
  }
  function shed(n, vx = 0, vy = 0, power = 1) {
    for (let i = 0; i < n && sparks.length < 320; i++) {
      const e = Math.floor(Math.random() * 4), t = Math.random(), a = corners[e], b = corners[(e + 1) % 4];
      const cx = (corners[0][0] + corners[2][0]) / 2, cy = (corners[0][1] + corners[2][1]) / 2;
      const x = mix(a[0], b[0], t), y = mix(a[1], b[1], t), d = Math.hypot(x - cx, y - cy) || 1;
      const out = (12 + Math.random() * 40) * power;
      sparks.push({
        x, y, vx: (x - cx) / d * out - vx * .16, vy: (y - cy) / d * out - vy * .16 - 22,
        age: 0, life: .6 + Math.random() * 1.1, r: Math.random() < .3 ? 16 + Math.random() * 26 : 2 + Math.random() * 6,
        s: sprites[Math.floor(Math.random() * 3)]
      });
    }
  }
  function burst(n) { if (!calm.matches && corners) shed(n, 0, 0, 5); }
  function startAura() {
    sparks = [];
    lastC = null;
    last = performance.now();
    sizeAura();
    if (calm.matches) return;
    cancelAnimationFrame(auraFrame);
    auraFrame = requestAnimationFrame(auraStep);
  }
  function auraStep(now) {
    const dt = Math.min(.05, Math.max(.001, (now - last) / 1000));
    last = now;
    const c = [(corners[0][0] + corners[2][0]) / 2, (corners[0][1] + corners[2][1]) / 2];
    const v = lastC ? [(c[0] - lastC[0]) / dt, (c[1] - lastC[1]) / dt] : [0, 0];
    lastC = c;
    const rate = (moving ? 190 : 34) * dt;
    shed(Math.floor(rate) + (Math.random() < rate % 1 ? 1 : 0), v[0], v[1]);
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    ctx.globalCompositeOperation = "lighter";
    sparks = sparks.filter((p) => (p.age += dt) < p.life);
    for (const p of sparks) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const k = p.age / p.life, r = p.r * (1 + k * .6);
      ctx.globalAlpha = Math.min(1, k * 8) * (1 - k) * (p.r > 15 ? .5 : .95);
      ctx.drawImage(p.s, p.x - r, p.y - r, r * 2, r * 2);
    }
    auraFrame = requestAnimationFrame(auraStep);
  }
  function stopAura() {
    cancelAnimationFrame(auraFrame);
    ctx.clearRect(0, 0, innerWidth, innerHeight);
  }

  function refresh() {
    late = false;
    saved = App.current();
    paintSaved();
  }
  App.onChange(() => { if (cur) late = true; else refresh(); });
  paintSaved();
  App.load().then(resetHint, (e) => console.error(e));   // offline: the copy in this browser stays
})();
