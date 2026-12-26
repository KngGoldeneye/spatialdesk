"""Asks the configured model to do one tiny job, to prove that agents will work. Run: npm run check-model"""
import sys

import brains
import main


class Trial(main.Task):
    """A pretend room with one note in it."""

    def __init__(self):
        super().__init__({"job": "", "name": "Owl", "by": "Someone", "history": [], "text": "What is the secret word in this note? Reply with just the word.",
                          "room": [{"id": "n1", "type": "document", "title": "note.md", "handed_to_you": True}]})
        self.said, self.used = "", []

    def say(self, text):
        self.said += text

    def act(self, name, args):
        self.used.append(name)
        return ("The secret word is marmalade.", False) if name == "read_document" else ("[]", False)


def check(brain):
    """Returns (whether it works, what to tell the person)."""
    if brain.offline:
        return False, ("No model is connected. Set AGENT_PROVIDER=anthropic and ANTHROPIC_API_KEY to use Claude, or start Ollama "
                       "with a model that can use tools (ollama pull qwen3).")
    trial = Trial()
    try:
        brain.work(trial, main.TOOLS, 6)
    except brains.BrainError as e:
        return False, str(e).strip()
    if "read_document" not in trial.used:
        return False, f"{brain.label}, answered but did not use its tools, so it cannot do tasks. Choose another model with AGENT_MODEL."
    if "marmalade" not in trial.said.lower():
        return False, f"{brain.label}, used its tools but got a simple question wrong. It said: {trial.said[:200]!r}"
    return True, f"It works. Owl thinks with {brain.label}."


if __name__ == "__main__":
    ok, message = check(brains.choose())
    print(message)
    sys.exit(not ok)
