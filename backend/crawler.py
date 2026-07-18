import asyncio
from collections import deque
from urllib.parse import urljoin, urlparse, urldefrag

import httpx
from bs4 import BeautifulSoup

MAX_NODES = 50
REQUEST_TIMEOUT = 8.0
USER_AGENT = "Mozilla/5.0 (compatible; NovaMap/1.0; +https://novamap.io)"

SKIP_EXTENSIONS = (
    ".jpg", ".jpeg", ".png", ".gif", ".svg", ".webp", ".ico",
    ".css", ".woff", ".woff2", ".ttf", ".eot",
    ".mp4", ".mp3", ".avi", ".mov", ".pdf", ".zip", ".exe",
    ".xml", ".json", ".rss", ".atom",
)


def _normalize_url(url: str) -> str:
    parsed = urlparse(url)
    scheme = parsed.scheme.lower() or "https"
    netloc = parsed.netloc.lower()
    if not netloc:
        return ""
    path = parsed.path or "/"
    if path != "/" and path.endswith("/"):
        path = path.rstrip("/")
    # Strip query and fragment for deduplication
    return f"{scheme}://{netloc}{path}"


def _should_skip(url: str) -> bool:
    lower = url.lower().split("?")[0]
    return any(lower.endswith(ext) for ext in SKIP_EXTENSIONS)


def _same_domain(a: str, b: str) -> bool:
    pa, pb = urlparse(a), urlparse(b)
    # also match www.example.com == example.com
    ha = pa.netloc.lower().lstrip("www.")
    hb = pb.netloc.lower().lstrip("www.")
    return ha == hb


def _classify_group(url: str, root_url: str) -> int:
    if url == root_url:
        return 1
    if _same_domain(url, root_url):
        return 2
    return 3


class GalaxySpider:
    def __init__(self, max_nodes: int = MAX_NODES, timeout: float = REQUEST_TIMEOUT):
        self.max_nodes = max_nodes
        self.timeout = timeout

    async def crawl(self, start_url: str) -> dict:
        raw = start_url.strip()
        if not raw.startswith(("http://", "https://")):
            raw = "https://" + raw.lstrip("/")
        root_url = _normalize_url(raw)

        if not root_url:
            return {"nodes": [], "links": []}

        nodes: dict[str, int] = {root_url: 1}
        links: list[dict] = []
        seen_links: set[tuple[str, str]] = set()
        queue: deque[str] = deque([root_url])
        crawled: set[str] = set()

        limits = httpx.Limits(max_connections=10, max_keepalive_connections=5)
        timeout = httpx.Timeout(self.timeout, connect=5.0)

        async with httpx.AsyncClient(
            follow_redirects=True,
            timeout=timeout,
            limits=limits,
            headers={
                "User-Agent": USER_AGENT,
                "Accept": "text/html,application/xhtml+xml,*/*;q=0.9",
                "Accept-Language": "en-US,en;q=0.9",
            },
        ) as client:
            while queue and len(nodes) < self.max_nodes:
                current = queue.popleft()
                if current in crawled:
                    continue
                crawled.add(current)

                # Only crawl same-domain pages deeply; external ones just appear as nodes
                if not _same_domain(current, root_url) and current != root_url:
                    continue

                discovered = await self._fetch_links(client, current)
                for target in discovered:
                    normalized = _normalize_url(target)
                    if not normalized or not normalized.startswith(("http://", "https://")):
                        continue
                    if _should_skip(normalized):
                        continue

                    pair = (current, normalized)
                    if pair not in seen_links:
                        seen_links.add(pair)
                        links.append({"source": current, "target": normalized})

                    if normalized not in nodes and len(nodes) < self.max_nodes:
                        nodes[normalized] = _classify_group(normalized, root_url)

                    if (
                        _same_domain(normalized, root_url)
                        and normalized not in crawled
                        and normalized not in queue
                        and len(nodes) < self.max_nodes
                    ):
                        queue.append(normalized)

        return {
            "nodes": [{"id": url, "group": group} for url, group in nodes.items()],
            "links": links,
        }

    async def _fetch_links(self, client: httpx.AsyncClient, url: str) -> list[str]:
        try:
            response = await client.get(url)
            ct = response.headers.get("content-type", "")
            if response.status_code >= 400:
                return []
            if "text/html" not in ct and "text/xml" not in ct and "application/xhtml" not in ct:
                return []
            text = response.text
            if not text or "<" not in text:
                return []
            return self._extract_links(text, str(response.url))
        except (httpx.TimeoutException, httpx.RequestError):
            return []
        except Exception:
            return []

    def _extract_links(self, html: str, base_url: str) -> list[str]:
        try:
            soup = BeautifulSoup(html, "html.parser")
        except Exception:
            return []
        links: list[str] = []
        for tag in soup.find_all("a", href=True):
            href = tag["href"].strip()
            if not href or href.startswith(("#", "javascript:", "mailto:", "tel:", "data:")):
                continue
            try:
                absolute = urljoin(base_url, href)
                normalized = _normalize_url(absolute)
                if normalized:
                    links.append(normalized)
            except Exception:
                continue
        return links
