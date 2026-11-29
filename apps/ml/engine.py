"""
Deterministic retrieval, NL-to-DSL parsing, and return-window similarity engine.
Replaces the earlier random/hardcoded placeholders in apps/ml/main.py.
"""
import hashlib
import math
import re
from typing import Any, Dict, List, Optional

EMBEDDING_MODEL = "deterministic-ngram-hash-v1"
PARSER_VERSION = "rule-nl-dsl-v1"
SIMILARITY_METHOD = "zscore-cosine-similarity-v1"

METRIC_PATTERNS = [
    (r"\bgross\s+margin\b", "metric:GROSS_MARGIN", True),
    (r"\boperating\s+margin\b", "metric:OPERATING_MARGIN", True),
    (r"\bnet\s+margin\b", "metric:NET_MARGIN", True),
    (r"\broe\b|\breturn\s+on\s+equity\b", "metric:ROE", True),
    (r"\broa\b|\breturn\s+on\s+assets\b", "metric:ROA", True),
    (r"\brevenue\s+growth\b|\bsales\s+growth\b", "metric:REVENUE_GROWTH", True),
    (r"\bdebt\s+to\s+equity\b|\bd/e\b", "metric:DEBT_TO_EQUITY", False),
    (r"\bp/e\b|\bpe\s+ratio\b|\bprice\s+to\s+earnings\b", "metric:PE_RATIO", False),
    (r"\brsi\b|\brsi_14\b", "metric:RSI_14", False),
    (r"\batr\b|\batr_14\b", "metric:ATR_14", False),
    (r"\brelative\s+volume\b|\brvol\b", "metric:RELATIVE_VOLUME", False),
]

OPERATOR_PATTERN = (
    r"(?P<op>>=|<=|>|<|=|"
    r"greater\s+than\s+or\s+equal\s+to|at\s+least|"
    r"less\s+than\s+or\s+equal\s+to|at\s+most|"
    r"greater\s+than|more\s+than|above|over|exceeding|"
    r"less\s+than|below|under|equals|equal\s+to)"
    r"\s*(?P<val>-?\d+(?:\.\d+)?)\s*(?P<pct>%)?"
)

OP_MAP = {
    ">": "GT",
    "greater than": "GT",
    "more than": "GT",
    "above": "GT",
    "over": "GT",
    "exceeding": "GT",
    ">=": "GTE",
    "greater than or equal to": "GTE",
    "at least": "GTE",
    "<": "LT",
    "less than": "LT",
    "below": "LT",
    "under": "LT",
    "<=": "LTE",
    "less than or equal to": "LTE",
    "at most": "LTE",
    "=": "EQ",
    "equals": "EQ",
    "equal to": "EQ",
}


def _tokens_and_ngrams(text: str) -> List[str]:
    words = re.findall(r"[a-z0-9]+", text.lower())
    features = list(words)
    for word in words:
        if len(word) >= 3:
            for i in range(len(word) - 2):
                features.append("g:" + word[i : i + 3])
    return features


def deterministic_embedding(text: str, dim: int = 256) -> List[float]:
    if dim <= 0:
        raise ValueError("dim must be positive")
    vec = [0.0] * dim
    features = _tokens_and_ngrams(text or "")
    if not features:
        return vec
    for feat in features:
        digest = hashlib.blake2b(feat.encode("utf-8"), digest_size=8).digest()
        idx = int.from_bytes(digest[:4], "little") % dim
        sign = 1.0 if (digest[4] & 1) == 0 else -1.0
        vec[idx] += sign
    norm = math.sqrt(sum(v * v for v in vec))
    if norm > 0.0:
        vec = [round(v / norm, 6) for v in vec]
    return vec


def cosine_similarity(a: List[float], b: List[float]) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    dot = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(y * y for y in b))
    if na == 0.0 or nb == 0.0:
        return 0.0
    return max(-1.0, min(1.0, dot / (na * nb)))


def chunk_and_embed_document(
    content: str,
    ticker: str,
    chunk_size: int = 500,
    overlap: int = 80,
    dim: int = 256,
) -> Dict[str, Any]:
    text = (content or "").strip()
    if not text:
        return {
            "ticker": ticker,
            "embeddingModel": EMBEDDING_MODEL,
            "embeddingDim": dim,
            "isNeuralEmbedding": False,
            "chunks": [],
        }
    step = max(1, chunk_size - max(0, min(overlap, chunk_size - 1)))
    chunks = []
    idx = 0
    pos = 0
    while pos < len(text):
        end = min(len(text), pos + chunk_size)
        if end < len(text):
            ws = text.rfind(" ", pos, end)
            if ws > pos + chunk_size // 2:
                end = ws
        chunk_text = text[pos:end].strip()
        if chunk_text:
            digest = hashlib.sha256(chunk_text.encode("utf-8")).hexdigest()
            chunks.append(
                {
                    "index": idx,
                    "startOffset": pos,
                    "endOffset": end,
                    "sha256": digest,
                    "text": chunk_text,
                    "embedding": deterministic_embedding(chunk_text, dim=dim),
                }
            )
            idx += 1
        if end >= len(text):
            break
        pos = max(pos + 1, end - overlap)
    return {
        "ticker": ticker,
        "embeddingModel": EMBEDDING_MODEL,
        "embeddingDim": dim,
        "isNeuralEmbedding": False,
        "chunks": chunks,
    }


