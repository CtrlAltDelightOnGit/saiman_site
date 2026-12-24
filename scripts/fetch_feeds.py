"""Refresh the public feeds and retain each source's last good result."""

import json
import re
import subprocess
from datetime import datetime, timezone
from io import BytesIO
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener, urlopen
from xml.etree import ElementTree

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
TIKTOK_IMG_DIR = ROOT / "img" / "tiktok"
MAIN_CHANNEL = "UCxJRf8tAzMtxr1AxVEK_ilw"
VOD_CHANNEL = "UCNmza5Kai0f0nh9mIdoh3KQ"
KICK_ENABLED = True
TIKTOK_ENABLED = True
TIKTOK_HANDLE = "itsmesaimann"
TIKTOK_URL_PREFIX = f"https://www.tiktok.com/@{TIKTOK_HANDLE}/video/"
TIKTOK_COVER_WIDTH = 360
RANGES = {"week": ("7d", "week"), "allTime": ("all", "all")}
NS = {"atom": "http://www.w3.org/2005/Atom", "yt": "http://www.youtube.com/xml/schemas/2015"}
VIDEO_ID = re.compile(r"[A-Za-z0-9_-]{11}")
KICK_ID = re.compile(r"clip_[A-Za-z0-9_-]+")
TIKTOK_ID = re.compile(r"[0-9]+")
CLIP_HOSTS = {
    "twitch": {"twitch.tv", "www.twitch.tv", "clips.twitch.tv"},
    "kick": {"kick.com", "www.kick.com"},
}
CLIP_THUMB_HOSTS = {
    "twitch": {"static-cdn.jtvnw.net"},
    "kick": {"clips.kick.com"},
}


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def enabled_sources():
    platforms = ("twitch", "kick") if KICK_ENABLED else ("twitch",)
    sources = [
        "youtube_main",
        "youtube_vod",
        *(f"{platform}_{period}" for platform in platforms for period in RANGES),
    ]
    if TIKTOK_ENABLED:
        sources.append("tiktok")
    return tuple(sources)


