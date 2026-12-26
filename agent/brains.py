"""What an agent thinks with: a local model (Ollama), the Claude API, or simple built-in rules."""
import json
import os
import re
import time
import urllib.error
import urllib.request
from urllib.parse import urlparse


RETRY = {408, 409, 429, 500, 502, 503, 504, 529}


class BrainError(Exception):
    """A problem worth telling the person about, in words they can act on."""


def _post(url, data, headers=None, timeout=600):
    # A proxy meant for the internet must not swallow requests to this machine.
    local = urlparse(url).hostname in ("localhost", "127.0.0.1", "::1")
    opener = urllib.request.build_opener(*([urllib.request.ProxyHandler({})] if local else []))
    body = None if data is None else json.dumps(data).encode()
    with opener.open(urllib.request.Request(url, body, {"content-type": "application/json", **(headers or {})}), timeout=timeout) as r:
        return json.load(r)


def _patiently(ask, waits=(1, 4, 10, 25)):
    """Busy servers and dropped connections are routine. Wait and try again before giving up on someone's task."""
    for wait in (*waits, None):
        try:
            return ask()
        except urllib.error.HTTPError as e:
            if wait is None or e.code not in RETRY:
                raise
            try:
                wait = min(max(float(e.headers.get("retry-after", wait)), wait), 60)
            except ValueError:
                pass
        except OSError:
            if wait is None:
                raise
        time.sleep(wait)


def _detail(e):
    try:
        err = json.load(e)["error"]
        return err if isinstance(err, str) else err["message"]
    except Exception:
        return e.reason


OUT_OF_STEPS = "I have taken as many steps as I am allowed for one request. Tell me to continue if you want me to keep going."


class Ollama:
    offline = False

    def __init__(self, url, model, embed_model=None):
        self.url, self.model, self.embed_model = url, model, embed_model
        self.label = f"{model}, running on Ollama"
        self.embed = self._embed if embed_model else None

    def _embed(self, texts):
        return _post(self.url + "/api/embed", {"model": self.embed_model, "input": texts}, timeout=120)["embeddings"]

    def work(self, task, tools, max_steps):
        messages = [{"role": "system", "content": task.system()}]
        messages += [{"role": "assistant" if m["role"] == "agent" else "user", "content": m["text"]} for m in task.history]
        messages.append({"role": "user", "content": task.text})
        spec = [{"type": "function", "function": t} for t in tools]
        for _ in range(max_steps):
            try:
                reply = _post(self.url + "/api/chat", {
                    "model": self.model, "messages": messages, "tools": spec, "stream": False,
                    # Ollama's default context is small enough to silently drop the start of a task.
                    "options": {"num_ctx": int(os.environ.get("OLLAMA_NUM_CTX", 16384))}})["message"]
            except urllib.error.HTTPError as e:
                raise BrainError(f"Ollama refused the request: {_detail(e)}. Pick a model that supports tools with AGENT_MODEL, for example qwen3.") from None
            except OSError as e:
                raise BrainError(f"I lost contact with Ollama at {self.url} ({e}). Check that it is running, then ask again.") from None
            messages.append(reply)
            if reply.get("content", "").strip():
                task.say(reply["content"])
            calls = reply.get("tool_calls") or []
            if not calls:
                return
            for c in calls:
                f = c["function"]
                args = f.get("arguments") or {}
                if isinstance(args, str):
                    try:
                        args = json.loads(args)
                    except ValueError:
                        args = None
                text, _failed = task.act(f["name"], args)
                messages.append({"role": "tool", "tool_name": f["name"], "content": text})
        task.say(OUT_OF_STEPS)


