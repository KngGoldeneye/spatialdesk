import json
import os
import threading
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from unittest import mock

import brains
import check
import main
import search


class FakeApi:
    """Plays back scripted replies and records what it was sent."""

    def __init__(self, replies):
        self.replies, self.seen = replies, []
        api = self

        class Handler(BaseHTTPRequestHandler):
            def answer(self):
                n = int(self.headers.get("content-length") or 0)
                api.seen.append((self.path, json.loads(self.rfile.read(n) or b"null"), {k.lower(): v for k, v in self.headers.items()}))
                r = api.replies[self.path]
                status, body = r.pop(0) if isinstance(r, list) else r
                self.send_response(status)
                self.end_headers()
                self.wfile.write(json.dumps(body).encode())
            do_GET = do_POST = answer

            def log_message(self, *a):
                pass
        self.http = HTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.http.server_port}"
        threading.Thread(target=self.http.serve_forever, daemon=True).start()


class FakeTask(main.Task):
    def __init__(self, **k):
        super().__init__({"job": "1", "name": "Owl", "by": "Ada", "text": "fix this", "history": [], "room": [
            {"id": "d1", "type": "document", "title": "a.py", "handed_to_you": True}], **k})
        self.said, self.acts = [], []

    def say(self, text):
        self.said.append(text)

    def act(self, name, args):
        self.acts.append((name, args))
        return ("Error: no", True) if name == "bad" else ("ok", False)


