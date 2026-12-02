from fastapi import FastAPI
from pydantic import BaseModel
from typing import List, Optional

from engine import (
    chunk_and_embed_document,
    find_similar_windows,
    parse_nl_to_dsl,
    retrieve_relevant_chunks,
)

app = FastAPI(title="ResearchOS ML API")


class NlQuery(BaseModel):
    query: str


class Criterion(BaseModel):
    field: str
    operator: str
    value: float


class DslResponse(BaseModel):
    parserVersion: str
    abstained: bool
    abstentionReason: Optional[str] = None
    criteria: List[Criterion]
    explanation: str


class ProcessDocRequest(BaseModel):
    content: str
    ticker: str
    chunkSize: int = 500
    overlap: int = 80


class Chunk(BaseModel):
    index: int
    startOffset: int
    endOffset: int
    sha256: str
    text: str
    embedding: List[float]


class ProcessDocResponse(BaseModel):
    ticker: str
    embeddingModel: str
    embeddingDim: int
    isNeuralEmbedding: bool
    chunks: List[Chunk]


class RetrieveRequest(BaseModel):
    query: str
    chunks: List[Chunk]
    topK: int = 3
    minScore: float = 0.1


class CandidateWindow(BaseModel):
    date: str
    returns: List[float]
    drivers: List[str] = []


class SimRequest(BaseModel):
    ticker: str
    days: int = 30
    targetReturns: Optional[List[float]] = None
    candidateWindows: Optional[List[CandidateWindow]] = None


class SimResult(BaseModel):
    date: str
    score: float
    drivers: List[str]


class SimResponse(BaseModel):
    method: str
    abstained: bool
    abstentionReason: Optional[str] = None
    results: List[SimResult]


@app.get("/")
def read_root():
    return {"status": "ok", "service": "ml-api"}


@app.get("/health")
def health_check():
    return {"status": "healthy"}


@app.post("/nltodsl", response_model=DslResponse)
def nl_to_dsl(q: NlQuery):
    return parse_nl_to_dsl(q.query)


@app.post("/process_document", response_model=ProcessDocResponse)
def process_document(req: ProcessDocRequest):
    return chunk_and_embed_document(
        req.content,
        req.ticker,
        chunk_size=req.chunkSize,
        overlap=req.overlap,
    )


@app.post("/retrieve")
def retrieve_chunks(req: RetrieveRequest):
    return retrieve_relevant_chunks(
        req.query,
        [c.model_dump() if hasattr(c, "model_dump") else c.dict() for c in req.chunks],
        top_k=req.topK,
        min_score=req.minScore,
    )


@app.post("/similarity", response_model=SimResponse)
def find_similar_periods(req: SimRequest):
    candidates = None
    if req.candidateWindows is not None:
        candidates = [
            w.model_dump() if hasattr(w, "model_dump") else w.dict()
            for w in req.candidateWindows
        ]
    return find_similar_windows(req.targetReturns, candidates)
