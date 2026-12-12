#!/usr/bin/env python3
"""TorGo relay: poll karim's inbox, print anything new from torgoman.

Usage:
  poll.py            -> print new inbound messages, remember where we got to
  poll.py --send TXT -> send TXT from karim to torgoman
  poll.py --all      -> print the whole recent conversation
"""
import json, os, sys, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
BASE = "https://ulkjgiwtkvjvfbhqjxwp.supabase.co"
KEY = "sb_publishable_PEGn77nm_hRcEhqNU0asCg_8aah7Xzt"
STATE = os.path.join(HERE, "state.json")

def token():
    return open(os.path.join(HERE, "karim_token.txt")).read().strip()

def rpc(fn, args):
    req = urllib.request.Request(
        BASE + "/rest/v1/rpc/" + fn,
        data=json.dumps(args).encode(),
        headers={"Content-Type": "application/json", "apikey": KEY, "Authorization": "Bearer " + KEY},
        method="POST")
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.loads(r.read().decode() or "null")

def load():
    try:
        return json.load(open(STATE))
    except Exception:
        return {"last_id": 0, "karim": None, "torgoman": None}

def save(s):
    json.dump(s, open(STATE, "w"))

def main():
    args = sys.argv[1:]
    st = load()
    p = rpc("tg_poll", {"p_token": token(), "p_since": 0})
    if not p or p.get("error"):
        print("AUTH_ERROR", p)
        return 1
    me = p["me"]["id"]
    st["karim"] = me
    contacts = p.get("contacts") or []
    tor = next((c for c in contacts if c.get("username") == "torgoman"), None)
    if not tor:
        print("NO_FRIEND")
        return 1
    st["torgoman"] = tor["id"]
    msgs = p.get("messages") or []
    if args and args[0] == "--move":
        gid, cell = args[1], args[2]
        r = rpc("tg_send", {"p_token": token(), "p_to": tor["id"], "p_body": "xo|" + gid + "|move|" + cell, "p_kind": "game"})
        # نفس الإشعار اللي التطبيق بيبعته، عشان لوحته تتحدث على طول
        try:
            import urllib.request as u
            body = json.dumps({"messages": [{"topic": "tg:" + tor["rt"], "event": "ping",
                                             "payload": {"from": me, "g": gid + "|move|" + cell}}]}).encode()
            req = u.Request(BASE + "/realtime/v1/api/broadcast", data=body,
                            headers={"Content-Type": "application/json", "apikey": KEY, "Authorization": "Bearer " + KEY},
                            method="POST")
            u.urlopen(req, timeout=10).read()
        except Exception as e:
            print("PING_FAILED", e)
        print("MOVE", r)
        return 0
    if args and args[0] == "--buzz":
        r = rpc("tg_send", {"p_token": token(), "p_to": tor["id"], "p_body": "", "p_kind": "buzz"})
        print("BUZZ", r)
        return 0
    if args and args[0] == "--send":
        text = args[1]
        r = rpc("tg_send", {"p_token": token(), "p_to": tor["id"], "p_body": text, "p_kind": "msg"})
        print("SENT", r)
        return 0
    if args and args[0] == "--all":
        for m in msgs:
            who = "karim" if m["from"] == me else "torgoman"
            print(m["id"], who, m["kind"], (m["body"] or "")[:200])
        return 0
    new = [m for m in msgs if m["from"] != me and m["kind"] == "msg" and m["id"] > st["last_id"]]
    for m in new:
        print(m["id"], m["at"], (m["body"] or "").replace("\n", " "))
    if msgs:
        st["last_id"] = max(st["last_id"], max(m["id"] for m in msgs))
    save(st)
    if not new:
        print("NOTHING_NEW")
    return 0

if __name__ == "__main__":
    sys.exit(main())
