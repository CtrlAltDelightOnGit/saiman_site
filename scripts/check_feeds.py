"""Offline checks for Kick clip empty-week and failure handling."""

import json
import subprocess
import tempfile
from pathlib import Path
from types import SimpleNamespace

import fetch_feeds

GOOD_KICK_CLIP = {
    "id": "clip_01ABC",
    "title": "Good Kick clip",
    "view_count": 42,
    "thumbnail_url": "https://clips.kick.com/thumb.webp",
}

OLD_KICK_CLIP = {
    "title": "Old Kick clip",
    "url": "https://kick.com/itsmesaiman?clip=clip_01OLD",
    "views": 999,
}

TWITCH_CLIP = {
    "title": "Fresh Twitch clip",
    "url": "https://clips.twitch.tv/FreshClip",
    "views": 100,
}

OLD_TIMESTAMP = "2026-01-01T00:00:00+00:00"


def make_fake_run(handler):
    def fake_run(cmd, **kwargs):
        url = cmd[-1]
        return handler(url)

    return fake_run


def run_case(period, allow_empty, payload=None, error=None):
    original_run = fetch_feeds.subprocess.run
    source = f"kick_{period}"
    status = {source: OLD_TIMESTAMP}

    def handler(_url):
        if error is not None:
            raise error
        return SimpleNamespace(stdout=json.dumps(payload))

    fetch_feeds.subprocess.run = make_fake_run(handler)
    try:
        result = fetch_feeds.refresh(
            source,
            lambda: fetch_feeds.kick_clips(period),
            status,
            allow_empty=allow_empty,
        )
    finally:
        fetch_feeds.subprocess.run = original_run
    return result, status[source]


def test_kick_refresh_cases():
    # Valid empty week -> [] and timestamp updated
    result, ts = run_case("week", True, payload={"clips": []})
    assert result == [], f"expected [], got {result!r}"
    assert ts != OLD_TIMESTAMP, "expected kick_week timestamp to advance"

    # Valid nonempty week -> clip returned and timestamp updated
    result, ts = run_case("week", True, payload={"clips": [GOOD_KICK_CLIP]})
    assert result is not None and len(result) == 1, f"expected 1 clip, got {result!r}"
    assert result[0]["url"] == "https://kick.com/itsmesaiman?clip=clip_01ABC"
    assert ts != OLD_TIMESTAMP, "expected kick_week timestamp to advance"

    # Invalid payloads -> None and timestamp unchanged
    for bad_payload in (
        {"message": "x"},
        {"clips": None},
        {"clips": [{"id": "clip_01BAD", "title": "", "view_count": -1}]},
        {"clips": [{"id": "not_a_clip", "title": "Bad id", "view_count": 5}]},
    ):
        result, ts = run_case("week", True, payload=bad_payload)
        assert result is None, f"expected None for {bad_payload!r}, got {result!r}"
        assert ts == OLD_TIMESTAMP, f"timestamp changed for {bad_payload!r}"

    # Upstream failure -> None and timestamp unchanged
    err = subprocess.CalledProcessError(1, ["curl"], stderr="connection failed")
    result, ts = run_case("week", True, error=err)
    assert result is None, f"expected None on CalledProcessError, got {result!r}"
    assert ts == OLD_TIMESTAMP, "timestamp changed on CalledProcessError"

    # Empty allTime -> None and timestamp unchanged
    result, ts = run_case("allTime", False, payload={"clips": []})
    assert result is None, f"expected None for empty allTime, got {result!r}"
    assert ts == OLD_TIMESTAMP, "timestamp changed for empty allTime"


def test_main_clears_empty_kick_week():
    original_data = fetch_feeds.DATA
    original_img_dir = fetch_feeds.TIKTOK_IMG_DIR
    original_run = fetch_feeds.subprocess.run
    original_latest_video = fetch_feeds.latest_video
    original_twitch_clips = fetch_feeds.twitch_clips
    original_tiktok_posts = fetch_feeds.tiktok_posts

    def fake_handler(url):
        if "time=week" in url:
            return SimpleNamespace(stdout=json.dumps({"clips": []}))
        return SimpleNamespace(stdout=json.dumps({"clips": [GOOD_KICK_CLIP]}))

    with tempfile.TemporaryDirectory() as tmp:
        tmp_path = Path(tmp)
        data_dir = tmp_path / "data"
        img_dir = tmp_path / "img" / "tiktok"
        data_dir.mkdir(parents=True)

        (data_dir / "clips.json").write_text(
            json.dumps({"week": [OLD_KICK_CLIP], "allTime": [OLD_KICK_CLIP]}),
            encoding="utf-8",
        )
        (data_dir / "status.json").write_text(
            json.dumps({
                "last_good": {"kick_week": OLD_TIMESTAMP, "kick_allTime": OLD_TIMESTAMP},
                "clip_rankings": {"kick_week": [OLD_KICK_CLIP], "kick_allTime": [OLD_KICK_CLIP]},
            }),
            encoding="utf-8",
        )

        fetch_feeds.DATA = data_dir
        fetch_feeds.TIKTOK_IMG_DIR = img_dir
        fetch_feeds.subprocess.run = make_fake_run(fake_handler)
        fetch_feeds.latest_video = lambda channel_id, skip_shorts=False: {
            "id": "abcdefghijk",
            "title": "Test video",
            "thumbnail": "https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg",
        }
        fetch_feeds.twitch_clips = lambda period: [TWITCH_CLIP]
        fetch_feeds.tiktok_posts = lambda: [
            {
                "id": "1234567890",
                "url": "https://www.tiktok.com/@itsmesaimann/video/1234567890",
                "title": "Test TikTok",
            }
        ]
        try:
            fetch_feeds.main()
        finally:
            fetch_feeds.DATA = original_data
            fetch_feeds.TIKTOK_IMG_DIR = original_img_dir
            fetch_feeds.subprocess.run = original_run
            fetch_feeds.latest_video = original_latest_video
            fetch_feeds.twitch_clips = original_twitch_clips
            fetch_feeds.tiktok_posts = original_tiktok_posts

        clips = json.loads((data_dir / "clips.json").read_text(encoding="utf-8"))
        status = json.loads((data_dir / "status.json").read_text(encoding="utf-8"))

        week_urls = [c["url"] for c in clips["week"]]
        assert OLD_KICK_CLIP["url"] not in week_urls, f"old Kick clip remained in week: {week_urls}"
        assert TWITCH_CLIP["url"] in week_urls, f"Twitch clip missing from week: {week_urls}"
        assert status["clip_rankings"]["kick_week"] == [], (
            f"expected empty kick_week ranking, got {status['clip_rankings']['kick_week']!r}"
        )
        assert status["last_good"]["kick_week"] != OLD_TIMESTAMP, "kick_week timestamp not updated"
        assert status["last_good"]["kick_allTime"] != OLD_TIMESTAMP, "kick_allTime timestamp not updated"


if __name__ == "__main__":
    test_kick_refresh_cases()
    test_main_clears_empty_kick_week()
    print("Feed checks passed")
