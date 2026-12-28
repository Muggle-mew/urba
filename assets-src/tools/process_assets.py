# -*- coding: utf-8 -*-
"""Обработка исходных изображений URBA (этап A+): хромакей -> альфа, WebP-фоны, спрайты, иконки, миниатюры карты.

Запуск: python assets-src/tools/process_assets.py
Исходники: assets-src/raw (не изменяются). Результат: apps/client/public/assets + assets-src/processed/reserve.
"""
import os
import shutil

import numpy as np
from PIL import Image, ImageOps

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
RAW = os.path.join(ROOT, "assets-src", "raw")
PUBLIC = os.path.join(ROOT, "apps", "client", "public", "assets")
PROC = os.path.join(ROOT, "assets-src", "processed")

for sub in ["bg", "sprites", "items", "map"]:
    os.makedirs(os.path.join(PUBLIC, sub), exist_ok=True)
os.makedirs(os.path.join(PROC, "reserve", "sprites"), exist_ok=True)
os.makedirs(os.path.join(PROC, "reserve", "icons"), exist_ok=True)


def key_magenta(im: Image.Image) -> Image.Image:
    """Убирает маджента-фон (255,0,255), возвращая RGBA с полупрозрачными краями."""
    arr = np.asarray(im.convert("RGB")).astype(np.float32)
    r, g, b = arr[..., 0], arr[..., 1], arr[..., 2]
    m = np.minimum(r, b) - g
    lo, hi = 16.0, 150.0
    a = np.clip(1.0 - (m - lo) / (hi - lo), 0.0, 1.0)
    safe = np.maximum(a, 1e-4)
    rgb = arr.copy()
    rgb[..., 0] = (r - (1 - a) * 255.0) / safe
    rgb[..., 1] = g / safe
    rgb[..., 2] = (b - (1 - a) * 255.0) / safe
    rgb = np.clip(rgb, 0, 255)
    out = np.dstack([rgb, a * 255.0]).astype(np.uint8)
    return Image.fromarray(out, "RGBA")


# ---------- 1. Фоны: (целевой id) -> (префикс исходника) ----------
BG_MAP = {
    "city_ostrog": "city_ostrog_bg",
    "city_salt": "city_sol_bg",
    "city_kuznya": "city_kuznya_bg",
    "loc_dump": "loc_svalka_bg",
    "loc_ashfield": "loc_pepelishe_bg",
    "loc_salt_tract": "loc_solyanoy_trakt_bg",
    "loc_rust_field": "loc_rzhavoe_pole_bg",
    "loc_dead_forest": "loc_mertvyi_les_bg",
    "loc_slag_hills": "loc_shlakovye_holmy_bg",
    "loc_chem_floodplain": "loc_himicheskaya_poyma_bg",
    "loc_glass_waste": "loc_steklyannaya_pustosh_bg",
    "loc_pit": "loc_kotlovan_bg",
    # городские локации используют фоны своих городов / руин
    "loc_shelter12": "city_ostrog_bg",
    "loc_old_city_ruins": "loc_pepelishe_bg",
    "loc_salt": "city_sol_bg",
    "loc_kuznya": "city_kuznya_bg",
    "dungeon_bunker": "dungeon_bunker_bg",
    "dungeon_salt_mines": "dungeon_salt_mines_bg",
    "dungeon_factory": "dungeon_factory_bg",
    "dungeon_abyss": "dungeon_deep_rift_bg",
    "world_map": "world_map",
}

LANDSCAPE_WIDTH = 1600
PORTRAIT_WIDTH = 900
bg_bytes = 0
for target, prefix in BG_MAP.items():
    for variant, width in (("landscape", LANDSCAPE_WIDTH), ("portrait", PORTRAIT_WIDTH)):
        src = os.path.join(RAW, f"{prefix}_{variant}.png")
        im = Image.open(src).convert("RGB")
        h = round(im.height * width / im.width)
        im = im.resize((width, h), Image.LANCZOS)
        dst = os.path.join(PUBLIC, "bg", f"{target}_{variant}.webp")
        im.save(dst, "WEBP", quality=80, method=6)
        bg_bytes += os.path.getsize(dst)
print(f"bg: {len(BG_MAP) * 2} webp, {bg_bytes / 1024 / 1024:.1f} MB")

# ---------- 2. Миниатюры для карты и города (256x256 webp) ----------
for target, prefix in BG_MAP.items():
    if target == "world_map":
        continue
    im = Image.open(os.path.join(RAW, f"{prefix}_landscape.png")).convert("RGB")
    thumb = ImageOps.fit(im, (256, 256), Image.LANCZOS, centering=(0.5, 0.45))
    thumb.save(os.path.join(PUBLIC, "map", f"{target}.webp"), "WEBP", quality=82, method=6)
