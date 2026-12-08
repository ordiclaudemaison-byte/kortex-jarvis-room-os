import asyncio
import io
import json
import os
import plistlib
import sys
from PIL import Image, ImageDraw
from pymobiledevice3.lockdown import create_using_usbmux
from pymobiledevice3.services.mobile_config import MobileConfigService
from pymobiledevice3.services.springboard import SpringBoardServicesService

DATA_DIR = r"C:\Users\CYBERIO\Documents\kortex-jarvis-room-os\kortex-jarvis-room-os\data"
ICON_PATH = os.path.join(DATA_DIR, "jarvis-ipad-icon.png")
PROFILE_PATH = os.path.join(DATA_DIR, "Kortex-Jarvis-iPad.mobileconfig")
BACKUP_PATH = os.path.join(DATA_DIR, "ipad-springboard-backup.json")
TARGET_URL = "https://kortex-jarvis-studio.onrender.com/ipad"
WIFI_SSID = "Jarvis-Chambre"
WIFI_PASS = "JarvisChambre2026"


def build_icon_and_profile():
    img = Image.new("RGB", (152, 152), (17, 19, 23))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([14, 14, 138, 138], radius=28, fill=(23, 26, 32), outline=(48, 54, 66), width=2)
    d.ellipse([36, 36, 116, 116], outline=(232, 228, 220), width=7)
    d.ellipse([67, 67, 85, 85], fill=(196, 109, 82))
    d.ellipse([108, 28, 120, 40], fill=(92, 138, 114))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    icon_bytes = buf.getvalue()
    with open(ICON_PATH, "wb") as f:
        f.write(icon_bytes)

    profile = {
        "PayloadContent": [
            {
                "AutoJoin": True,
                "CaptiveBypass": False,
                "DisableAssociationMACRandomization": False,
                "EncryptionType": "WPA2",
                "HIDDEN_NETWORK": False,
                "Password": WIFI_PASS,
                "PayloadDescription": "Connexion automatique au reseau Wi-Fi WPA2 2.4 GHz de la chambre",
                "PayloadDisplayName": "Wi-Fi Jarvis-Chambre",
                "PayloadIdentifier": "com.kortex.jarvis.wifi",
                "PayloadType": "com.apple.wifi.managed",
                "PayloadUUID": "7142133A-3A48-4CBF-A750-E8C95C745792",
                "PayloadVersion": 1,
                "ProxyType": "None",
                "SSID_STR": WIFI_SSID,
            },
            {
                "FullScreen": True,
                "Icon": icon_bytes,
                "IgnoreManifestScope": True,
                "IsRemovable": True,
                "Label": "Jarvis Chambre",
                "PayloadDescription": "Tableau de bord plein ecran Jarvis / Kortex Chambre",
                "PayloadDisplayName": "Jarvis Chambre (Plein Ecran)",
                "PayloadIdentifier": "com.kortex.jarvis.webclip",
                "PayloadType": "com.apple.webClip.managed",
                "PayloadUUID": "7142133A-3A48-4CBF-A750-E8C95C745791",
                "PayloadVersion": 1,
                "Precomposed": True,
                "URL": TARGET_URL,
            },
        ],
        "PayloadDescription": "Connecte automatiquement l'iPad au Wi-Fi Jarvis-Chambre (WPA2) et installe l'application plein ecran Jarvis Chambre.",
        "PayloadDisplayName": "Jarvis Chambre - Wi-Fi & Panneau iPad",
        "PayloadIdentifier": "com.kortex.jarvis.profile",
        "PayloadOrganization": "Kortex Room OS",
        "PayloadRemovalDisallowed": False,
        "PayloadType": "Configuration",
        "PayloadUUID": "7142133A-3A48-4CBF-A750-E8C95C745790",
        "PayloadVersion": 1,
    }
    prof_bytes = plistlib.dumps(profile, fmt=plistlib.FMT_XML)
    with open(PROFILE_PATH, "wb") as f:
        f.write(prof_bytes)
    return prof_bytes


