#!/usr/bin/env python3
"""Syncs Google Play Store listing text & graphic assets (icon, feature graphic,
and phone screenshots) for Cabi Go and CABI Drive using Application Default
Credentials (keyless GitHub OIDC Workload Identity Federation)."""

from __future__ import annotations

import sys
from pathlib import Path
import google.auth
from googleapiclient.discovery import build
from googleapiclient.errors import HttpError
from googleapiclient.http import MediaFileUpload

ROOT = Path(__file__).resolve().parent
SCOPES = ["https://www.googleapis.com/auth/androidpublisher"]

APPS = [
    {
        "name": "Cabi Go",
        "package_name": "africa.cabi.passenger",
        "dir": ROOT / "cabi_go",
        "title": "Cabi Go",
        "short_description": "Book safe, transparent rides and express courier deliveries across Kenya.",
        "full_description": (
            "Cabi Go is Kenya's modern ride-hailing and courier app built for reliable, "
            "transparent everyday mobility.\n\n"
            "• Transparent Upfront Fares: See the exact fare for Cabi Standard, Cabi Comfort, "
            "Cabi Executive, and Express Courier before you confirm — zero hidden fees.\n"
            "• Verified Drivers & Live GPS Safety: Track every trip in real time, share your "
            "live trip status with trusted contacts, access digital waybills, and reach 24/7 SOS assistance.\n"
            "• Personal & Corporate Rides: Pay seamlessly with Cash, Cabi Wallet, or an approved "
            "Corporate Business Account with automated digital receipts.\n"
            "• Fast Pickups Across Kenya: Get matched with nearby verified partners across Nairobi "
            "and major Kenyan cities in seconds."
        ),
        "icon": "app_icon_512.png",
        "feature_graphic": "feature_graphic_1024x500.png",
        "screenshots": [
            "go_1_book_ride.png",
            "go_2_upfront_fares.png",
            "go_3_live_tracking.png",
            "go_4_wallet_corporate.png",
        ],
    },
    {
        "name": "CABI Drive",
        "package_name": "africa.cabi.driver",
        "dir": ROOT / "cabi_drive",
        "title": "CABI Drive: Partner Driver App",
        "short_description": "Drive smarter across Kenya with upfront fares, live GPS, and transparent pay.",
        "full_description": (
            "CABI Drive is the official partner driver app for CABI Africa, designed to put "
            "Kenyan drivers and fleet partners in control of every trip and shilling earned.\n\n"
            "• Upfront Trip Details: View exact pickup distance, destination, service tier, and "
            "estimated earnings before accepting any ride.\n"
            "• Custom Pick-Up Radius & Flexible Schedule: Go online in one smooth slide, set your "
            "preferred active pick-up radius, and drive when it suits you.\n"
            "• Turn-by-Turn GPS & Safety Shield: Stay guided with real-time navigation, active "
            "trip tracking, digital waybills, and one-tap SOS support.\n"
            "• Live Earnings & Fast Payouts: Track daily trips, weekly performance analytics, "
            "and direct settlement right inside the app."
        ),
        "icon": "app_icon_512.png",
        "feature_graphic": "feature_graphic_1024x500.png",
        "screenshots": [
            "drive_1_go_online.png",
            "drive_2_smart_dispatch.png",
            "drive_3_navigation.png",
            "drive_4_earnings.png",
        ],
    },
]


def sync_app(service, app: dict) -> None:
    pkg = app["package_name"]
    asset_dir: Path = app["dir"]
    print(f"\n=== Syncing {app['name']} ({pkg}) ===")

    edit = service.edits().insert(body={}, packageName=pkg).execute()
    edit_id = edit["id"]
    print(f"Created edit: {edit_id}")

    details = service.edits().details().get(packageName=pkg, editId=edit_id).execute()
    default_lang = details.get("defaultLanguage") or "en-US"
    existing = service.edits().listings().list(packageName=pkg, editId=edit_id).execute()
    existing_langs = [item["language"] for item in existing.get("listings", [])]
    print(f"Default language: {default_lang} | Existing listings: {existing_langs}")

    target_langs = [default_lang]
    for lang in target_langs:
        existing_entry = next(
            (x for x in existing.get("listings", []) if x.get("language") == lang), {}
        )
        listing_body = {
            "language": lang,
            "title": existing_entry.get("title") or app["title"],
            "shortDescription": existing_entry.get("shortDescription") or app["short_description"],
            "fullDescription": existing_entry.get("fullDescription") or app["full_description"],
        }
        service.edits().listings().update(
            packageName=pkg, editId=edit_id, language=lang, body=listing_body
        ).execute()
        print(f"Updated listing metadata for {lang}: title='{listing_body['title']}'")

        # Upload icon, feature graphic, and phone screenshots cleanly
        uploads = [
            ("icon", [app["icon"]]),
            ("featureGraphic", [app["feature_graphic"]]),
            ("phoneScreenshots", app["screenshots"]),
        ]
        for image_type, filenames in uploads:
            try:
                service.edits().images().deleteall(
                    packageName=pkg, editId=edit_id, language=lang, imageType=image_type
                ).execute()
                print(f"Cleared previous {image_type} for {lang}")
            except HttpError as err:
                if err.resp.status != 404:
                    raise

            for fname in filenames:
                fpath = asset_dir / fname
                if not fpath.exists():
                    raise FileNotFoundError(f"Missing store asset: {fpath}")
                media = MediaFileUpload(str(fpath), mimetype="image/png", resumable=False)
                resp = (
                    service.edits()
                    .images()
                    .upload(
                        packageName=pkg,
                        editId=edit_id,
                        language=lang,
                        imageType=image_type,
                        media_body=media,
                    )
                    .execute()
                )
                img_id = resp.get("image", {}).get("id", "ok")
                print(f"Uploaded {image_type}: {fname} (id={img_id})")

    try:
        committed = (
            service.edits()
            .commit(packageName=pkg, editId=edit_id, changesNotSentForReview=False)
            .execute()
        )
        print(f"Committed edit {committed['id']} (changesNotSentForReview=False)")
    except HttpError as err:
        print(f"Commit with changesNotSentForReview=False returned {err.resp.status}; retrying with changesNotSentForReview=True...")
        committed = (
            service.edits()
            .commit(packageName=pkg, editId=edit_id, changesNotSentForReview=True)
            .execute()
        )
        print(f"Committed edit {committed['id']} (changesNotSentForReview=True)")


def main() -> int:
    creds, _ = google.auth.default(scopes=SCOPES)
    service = build("androidpublisher", "v3", credentials=creds, cache_discovery=False)

    requested = set(sys.argv[1:])
    for app in APPS:
        if requested and app["package_name"] not in requested:
            continue
        sync_app(service, app)
    print("\nAll Play Store listing assets synced cleanly!")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