print("map thumbs:", len(BG_MAP) - 1)

# ---------- 3. Спрайты: (целевое имя без .png) -> (файл в source_1024) ----------
SPRITES = {
    "npc_scavenger": "npc_graham_sprite.png",
    "npc_overseer": "npc_miron_sprite.png",
    "npc_medic": "npc_veda_sprite.png",
    "player": "player_sprite.png",
    "en_raider": "enemy_raider_sprite.png",
    "en_drone_guard": "enemy_drone_guard_sprite.png",
    "en_psionic": "enemy_psionic_sprite.png",
    "en_rad_rat": "enemy_mutant_dog_sprite.png",
    "en_boss_psionic": "enemy_psionic_sprite.png",
}
used_src = set(SPRITES.values())
for name, src_name in SPRITES.items():
    im = Image.open(os.path.join(RAW, "source_1024", src_name))
    keyed = key_magenta(im).resize((256, 256), Image.LANCZOS)
    keyed.save(os.path.join(PUBLIC, "sprites", f"{name}.png"), "PNG", optimize=True)

# Резерв: неиспользованные спрайты противников (в public не попадают)
RESERVE_SPRITES = {
    "enemy_chemical_zombie_sprite.png": "enemy_chemical_zombie.png",
    "enemy_radioactive_scavenger_sprite.png": "enemy_radioactive_scavenger.png",
}
for src_name, out_name in RESERVE_SPRITES.items():
    im = Image.open(os.path.join(RAW, "source_1024", src_name))
    keyed = key_magenta(im).resize((256, 256), Image.LANCZOS)
    keyed.save(os.path.join(PROC, "reserve", "sprites", out_name), "PNG", optimize=True)

# ---------- 4. Иконки предметов: itemId -> файл из source_1024 ----------
ICONS = {
    # оружие
    "w_rusty_pistol": "weapon_rusty_pistol.png",
    "w_sawed_shotgun": "weapon_sawed_off.png",
    "w_sawed_shotgun_plus": "weapon_sawed_off.png",
    "w_patrol_revolver": "weapon_revolver.png",
    "w_heavy_crossbow": "weapon_crossbow.png",
    "w_shadow_sniper": "weapon_sniper.png",
    "w_survivor_rifle": "weapon_rifle.png",
    "w_assault_rifle": "weapon_assault_rifle.png",
    "w_assault_rifle_plus": "weapon_assault_rifle.png",
    "w_psionic_mg": "weapon_heavy_mg.png",
    # броня
    "h_dust_helmet": "armor_scrap_helmet.png",
    "h_army_helmet": "armor_combat_helmet.png",
    "h_army_helmet_plus": "armor_combat_helmet.png",
    "c_padded_vest": "armor_padded_vest.png",
    "c_chain_vest": "armor_kevlar_vest.png",
    "b_scrap_belt": "armor_leather_jacket.png",
    "b_heavy_belt": "armor_heavy_plate.png",
    "l_knee_pads": "armor_knee_pads.png",
    "l_combat_greaves": "armor_knee_pads.png",
    "s_scrap_shield": "armor_scrap_shield.png",
    "s_scrap_shield_plus": "armor_scrap_shield.png",
    # расходники
    "p_small_stim": "item_small_stim.png",
    "p_field_medkit": "item_medkit.png",
    "p_antirad": "item_antirad.png",
}
used_icon_src = set(ICONS.values())
for item_id, src_name in ICONS.items():
    im = Image.open(os.path.join(RAW, "source_1024", src_name))
    keyed = key_magenta(im).resize((128, 128), Image.LANCZOS)
    keyed.save(os.path.join(PUBLIC, "items", f"{item_id}.png"), "PNG", optimize=True)

# Резерв: иконки без подходящих предметов в текущем контенте
for src_path in sorted(os.listdir(os.path.join(RAW, "source_1024"))):
    if not src_path.endswith(".png") or src_path in used_icon_src or src_path in used_src:
        continue
    if src_path.startswith("armor_") or src_path.startswith("weapon_") or src_path.startswith("item_"):
        im = Image.open(os.path.join(RAW, "source_1024", src_path))
        keyed = key_magenta(im).resize((128, 128), Image.LANCZOS)
        keyed.save(os.path.join(PROC, "reserve", "icons", src_path), "PNG", optimize=True)

for sub in ["bg", "sprites", "items", "map"]:
    folder = os.path.join(PUBLIC, sub)
    files = os.listdir(folder)
    total = sum(os.path.getsize(os.path.join(folder, f)) for f in files)
    print(f"{sub}: {len(files)} files, {total / 1024:.0f} KB")
print("done")
