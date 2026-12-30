"""Maintainer-only: build the offline game catalog from a pinned PokeAPI revision."""
import csv
import gzip
import io
import json
from pathlib import Path
import re
import sys
from concurrent.futures import ThreadPoolExecutor
from urllib.request import urlopen

revision = sys.argv[1] if len(sys.argv) == 2 else ""
if not re.fullmatch(r"[a-f0-9]{40}", revision):
    raise SystemExit("Usage: python scripts/update-pokemon.py <PokeAPI commit SHA>")
files = ["pokemon", "pokemon_species", "pokemon_stats", "pokemon_types",
         "pokemon_moves", "moves", "move_meta", "move_meta_stat_changes",
         "type_efficacy", "types", "natures", "experience", "pokemon_evolution", "items", "pokemon_forms",
         "pokemon_abilities", "abilities", "pokemon_egg_groups", "move_flag_map"]

def fetch(name):
    url = f"https://raw.githubusercontent.com/PokeAPI/pokeapi/{revision}/data/v2/csv/{name}.csv"
    with urlopen(url, timeout=60) as response:
        return name, list(csv.DictReader(io.StringIO(response.read().decode("utf-8"))))

with ThreadPoolExecutor(max_workers=4) as executor:
    tables = dict(executor.map(fetch, files))

number = lambda row, key, default=0: int(row[key]) if row.get(key) else default
species = {int(r["id"]): r for r in tables["pokemon_species"]}
types = {int(r["id"]): r["identifier"] for r in tables["types"] if int(r["id"]) <= 18}
meta = {int(r["move_id"]): r for r in tables["move_meta"]}
changes = {}
for r in tables["move_meta_stat_changes"]:
    changes.setdefault(int(r["move_id"]), []).append([int(r["stat_id"]), int(r["change"])])
effects = {1,2,3,4,5,6,7,11,12,14,17,18,19,20,21,24,25,30,32,33,34,
           44,45,49,50,51,52,53,54,55,59,60,61,62,63,67,68,69,70,71,
           72,73,74,77,78,79,86,102,104,109,258}
moves = {}
contact = {int(r["move_id"]) for r in tables["move_flag_map"] if r["move_flag_id"] == "1"}
for r in tables["moves"]:
    mid = int(r["id"])
    m = meta.get(mid, {})
    if (number(r, "effect_id") not in effects or number(r, "type_id") not in types
            or number(r, "target_id") not in (7,9,10,11,14) or number(m, "meta_ailment_id") > 6):
        continue
    if r["damage_class_id"] != "1" and number(r, "power") <= 0:
        continue
    moves[mid] = dict(name=r["identifier"], type=types[int(r["type_id"])],
        power=number(r,"power"), pp=number(r,"pp",10), accuracy=number(r,"accuracy",100),
        priority=number(r,"priority"), special=r["damage_class_id"]=="3",
        self=number(r,"target_id")==7, effect=number(r,"effect_id"),
        ailment=number(m,"meta_ailment_id"), chance=number(m,"ailment_chance"),
        flinch=number(m,"flinch_chance"), crit=number(m,"crit_rate"),
        drain=number(m,"drain"), healing=number(m,"healing"),
        hits=[number(m,"min_hits",1), number(m,"max_hits",1)],
        changes=changes.get(mid,[]), statChance=number(m,"stat_chance"), contact=mid in contact)

pokemon = {}
for r in tables["pokemon"]:
    if r["is_default"] != "1": continue
    sid = int(r["species_id"])
    s = species[sid]
    pokemon[int(r["id"])] = dict(id=sid, name=r["identifier"], stats=[0]*6,
        effort=[0]*6, types=[], exp=number(r,"base_experience",100),
        catchRate=number(s,"capture_rate"), legendary=s["is_legendary"]=="1" or s["is_mythical"]=="1",
        genderRate=number(s,"gender_rate"), friendship=number(s,"base_happiness",70),
        growth=number(s,"growth_rate_id"), parent=number(s,"evolves_from_species_id"), learn=[], abilities=[], eggGroups=[], tms=[])
