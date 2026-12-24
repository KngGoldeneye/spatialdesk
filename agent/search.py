"""Vector search over the room: chunk, embed, rank by cosine similarity.

With an embedding model the vectors carry meaning. Without one, hashed word and
letter-trigram vectors weighted by rarity still find close wording.
"""
import math
import re
import zlib
from collections import Counter

CHUNK_LINES, OVERLAP, DIM = 24, 6, 4096
_cache = {}


def chunks(items):
    out = []
    for item in items:
        lines = item["text"].split("\n")
        for i in range(0, max(1, len(lines) - OVERLAP), CHUNK_LINES - OVERLAP):
            text = "\n".join(lines[i:i + CHUNK_LINES])
            if text.strip():
                out.append({"id": item["id"], "type": item["type"], "title": item["title"], "line": i + 1, "text": text[:3000]})
    return out


def _features(text):
    # Split snake_case and camelCase so "read file" finds read_file and readFile.
    words = re.findall(r"[a-z0-9]+", re.sub(r"([a-z])([A-Z])", r"\1 \2", text).lower())
    feats = Counter(words)
    for w in words:
        for i in range(len(w) - 2):
            feats["#" + w[i:i + 3]] += 0.3
    return feats


def _hashed(texts):
    feats = [_features(t) for t in texts]
    seen = Counter(f for fs in feats for f in fs)
    vectors = []
    for fs in feats:
        v = {}
        for f, n in fs.items():
            k = zlib.crc32(f.encode()) % DIM
            v[k] = v.get(k, 0) + (1 + math.log(max(n, 1))) * min(n, 1) * math.log(1 + len(texts) / seen[f])
        vectors.append(v)
    return vectors


def _cosine(a, b):
    if isinstance(a, dict):
        dot = sum(x * b.get(k, 0) for k, x in a.items())
        na, nb = (math.sqrt(sum(x * x for x in v.values())) for v in (a, b))
    else:
        dot = sum(x * y for x, y in zip(a, b))
        na, nb = (math.sqrt(sum(x * x for x in v)) for v in (a, b))
    return dot / (na * nb) if na and nb else 0.0


def search(items, query, embed=None, top=5):
    found = chunks(items)
    if not found or not query.strip():
        return []
    texts = [f"{c['title']}\n{c['text']}" for c in found] + [query]
    vectors = None
    if embed:
        try:
            missing = [t for t in dict.fromkeys(texts) if t not in _cache]
            if len(_cache) > 5000:
                _cache.clear()
                missing = list(dict.fromkeys(texts))
            fresh = {}
            for i in range(0, len(missing), 32):
                batch = missing[i:i + 32]
                fresh.update(zip(batch, embed(batch), strict=True))
            _cache.update(fresh)
            vectors = [fresh.get(t) or _cache[t] for t in texts]
        except Exception:
            vectors = None  # the embedding model went away; fall back to wording
    vectors = vectors or _hashed(texts)
    scored = sorted(((_cosine(v, vectors[-1]), i) for i, v in enumerate(vectors[:-1])), reverse=True)
    return [{**found[i], "score": round(s, 3)} for s, i in scored[:top] if s > 0.02]