def flatten_items(page_list):
    items = []
    for item in page_list:
        if isinstance(item, dict) and "iconLists" in item:
            for sub in item.get("iconLists", []):
                items.extend(flatten_items(sub))
        elif isinstance(item, dict):
            items.append(item)
    return items


async def clean_homescreen_to_jarvis_only(sb):
    state = await sb.get_icon_state()
    if not os.path.exists(BACKUP_PATH):
        with open(BACKUP_PATH, "w", encoding="utf-8") as f:
            json.dump(state, f, indent=2, ensure_ascii=False, default=str)

    all_icons = []
    for page in state:
        if isinstance(page, list):
            all_icons.extend(flatten_items(page))

    jarvis_icon = None
    settings_icon = None
    other_icons = []

    for icon in all_icons:
        disp = str(icon.get("displayName", "")).lower()
        bid = str(icon.get("bundleIdentifier", "")).lower()
        web_url = str(icon.get("webClipURL", "")).lower()
        if "jarvis" in disp or "/ipad" in web_url or "kortex" in disp:
            jarvis_icon = icon
        elif bid == "com.apple.preferences":
            settings_icon = icon
        else:
            other_icons.append(icon)

    if not jarvis_icon:
        print("JARVIS_ICON_NOT_FOUND_YET")
        return False

    page1 = [jarvis_icon]

    if settings_icon:
        other_icons.insert(0, settings_icon)
    chunks = [other_icons[i : i + 9] for i in range(0, len(other_icons), 9)]
    folder = {
        "displayName": "Systeme iPad",
        "iconLists": chunks if chunks else [[]],
    }
    new_state = [
        [],       # Empty dock
        page1,    # Page 1: ONLY Jarvis Chambre!
        [folder], # Page 2: All original Apple apps safely tucked away in 1 folder!
    ]
    await sb.set_icon_state(new_state)
    print("HOMESCREEN_CLEANED=OK", "OTHER_APPS_ARCHIVED=", len(other_icons))
    return True


async def main():
    mode = sys.argv[1] if len(sys.argv) > 1 else "setup"
    prof_bytes = build_icon_and_profile()
    lockdown = await create_using_usbmux()

    try:
        await lockdown.set_value(True, key="Uses24HourClock")
        print("CLOCK_24H=OK")
    except Exception as e:
        print("CLOCK_24H_SKIP=", e)

    sb = SpringBoardServicesService(lockdown=lockdown)
    await sb.connect()
    mc = MobileConfigService(lockdown=lockdown)
    await mc.connect()

    if mode == "clean_home":
        await clean_homescreen_to_jarvis_only(sb)
        return

    profs = await mc.get_profile_list()
    installed = profs.get("OrderedIdentifiers", [])
    print("BEFORE_PROFILES=", installed)

    if "com.kortex.jarvis.profile" in installed:
        await mc.remove_profile("com.kortex.jarvis.profile")
        await asyncio.sleep(1.5)
    await mc.install_profile(prof_bytes)
    await asyncio.sleep(3.5)
    print("PROFILE_WIFI_AND_APP_INSTALLED=OK")

    profs_after = await mc.get_profile_list()
    installed_after = profs_after.get("OrderedIdentifiers", [])
    print("AFTER_PROFILES=", installed_after)

    if "com.kortex.jarvis.profile" in installed_after:
        await clean_homescreen_to_jarvis_only(sb)
    else:
        state = await sb.get_icon_state()
        if not os.path.exists(BACKUP_PATH):
            with open(BACKUP_PATH, "w", encoding="utf-8") as f:
                json.dump(state, f, indent=2, ensure_ascii=False)
        print("WAITING_USER_TAP_INSTALL_ON_IPAD=YES", "TOTAL_PAGES=", len(state))


if __name__ == "__main__":
    asyncio.run(main())
