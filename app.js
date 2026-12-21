"use strict";

const livePlayers = {
  kick: {
    name: "Kick",
    url: "https://kick.com/itsmesaiman",
    embed: "https://player.kick.com/itsmesaiman?autoplay=true&muted=true",
  },
  twitch: {
    name: "Twitch",
    url: "https://twitch.tv/itsmesaiman",
    embed: "https://player.twitch.tv/?channel=itsmesaiman&parent=itsmesaiman.com&parent=www.itsmesaiman.com&muted=true",
  },
};

const CLIP_HOSTS = ["kick.com", "www.kick.com", "twitch.tv", "www.twitch.tv", "clips.twitch.tv"];
const CLIP_THUMB_HOSTS = ["clips.kick.com", "static-cdn.jtvnw.net"];

const viewFormatter = new Intl.NumberFormat(undefined, {
  notation: "compact",
  maximumFractionDigits: 1,
});

const publishedFormatter = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
});

function getLiveState() {
  return "unknown";
}

function cleanTitle(text) {
  if (typeof text !== "string") return "";
  return text.replace(/[\u{1F1E6}-\u{1F1FF}]{2}/gu, "").replace(/\s+/g, " ").trim();
}

function formatPublished(iso) {
  if (typeof iso !== "string" || !iso.trim()) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return publishedFormatter.format(date);
}

function makeElement(tag, text, className) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function makePlayIcon() {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", "M8 5v14l11-7z");
  svg.append(path);
  return svg;
}

async function readFeed(name) {
  try {
    const response = await fetch(`data/${name}.json`, { signal: AbortSignal.timeout(6000) });
    if (response.ok) return await response.json();
  } catch {
    // The direct platform links remain available when a feed cannot be read.
  }
  return null;
}

function allowedUrl(value, hosts) {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password && !url.port && hosts.includes(url.hostname)) {
      return url;
    }
  } catch {
    return null;
  }
  return null;
}

function videoCard(video, label) {
  const title = cleanTitle(video?.title);
  if (typeof video?.id !== "string" || !/^[\w-]{11}$/.test(video.id) || !title) {
    return null;
  }
  const card = makeElement("article", "", "video-card");

  const facade = makeElement("button", "", "video-facade");
  facade.type = "button";
  facade.setAttribute("aria-label", `Play ${title}`);
  const thumbnail = allowedUrl(video.thumbnail, ["i.ytimg.com"]);
  if (thumbnail) {
    const image = makeElement("img");
    image.src = thumbnail.href;
    image.alt = "";
    image.loading = "lazy";
    facade.append(image);
  }
  const play = makeElement("span", "", "play-mark");
  play.setAttribute("aria-hidden", "true");
  play.append(makePlayIcon());
  facade.append(play);
  facade.addEventListener("click", () => {
    const frame = makeElement("iframe", "", "stage");
    frame.title = title;
    frame.src = `https://www.youtube-nocookie.com/embed/${video.id}?autoplay=1`;
    frame.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
    frame.allowFullscreen = true;
    facade.replaceWith(frame);
    frame.focus();
  }, { once: true });

  const body = makeElement("div", "", "video-body");
  if (label) {
    const dateText = formatPublished(video.published);
    const metaText = dateText ? `${label} \u00b7 ${dateText}` : label;
    body.append(makeElement("h3", metaText, "eyebrow"));
  }
  const link = makeElement("a", title, "video-title");
  link.href = `https://www.youtube.com/watch?v=${video.id}`;
  body.append(link);

  card.append(facade, body);
  return card;
}

function addSkeleton(container, className, count) {
  container.hidden = false;
  container.setAttribute("aria-busy", "true");
  const loading = makeElement("div", "", `loading ${className}`);
  loading.setAttribute("aria-hidden", "true");
  for (let index = 0; index < count; index++) loading.append(makeElement("span"));
  container.prepend(loading);
  return () => {
    loading.remove();
    container.removeAttribute("aria-busy");
  };
}