for r in tables["pokemon_stats"]:
    p = pokemon.get(int(r["pokemon_id"]))
    if p:
        p["stats"][int(r["stat_id"])-1] = int(r["base_stat"])
        p["effort"][int(r["stat_id"])-1] = int(r["effort"])
for r in tables["pokemon_types"]:
    p = pokemon.get(int(r["pokemon_id"]))
    if p: p["types"].append(types[int(r["type_id"])])
abilities = {int(r["id"]):r["identifier"] for r in tables["abilities"]}
for r in tables["pokemon_abilities"]:
    p = pokemon.get(int(r["pokemon_id"]))
    if p and r["is_hidden"] == "0": p["abilities"].append(abilities[int(r["ability_id"])])
for r in tables["pokemon_egg_groups"]:
    p = next((p for p in pokemon.values() if p["id"] == int(r["species_id"])), None)
    if p: p["eggGroups"].append(int(r["egg_group_id"]))
learn = {}
for r in tables["pokemon_moves"]:
    pid, mid = int(r["pokemon_id"]), int(r["move_id"])
    if pid not in pokemon or mid not in moves: continue
    if r["pokemon_move_method_id"] == "4" and mid not in pokemon[pid]["tms"]: pokemon[pid]["tms"].append(mid)
    if r["pokemon_move_method_id"] != "1": continue
    v = int(r["version_group_id"])
    learn.setdefault(pid, {}).setdefault(v, {})[mid] = int(r["level"])
for pid,p in pokemon.items():
    versions = learn.get(pid,{})
    if versions:
        p["learn"] = sorted([[lv,mid] for mid,lv in versions[max(versions)].items()])
    assert p["types"] and all(x>0 for x in p["stats"]), p["name"]

items = {int(r["id"]): r["identifier"] for r in tables["items"]}
evolutions = {}
for r in tables["pokemon_evolution"]:
    target = int(r["evolved_species_id"])
    if target not in species or r["is_default"] != "1": continue
    parent = number(species[target], "evolves_from_species_id")
    if not parent: continue
    rule = {k:v for k,v in r.items() if v and (v != "0" or k == "relative_physical_stats") and k not in
            ("id","evolved_species_id","version_group_id","is_default")}
    rule["to"] = target
    for key in ("trigger_item_id", "held_item_id"):
        if key in rule: rule[key] = items[int(rule[key])]
    if rule not in evolutions.setdefault(parent,[]): evolutions[parent].append(rule)

data = dict(revision=revision, pokemon={p["id"]:p for p in pokemon.values()}, moves=moves,
    forms={pokemon[int(r["pokemon_id"])]["id"]:int(r["id"]) for r in tables["pokemon_forms"] if r["is_default"]=="1" and int(r["pokemon_id"]) in pokemon},
    efficacy={f'{types[int(r["damage_type_id"])]}:{types[int(r["target_type_id"])]}':int(r["damage_factor"])/100
        for r in tables["type_efficacy"] if int(r["damage_type_id"]) in types and int(r["target_type_id"]) in types},
    natures=[dict(name=r["identifier"],up=int(r["increased_stat_id"])-1,down=int(r["decreased_stat_id"])-1) for r in tables["natures"]],
    experience={g:[0]*101 for g in range(1,7)}, evolutions=evolutions)
for r in tables["experience"]:
    data["experience"][int(r["growth_rate_id"])][int(r["level"])] = int(r["experience"])
encoded = json.dumps(data,separators=(",",":"),ensure_ascii=True).encode()
destination = Path(__file__).resolve().parents[1]/"assets"/"pokemon-data.json.gz"
with urlopen(f"https://raw.githubusercontent.com/PokeAPI/pokeapi/{revision}/LICENSE.md", timeout=30) as response:
    destination.with_name("pokemon-data.LICENSE.txt").write_bytes(response.read())
destination.write_bytes(gzip.compress(encoded,mtime=0))
print(f'{len(data["pokemon"])} species, {len(moves)} supported moves, {len(encoded)} JSON bytes, {destination.stat().st_size} gzip bytes')
