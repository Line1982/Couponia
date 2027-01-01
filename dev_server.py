"""
Local Development & WLAN Sync Server for Sternenplan PWA.
Serves static files from the project root and exposes the exact same /api/family/*
sync contract as the Cloudflare Worker, backed by data/local_sync.json.
"""

from __future__ import annotations

import copy
import datetime as dt
import hashlib
import http.server
import json
import os
import re
import secrets
import socket
import sys
import threading
import urllib.parse
from pathlib import Path
from typing import Any

PORT = 8080
DIRECTORY = Path(__file__).resolve().parent
DATA_DIR = DIRECTORY / "data"
SYNC_FILE = DATA_DIR / "local_sync.json"

STORE_LOCK = threading.Lock()
CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
MAX_LEDGER_ENTRIES = 250
MAX_COMPLETIONS = 500
VALID_THEMES = {"berry", "ocean", "jungle", "sunny", "galaxy", "dino"}

PARENT_ACTION_TYPES = {
    "approve_pending",
    "reject_pending",
    "stamp_voucher",
    "refund_voucher",
    "undo_ledger",
    "adjust_points",
    "upsert_child",
    "delete_child",
    "upsert_task",
    "delete_task",
    "upsert_reward",
    "delete_reward",
    "upsert_booster",
    "delete_booster",
    "update_bonuses",
    "update_settings",
    "replace_state",
}

RANKS = [
    {"min": 0, "title": "Sterne-Starter", "emoji": "🌱"},
    {"min": 50, "title": "Fleiß-Bienchen", "emoji": "⭐"},
    {"min": 150, "title": "Aufgaben-Profi", "emoji": "🏅"},
    {"min": 350, "title": "Super-Sammler", "emoji": "🚀"},
    {"min": 700, "title": "Gold-Champion", "emoji": "👑"},
    {"min": 1200, "title": "Platin-Legende", "emoji": "💎"},
]


def get_local_ip() -> str:
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("8.8.8.8", 80))
            return s.getsockname()[0]
    except OSError:
        return "127.0.0.1"


def hash_pin(pin: str, salt: str) -> str:
    raw = f"couponia-pin:{salt}:{pin.strip()}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def random_chars(length: int) -> str:
    return "".join(secrets.choice(CODE_ALPHABET) for _ in range(length))


def gen_id(prefix: str = "id") -> str:
    ts = int(dt.datetime.now(dt.UTC).timestamp() * 1000)
    return f"{prefix}_{ts:x}_{random_chars(6).lower()}"


def normalize_family_code(raw: str) -> str:
    return re.sub(r"[^A-Z0-9-]", "", str(raw or "").strip().upper())


def get_period_key(recurrence: str, date_key: str, week_key: str) -> str:
    if recurrence == "weekly":
        return week_key
    if recurrence == "once":
        return "once"
    return date_key


def get_yesterday_key(date_key: str) -> str:
    try:
        d = dt.date.fromisoformat(date_key) - dt.timedelta(days=1)
        return d.isoformat()
    except ValueError:
        return (dt.date.today() - dt.timedelta(days=1)).isoformat()


def get_rank(lifetime_points: int) -> dict[str, Any]:
    current = RANKS[0]
    for rank in RANKS:
        if lifetime_points >= rank["min"]:
            current = rank
    return current


def sanitize_state(state: dict[str, Any]) -> dict[str, Any]:
    cleaned = copy.deepcopy(state)
    cleaned.pop("parentPinHash", None)
    cleaned["hasParentPin"] = True
    return cleaned