class Brains(unittest.TestCase):
    def test_ollama_tool_loop(self):
        api = FakeApi({
            "/api/tags": (200, {"models": [{"name": "nomic-embed-text"}, {"name": "tiny"}, {"name": "qwen3"}]}),
            "/api/show": (200, {"capabilities": ["completion", "tools"]}),
            "/api/chat": [(200, {"message": {"role": "assistant", "content": "", "tool_calls": [{"function": {"name": "read_document", "arguments": {"document": "d1"}}}]}}),
                          (200, {"message": {"role": "assistant", "content": "All good."}})]})
        with mock.patch.dict(os.environ, {"OLLAMA_URL": api.url, "AGENT_PROVIDER": "auto"}):
            brain = brains.choose()
        self.assertEqual((brain.model, brain.embed_model), ("qwen3", "nomic-embed-text"))
        task = FakeTask(history=[{"role": "user", "text": "hi"}, {"role": "agent", "text": "hello"}])
        brain.work(task, main.TOOLS, 5)
        self.assertEqual((task.acts, task.said), ([("read_document", {"document": "d1"})], ["All good."]))
        sent = api.seen[-1][1]["messages"]
        self.assertEqual([m["role"] for m in sent], ["system", "user", "assistant", "user", "assistant", "tool"])
        self.assertEqual(sent[-1], {"role": "tool", "tool_name": "read_document", "content": "ok"})
        self.assertIn("a.py", sent[0]["content"])

    def test_claude_tool_loop(self):
        first = [{"type": "text", "text": "Looking."}, {"type": "tool_use", "id": "t1", "name": "list_room", "input": {}}, {"type": "tool_use", "id": "t2", "name": "bad", "input": {}}]
        api = FakeApi({"/v1/messages": [(200, {"content": first, "stop_reason": "tool_use"}), (200, {"content": [{"type": "text", "text": "Done."}], "stop_reason": "end_turn"})]})
        task = FakeTask(history=[{"role": "agent", "text": "stray"}])
        brains.Claude("key", "some-model", api.url).work(task, main.TOOLS, 5)
        self.assertEqual(task.said, ["Looking.", "Done."])
        _, body, headers = api.seen[-1]
        self.assertEqual(headers.get("x-api-key"), "key")
        self.assertEqual([m["role"] for m in body["messages"]], ["user", "assistant", "user"])
        self.assertEqual(body["messages"][1]["content"], first)
        self.assertEqual([(r["tool_use_id"], r["is_error"]) for r in body["messages"][2]["content"]], [("t1", False), ("t2", True)])

    def test_errors_are_explained(self):
        api = FakeApi({"/v1/messages": (401, {"error": {"message": "invalid x-api-key"}}), "/api/chat": (400, {"error": "tiny does not support tools"})})
        with self.assertRaisesRegex(brains.BrainError, "401.*invalid x-api-key"):
            brains.Claude("k", "m", api.url).work(FakeTask(), [], 1)
        with self.assertRaisesRegex(brains.BrainError, "does not support tools"):
            brains.Ollama(api.url, "tiny").work(FakeTask(), [], 1)
        with self.assertRaisesRegex(brains.BrainError, "lost contact"):
            brains.Ollama("http://127.0.0.1:9", "m").work(FakeTask(), [], 1)

    def test_busy_servers_are_retried(self):
        done = (200, {"content": [{"type": "text", "text": "Done."}], "stop_reason": "end_turn"})
        api = FakeApi({"/v1/messages": [(529, {"error": {"message": "Overloaded"}}), (500, {}), done]})
        claude, task = brains.Claude("k", "m", api.url), FakeTask()
        claude.waits = (0, 0)
        claude.work(task, [], 1)
        self.assertEqual((task.said, len(api.seen)), (["Done."], 3))
        api.replies["/v1/messages"] = (529, {"error": {"message": "Overloaded"}})
        with self.assertRaisesRegex(brains.BrainError, "529.*Overloaded"):
            claude.work(FakeTask(), [], 1)

    def test_check_model(self):
        use = {"content": [{"type": "tool_use", "id": "t", "name": "read_document", "input": {"document": "n1"}}], "stop_reason": "tool_use"}
        def say(text):
            return {"content": [{"type": "text", "text": text}], "stop_reason": "end_turn"}
        def result(*replies):
            return check.check(brains.Claude("k", "m", FakeApi({"/v1/messages": list(replies)}).url))
        self.assertTrue(result((200, use), (200, say("Marmalade")))[0])
        self.assertIn("did not use its tools", result((200, say("Marmalade?")))[1])
        self.assertIn("401", result((401, {"error": {"message": "invalid x-api-key"}}))[1])
        self.assertIn("No model is connected", check.check(brains.Rules())[1])

    def test_choosing_claude(self):
        key = {"ANTHROPIC_API_KEY": "k", "AGENT_PROVIDER": "", "SPATIALDESK_CODESPACE": "", "OLLAMA_URL": "http://127.0.0.1:9"}
        with mock.patch.dict(os.environ, key):
            self.assertTrue(brains.choose().offline)  # a key lying around is not permission to spend it
            with mock.patch.dict(os.environ, {"SPATIALDESK_CODESPACE": "1"}):
                self.assertIsInstance(brains.choose(), brains.Claude)
                self.assertEqual(brains.choose().model, "claude-haiku-5-5")
                with mock.patch.dict(os.environ, {"AGENT_MODEL": "another"}):
                    self.assertEqual(brains.choose().model, "another")

    def test_step_limit(self):
        call = {"message": {"role": "assistant", "content": "", "tool_calls": [{"function": {"name": "list_room", "arguments": {}}}]}}
        task = FakeTask()
        brains.Ollama(FakeApi({"/api/chat": (200, call)}).url, "m").work(task, [], 3)
        self.assertEqual((len(task.acts), task.said), (3, [brains.OUT_OF_STEPS]))

    def test_rules(self):
        tb = 'File "/workspace/a.py", line 2\n    if x\n        ^\nSyntaxError: expected \':\''
        self.assertEqual(brains.suggest("x=1\nif x  # y\n  pass", tb, "a.py")[0], "x=1\nif x:  # y\n  pass")
        self.assertIsNone(brains.suggest("1/0", 'File "a.py", line 1\nZeroDivisionError: division by zero', "a.py"))


class Search(unittest.TestCase):
    ITEMS = [{"id": "1", "type": "document", "title": "soup.md", "text": "Chop the onions and simmer the lentils for an hour."},
             {"id": "2", "type": "document", "title": "deploy.md", "text": "x\n" * 60 + "Restart the database server after rotating credentials."}]

    def test_wording(self):
        hits = search.search(self.ITEMS, "restarting databases")
        self.assertEqual(hits[0]["id"], "2")
        self.assertGreater(hits[0]["line"], 1)
        self.assertEqual(search.search([], "x"), [])

    def test_embeddings_then_fallback(self):
        hits = search.search(self.ITEMS, "dinner", lambda ts: [[1.0, 0.1] if "lentils" in t or t == "dinner" else [0.0, 1.0] for t in ts])
        self.assertEqual(hits[0]["title"], "soup.md")

        def broken(_):
            raise OSError
        self.assertEqual(search.search(self.ITEMS, "simmer onions", broken)[0]["title"], "soup.md")


if __name__ == "__main__":
    unittest.main()
