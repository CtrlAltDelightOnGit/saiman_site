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

function getLiveState() {
  return "unknown";
}

function makeElement(tag, text, className) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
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
  if (typeof video?.id !== "string" || !/^[\w-]{11}$/.test(video.id) || typeof video.title !== "string" || !video.title.trim()) {
    return null;
  }
  const card = makeElement("article", "", "video-card");
  if (label) card.append(makeElement("h3", label));

  const facade = makeElement("button", "", "video-facade");
  facade.type = "button";
  facade.setAttribute("aria-label", `Play ${video.title}`);
  const host = ["i.ytimg.com"];
  const thumbnail = allowedUrl(video.thumbnail, host);
  if (thumbnail) {
    const image = makeElement("img");
    image.src = thumbnail.href;
    image.alt = "";
    image.loading = "lazy";
    facade.append(image);
  }
  const play = makeElement("span", "▶", "play-mark");
  play.setAttribute("aria-hidden", "true");
  facade.append(play);
  facade.addEventListener("click", () => {
    const frame = makeElement("iframe", "", "stage");
    frame.title = video.title;
    frame.src = `https://www.youtube-nocookie.com/embed/${video.id}?autoplay=1`;
    frame.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
    frame.allowFullscreen = true;
    facade.replaceWith(frame);
    frame.focus();
  }, { once: true });

  const link = makeElement("a", video.title, "video-title");
  link.href = `https://www.youtube.com/watch?v=${video.id}`;
  card.append(facade, link);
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
    document.querySelector("[data-last-stream]").hidden = false;
    return;
  }

  const controls = document.querySelector("[data-switch]");
  const buttons = [...controls.querySelectorAll("button")];
  const frame = stream.querySelector("iframe");
  const link = stream.querySelector("[data-player-link]");
  controls.hidden = false;
  for (const button of buttons) {
    button.addEventListener("click", () => {
      if (button.getAttribute("aria-pressed") === "true") return;
      const platform = livePlayers[button.dataset.platform];
      frame.src = platform.embed;
      frame.title = `ItsmeSaiman on ${platform.name}`;
      link.href = platform.url;
      link.textContent = `Open ${platform.name}`;
      for (const option of buttons) option.setAttribute("aria-pressed", String(option === button));
    });
  }
}

function setupSchedule() {
  const list = document.querySelector("[data-schedule]");
  try {
    for (const slot of getSchedule()) {
      const item = makeElement("li");
      item.append(makeElement("span", slot.day));
      const time = makeElement(slot.time ? "time" : "span", slot.time ?? "Off");
      if (slot.time) time.dateTime = slot.dateTime;
      item.append(time);
      list.append(item);
    }
    document.querySelector("[data-schedule-fallback]").hidden = true;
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
      const url = allowedUrl(clip?.url, ["kick.com", "www.kick.com", "twitch.tv", "www.twitch.tv", "clips.twitch.tv"]);
      if (!url || typeof clip.title !== "string" || !clip.title.trim()) continue;
      const platform = url.hostname.endsWith("kick.com") ? "Kick" : "Twitch";
      const item = makeElement("li");
      const link = makeElement("a", clip.title);
      link.href = url.href;
      item.append(link, makeElement("span", platform));
      list.append(item);
      if (list.childElementCount === 3) break;
    }
    group.hidden = !list.childElementCount;
  }
  container.hidden = !container.querySelector("section:not([hidden])");
}

function setupTikTok() {
  const container = document.querySelector("[data-tiktok]");
  if (!("IntersectionObserver" in window)) return;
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
    };
    window.addEventListener("message", resize);
    container.append(frame);
    window.setTimeout(() => {
      if (!frame.classList.contains("is-pending")) return;
      window.removeEventListener("message", resize);
      frame.remove();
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
    const link = makeElement("a", typeof post.caption === "string" && post.caption.trim() ? post.caption : "View post on Instagram");
    link.href = url.href;
    item.append(link);
    list.append(item);
  }
  section.hidden = !list.childElementCount;
}

for (const button of document.querySelectorAll("[data-copy]")) {
  button.hidden = false;
  button.addEventListener("click", async () => {
    const panel = button.closest(".donation");
    const address = panel.querySelector("[data-address]");
    const status = panel.querySelector("[data-copy-status]");
    try {
      await navigator.clipboard.writeText(address.textContent.trim());
      status.textContent = "Address copied";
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
  setupInstagram();
}
