# Nova-Map · Attack Surface Topology Visualizer

![FastAPI](https://img.shields.io/badge/Backend-FastAPI-009688?style=flat-square&logo=fastapi&logoColor=white)
![WebGL](https://img.shields.io/badge/Renderer-WebGL%202.0-FF6B35?style=flat-square&logo=webgl&logoColor=white)
![Three.js](https://img.shields.io/badge/3D%20Engine-Three.js-black?style=flat-square&logo=threedotjs&logoColor=white)
![Python](https://img.shields.io/badge/Python-3.11%2B-3776AB?style=flat-square&logo=python&logoColor=white)
![License](https://img.shields.io/badge/License-MIT-5eead4?style=flat-square)
![Recon](https://img.shields.io/badge/Use%20Case-Recon%20%2F%20Bug%20Bounty-f472b6?style=flat-square)

---

![Nova-Map Idle State](screenshots/preview-idle.png)

---

## Why I Built This

I got tired of staring at flat text files.

After a few hours of bug bounty recon — running `ffuf`, grepping through hakrawler output, manually tracing endpoint hierarchies in a terminal — my brain would hit a wall. Not because the data wasn't there, but because a flat list of URLs gives you **zero spatial context**. You can't feel the shape of a target. You can't intuitively spot the outlier endpoint that sits three hops away from the auth cluster and has no inbound links.

I kept thinking: website structures *are* gravitational ecosystems. There's a root, internal mass that orbits it, and external dependencies that pull at the edges. The moment I started thinking about it that way, I knew the right interface wasn't a terminal — it was a **3D galaxy**.

Nova-Map crawls a target via a fast async BFS spider and renders the entire attack surface as an interactive, physics-based 3D force graph. I can see architectural patterns — isolated API clusters, external CDN dependencies, deeply nested admin paths — in about ten seconds of rotating the map. That's the whole point.

---

## Screenshots

| Idle — Ready to Scan | Active — Live Topology |
|---|---|
| ![Idle State](screenshots/preview-idle.png) | ![Active Scan](screenshots/preview-active.png) |

> **Left:** The engine loads a demo galaxy on startup so you're never staring at a blank screen. **Right:** A real crawl in progress — 22 nodes, 204 links, risk heatmap visible on the left intel rail.

---

## Features

### Asynchronous Topology Spider

The backend crawler is built on **`httpx` + `asyncio`** with a non-blocking BFS queue. It maps the internal architecture of a target (same-domain pages) while still capturing external dependencies as nodes in the graph. A configurable `max_nodes` cap (10–200) keeps scans from running forever on massive targets. Static assets (images, fonts, stylesheets) are filtered out automatically — only navigable surface is mapped.

- **Group 1 — Root Origin:** The seed URL. Rendered in gold.
- **Group 2 — Internal Surface:** Same-domain pages. Rendered in cyan.
- **Group 3 — External Vectors:** Cross-domain links and third-party dependencies. Rendered in rose.

### Cinematic WebGL Rendering

The frontend renders topology using **`3d-force-graph`** backed by **Three.js**. The physics simulation runs D3 force layout in 3D space — nodes repel each other, links act as springs, and the whole graph naturally settles into a shape that reflects the actual density and clustering of the target's architecture.

Directional **particle flows** travel along every link in real time, visualising data-packet routing. On scan completion, a cinematic camera fly-in pulls focus to the mapped surface. **Fog, ambient lighting, and per-node glow halos** are layered on top via custom Three.js geometry — no 2D canvas tricks, all real scene objects.

### Interactive Telemetry Panel

Click any node and a **glassmorphism side panel** slides in with:

- Exact URL of the node
- Inbound / Outbound link counts
- Node group classification badge
- Full neighbour list with directional arrows (`->`, `<-`, `<->`)
- One-click **Isolate Mode** — dims everything except the selected node and its direct neighbours
- **Bookmark** support (persisted in `localStorage`)
- Direct **open in new tab** and **copy URL** actions

### Path Tracer (BFS)

Activate path mode, click a source node, click a target — Nova-Map runs BFS across the visible graph and highlights the shortest route between any two points. Useful for understanding how many hops separate a public entry point from a sensitive internal endpoint.

### Risk Heatmap

Toggle the heatmap to recolour every node by **connection degree**, normalised across the graph. Blue = low connectivity, yellow = medium, red = high. High-degree nodes are structurally significant — they're worth looking at first.

### Scan History & JSON Export

Every scan is saved to `localStorage`. Reload a previous result in one click — no re-crawl needed. Export the full graph as a structured JSON file with node metadata, link pairs, bookmarks, and export timestamp for piping into other tooling.

---

## Tech Stack

| Layer | Technology |
|---|---|
| **Backend API** | [FastAPI](https://fastapi.tiangolo.com/) — async, typed, fast |
| **Crawler** | `httpx` (async HTTP) + `BeautifulSoup4` (HTML parsing) |
| **3D Renderer** | [3d-force-graph](https://github.com/vasturiano/3d-force-graph) + [Three.js](https://threejs.org/) |
| **Frontend** | Vanilla JS (ES2022) — zero framework dependencies |
| **Styling** | Vanilla CSS — glassmorphism, backdrop-filter, CSS custom properties |
| **Server** | [Uvicorn](https://www.uvicorn.org/) ASGI server |

No React. No Webpack. No 40MB `node_modules`. The frontend is a single `index.html` + `app.js` served directly by FastAPI's static file handler.

---

## Quick Start

### Prerequisites

- Python 3.11+
- pip

### Install & Run

```bash
# 1. Clone the repository
git clone https://github.com/yourusername/nova-map.git
cd nova-map

# 2. Install Python dependencies
pip install -r requirements.txt

# 3. Launch the server
python run.py
```

The app will be live at **`http://127.0.0.1:8000`**.

> **Note:** `requirements.txt` includes `beautifulsoup4`, `httpx`, `fastapi`, and `uvicorn[standard]`. No separate frontend build step is required — the JS is pre-bundled and served from `/frontend/`.

### requirements.txt

```
fastapi>=0.109.0
uvicorn[standard]>=0.27.0
httpx>=0.26.0
beautifulsoup4>=4.12.0
```

---

## Usage

1. Enter a target domain in the top bar — `example.com` or `https://example.com` both work.
2. Select a node depth limit from the dropdown (50 is a good starting point).
3. Hit **Initiate Scan**.
4. Rotate, zoom, and click nodes to explore.

### Keyboard Shortcuts

| Key | Action |
|---|---|
| `F` | Fit all nodes into view |
| `H` | Toggle risk heatmap |
| `L` | Toggle URL labels on nodes |
| `Esc` | Close panels / exit path mode |

---

## API

The backend exposes a single endpoint if you want to integrate the crawler output into another tool:

```http
POST /api/map
Content-Type: application/json

{
  "url": "https://example.com",
  "max_nodes": 50
}
```

**Response:**

```json
{
  "nodes": [
    { "id": "https://example.com", "group": 1 },
    { "id": "https://example.com/about", "group": 2 },
    { "id": "https://cdn.thirdparty.com", "group": 3 }
  ],
  "links": [
    { "source": "https://example.com", "target": "https://example.com/about" }
  ]
}
```

Group values: `1` = Root, `2` = Internal, `3` = External.

---

## Project Structure

```
nova-map/
├── backend/
│   ├── __init__.py
│   ├── crawler.py          # Async BFS spider (httpx + BeautifulSoup4)
│   └── main.py             # FastAPI app, CORS, static file mounting
├── frontend/
│   ├── index.html          # Full UI — styles, layout, HTML
│   ├── app.js              # All client-side logic (~1000 LOC, no framework)
│   └── lib/
│       └── 3d-force-graph.min.js
├── screenshots/
│   ├── preview-idle.png
│   └── preview-active.png
├── requirements.txt
├── run.py                  # Entry point — starts uvicorn
└── README.md
```

---

## Roadmap

- [ ] Subdomain enumeration integration (passive DNS, crt.sh)
- [ ] Export to Gephi-compatible GraphML format
- [ ] Diff mode — compare two scans of the same target over time
- [ ] WebSocket live-streaming of crawl progress (node-by-node)
- [ ] CLI mode for headless crawling + JSON output

---

## License

MIT — use it, fork it, build on it.

---

*Built for the recon phase. Designed to make the invisible visible.*