function setupStream(state) {
  const stream = document.querySelector("[data-player]");
  const badge = document.querySelector("[data-live-status]");
  if (badge && state !== "unknown") {
    badge.textContent = state === "offline" ? "Offline" : "Live";
    badge.classList.toggle("is-live", state === "live");
    badge.hidden = state === "offline" && !stream;
  }
  if (!stream) return;
  if (state === "offline") {
    stream.remove();
    const playerLink = document.querySelector("[data-player-link]");
    if (playerLink) playerLink.hidden = true;
    document.querySelector("[data-last-stream]").hidden = false;
    return;
  }

  const controls = document.querySelector("[data-switch]");
  const buttons = [...controls.querySelectorAll("button")];
  const frame = stream.querySelector("iframe");
  const link = document.querySelector("[data-player-link]");
  const linkLabel = link?.querySelector("[data-player-link-label]");
  controls.hidden = false;
  for (const button of buttons) {
    button.addEventListener("click", () => {
      if (button.getAttribute("aria-pressed") === "true") return;
      const platform = livePlayers[button.dataset.platform];
      frame.src = platform.embed;
      frame.title = `ItsmeSaiman on ${platform.name}`;
      if (link) {
        link.href = platform.url;
        if (linkLabel) {
          linkLabel.textContent = `Open ${platform.name}`;
        } else {
          link.textContent = `Open ${platform.name}`;
        }
      }
      for (const option of buttons) option.setAttribute("aria-pressed", String(option === button));
    });
  }
}

function setupSchedule() {
  const list = document.querySelector("[data-schedule]");
  const summaryEl = document.querySelector("[data-schedule-summary]");
  const fallbackEl = document.querySelector("[data-schedule-fallback]");
  if (!list || typeof getScheduleSummary !== "function") return;
  try {
    const summary = getScheduleSummary();
    summaryEl.textContent = summary.text;
    for (const slot of summary.slots) {
      const item = makeElement("li", "", "schedule-pill");
      if (!slot.time) item.classList.add("is-off");
      if (slot.isToday) {
        item.classList.add("is-today");
        item.setAttribute("aria-current", "date");
      }
      item.title = slot.time ? `${slot.day}: ${slot.time}` : `${slot.day}: Off`;
      item.append(makeElement("span", slot.shortDay, "schedule-pill-day"));
      const tagText = slot.isToday ? "Today" : (slot.time ? "Live" : "Off");
      item.append(makeElement("span", tagText, "schedule-pill-tag"));
      list.append(item);
    }
    fallbackEl.hidden = true;
    summaryEl.hidden = false;
    list.hidden = false;
  } catch {
    // Keep the plain Dhaka schedule if local formatting is unavailable.
  }
}

async function setupVideos(state) {
  const container = document.querySelector("[data-videos]");
  const done = addSkeleton(container, "video-loading", 2);
  const feed = await readFeed("videos");
  done();
  const video = videoCard(feed?.main, "Latest video");
  const vod = videoCard(feed?.vod, "Latest VOD");
  for (const card of [video, vod]) if (card) container.append(card);
  container.hidden = !container.childElementCount;
  if (state === "offline") {
    const lastStream = videoCard(feed?.vod);
    if (lastStream) document.querySelector("[data-last-video]").append(lastStream);
  }
}

async function setupClips() {
  const container = document.querySelector("[data-clips]");
  const done = addSkeleton(container, "clip-loading", 2);
  const feed = await readFeed("clips");
  done();
  for (const group of container.querySelectorAll("[data-clip-group]")) {
    const list = group.querySelector("ul");
    const entries = feed?.[group.dataset.clipGroup];
    if (!Array.isArray(entries)) continue;
    for (const clip of entries) {
      const url = allowedUrl(clip?.url, CLIP_HOSTS);
      const title = cleanTitle(clip?.title);
      if (!url || !title) continue;
      const platform = url.hostname.endsWith("kick.com") ? "Kick" : "Twitch";
      const rank = String(list.childElementCount + 1).padStart(2, "0");

      const item = makeElement("li");
      const row = makeElement("a", "", "clip-row");
      row.href = url.href;
      row.append(makeElement("span", rank, "clip-rank"));

      const thumbUrl = allowedUrl(clip.thumbnail, CLIP_THUMB_HOSTS);
      if (thumbUrl) {
        const thumbWrap = makeElement("span", "", "clip-thumb");
        const img = makeElement("img");
        img.src = thumbUrl.href;
        img.alt = "";
        img.loading = "lazy";
        img.addEventListener("error", () => thumbWrap.remove(), { once: true });
        thumbWrap.append(img);
        row.append(thumbWrap);
      }

      const info = makeElement("span", "", "clip-info");
      info.append(makeElement("span", title, "clip-title"));

      const meta = makeElement("span", "", "clip-meta");
      if (Number.isInteger(clip.views) && clip.views >= 0) {
        meta.append(makeElement("span", `${viewFormatter.format(clip.views)} views`));
      }
      meta.append(makeElement("span", platform, "platform-badge"));
      info.append(meta);

      row.append(info);
      item.append(row);
      list.append(item);
      if (list.childElementCount === 3) break;
    }
    group.hidden = !list.childElementCount;
  }
  container.hidden = !container.querySelector("section:not([hidden])");
}

