#!/usr/bin/env python3
"""Bridge: RETROHUB chatFn -> Pollinations (custom.pollinations connector).
Reads JSON on stdin: {system, prompt, history, model}
Writes JSON on stdout: {status, time, content, model, usage} or {error}.
Credential stays in the connector surrogate flow; never printed."""
import json, sys, time, urllib.request, urllib.error
sys.path.insert(0, "/opt/muse/skills/custom-connector-setup/bin")
from dynamic_credentials import add_surrogate_to_request

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        raise RuntimeError("redirect refused")

def main():
    req_in = json.load(sys.stdin)
    messages = []
    if req_in.get("system"):
        messages.append({"role": "system", "content": req_in["system"]})
    for h in req_in.get("history") or []:
        messages.append({"role": h.get("role", "user"), "content": h.get("content", "")})
    messages.append({"role": "user", "content": req_in["prompt"]})
    payload = {
        "model": req_in.get("model") or "openai",
        "messages": messages,
        "temperature": 0.6,
        "max_tokens": 1500,
    }
    data = json.dumps(payload).encode()
    req = urllib.request.Request(
        "https://gen.pollinations.ai/v1/chat/completions",
        data=data, method="POST")
    req.add_header("Content-Type", "application/json")
    add_surrogate_to_request(req, "custom.pollinations",
                             allowed_hosts=["text.pollinations.ai", "gen.pollinations.ai"])
    t0 = time.time()
    try:
        with urllib.request.build_opener(NoRedirect()).open(req, timeout=180) as r:
            body = json.loads(r.read())
            content = body["choices"][0]["message"]["content"]
            print(json.dumps({
                "status": r.status,
                "time": round(time.time() - t0, 2),
                "content": content,
                "model": body.get("model"),
                "usage": body.get("usage"),
            }))
    except urllib.error.HTTPError as e:
        print(json.dumps({
            "status": e.code,
            "time": round(time.time() - t0, 2),
            "error": e.read().decode(errors="replace")[:800],
        }))
    except Exception as e:
        print(json.dumps({"status": 0, "time": round(time.time() - t0, 2),
                          "error": type(e).__name__ + ": " + str(e)[:500]}))

if __name__ == "__main__":
    main()