class Claude:
    offline = False
    embed = None
    waits = (1, 4, 10, 25)

    def __init__(self, key, model, url="https://api.anthropic.com"):
        self.key, self.model, self.url = key, model, url.rstrip("/")
        self.label = f"{model}, over the Claude API"

    def work(self, task, tools, max_steps):
        # The API wants the first message to be the person's.
        messages = [{"role": "assistant" if m["role"] == "agent" else "user", "content": m["text"]} for m in task.history if m["text"].strip()]
        while messages and messages[0]["role"] == "assistant":
            messages.pop(0)
        messages.append({"role": "user", "content": task.text})
        spec = [{"name": t["name"], "description": t["description"], "input_schema": t["parameters"]} for t in tools]
        for _ in range(max_steps):
            try:
                reply = _patiently(lambda: _post(self.url + "/v1/messages", {
                    "model": self.model, "max_tokens": 16000, "system": task.system(), "tools": spec, "messages": messages,
                    "cache_control": {"type": "ephemeral"},
                }, {"x-api-key": self.key, "anthropic-version": "2023-06-01"}), self.waits)
            except urllib.error.HTTPError as e:
                raise BrainError(f"The Claude API refused the request ({e.code}): {_detail(e)}") from None
            except OSError as e:
                raise BrainError(f"I could not reach the Claude API: {e}") from None
            for block in reply["content"]:
                if block["type"] == "text" and block["text"].strip():
                    task.say(block["text"])
            why = reply["stop_reason"]
            if why == "tool_use":
                messages.append({"role": "assistant", "content": reply["content"]})
                results = []
                for b in reply["content"]:
                    if b["type"] == "tool_use":
                        text, failed = task.act(b["name"], b["input"])
                        results.append({"type": "tool_result", "tool_use_id": b["id"], "content": text or "(empty)", "is_error": failed})
                messages.append({"role": "user", "content": results})
            elif why == "max_tokens":
                raise BrainError(" My reply was cut off because it was too long. Try asking for a smaller piece.")
            elif why == "refusal":
                raise BrainError("The model declined this request.")
            else:
                return
        task.say(OUT_OF_STEPS)


class Rules:
    """No model at all. Runs things, draws one owl, and repairs the Python mistakes the interpreter itself can explain."""
    offline = True
    embed = None
    label = "no model"
    HELP = ("No language model is connected, so I only know three things: I can fix simple Python "
            "mistakes (hand me a page and say: fix this), run a command (say: run `ls`), and draw an owl. Start Ollama with a model that can use tools to get the rest.")

    def work(self, task, tools, max_steps):
        m = re.search(r"\brun\s+`([^`]+)`", task.text, re.I)
        if m:
            out, failed = task.act("run_command", {"command": m[1]})
            if failed:
                return task.say(out)
            code = json.loads(out)["exit_code"]
            return task.say("Done. It exited cleanly." if code == 0 else f"It ended with exit code {code}.")
        if re.search(r"\b(draw|sketch|doodle|paint)\b", task.text, re.I):
            boards = [w for w in task.room if w["type"] == "whiteboard"]
            if not re.search(r"\bowls?\b", task.text, re.I):
                return task.say("An owl is the only thing I can draw from memory. With a language model I could try that.")
            if not boards:
                return task.say("Put a whiteboard in the room and I will draw you one.")
            board = next((b for b in boards if b["handed_to_you"]), boards[0])
            with open(os.path.join(os.path.dirname(__file__), "..", "shared", "owl.json")) as f:
                out, failed = task.act("draw", {"whiteboard": board["id"], "strokes": json.load(f)})
            return task.say(out if failed else "There you are. A self-portrait, in a way.")
        docs = [w for w in task.room if w["type"] == "document" and w["title"].endswith(".py")]
        doc = (next((d for d in docs if d["title"] in task.text), None) or next((d for d in docs if d["handed_to_you"]), None))
        if not re.search(r"\b(fix|debug|run|repair|broken|bug|error|work)", task.text, re.I):
            return task.say(self.HELP)
        if not doc:
            return task.say("Hand me a Python page first: drag it by its handle and drop it on me. " + self.HELP)
        fixes = []
        for _ in range(6):
            out, failed = task.act("run_command", {"command": f"python3 {doc['title']}", "timeout_seconds": 20})
            if failed:
                return task.say(out)
            result = json.loads(out)
            if result["exit_code"] == 0:
                return task.say(f"{doc['title']} runs now. I " + ", and ".join(fixes) + "." if fixes else f"{doc['title']} ran without errors.")
            if result["exit_code"] is None:
                return task.say(f"{doc['title']} is still running after 20 seconds, so I left it alone.")
            source, _failed = task.act("read_document", {"document": doc["id"]})
            fix = suggest(source, result["output"], doc["title"])
            if not fix:
                last = [ln for ln in result["output"].split("\n") if ln.strip()][-1]
                return task.say(f"It fails with “{last}”. That one needs a language model, and none is connected.")
            fixed, what = fix
            _, failed = task.act("write_document", {"document": doc["id"], "content": fixed})
            if failed:
                return task.say("I could not edit the page.")
            fixes.append(what)
        task.say("I fixed several mistakes but it still fails. This needs a closer look than I can give it without a model.")