function setupTikTok() {
  const container = document.querySelector("[data-tiktok]");
  const fallback = document.querySelector("[data-tiktok-fallback]");
  if (!container || !("IntersectionObserver" in window)) return;
  const observer = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    observer.disconnect();
    const handle = container.dataset.uniqueId;
    if (!/^[\w.]+$/.test(handle)) return;
    const frame = makeElement("iframe");
    frame.title = "ItsmeSaiman on TikTok";
    frame.name = "__tt_embed__saimanCreator";
    frame.classList.add("is-pending");
    frame.setAttribute("sandbox", "allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox");
    frame.referrerPolicy = "strict-origin";
    // Use the creator frame URL from TikTok's embed library. Keep its script outside the site.
    frame.src = `https://www.tiktok.com/embed/@${handle}?embedFrom=oembed`;
    const resize = (event) => {
      if (event.origin !== "https://www.tiktok.com" || event.source !== frame.contentWindow) return;
      let message;
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }
      if (message?.signalSource !== frame.name || !Number.isFinite(message.height) || message.height <= 0) return;
      frame.style.height = `${Math.min(message.height, 900)}px`;
      frame.classList.remove("is-pending");
      if (fallback) fallback.hidden = true;
    };
    window.addEventListener("message", resize);
    container.append(frame);
    window.setTimeout(() => {
      if (!frame.classList.contains("is-pending")) return;
      window.removeEventListener("message", resize);
      frame.remove();
      if (fallback) fallback.hidden = false;
    }, 12000);
  });
  observer.observe(container.parentElement);
}

async function setupInstagram() {
  const section = document.querySelector("[data-instagram]");
  const list = section.querySelector("ul");
  const feed = await readFeed("instagram");
  if (!Array.isArray(feed?.posts)) return;
  for (const post of feed.posts) {
    const url = allowedUrl(post?.url, ["www.instagram.com", "instagram.com"]);
    if (!url) continue;
    const item = makeElement("li");
    const caption = cleanTitle(post.caption);
    const link = makeElement("a", caption || "View post on Instagram");
    link.href = url.href;
    item.append(link);
    list.append(item);
  }
  section.hidden = !list.childElementCount;
}

for (const button of document.querySelectorAll("[data-copy]")) {
  button.hidden = false;
  const defaultLabel = button.textContent;
  let resetTimer = null;
  button.addEventListener("click", async () => {
    const panel = button.closest(".donation");
    const address = panel.querySelector("[data-address]");
    const status = panel.querySelector("[data-copy-status]");
    try {
      await navigator.clipboard.writeText(address.textContent.trim());
      button.textContent = "Copied";
      button.classList.add("is-copied");
      status.textContent = "Address copied";
      window.clearTimeout(resetTimer);
      resetTimer = window.setTimeout(() => {
        button.textContent = defaultLabel;
        button.classList.remove("is-copied");
      }, 2500);
    } catch {
      const range = document.createRange();
      range.selectNodeContents(address);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      status.textContent = "Address selected. Copy it to your clipboard.";
    }
  });
}

const liveState = getLiveState();
setupStream(liveState);
const business = document.querySelector("[data-business]");
if (business) {
  business.href = `mailto:${["simonchy26", "gmail.com"].join("@")}`;
  setupSchedule();
  setupVideos(liveState);
  setupClips();
  setupTikTok();
  // ponytail: enable with ISSUE-001
  // setupInstagram();
}
