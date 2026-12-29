/* Everything that talks to the database, shared by the main menu (app.js) and the gallery (gallery.js).
   Database functions: supabase/schema.sql */
const App = (() => {
  "use strict";
  /* the invite id comes from the link: index.html?i=<invite id> */
  const invite = (new URLSearchParams(location.search).get("i") || "").trim().toLowerCase();
  const KEY = "date-appointment.cards." + invite;
  let canSave = !!(SUPABASE.url && SUPABASE.key) && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(invite);
  let cards = [], version = 0;
  const watchers = [], media = new Map();

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const placeOf = (id) => PLACES.find((p) => p.id === id);
  const artOf = (p) => p.mark ? `<img class="mark" src="${esc(p.mark)}" alt="">`
    : `<svg viewBox="0 0 64 64" aria-hidden="true">${p.icon}</svg>`;
  /* largest name size (in % of card width) that keeps the longest word on one line */
  const nameSize = (name) => Math.min(20, 168 / Math.max(...name.split(" ").map((w) => w.length)), 380 / name.length).toFixed(1);
  const miniFace = (letter, art, name) =>
    `<span class="mini"><span class="index">${esc(letter)}</span>${art}<b style="--fs:${nameSize(name)}cqw">${esc(name)}</b><span class="index end">${esc(letter)}</span></span>`;
  const niceDate = (iso) => {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  };
  const today = () => {
    const d = new Date();
    return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
  };

  async function rpc(name, args, wait = 15000) {
    const res = await fetch(`${SUPABASE.url.trim().replace(/\/+$/, "")}/rest/v1/rpc/${name}`, {
      method: "POST",
      headers: { apikey: SUPABASE.key.trim(), "Content-Type": "application/json" },
      body: JSON.stringify({ p_invite: invite, ...args }),
      signal: AbortSignal.timeout(wait)
    });
    const text = await res.text();
    if (!res.ok) throw new Error(text || res.status);
    return text ? JSON.parse(text) : null;
  }
  const BAD_LINK = "This invite link doesn’t work. Ask for a new one.";
  const why = (e, what) => {
    console.error(e);
    if (/unknown invite/.test(e.message)) return BAD_LINK;
    if (/PGRST202/.test(e.message)) return "The database needs its latest update: run supabase/schema.sql.";
    if (/card has photos/.test(e.message)) return "This card has photos in the gallery, so it stays.";
    if (/card is full/.test(e.message)) return "This card already has 30 photos.";
    return `Couldn’t ${what}. Check your connection and try again.`;
  };

  /* ---------- cards ---------- */
  function setCards(list) {
    cards = list.sort((a, b) => b.date.localeCompare(a.date) || b.created.localeCompare(a.created));
    try { localStorage.setItem(KEY, JSON.stringify(cards)); } catch { /* only a copy for offline viewing */ }
    watchers.forEach((f) => f());
  }
  try {
    const list = JSON.parse(localStorage.getItem(KEY));
    if (canSave && Array.isArray(list)) cards = list;
  } catch { /* unreadable copy: wait for the database */ }

  /* the card on the main menu: the last one saved whose day has not passed */
  const current = () => cards.filter((c) => c.date >= today() && placeOf(c.id))
    .sort((a, b) => b.created.localeCompare(a.created))[0] || null;

  let loading = null, state = "loading";   // "loading", "ready" or "failed"
  function load() {
    if (!canSave) return Promise.resolve();
    if (state === "failed") { state = "loading"; watchers.forEach((f) => f()); }
    return loading ||= (async () => {
      const v = version;
      try {
        const r = await rpc("get_cards");
        if (v !== version) return;               // something was saved meanwhile: ours is newer
        canSave = !!r;
        state = "ready";
        setCards((r?.cards || []).map((c) => ({
          cardId: c.id, id: c.place_id, place: c.place_name, letter: c.letter || placeOf(c.place_id)?.letter || c.place_name[0],
          date: c.date_on, dress: c.dress_code, word: c.please_word, created: c.created_at, hasImage: c.has_image, photos: c.photos
        })));
        cards.filter((c) => !c.hasImage).forEach(freeze);
      } catch (e) {
        state = "failed";
        watchers.forEach((f) => f());
        throw e;
      } finally { loading = null; }
    })();
  }

  async function saveCard(v) {
    version++;
    await rpc("save_card", {
      p_id: v.cardId, p_place_id: v.id, p_place_name: v.place, p_letter: v.letter, p_date: v.date, p_dress: v.dress, p_word: v.word
    });
    version++;
    const old = cards.find((c) => c.cardId === v.cardId);
    const card = { created: new Date().toISOString(), hasImage: false, photos: 0, ...old, ...v };
    setCards([...cards.filter((c) => c !== old), card]);
    if (!card.hasImage) freeze(card);
  }
  async function deleteCard(cardId) {
    version++;
    await rpc("delete_card", { p_id: cardId });
    version++;
    media.delete(cardId);
    setCards(cards.filter((c) => c.cardId !== cardId));
  }

  /* ---------- pictures ---------- */
  const readBlob = (blob) => new Promise((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(r.result);
    r.onerror = () => no(r.error);
    r.readAsDataURL(blob);
  });
  async function shrink(blob, max, type, quality) {
    const bmp = await createImageBitmap(blob, { imageOrientation: "from-image" });
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height)), c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(bmp.width * k));
    c.height = Math.max(1, Math.round(bmp.height * k));
    const g = c.getContext("2d");
    if (type === "image/jpeg") { g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); }
    g.imageSmoothingQuality = "high";
    g.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close();
    return c.toDataURL(type, quality);
  }
  /* Store the card's picture as it is now, so later changes to the main menu leave the gallery alone.
     Browsers don't let a page opened from disk (file://) read its own images; then this waits for a visit to the hosted site. */
  async function freeze(card) {
    const p = placeOf(card.id);
    if (!p) return;
    try {
      let image;
      const src = p.photo || p.mark;
      if (src) {
        const res = await fetch(src);
        if (!res.ok) throw new Error(src + " " + res.status);
        const blob = await res.blob();
        image = blob.size < 300000 && /^image\/(png|jpeg|webp)$/.test(blob.type) ? await readBlob(blob)
          : await shrink(blob, 700, p.photo ? "image/jpeg" : "image/png", .85);
      } else {
        image = "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 64 64" fill="#7a14c4">${p.icon}</svg>`);
      }
      await rpc("set_card_image", { p_id: card.cardId, p_image: image }, 30000);
      card.hasImage = true;
      media.delete(card.cardId);
    } catch (e) { console.warn("Card picture not stored yet:", e.message); }
  }
  /* { card_image, photos: [{ id, thumb }] }, fetched once per card */
  function mediaOf(cardId) {
    if (!media.has(cardId)) {
      const m = rpc("get_card_media", { p_id: cardId }, 30000).then((r) => r || { card_image: null, photos: [] });
      m.catch(() => media.delete(cardId));
      media.set(cardId, m);
    }
    return media.get(cardId);
  }
  function countPhotos(cardId, photos) {
    version++;
    const c = cards.find((x) => x.cardId === cardId);
    if (c) c.photos = photos.length;
  }
  async function addPhoto(cardId, file) {
    let image, thumb;
    try {
      image = await shrink(file, 1600, "image/jpeg", .82);
      if (image.length > 2400000) image = await shrink(file, 1300, "image/jpeg", .7);
      thumb = await shrink(file, 420, "image/jpeg", .72);
    } catch (e) { throw new Error("unreadable photo", { cause: e }); }
    const photo = { id: crypto.randomUUID(), thumb };
    await rpc("add_photo", { p_card: cardId, p_id: photo.id, p_thumb: thumb, p_image: image }, 90000);
    const m = await mediaOf(cardId);
    if (!m.photos.some((x) => x.id === photo.id)) m.photos.push(photo);
    countPhotos(cardId, m.photos);
  }
  async function deletePhoto(cardId, photoId) {
    await rpc("delete_photo", { p_id: photoId });
    const m = await mediaOf(cardId);
    m.photos = m.photos.filter((x) => x.id !== photoId);
    countPhotos(cardId, m.photos);
  }
  const fullPhoto = (photoId) => rpc("get_photo", { p_id: photoId }, 60000);

  return {
    invite, BAD_LINK, esc, placeOf, artOf, miniFace, niceDate, today, why,
    get canSave() { return canSave; }, get cards() { return cards; }, get state() { return state; },
    current, load, saveCard, deleteCard, mediaOf, addPhoto, deletePhoto, fullPhoto,
    onChange: (f) => watchers.push(f)
  };
})();
