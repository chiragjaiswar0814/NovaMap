from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, field_validator

from backend.crawler import GalaxySpider

BASE_DIR = Path(__file__).resolve().parent.parent
FRONTEND_DIR = BASE_DIR / "frontend"

app = FastAPI(title="Nova-Map", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

app.mount("/static", StaticFiles(directory=str(FRONTEND_DIR)), name="static")


class MapRequest(BaseModel):
    url: str
    max_nodes: int = 50

    @field_validator("url")
    @classmethod
    def normalize_input_url(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("URL cannot be empty")
        if not v.startswith(("http://", "https://")):
            v = "https://" + v
        return v

    @field_validator("max_nodes")
    @classmethod
    def clamp_max_nodes(cls, v: int) -> int:
        return max(10, min(v, 200))


@app.get("/")
async def serve_index():
    return FileResponse(FRONTEND_DIR / "index.html")


@app.get("/health")
async def health():
    return {"status": "ok"}


@app.post("/api/map")
async def create_map(payload: MapRequest):
    spider = GalaxySpider(max_nodes=payload.max_nodes)
    try:
        result = await spider.crawl(payload.url)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Crawler error: {exc}") from exc

    if not result["nodes"]:
        raise HTTPException(
            status_code=422,
            detail="Could not reach target or no surface mapped. "
                   "Check that the domain is accessible and try again.",
        )
    return result