def suggest(source, output, filename):
    """Turns a Python traceback into (new source, what changed), or None."""
    lines = source.split("\n")
    at = [int(n) for n in re.findall(r'File "[^"\n]*' + re.escape(filename) + r'", line (\d+)', output)]
    if not at or not 0 < at[-1] <= len(lines):
        return None
    i = at[-1] - 1
    if "expected ':'" in output:
        code, hash_, comment = lines[i].partition("  #")
        lines[i] = code.rstrip() + ":" + hash_ + comment
        return "\n".join(lines), f"added the missing colon on line {i + 1}"
    m = re.search(r"(?:name|has no attribute) '(\w+)'.*Did you mean: '\.?(\w+)'\?", output)
    if m:
        new, n = re.subn(rf"\b{m[1]}\b", m[2], lines[i])
        if n:
            lines[i] = new
            return "\n".join(lines), f"changed “{m[1]}” to “{m[2]}” on line {i + 1}"
    return None


def choose():
    provider = os.environ.get("AGENT_PROVIDER") or "auto"
    model = os.environ.get("AGENT_MODEL")
    if provider == "auto" and os.environ.get("SPATIALDESK_CODESPACE") and os.environ.get("ANTHROPIC_API_KEY"):
        provider = "anthropic"  # the codespace asks for a key for exactly this purpose
    if provider == "anthropic":
        key = os.environ.get("ANTHROPIC_API_KEY")
        if not key:
            raise SystemExit("AGENT_PROVIDER=anthropic needs ANTHROPIC_API_KEY.")
        return Claude(key, model or "claude-haiku-5-5", os.environ.get("ANTHROPIC_BASE_URL", "https://api.anthropic.com"))
    if provider in ("auto", "ollama"):
        url = os.environ.get("OLLAMA_URL", "http://127.0.0.1:11434").rstrip("/")
        try:
            names = [m["name"] for m in _post(url + "/api/tags", None, timeout=2)["models"]]
        except (OSError, ValueError, KeyError):
            names = []
        embedders = [n for n in names if "embed" in n]
        # Try the likely tool users first; Ollama says for certain which can call tools.
        for name in [model] if model else sorted((n for n in names if n not in embedders), key=lambda n: not n.startswith(("qwen", "llama3", "mistral", "gpt-oss"))):
            if not names:
                break
            try:
                can = _post(url + "/api/show", {"model": name}, timeout=5).get("capabilities")
            except OSError:
                continue
            if model or can is None or "tools" in can:
                return Ollama(url, name, embedders[0] if embedders else None)
        if provider == "ollama":
            raise SystemExit(f"No usable model on Ollama at {url}. Try: ollama pull qwen3")
    elif provider != "offline":
        raise SystemExit(f"Unknown AGENT_PROVIDER {provider!r}. Use auto, ollama, anthropic, offline or none.")
    return Rules()
