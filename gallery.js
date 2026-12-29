/* The gallery: #gallery shows every saved card, #gallery/<card id> shows one card and its photos. */
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const { esc, niceDate } = App;
  const landing = document.querySelector(".landing"), gallery = $("gallery"), list = $("gList"), detail = $("gDetail");
  const viewer = $("viewer"), calm = matchMedia("(prefers-reduced-motion: reduce)");
  let shown = null, openId = null, uploading = false;   // shown: "" main menu, "list", "card"

  const cardOf = (id) => App.cards.find((c) => c.cardId === id);
  const plural = (n) => (n === 1 ? "1 photo" : `${n} photos`);
  const nowArt = (c) => { const p = App.placeOf(c.id); return p ? App.artOf(p) : ""; };
  const savedArt = (src) => `<img class="mark" src="${esc(src)}" alt="">`;
  const face = (c, art) => App.miniFace(c.letter, art, c.place);

  /* cards are drawn at once; the picture stored with each card replaces today's art when it arrives */
  async function fillPicture(c, box) {
    try {
      const m = await App.mediaOf(c.cardId);
      box.innerHTML = face(c, m.card_image ? savedArt(m.card_image) : nowArt(c));
      return m;
    } catch (e) { console.error(e); box.innerHTML = face(c, nowArt(c)); return null; }
  }

  function paintList() {
    const n = App.cards.length;
    $("gSub").textContent = n ? "Every card we picked, and what really happened." : "";
    list.innerHTML = n ? App.cards.map((c) => `
      <a class="gcard" href="#gallery/${c.cardId}" data-id="${c.cardId}">
        <span class="stack"><span class="pc">${face(c, "")}</span></span>
        <span class="when">${esc(niceDate(c.date))}</span>
        <span class="count">${c.date > App.today() && !c.photos ? "Coming up" : c.photos ? plural(c.photos) : "No photos yet"}</span>
      </a>`).join("")
      : `<p class="empty">${!App.canSave ? (App.invite ? App.BAD_LINK : "Open your invite link to see your cards.")
        : App.state === "loading" ? "Loading your cards…"
        : App.state === "failed" ? "" : "No cards yet. Pick one in the main menu and it lands here."}</p>`;
    if (App.canSave && App.state === "failed") list.insertAdjacentHTML("afterbegin", `
      <div class="empty" role="alert"><p>Couldn’t reach the database${n ? ", so this list may be out of date" : ""}. Check your connection, and turn off any VPN.</p>
      <button type="button" class="ghost" data-retry>Try again</button></div>`);
    for (const c of App.cards) {
      const a = list.querySelector(`[data-id="${c.cardId}"]`);
      fillPicture(c, a.querySelector(".pc")).then((m) => {
        const last = m?.photos.at(-1);
        if (last && !a.querySelector(".peek")) a.querySelector(".stack").insertAdjacentHTML("afterbegin", `<img class="peek" src="${esc(last.thumb)}" alt="">`);
      });
    }
  }

  list.addEventListener("click", (e) => { if (e.target.closest("[data-retry]")) App.load().catch(console.error); });

  function paintDetail() {
    const c = cardOf(openId);
    if (!c) { detail.innerHTML = `<p class="empty">This card isn’t in the gallery.</p>`; return; }
    detail.innerHTML = `
      <div class="d-top">
        <div class="pc">${face(c, "")}</div>
        <div>
          <h2>${esc(c.place)}</h2>
          <dl>
            <dt>Date</dt><dd>${esc(niceDate(c.date))}</dd>
            <dt>Dress code</dt><dd>${esc(c.dress)}</dd>
            <dt>A please word</dt><dd>${esc(c.word)}</dd>
          </dl>
        </div>
      </div>
      <div class="d-bar">
        <h3>The evidence</h3>
        <label class="ghost add"><input type="file" id="gFile" accept="image/*" multiple><span>Add photos</span></label>
      </div>
      <p class="status" id="gStatus" role="status"></p>
      <div class="photos" id="gPhotos"></div>`;
    const id = openId;
    fillPicture(c, detail.querySelector(".pc")).then((m) => {
      if (id !== openId) return;
      if (m) paintPhotos(m.photos);
      else $("gStatus").textContent = "Couldn’t load the photos. Check your connection and reload the page.";
    });
  }
  function paintPhotos(photos) {
    $("gPhotos").innerHTML = photos.length
      ? photos.map((f, i) => `<button type="button" class="shot" data-photo="${i}" aria-label="Open photo ${i + 1} of ${photos.length}"><img src="${esc(f.thumb)}" alt=""></button>`).join("")
      : `<p class="empty">No photos yet. Add the proof that it happened.</p>`;
  }

  /* ---------- adding photos ---------- */
  detail.addEventListener("change", async (e) => {
    if (e.target.id !== "gFile" || uploading) return;
    const files = [...e.target.files], id = openId, failed = [];
    if (!files.length) return;
    let done = 0, reason = "";
    uploading = true;
    e.target.disabled = true;
    const say = (t) => { if (openId === id && $("gStatus")) $("gStatus").textContent = t; };
    for (const f of files) {
      say(files.length > 1 ? `Adding photo ${done + failed.length + 1} of ${files.length}…` : "Adding your photo…");
      try {
        await App.addPhoto(id, f);
        done++;
        if (openId === id) paintPhotos((await App.mediaOf(id)).photos);
      } catch (err) {
        failed.push(f.name);
        reason = err.message === "unreadable photo" ? "This browser can’t read that file. Use a JPG or PNG." : App.why(err, "add the photo");
      }
    }
    uploading = false;
    const input = $("gFile");
    if (input) { input.disabled = false; input.value = ""; }
    say(failed.length ? `Not added: ${failed.join(", ")}. ${reason}` : done === 1 ? "Photo added." : `${done} photos added.`);
  });
  addEventListener("beforeunload", (e) => { if (uploading) e.preventDefault(); });

  /* ---------- one photo, full size ---------- */
  let at = 0, photos = [], sure = false;
  const cache = new Map();
  detail.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-photo]");
    if (!b) return;
    photos = (await App.mediaOf(openId)).photos;
    viewer.showModal();
    show(+b.dataset.photo);
  });
  async function show(i) {
    at = (i + photos.length) % photos.length;
    sure = false;
    $("vDelete").textContent = "Delete photo";
    $("vStatus").textContent = photos.length > 1 ? `${at + 1} of ${photos.length}` : "";
    $("vPrev").hidden = $("vNext").hidden = photos.length < 2;
    const f = photos[at], img = $("vImg");
    img.src = cache.get(f.id) || f.thumb;
    img.alt = `Photo ${at + 1} of ${photos.length}`;
    if (cache.has(f.id)) return;
    try {
      const full = await App.fullPhoto(f.id);
      if (!full) return;
      cache.set(f.id, full);
      if (photos[at] === f) img.src = full;
    } catch (err) { if (photos[at] === f) $("vStatus").textContent = App.why(err, "load the full photo"); }
  }
  $("vPrev").addEventListener("click", () => show(at - 1));
  $("vNext").addEventListener("click", () => show(at + 1));
  $("vClose").addEventListener("click", () => viewer.close());
  viewer.addEventListener("click", (e) => { if (e.target === viewer) viewer.close(); });
  viewer.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft") show(at - 1);
    if (e.key === "ArrowRight") show(at + 1);
  });
  $("vDelete").addEventListener("click", async () => {
    const b = $("vDelete");
    if (!sure) { sure = true; b.textContent = "Tap again to delete"; return; }
    b.disabled = true;
    try {
      await App.deletePhoto(openId, photos[at].id);
      photos = (await App.mediaOf(openId)).photos;
      paintPhotos(photos);
      if (photos.length) show(Math.min(at, photos.length - 1)); else viewer.close();
    } catch (err) { $("vStatus").textContent = App.why(err, "delete the photo"); }
    b.disabled = false;
  });

  /* ---------- moving between the main menu, the gallery and one card ---------- */
  function route() {
    const [, id] = location.hash.match(/^#gallery(?:\/([0-9a-f-]+))?$/) || [], on = location.hash.startsWith("#gallery");
    const next = !on ? "" : id ? "card" : "list";
    if (next === shown && (id || null) === openId) return;
    const first = shown === null, from = openId, focus = !first;
    if (viewer.open) viewer.close();
    const swap = () => {
      shown = next;
      openId = id || null;
      landing.hidden = on;
      gallery.hidden = !on;
      list.hidden = next !== "list";
      detail.hidden = next !== "card";
      gallery.classList.toggle("showing-card", next === "card");
      $("gHead").hidden = next === "card";
      $("gBack").href = next === "card" ? "#gallery" : "#";
      $("gBackText").textContent = next === "card" ? "All cards" : "Main menu";
      document.title = on ? "Our gallery" : "Pick a card";
      if (next === "list") paintList();
      if (next === "card") paintDetail();
      scrollTo(0, 0);
      if (next === "list" && from) {
        const a = list.querySelector(`[data-id="${from}"]`);
        a?.scrollIntoView({ block: "nearest" });
        a?.querySelector(".pc").style.setProperty("view-transition-name", "picked-card");
        a?.focus({ preventScroll: true });
      } else if (focus) (on ? $("gBack") : $("galleryLink")).focus({ preventScroll: true });
    };
    if (first || calm.matches || !document.startViewTransition) { swap(); return; }
    if (next === "card") list.querySelector(`[data-id="${id}"] .pc`)?.style.setProperty("view-transition-name", "picked-card");
    document.startViewTransition(swap).finished.finally(() => {
      list.querySelectorAll(".pc").forEach((x) => x.style.removeProperty("view-transition-name"));
    });
  }
  addEventListener("hashchange", route);
  App.onChange(() => {
    if (shown === "list") paintList();
    if (shown === "card" && !detail.querySelector("dl")) paintDetail();
  });
  route();
})();