def load_store() -> dict[str, Any]:
    if not SYNC_FILE.exists():
        return {}
    try:
        return json.loads(SYNC_FILE.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {}


def save_store(store: dict[str, Any]) -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    SYNC_FILE.write_text(json.dumps(store, ensure_ascii=False, indent=2), encoding="utf-8")


def push_ledger(state: dict[str, Any], entry: dict[str, Any]) -> None:
    state["ledger"].insert(
        0,
        {
            "id": entry.get("id") or gen_id("led"),
            "createdAt": entry["createdAt"],
            "childId": entry["childId"],
            "type": entry["type"],
            "title": entry["title"],
            "emoji": entry.get("emoji", "⭐"),
            "pointsDelta": int(entry.get("pointsDelta", 0)),
            "basePoints": int(entry.get("basePoints", 0)),
            "boosterBonus": int(entry.get("boosterBonus", 0)),
            "taskId": entry.get("taskId"),
            "completionId": entry.get("completionId"),
            "voucherId": entry.get("voucherId"),
            "note": entry.get("note", ""),
            "reverted": False,
        },
    )
    del state["ledger"][MAX_LEDGER_ENTRIES:]


def task_status_for_child(state: dict[str, Any], task: dict[str, Any], child_id: str, date_key: str, week_key: str) -> dict[str, Any]:
    period_key = get_period_key(task.get("recurrence", "daily"), date_key, week_key)
    children_map = {c["id"]: c for c in state["children"]}
    comps = [c for c in state["completions"] if c["taskId"] == task["id"] and c["periodKey"] == period_key]
    pends = [p for p in state["pendingCompletions"] if p["taskId"] == task["id"] and p["periodKey"] == period_key]
    if any(c["childId"] == child_id for c in comps):
        return {"status": "completed_by_me", "periodKey": period_key}
    if any(p["childId"] == child_id for p in pends):
        return {"status": "pending_by_me", "periodKey": period_key}
    if task.get("assignment") == "who_first":
        other_c = next((c for c in comps if c["childId"] != child_id), None)
        if other_c:
            winner = children_map.get(other_c["childId"])
            return {"status": "claimed_by_other", "periodKey": period_key, "claimedByChildName": winner["name"] if winner else "Jemand anderes"}
        other_p = next((p for p in pends if p["childId"] != child_id), None)
        if other_p:
            claimant = children_map.get(other_p["childId"])
            return {"status": "claimed_by_other", "periodKey": period_key, "claimedByChildName": claimant["name"] if claimant else "Jemand anderes"}
    return {"status": "available", "periodKey": period_key}


def award_completion(state: dict[str, Any], child: dict[str, Any], task: dict[str, Any], now_iso: str, date_key: str, week_key: str, period_key: str) -> dict[str, Any]:
    old_rank = get_rank(int(child.get("lifetimePoints", 0)))
    if child.get("lastActiveDate") != date_key:
        yesterday = get_yesterday_key(date_key)
        child["streakDays"] = int(child.get("streakDays", 0)) + 1 if child.get("lastActiveDate") == yesterday else 1
        child["lastActiveDate"] = date_key

    base_points = max(1, round(float(task.get("points", 1))))
    points_earned = base_points
    booster_bonus = 0
    triggered = []

    completion_id = gen_id("cmp")
    state["completions"].insert(0, {"id": completion_id, "taskId": task["id"], "childId": child["id"], "periodKey": period_key, "dateKey": date_key, "weekKey": week_key, "createdAt": now_iso})
    del state["completions"][MAX_COMPLETIONS:]

    completions_today = sum(1 for c in state["completions"] if c["childId"] == child["id"] and c["dateKey"] == date_key)

    for booster in state["boosters"]:
        if not booster or not booster.get("active"):
            continue
        btype = booster.get("type")
        if btype not in {"daily_bonus", "streak_bonus"}:
            continue
        default_rec = "weekly" if btype == "streak_bonus" else "daily"
        expected_period = get_period_key(booster.get("recurrence") or default_rec, date_key, week_key)
        existing_rec = next(
            (ab for ab in state["activeBoosters"] if ab["boosterId"] == booster["id"] and ab["childId"] == child["id"] and ab["periodKey"] == expected_period),
            None,
        )
        if existing_rec and existing_rec.get("status") == "used":
            continue
        threshold = max(1, int(booster.get("threshold", 1)))
        bonus_pts = max(1, int(booster.get("bonusPoints", 10)))
        met_daily = btype == "daily_bonus" and completions_today >= threshold
        met_streak = btype == "streak_bonus" and int(child.get("streakDays", 0)) >= threshold
        if met_daily or met_streak:
            booster_bonus += bonus_pts
            points_earned += bonus_pts
            if existing_rec:
                existing_rec["status"] = "used"
                existing_rec["usedAt"] = now_iso
            else:
                state["activeBoosters"].append({
                    "id": gen_id("ab"),
                    "boosterId": booster["id"],
                    "childId": child["id"],
                    "periodKey": expected_period,
                    "status": "used",
                    "activatedAt": now_iso,
                    "usedAt": now_iso,
                })
            triggered.append({"id": booster["id"], "title": booster["title"], "emoji": booster.get("emoji", "⭐"), "extra": bonus_pts})

    child["points"] = max(0, int(child.get("points", 0)) + points_earned)
    child["lifetimePoints"] = max(0, int(child.get("lifetimePoints", 0)) + points_earned)

    push_ledger(
        state,
        {
            "createdAt": now_iso,
            "childId": child["id"],
            "type": "task_earned",
            "title": task["title"],
            "emoji": task.get("emoji", "⭐"),
            "pointsDelta": points_earned,
            "basePoints": base_points,
            "boosterBonus": booster_bonus,
            "taskId": task["id"],
            "completionId": completion_id,
            "note": f"Bonus: {', '.join(t['title'] for t in triggered)}" if triggered else "",
        },
    )
    new_rank = get_rank(int(child["lifetimePoints"]))
    return {
        "type": "earned",
        "childId": child["id"],
        "childName": child["name"],
        "taskTitle": task["title"],
        "basePoints": base_points,
        "boosterBonus": booster_bonus,
        "pointsEarned": points_earned,
        "triggeredBoosters": triggered,
        "leveledUp": new_rank["min"] > old_rank["min"],
        "newRank": new_rank,
        "streakDays": child["streakDays"],
    }


def apply_action(input_state: dict[str, Any], action: dict[str, Any], date_key: str, week_key: str, is_parent: bool) -> dict[str, Any]:
    a_type = action.get("type")
    if not isinstance(a_type, str):
        return {"ok": False, "status": 400, "error": "Ungültige Aktion."}
    if a_type in PARENT_ACTION_TYPES and not is_parent:
        return {"ok": False, "status": 403, "error": "Eltern-PIN erforderlich."}

    state = copy.deepcopy(input_state)
    for list_key in ("children", "tasks", "rewards", "boosters", "completions", "pendingCompletions", "activeBoosters", "vouchers", "ledger"):
        state.setdefault(list_key, [])
    now_iso = dt.datetime.now(dt.UTC).isoformat().replace("+00:00", "Z")
    effect: dict[str, Any] = {"type": "updated"}

    if a_type == "complete_task":
        child = next((c for c in state["children"] if c["id"] == action.get("childId")), None)
        task = next((t for t in state["tasks"] if t["id"] == action.get("taskId") and t.get("active")), None)
        if not child:
            return {"ok": False, "status": 404, "error": "Kind nicht gefunden."}
        if not task:
            return {"ok": False, "status": 404, "error": "Aufgabe nicht gefunden."}
        st = task_status_for_child(state, task, child["id"], date_key, week_key)
        if st["status"] == "completed_by_me":
            return {"ok": False, "status": 409, "error": "Diese Aufgabe hast du schon erledigt!"}
        if st["status"] == "pending_by_me":
            return {"ok": False, "status": 409, "error": "Wartet schon auf Eltern-OK."}
        if st["status"] == "claimed_by_other":
            return {"ok": False, "status": 409, "error": f"Schon geschnappt von {st['claimedByChildName']}!"}
        if task.get("requiresApproval") and not is_parent:
            state["pendingCompletions"].insert(0, {"id": gen_id("pend"), "taskId": task["id"], "childId": child["id"], "periodKey": st["periodKey"], "dateKey": date_key, "weekKey": week_key, "createdAt": now_iso})
            effect = {"type": "pending", "childId": child["id"], "taskTitle": task["title"], "taskEmoji": task.get("emoji", "⭐")}
        else:
            effect = award_completion(state, child, task, now_iso, date_key, week_key, st["periodKey"])

    elif a_type == "activate_booster":
        child = next((c for c in state["children"] if c["id"] == action.get("childId")), None)
        booster = next((b for b in state["boosters"] if b["id"] == action.get("boosterId") and b.get("active")), None)
        if not child or not booster:
            return {"ok": False, "status": 404, "error": "Kind oder Booster nicht gefunden."}
        p_key = get_period_key(booster.get("recurrence", "daily"), date_key, week_key)
        existing = next((ab for ab in state["activeBoosters"] if ab["boosterId"] == booster["id"] and ab["childId"] == child["id"] and ab["periodKey"] == p_key), None)
        if existing:
            return {"ok": False, "status": 409, "error": "Dieser Booster ist schon aktiviert oder genutzt."}
        state["activeBoosters"].append({"id": gen_id("ab"), "boosterId": booster["id"], "childId": child["id"], "periodKey": p_key, "status": "activated", "activatedAt": now_iso, "usedAt": None})
        effect = {"type": "booster_activated", "childId": child["id"], "boosterTitle": booster["title"], "boosterEmoji": booster.get("emoji", "⚡")}

    elif a_type == "redeem_reward":
        child = next((c for c in state["children"] if c["id"] == action.get("childId")), None)
        reward = next((r for r in state["rewards"] if r["id"] == action.get("rewardId") and r.get("active")), None)
        if not child or not reward:
            return {"ok": False, "status": 404, "error": "Kind oder Prämie nicht gefunden."}
        cost = max(1, int(reward.get("cost", 1)))
        if int(child.get("points", 0)) < cost:
            return {"ok": False, "status": 400, "error": f"Es fehlen noch {cost - int(child.get('points', 0))} ⭐."}
        child["points"] = max(0, int(child.get("points", 0)) - cost)
        voucher = {"id": gen_id("vch"), "code": f"STR-{random_chars(4)}", "childId": child["id"], "rewardId": reward["id"], "rewardTitle": reward["title"], "rewardEmoji": reward.get("emoji", "🎁"), "cost": cost, "status": "active", "createdAt": now_iso, "redeemedAt": None}
        state["vouchers"].insert(0, voucher)
        push_ledger(state, {"createdAt": now_iso, "childId": child["id"], "type": "reward_redeemed", "title": reward["title"], "emoji": reward.get("emoji", "🎁"), "pointsDelta": -cost, "voucherId": voucher["id"], "note": f"Gutschein {voucher['code']}"})
        effect = {"type": "voucher_created", "childId": child["id"], "voucher": voucher}

    elif a_type == "set_wishlist":
        child = next((c for c in state["children"] if c["id"] == action.get("childId")), None)
        if not child:
            return {"ok": False, "status": 404, "error": "Kind nicht gefunden."}
        rid = action.get("rewardId")
        if rid:
            reward = next((r for r in state["rewards"] if r["id"] == rid and r.get("active")), None)
            if not reward:
                return {"ok": False, "status": 404, "error": "Prämie nicht gefunden."}
            child["wishlistRewardId"] = rid
            effect = {"type": "wishlist_updated", "rewardTitle": reward["title"]}
        else:
            child["wishlistRewardId"] = None
            effect = {"type": "wishlist_updated", "rewardTitle": None}

    elif a_type == "approve_pending":
        pend = next((p for p in state["pendingCompletions"] if p["id"] == action.get("pendingId")), None)
        if not pend:
            return {"ok": False, "status": 404, "error": "Freigabe nicht gefunden."}
        state["pendingCompletions"].remove(pend)
        child = next((c for c in state["children"] if c["id"] == pend["childId"]), None)
        task = next((t for t in state["tasks"] if t["id"] == pend["taskId"]), None)
        if not child or not task:
            return {"ok": False, "status": 404, "error": "Kind oder Aufgabe fehlt."}
        effect = award_completion(state, child, task, now_iso, pend.get("dateKey", date_key), pend.get("weekKey", week_key), pend["periodKey"])

    elif a_type == "reject_pending":
        pend = next((p for p in state["pendingCompletions"] if p["id"] == action.get("pendingId")), None)
        if not pend:
            return {"ok": False, "status": 404, "error": "Freigabe nicht gefunden."}
        state["pendingCompletions"].remove(pend)
        task = next((t for t in state["tasks"] if t["id"] == pend["taskId"]), None)
        push_ledger(state, {"createdAt": now_iso, "childId": pend["childId"], "type": "pending_rejected", "title": task["title"] if task else "Aufgabe", "emoji": "↩️", "pointsDelta": 0, "taskId": pend["taskId"], "note": "Nochmal nacharbeiten"})
        effect = {"type": "pending_rejected"}

    elif a_type == "stamp_voucher":
        v = next((x for x in state["vouchers"] if x["id"] == action.get("voucherId")), None)
        if not v or v["status"] != "active":
            return {"ok": False, "status": 409, "error": "Gutschein nicht aktiv."}
        v["status"] = "redeemed"
        v["redeemedAt"] = now_iso
        push_ledger(state, {"createdAt": now_iso, "childId": v["childId"], "type": "voucher_stamped", "title": f"Eingelöst: {v['rewardTitle']}", "emoji": "✅", "pointsDelta": 0, "voucherId": v["id"], "note": f"Gutschein {v['code']}"})
        effect = {"type": "voucher_stamped", "voucher": v}

    elif a_type == "refund_voucher":
        v = next((x for x in state["vouchers"] if x["id"] == action.get("voucherId")), None)
        if not v or v["status"] != "active":
            return {"ok": False, "status": 409, "error": "Nur aktive Gutscheine erstattbar."}
        v["status"] = "refunded"
        v["redeemedAt"] = now_iso
        child = next((c for c in state["children"] if c["id"] == v["childId"]), None)
        if child:
            child["points"] = max(0, int(child.get("points", 0)) + int(v.get("cost", 0)))
        push_ledger(state, {"createdAt": now_iso, "childId": v["childId"], "type": "voucher_refunded", "title": f"Erstattet: {v['rewardTitle']}", "emoji": "↩️", "pointsDelta": int(v.get("cost", 0)), "voucherId": v["id"], "note": f"Gutschein {v['code']}"})
        effect = {"type": "voucher_refunded", "voucher": v}

    elif a_type == "undo_ledger":
        entry = next((x for x in state["ledger"] if x["id"] == action.get("ledgerId")), None)
        if not entry or entry.get("reverted") or entry.get("type") != "task_earned":
            return {"ok": False, "status": 400, "error": "Kann nicht rückgängig gemacht werden."}
        entry["reverted"] = True
        deduction = max(0, int(entry.get("pointsDelta", 0)))
        child = next((c for c in state["children"] if c["id"] == entry["childId"]), None)
        if child:
            child["points"] = max(0, int(child.get("points", 0)) - deduction)
            child["lifetimePoints"] = max(0, int(child.get("lifetimePoints", 0)) - deduction)
        removed_date_key = None
        if entry.get("completionId"):
            removed = next((c for c in state["completions"] if c["id"] == entry["completionId"]), None)
            removed_date_key = removed.get("dateKey") if removed else None
            state["completions"] = [c for c in state["completions"] if c["id"] != entry["completionId"]]
        if removed_date_key and int(entry.get("boosterBonus", 0)) > 0:
            completions_today = sum(
                1 for c in state["completions"] if c["childId"] == entry["childId"] and c["dateKey"] == removed_date_key
            )
            for booster in state["boosters"]:
                if booster and booster.get("type") == "daily_bonus":
                    threshold = max(1, int(booster.get("threshold", 1)))
                    if completions_today < threshold:
                        state["activeBoosters"] = [
                            ab for ab in state["activeBoosters"]
                            if not (ab["boosterId"] == booster["id"] and ab["childId"] == entry["childId"] and ab["periodKey"] == removed_date_key)
                        ]
        push_ledger(state, {"createdAt": now_iso, "childId": entry["childId"], "type": "task_reverted", "title": f"Korrektur: {entry['title']}", "emoji": "↩️", "pointsDelta": -deduction, "taskId": entry.get("taskId"), "note": "Aufgabe rückgängig gemacht"})
        effect = {"type": "ledger_reverted", "pointsDelta": -deduction}

    elif a_type == "adjust_points":
        child = next((c for c in state["children"] if c["id"] == action.get("childId")), None)
        delta = round(float(action.get("delta", 0)))
        if not child or delta == 0:
            return {"ok": False, "status": 400, "error": "Ungültige Anpassung."}
        child["points"] = max(0, int(child.get("points", 0)) + delta)
        if delta > 0:
            child["lifetimePoints"] = max(0, int(child.get("lifetimePoints", 0)) + delta)
        push_ledger(state, {"createdAt": now_iso, "childId": child["id"], "type": "manual_adjust", "title": str(action.get("reason") or "").strip() or ("Eltern-Bonus" if delta > 0 else "Sterne-Abzug"), "emoji": "🎁" if delta > 0 else "⚖️", "pointsDelta": delta, "note": "Von Eltern angepasst"})
        effect = {"type": "points_adjusted", "delta": delta, "childName": child["name"]}

    elif a_type == "upsert_child":
        inp = action.get("child") or {}
        name = str(inp.get("name") or "").strip()
        if not name:
            return {"ok": False, "status": 400, "error": "Bitte Namen eingeben."}
        theme = inp.get("theme") if inp.get("theme") in VALID_THEMES else "galaxy"
        existing = next((c for c in state["children"] if c["id"] == inp.get("id")), None)
        if existing:
            existing.update({"name": name, "avatar": inp.get("avatar") or "🌟", "theme": theme})
        else:
            pts = max(0, int(inp.get("points", 0)))
            state["children"].append({"id": gen_id("child"), "name": name, "avatar": inp.get("avatar") or "🌟", "theme": theme, "points": pts, "lifetimePoints": pts, "streakDays": 0, "lastActiveDate": None, "wishlistRewardId": None})

    elif a_type == "delete_child":
        if len(state["children"]) <= 1:
            return {"ok": False, "status": 400, "error": "Mindestens ein Kind erforderlich."}
        state["children"] = [c for c in state["children"] if c["id"] != action.get("childId")]

    elif a_type == "upsert_task":
        inp = action.get("task") or {}
        title = str(inp.get("title") or "").strip()
        if not title:
            return {"ok": False, "status": 400, "error": "Bitte Titel eingeben."}
        data = {
            "title": title,
            "description": str(inp.get("description") or "").strip(),
            "emoji": str(inp.get("emoji") or "⭐").strip() or "⭐",
            "points": max(1, min(500, int(inp.get("points", 10)))),
            "recurrence": inp.get("recurrence") if inp.get("recurrence") in {"daily", "weekly", "once"} else "daily",
            "assignment": inp.get("assignment") if inp.get("assignment") in {"all", "who_first", "specific"} else "all",
            "assignedChildIds": list(inp.get("assignedChildIds") or []),
            "requiresApproval": bool(inp.get("requiresApproval")),
            "active": inp.get("active") is not False,
        }
        existing = next((t for t in state["tasks"] if t["id"] == inp.get("id")), None)
        if existing:
            existing.update(data)
        else:
            state["tasks"].append({"id": gen_id("task"), **data})

    elif a_type == "delete_task":
        state["tasks"] = [t for t in state["tasks"] if t["id"] != action.get("taskId")]
        state["pendingCompletions"] = [p for p in state["pendingCompletions"] if p["taskId"] != action.get("taskId")]

    elif a_type == "upsert_reward":
        inp = action.get("reward") or {}
        title = str(inp.get("title") or "").strip()
        if not title:
            return {"ok": False, "status": 400, "error": "Bitte Titel eingeben."}
        data = {"title": title, "description": str(inp.get("description") or "").strip(), "emoji": str(inp.get("emoji") or "🎁").strip() or "🎁", "cost": max(1, min(5000, int(inp.get("cost", 30)))), "active": inp.get("active") is not False}
        existing = next((r for r in state["rewards"] if r["id"] == inp.get("id")), None)
        if existing:
            existing.update(data)
        else:
            state["rewards"].append({"id": gen_id("rew"), **data})

    elif a_type == "delete_reward":
        state["rewards"] = [r for r in state["rewards"] if r["id"] != action.get("rewardId")]

    elif a_type == "upsert_booster":
        inp = action.get("booster") or {}
        title = str(inp.get("title") or "").strip()
        if not title:
            return {"ok": False, "status": 400, "error": "Bitte Titel eingeben."}
        btype = inp.get("type") if inp.get("type") in {"multiplier", "daily_bonus", "streak_bonus"} else "multiplier"
        data = {
            "title": title,
            "description": str(inp.get("description") or "").strip(),
            "emoji": str(inp.get("emoji") or "⚡").strip() or "⚡",
            "type": btype,
            "multiplier": max(2, min(5, int(inp.get("multiplier", 2)))),
            "threshold": max(1, min(30, int(inp.get("threshold", 3)))),
            "bonusPoints": max(1, min(500, int(inp.get("bonusPoints", 15)))),
            "recurrence": inp.get("recurrence") if inp.get("recurrence") in {"daily", "weekly", "once"} else "daily",
            "active": inp.get("active") is not False,
        }
        existing = next((b for b in state["boosters"] if b["id"] == inp.get("id")), None)
        if existing:
            existing.update(data)
        else:
            state["boosters"].append({"id": gen_id("boost"), **data})

    elif a_type == "delete_booster":
        state["boosters"] = [b for b in state["boosters"] if b["id"] != action.get("boosterId")]
        state["activeBoosters"] = [ab for ab in state["activeBoosters"] if ab["boosterId"] != action.get("boosterId")]

    elif a_type == "update_bonuses":
        existing_daily = next((b for b in state["boosters"] if b.get("type") == "daily_bonus"), {})
        existing_streak = next((b for b in state["boosters"] if b.get("type") == "streak_bonus"), {})
        daily_in = action.get("dailyBonus") or {}
        streak_in = action.get("streakBonus") or {}

        daily_rule = {
            "id": existing_daily.get("id") or "boost_daily3",
            "title": "Fleiß-Bonus",
            "description": "Mehrere Aufgaben an einem Tag erledigen für Extra-Sterne.",
            "emoji": "🎯",
            "type": "daily_bonus",
            "multiplier": 1,
            "threshold": max(1, min(30, round(float(daily_in.get("threshold") or existing_daily.get("threshold") or 3)))),
            "bonusPoints": max(1, min(500, round(float(daily_in.get("bonusPoints") or existing_daily.get("bonusPoints") or 15)))),
            "recurrence": "daily",
            "active": bool(daily_in.get("active")),
        }
        streak_rule = {
            "id": existing_streak.get("id") or "boost_streak5",
            "title": "Serien-Bonus",
            "description": "Mehrere Tage in Folge aktiv bleiben für Extra-Sterne.",
            "emoji": "🔥",
            "type": "streak_bonus",
            "multiplier": 1,
            "threshold": max(1, min(30, round(float(streak_in.get("threshold") or existing_streak.get("threshold") or 5)))),
            "bonusPoints": max(1, min(500, round(float(streak_in.get("bonusPoints") or existing_streak.get("bonusPoints") or 25)))),
            "recurrence": "weekly",
            "active": bool(streak_in.get("active")),
        }
        state["boosters"] = [daily_rule, streak_rule]
        effect = {"type": "bonuses_updated"}

    elif a_type == "update_settings":
        if isinstance(action.get("familyName"), str) and action["familyName"].strip():
            state["familyName"] = action["familyName"].strip()
        new_pin = str(action.get("newPin") or "").strip()
        if new_pin:
            if not re.fullmatch(r"\d{4,8}", new_pin):
                return {"ok": False, "status": 400, "error": "Die Eltern-PIN muss aus 4 bis 8 Ziffern bestehen."}
            state["pinSalt"] = gen_id("salt")
            state["parentPinHash"] = hash_pin(new_pin, state["pinSalt"])
            state["pinIsDefault"] = False
            state["hasParentPin"] = True
        effect = {"type": "settings_updated"}

    elif a_type == "replace_state":
        nxt = action.get("state")
        if not isinstance(nxt, dict) or not isinstance(nxt.get("children"), list):
            return {"ok": False, "status": 400, "error": "Ungültige Backup-Datei."}
        restored = copy.deepcopy(nxt)
        restored["parentPinHash"] = state["parentPinHash"]
        restored["pinSalt"] = state["pinSalt"]
        restored["pinIsDefault"] = state.get("pinIsDefault", False)
        restored["hasParentPin"] = True
        restored["version"] = int(state.get("version", 1)) + 1
        restored["updatedAt"] = now_iso
        return {"ok": True, "state": restored, "effect": {"type": "state_replaced"}}

    else:
        return {"ok": False, "status": 400, "error": f"Unbekannte Aktion: {a_type}"}

    state["version"] = int(state.get("version", 1)) + 1
    state["updatedAt"] = now_iso
    return {"ok": True, "state": state, "effect": effect}


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(DIRECTORY), **kwargs)

    def _send_json(self, payload: dict[str, Any], status: int = 200) -> None:
        raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def _read_json(self) -> dict[str, Any] | None:
        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0:
            return None
        try:
            return json.loads(self.rfile.read(length).decode("utf-8"))
        except (OSError, json.JSONDecodeError, UnicodeDecodeError):
            return None

    def end_headers(self) -> None:
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Parent-Pin")
        self.send_header("Cache-Control", "no-cache, no-store, must-revalidate")
        super().end_headers()

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self.end_headers()

    def do_GET(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path.rstrip("/")
        if path == "/api/health":
            self._send_json({"ok": True, "service": "couponia-local-sync"})
            return

        match = re.fullmatch(r"/api/family/([^/]+)", path)
        if match:
            code = normalize_family_code(urllib.parse.unquote(match.group(1)))
            with STORE_LOCK:
                store = load_store()
                state = store.get(code)
            if not state:
                self._send_json({"ok": False, "error": "Familien-Code nicht gefunden."}, 404)
                return
            qs = urllib.parse.parse_qs(parsed.query)
            since = qs.get("sinceVersion", [None])[0]
            if since is not None and str(state.get("version")) == str(since):
                self._send_json({"ok": True, "unchanged": True, "version": state.get("version")})
                return
            self._send_json({"ok": True, "unchanged": False, "state": sanitize_state(state)})
            return

        super().do_GET()

    def do_POST(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path.rstrip("/")
        match = re.fullmatch(r"/api/family/([^/]+)/(create|verify-pin|action)", path)
        if not match:
            self._send_json({"ok": False, "error": "Endpoint nicht gefunden."}, 404)
            return

        code = normalize_family_code(urllib.parse.unquote(match.group(1)))
        sub = match.group(2)

        if sub == "create":
            body = self._read_json()
            if not body or not isinstance(body.get("state"), dict):
                self._send_json({"ok": False, "error": "Ungültige Familiendaten."}, 400)
                return
            with STORE_LOCK:
                store = load_store()
                if code in store:
                    self._send_json({"ok": False, "error": "Dieser Familien-Code ist bereits vergeben."}, 409)
                    return
                state = copy.deepcopy(body["state"])
                pin = str(body.get("pin") or "1234").strip() or "1234"
                state["pinSalt"] = gen_id("salt")
                state["parentPinHash"] = hash_pin(pin, state["pinSalt"])
                state["pinIsDefault"] = pin == "1234"
                state["hasParentPin"] = True
                state["version"] = 1
                state["updatedAt"] = dt.datetime.now(dt.UTC).isoformat().replace("+00:00", "Z")
                store[code] = state
                save_store(store)
            self._send_json({"ok": True, "state": sanitize_state(state)}, 201)
            return

        if sub == "verify-pin":
            with STORE_LOCK:
                store = load_store()
                state = store.get(code)
            if not state:
                self._send_json({"ok": False, "valid": False, "error": "Familien-Code nicht gefunden."}, 404)
                return
            pin = str(self.headers.get("X-Parent-Pin") or "").strip()
            valid = bool(pin) and hash_pin(pin, state.get("pinSalt", "")) == state.get("parentPinHash")
            self._send_json({"ok": True, "valid": valid})
            return

        if sub == "action":
            body = self._read_json()
            if not body or not isinstance(body.get("action"), dict):
                self._send_json({"ok": False, "error": "Aktion fehlt."}, 400)
                return
            pin = str(self.headers.get("X-Parent-Pin") or "").strip()
            with STORE_LOCK:
                store = load_store()
                state = store.get(code)
                if not state:
                    self._send_json({"ok": False, "error": "Familien-Code nicht gefunden."}, 404)
                    return
                is_parent = bool(pin) and hash_pin(pin, state.get("pinSalt", "")) == state.get("parentPinHash")
                today = dt.date.today()
                iso_cal = today.isocalendar()
                date_key = str(body.get("dateKey") or today.isoformat())
                week_key = str(body.get("weekKey") or f"{iso_cal.year}-W{iso_cal.week:02d}")
                res = apply_action(state, body["action"], date_key, week_key, is_parent)
                if not res["ok"]:
                    self._send_json({"ok": False, "error": res["error"]}, res["status"])
                    return
                store[code] = res["state"]
                save_store(store)
            self._send_json({"ok": True, "state": sanitize_state(res["state"]), "effect": res["effect"]})


def main() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    os.chdir(str(DIRECTORY))
    lan_ip = get_local_ip()

    print("=" * 62)
    print(" ⭐  Sternenplan PWA Local Dev & WLAN Sync Server")
    print("=" * 62)
    print(f" • PC Browser:      http://localhost:{PORT}")
    print(f" • iPhone / iPad:   http://{lan_ip}:{PORT}")
    print(f" • WLAN Sync Store: {SYNC_FILE}")
    print("=" * 62)
    print(" Drücke Strg+C zum Beenden.")

    http.server.ThreadingHTTPServer.allow_reuse_address = True
    with http.server.ThreadingHTTPServer(("", PORT), Handler) as httpd:
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\nServer beendet.")


if __name__ == "__main__":
    main()
