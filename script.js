(() => {
  "use strict";

  const COMMONS = "https://commons.wikimedia.org/w/api.php";
  const OK_MIME = /^image\/(jpeg|png|webp)$/i;
  const MIN_WIDTH = 1000;

  const body = document.body;
  const stage = document.getElementById("stage");
  const card = document.getElementById("card");
  const photo = document.getElementById("photo");
  const desc = document.getElementById("desc");
  const magnify = document.getElementById("magnify");

  let busy = false;
  let requestId = 0;
  let lastTitle = "";

  /* ---------- text helpers ---------- */

  const strip = (html) => {
    if (!html) return "";
    const el = new DOMParser().parseFromString(String(html), "text/html");
    return (el.body.textContent || "").replace(/\s+/g, " ").trim();
  };

  const clip = (text, max = 220) => {
    if (text.length <= max) return text;
    const cut = text.slice(0, max);
    const at = cut.lastIndexOf(" ");
    return (at > max * 0.6 ? cut.slice(0, at) : cut).replace(/[.,;:—\-\s]+$/, "") + "…";
  };

  const cleanTitle = (title) =>
    String(title || "")
      .replace(/^File:/i, "")
      .replace(/\.(jpe?g|png|gif|webp|tiff?|svg)$/i, "")
      .replace(/_/g, " ");

  const dropLangPrefix = (text) =>
    text.replace(/^(English|Español|Français|Deutsch|Italiano|Português|Nederlands|Polski)\s*:\s*/i, "");

  /* ---------- data ---------- */

  async function queryCommons() {
    const params = new URLSearchParams({
      action: "query",
      format: "json",
      formatversion: "2",
      origin: "*",
      generator: "random",
      grnnamespace: "6",
      grnlimit: "12",
      prop: "imageinfo",
      iiprop: "url|mime|size|extmetadata",
      iiurlwidth: "800",
      _: `${Date.now()}${Math.random().toString(36).slice(2, 7)}`,
    });

    const res = await fetch(`${COMMONS}?${params}`, { cache: "no-store" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = await res.json();
    return data?.query?.pages ?? [];
  }

  const preload = (src) =>
    new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(src);
      img.onerror = () => reject(new Error("Image failed to load"));
      img.src = src;
    });

  function render(page) {
    const info = page.imageinfo[0];
    const meta = info.extmetadata || {};
    const title = cleanTitle(page.title);

    let text = dropLangPrefix(strip(meta.ImageDescription?.value));
    if (!text) text = title;

    desc.textContent = clip(text);
    photo.alt = clip(text, 150);
    magnify.href =
      info.descriptionurl || `https://commons.wikimedia.org/wiki/${encodeURIComponent(page.title)}`;
  }

  /* ---------- loader ---------- */

  async function next() {
    if (busy) return;
    busy = true;

    const myRequest = ++requestId;
    card.classList.add("is-loading");

    let page = null;
    let source = null;

    for (let round = 0; round < 3 && !page; round++) {
      try {
        const pages = await queryCommons();
        if (myRequest !== requestId) return;

        const eligible = pages.filter((p) => {
          const i = p.imageinfo?.[0];
          if (!i || !OK_MIME.test(i.mime || "") || (i.width || 0) < MIN_WIDTH) return false;
          if (p.title === lastTitle) return false;
          if (!(i.thumburl || i.url)) return false;
          const ratio = i.width && i.height ? i.width / i.height : 1.4;
          return ratio >= 0.72 && ratio <= 2.5;
        });

        // Shuffle so the result feels random; keep order stable within one round.
        for (let k = eligible.length - 1; k > 0; k--) {
          const j = Math.floor(Math.random() * (k + 1));
          [eligible[k], eligible[j]] = [eligible[j], eligible[k]];
        }

        const candidates = eligible.length
          ? eligible
          : pages.filter((p) => {
              const i = p.imageinfo?.[0];
              return i && OK_MIME.test(i.mime || "") && (i.width || 0) >= MIN_WIDTH && p.title !== lastTitle;
            });

        for (const candidate of candidates.slice(0, 6)) {
          const info = candidate.imageinfo[0];
          const src = info.thumburl || info.url;
          try {
            await preload(src);
            page = candidate;
            source = src;
            break;
          } catch {
            /* try the next file */
          }
        }
      } catch (err) {
        console.warn("Commons query failed:", err);
      }
    }

    if (myRequest !== requestId) {
      busy = false;
      return;
    }

    if (!page) {
      card.classList.remove("is-loading");
      busy = false;
      // One quiet retry in case Wikimedia hiccuped; a click also retries.
      if (!body.classList.contains("is-ready")) setTimeout(next, 4000);
      return;
    }

    lastTitle = page.title;
    render(page);
    photo.src = source;

    // Wait for the image to be decodable, then fade the card in.
    if (photo.decode) {
      try { await photo.decode(); } catch { /* ignore */ }
    }
    if (myRequest !== requestId) {
      busy = false;
      return;
    }

    body.classList.add("is-ready");
    card.classList.remove("is-loading");
    busy = false;
  }

  /* ---------- wiring ---------- */

  next();

  stage.addEventListener("click", (e) => {
    if (e.target.closest("a")) return;
    if (body.classList.contains("is-ready")) next();
  });

  window.addEventListener("keydown", (e) => {
    if (e.key === " " || e.key === "Enter" || e.key === "ArrowRight") {
      e.preventDefault();
      next();
    }
  });
})();