def retrieve_relevant_chunks(
    query: str,
    chunks: List[Dict[str, Any]],
    top_k: int = 3,
    min_score: float = 0.1,
    dim: int = 256,
) -> Dict[str, Any]:
    q_vec = deterministic_embedding(query, dim=dim)
    scored = []
    for ch in chunks:
        emb = ch.get("embedding")
        if not emb:
            emb = deterministic_embedding(ch.get("text", ""), dim=dim)
        score = cosine_similarity(q_vec, emb)
        if score >= min_score:
            scored.append(
                {
                    "index": ch.get("index", 0),
                    "sha256": ch.get("sha256"),
                    "score": round(score, 4),
                    "text": ch.get("text", ""),
                }
            )
    scored.sort(key=lambda r: r["score"], reverse=True)
    results = scored[: max(1, top_k)]
    abstained = len(results) == 0
    return {
        "embeddingModel": EMBEDDING_MODEL,
        "abstained": abstained,
        "abstentionReason": (
            f"No chunks reached minimum similarity {min_score}."
            if abstained
            else None
        ),
        "results": results,
    }


def parse_nl_to_dsl(query: str) -> Dict[str, Any]:
    text = (query or "").strip()
    lower = re.sub(r"\s+", " ", text.lower())
    criteria = []
    seen = set()

    for pattern, field, is_ratio_pct in METRIC_PATTERNS:
        for match in re.finditer(pattern, lower):
            tail = lower[match.end() : match.end() + 48]
            op_match = re.search(OPERATOR_PATTERN, tail)
            if not op_match:
                continue
            raw_op = re.sub(r"\s+", " ", op_match.group("op").strip())
            op = OP_MAP.get(raw_op)
            if not op:
                continue
            val = float(op_match.group("val"))
            has_pct = bool(op_match.group("pct"))
            if has_pct or (is_ratio_pct and abs(val) > 1.0):
                val = round(val / 100.0, 6)
            key = (field, op, val)
            if key not in seen:
                seen.add(key)
                criteria.append({"field": field, "operator": op, "value": val})

    if not criteria:
        return {
            "parserVersion": PARSER_VERSION,
            "abstained": True,
            "abstentionReason": "No supported financial metric and comparison operator found in query.",
            "criteria": [],
            "explanation": "Abstained: query did not match any supported metric/operator rule.",
        }

    parts = [f"{c['field']} {c['operator']} {c['value']}" for c in criteria]
    return {
        "parserVersion": PARSER_VERSION,
        "abstained": False,
        "abstentionReason": None,
        "criteria": criteria,
        "explanation": "Parsed deterministic criteria: " + " AND ".join(parts),
    }


def _zscore(series: List[float]) -> Optional[List[float]]:
    n = len(series)
    if n < 5:
        return None
    mean = sum(series) / n
    var = sum((x - mean) ** 2 for x in series) / n
    std = math.sqrt(var)
    if std == 0.0:
        return None
    return [(x - mean) / std for x in series]


def find_similar_windows(
    target_returns: Optional[List[float]],
    candidate_windows: Optional[List[Dict[str, Any]]],
    top_k: int = 3,
) -> Dict[str, Any]:
    if not target_returns or not candidate_windows:
        return {
            "method": SIMILARITY_METHOD,
            "abstained": True,
            "abstentionReason": "Target return series and candidate historical windows are required; no synthetic analogues returned.",
            "results": [],
        }
    z_target = _zscore([float(x) for x in target_returns])
    if z_target is None:
        return {
            "method": SIMILARITY_METHOD,
            "abstained": True,
            "abstentionReason": "Target series must have at least 5 non-constant observations.",
            "results": [],
        }

    scored = []
    for win in candidate_windows:
        vals = win.get("returns") or []
        if len(vals) != len(z_target):
            continue
        z_cand = _zscore([float(x) for x in vals])
        if z_cand is None:
            continue
        score = cosine_similarity(z_target, z_cand)
        scored.append(
            {
                "date": str(win.get("date", "unknown")),
                "score": round(score, 4),
                "drivers": list(win.get("drivers") or []),
            }
        )

    scored.sort(key=lambda r: r["score"], reverse=True)
    results = scored[: max(1, top_k)]
    if not results:
        return {
            "method": SIMILARITY_METHOD,
            "abstained": True,
            "abstentionReason": "No candidate historical windows matched the target window length with non-zero variance.",
            "results": [],
        }
    return {
        "method": SIMILARITY_METHOD,
        "abstained": False,
        "abstentionReason": None,
        "results": results,
    }