def read_json(name):
    try:
        data = json.loads((DATA / name).read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {}
    if not isinstance(data, dict):
        raise ValueError(f"{name} must contain an object")
    return data


def write_json(name, data):
    path = DATA / name
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    temp.replace(path)


def is_short(video_id):
    request = Request(f"https://www.youtube.com/shorts/{video_id}")
    try:
        with build_opener(NoRedirect()).open(request, timeout=15) as response:
            if response.status == 200:
                return True
    except HTTPError as error:
        with error:
            if error.code in (301, 302, 303, 307, 308):
                location = urlsplit(error.headers.get("Location", ""))
                if (location.hostname in (None, "www.youtube.com", "youtube.com")
                        and location.path == "/watch"
                        and f"v={video_id}" in location.query.split("&")):
                    return False
            raise
    raise ValueError("Unrecognized YouTube Shorts response")


def best_youtube_thumbnail(video_id):
    for variant in ("maxresdefault.jpg", "sddefault.jpg"):
        url = f"https://i.ytimg.com/vi/{video_id}/{variant}"
        request = Request(url, method="HEAD")
        try:
            with urlopen(request, timeout=10) as response:
                if response.status == 200:
                    return url
        except (HTTPError, URLError, OSError):
            continue
    return f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg"


def latest_video(channel_id, skip_shorts=False):
    query = urlencode({"channel_id": channel_id})
    with urlopen(f"https://www.youtube.com/feeds/videos.xml?{query}", timeout=20) as response:
        feed = ElementTree.fromstring(response.read())
    for entry in feed.findall("atom:entry", NS):
        video_id = entry.findtext("yt:videoId", "", NS)
        title = entry.findtext("atom:title", "", NS).strip()
        published = entry.findtext("atom:published", "", NS).strip()
        if not VIDEO_ID.fullmatch(video_id) or not title:
            continue
        if skip_shorts and is_short(video_id):
            continue
        record = {
            "id": video_id,
            "title": title,
            "thumbnail": best_youtube_thumbnail(video_id),
        }
        if published:
            record["published"] = published
        return record
    raise ValueError("No eligible videos in RSS")


def clip_url_allowed(url, platform):
    try:
        parsed = urlsplit(url)
    except ValueError:
        return False
    return (
        parsed.scheme == "https"
        and not parsed.username
        and not parsed.password
        and parsed.port is None
        and parsed.netloc.lower() in CLIP_HOSTS[platform]
    )


def clip_thumbnail_allowed(url, platform):
    if not isinstance(url, str) or not url.strip():
        return None
    try:
        parsed = urlsplit(url.strip())
    except ValueError:
        return None
    if (
        parsed.scheme == "https"
        and not parsed.username
        and not parsed.password
        and parsed.port is None
        and parsed.netloc.lower() in CLIP_THUMB_HOSTS[platform]
    ):
        return url.strip()
    return None


def ranked_clips(records, platform):
    by_url = {}
    for record in records:
        if not isinstance(record, dict):
            continue
        title, url, views = (record.get(key) for key in ("title", "url", "views"))
        if not isinstance(title, str) or not title.strip() or not isinstance(url, str):
            continue
        if not clip_url_allowed(url, platform):
            continue
        if type(views) is not int or views < 0:
            continue
        thumbnail = clip_thumbnail_allowed(record.get("thumbnail"), platform)
        if url not in by_url or views > by_url[url]["views"]:
            entry = {"title": title.strip(), "url": url, "views": views}
            if thumbnail:
                entry["thumbnail"] = thumbnail
            by_url[url] = entry
    return sorted(by_url.values(), key=lambda clip: (-clip["views"], clip["url"]))[:3]


def twitch_clips(period):
    twitch_range, _ = RANGES[period]
    url = f"https://www.twitch.tv/itsmesaiman/clips?range={twitch_range}"
    result = subprocess.run(
        ["yt-dlp", "--ignore-config", "--flat-playlist", "-J", url],
        capture_output=True, check=True, encoding="utf-8", timeout=180,
    )
    records = []
    for item in json.loads(result.stdout).get("entries", []):
        if not isinstance(item, dict):
            continue
        thumb = item.get("thumbnail")
        if not thumb and isinstance(item.get("thumbnails"), list) and item["thumbnails"]:
            last = item["thumbnails"][-1]
            if isinstance(last, dict):
                thumb = last.get("url")
        records.append({
            "title": item.get("title"),
            "url": item.get("url"),
            "views": item.get("view_count"),
            "thumbnail": thumb,
        })
    return ranked_clips(records, "twitch")


def kick_clips(period):
    _, kick_range = RANGES[period]
    query = urlencode({"sort": "view", "time": kick_range})
    url = f"https://kick.com/api/v2/channels/itsmesaiman/clips?{query}"
    result = subprocess.run(
        ["curl", "--fail", "--silent", "--show-error", "--max-time", "25", url],
        capture_output=True, check=True, encoding="utf-8", timeout=30,
    )
    payload = json.loads(result.stdout)
    if not isinstance(payload, dict):
        raise ValueError("Kick clips payload must be an object")
    raw_clips = payload.get("clips")
    if not isinstance(raw_clips, list):
        raise ValueError("Kick clips payload must contain a clips list")
    records = []
    for item in raw_clips:
        if not isinstance(item, dict):
            continue
        clip_id = item.get("id")
        if isinstance(clip_id, str) and KICK_ID.fullmatch(clip_id):
            records.append({
                "title": item.get("title"),
                "url": f"https://kick.com/itsmesaiman?clip={clip_id}",
                "views": item.get("view_count", item.get("views")),
                "thumbnail": item.get("thumbnail_url"),
            })
    ranked = ranked_clips(records, "kick")
    if raw_clips and not ranked:
        raise ValueError("Kick clips list contained no valid clips")
    return ranked


def clean_tiktok_title(description):
    if not isinstance(description, str):
        return "TikTok video"
    text = re.sub(r"\s+", " ", description).strip()
    text = re.sub(r"(?:^|\s)(?:#\S+(?:\s+#\S+)*)$", "", text).strip()
    return text or "TikTok video"


def tiktok_thumb_allowed(url):
    if not isinstance(url, str) or not url.strip():
        return None
    try:
        parsed = urlsplit(url.strip())
    except ValueError:
        return None
    host = (parsed.hostname or "").lower()
    if (
        parsed.scheme == "https"
        and not parsed.username
        and not parsed.password
        and parsed.port is None
        and (
            host in ("tiktokcdn.com", "tiktokcdn-us.com")
            or host.endswith(".tiktokcdn.com")
            or host.endswith(".tiktokcdn-us.com")
        )
    ):
        return url.strip()
    return None


def pick_tiktok_cover_url(item):
    thumbs = item.get("thumbnails")
    if isinstance(thumbs, list):
        by_id = {
            t.get("id"): t.get("url")
            for t in thumbs
            if isinstance(t, dict) and isinstance(t.get("id"), str)
        }
        for preferred in ("cover", "originCover", "dynamicCover"):
            url = tiktok_thumb_allowed(by_id.get(preferred))
            if url:
                return url
        for t in thumbs:
            if isinstance(t, dict):
                url = tiktok_thumb_allowed(t.get("url"))
                if url:
                    return url
    return tiktok_thumb_allowed(item.get("thumbnail"))


def ensure_tiktok_cover(post_id, thumb_url):
    TIKTOK_IMG_DIR.mkdir(parents=True, exist_ok=True)
    dest = TIKTOK_IMG_DIR / f"{post_id}.webp"
    rel_path = f"img/tiktok/{post_id}.webp"
    if dest.exists() and dest.stat().st_size > 0:
        return rel_path
    if not thumb_url:
        return None
    tmp = dest.with_suffix(".tmp")
    try:
        from PIL import Image

        request = Request(thumb_url, headers={"User-Agent": "Mozilla/5.0"})
        with urlopen(request, timeout=20) as response:
            raw = response.read()
        with Image.open(BytesIO(raw)) as img:
            if img.mode not in ("RGB", "RGBA"):
                img = img.convert("RGB")
            if img.width > TIKTOK_COVER_WIDTH:
                new_height = max(1, round(img.height * TIKTOK_COVER_WIDTH / img.width))
                img = img.resize((TIKTOK_COVER_WIDTH, new_height), Image.Resampling.LANCZOS)
            img.save(tmp, format="WEBP", quality=75, method=6)
        tmp.replace(dest)
        return rel_path
    except Exception as error:
        if tmp.exists():
            tmp.unlink(missing_ok=True)
        print(f"tiktok cover {post_id}: skipped ({error})", flush=True)
        return None


def tiktok_posts():
    url = f"https://www.tiktok.com/@{TIKTOK_HANDLE}"
    result = subprocess.run(
        ["yt-dlp", "--ignore-config", "--flat-playlist", "-J", "--playlist-end", "6", url],
        capture_output=True, check=True, encoding="utf-8", timeout=180,
    )
    by_id = {}
    for item in json.loads(result.stdout).get("entries", []):
        if not isinstance(item, dict):
            continue
        post_id = item.get("id")
        post_url = item.get("url")
        if not isinstance(post_id, str) or not TIKTOK_ID.fullmatch(post_id):
            continue
        if post_url != f"{TIKTOK_URL_PREFIX}{post_id}":
            continue
        timestamp = item.get("timestamp")
        if not isinstance(timestamp, (int, float)) or isinstance(timestamp, bool) or timestamp <= 0:
            timestamp = 0
        views = item.get("view_count")
        valid_views = views if (type(views) is int and views >= 0) else None
        by_id[post_id] = {
            "id": post_id,
            "url": post_url,
            "title": clean_tiktok_title(item.get("description")),
            "views": valid_views,
            "timestamp": timestamp,
            "thumb_url": pick_tiktok_cover_url(item),
        }
    top = sorted(by_id.values(), key=lambda p: (-p["timestamp"], p["id"]))[:4]
    if not top:
        return []
    posts = []
    keep_ids = set()
    for item in top:
        keep_ids.add(item["id"])
        entry = {
            "id": item["id"],
            "url": item["url"],
            "title": item["title"],
        }
        if item["views"] is not None:
            entry["views"] = item["views"]
        if item["timestamp"] > 0:
            entry["published"] = datetime.fromtimestamp(
                item["timestamp"], timezone.utc
            ).isoformat(timespec="seconds")
        cover = ensure_tiktok_cover(item["id"], item["thumb_url"])
        if cover:
            entry["cover"] = cover
        posts.append(entry)
    if TIKTOK_IMG_DIR.exists():
        for existing in TIKTOK_IMG_DIR.glob("*.webp"):
            if existing.stem not in keep_ids:
                existing.unlink(missing_ok=True)
    return posts


def refresh(source, fetch, status, allow_empty=False):
    try:
        result = fetch()
        if not result and not allow_empty:
            raise ValueError("No valid records")
    except (OSError, ValueError, ElementTree.ParseError, subprocess.SubprocessError, AttributeError, TypeError) as error:
        detail = getattr(error, "stderr", None) or str(error)
        print(f"{source}: keeping last good data ({detail.strip()})", flush=True)
        return None
    status[source] = datetime.now(timezone.utc).isoformat(timespec="seconds")
    print(f"{source}: refreshed", flush=True)
    return result


def export_clip(clip):
    entry = {"title": clip["title"], "url": clip["url"], "views": clip["views"]}
    if clip.get("thumbnail"):
        entry["thumbnail"] = clip["thumbnail"]
    return entry


def main():
    status_data = read_json("status.json")
    status = status_data.get("last_good", {})
    previous_rankings = status_data.get("clip_rankings", {})
    rankings = {}

    previous_videos = read_json("videos.json")
    videos = {}
    for key, channel in (("main", MAIN_CHANNEL), ("vod", VOD_CHANNEL)):
        video = refresh(f"youtube_{key}", lambda: latest_video(channel, skip_shorts=key == "main"), status)
        videos[key] = video or (None if previous_videos.get("sample") else previous_videos.get(key))
    write_json("videos.json", videos)

    previous_clips = read_json("clips.json")
    clips = {}
    platforms = ("twitch", "kick") if KICK_ENABLED else ("twitch",)
    for period in RANGES:
        published = [] if previous_clips.get("sample") else previous_clips.get(period, [])
        published = [
            clip for clip in published
            if any(clip_url_allowed(clip["url"], platform) for platform in platforms)
        ]
        candidates = []
        missing_rankings = False
        for platform, fetch in (("twitch", twitch_clips), ("kick", kick_clips)):
            source = f"{platform}_{period}"
            if platform not in platforms:
                continue
            entries = refresh(source, lambda: fetch(period), status, allow_empty=(source == "kick_week"))
            if entries is None:
                entries = ranked_clips(previous_rankings.get(source, []), platform)
                if not entries and any(clip_url_allowed(clip["url"], platform) for clip in published):
                    missing_rankings = True
            rankings[source] = entries
            candidates.extend(entries)
        if not missing_rankings:
            top = sorted(candidates, key=lambda clip: (-clip["views"], clip["url"]))[:3]
            clips[period] = [export_clip(clip) for clip in top]
        else:
            # If the runner lost its cache, keep the published order until the affected source recovers.
            clips[period] = published
    write_json("clips.json", clips)

    if TIKTOK_ENABLED:
        previous_tiktok = read_json("tiktok.json")
        posts = refresh("tiktok", tiktok_posts, status)
        if posts is not None:
            write_json("tiktok.json", {"posts": posts})
        elif "posts" in previous_tiktok:
            write_json("tiktok.json", {"posts": previous_tiktok["posts"]})

    write_json("status.json", {"last_good": status, "clip_rankings": rankings})


if __name__ == "__main__":
    main()
