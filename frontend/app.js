/* Nova-Map · app.js v9 */
(function () {
  "use strict";

  // THREE is grabbed from the ForceGraph3D renderer after init (window.THREE
  // is not reliably set by all bundle versions). We use a mutable ref so all
  // closures that reference T pick up the real value after initGraph() runs.
  let T = null;


  // ─── Constants ───────────────────────────────────────────────
  const GC = { 1: "#f59e0b", 2: "#5eead4", 3: "#f472b6" };
  const GL = { 1: "Root Origin", 2: "Internal Surface", 3: "External Vector" };
  const GB = { 1: "badge-root", 2: "badge-int", 3: "badge-ext" };
  const HIST_KEY  = "nm_history_v2";
  const BOOK_KEY  = "nm_bookmarks_v1";
  const CAM_FOCUS = 1500;

  // ─── State ───────────────────────────────────────────────────
  const S = {
    graph: null,
    fullData: null,
    gData: null,
    adjDir: new Map(),
    adjBi:  new Map(),
    maxDeg: 1,
    selId: null,
    visGroups: new Set([1, 2, 3]),
    query: "",
    hits: new Set(),
    pathActive: false,
    pathPhase: 0,
    pathSrc: null,
    pathTgt: null,
    pathNodes: new Set(),
    pathEdges: new Set(),
    heatmap: false,
    labels: false,
    isolateId: null,
    isolateSet: new Set(),
    bookmarks: new Set(),
    coordsTimer: null,
    isDemo: false,
    scanUrl: "",
  };

  const $ = id => document.getElementById(id);

  // ─── Link accessor functions (stored so refreshNodes can re-register them) ──
  function lnkColor(link) {
    const src = typeof link.source === "object" ? link.source : null;
    const srcId = src?.id ?? link.source;
    const tgtId = typeof link.target === "object" ? link.target.id : link.target;
    if (S.pathEdges.has(`${srcId}→${tgtId}`) || S.pathEdges.has(`${tgtId}→${srcId}`)) {
      return "rgba(251,191,36,0.75)";
    }
    if (!src) return "rgba(94,234,212,0.18)";
    if (src.group === 1) return "rgba(245,158,11,0.32)";
    if (src.group === 3) return "rgba(244,114,182,0.28)";
    return "rgba(94,234,212,0.2)";
  }

  function lnkWidth(link) {
    const src = typeof link.source === "object" ? link.source : null;
    const srcId = src?.id ?? link.source;
    const tgtId = typeof link.target === "object" ? link.target.id : link.target;
    if (S.pathEdges.has(`${srcId}→${tgtId}`) || S.pathEdges.has(`${tgtId}→${srcId}`)) return 2.4;
    return src?.group === 1 ? 1.1 : 0.7;
  }

  function lnkParticleColor(link) {
    const src = typeof link.source === "object" ? link.source : null;
    if (src?.group === 1) return "#fcd34d";
    if (src?.group === 3) return "#f472b6";
    return "#5eead4";
  }

  // ─── Utilities ───────────────────────────────────────────────
  function toast(msg, type = "err") {
    const el = document.createElement("div");
    el.className = `toast t-${type}`;
    el.textContent = msg;
    $("toast-ct").appendChild(el);
    setTimeout(() => el.remove(), 5000);
  }

  function normalizeUrl(raw) {
    let u = raw.trim();
    if (!u) return null;
    if (!/^https?:\/\//i.test(u)) u = "https://" + u;
    try { new URL(u); return u; } catch { return null; }
  }

  function shortUrl(url) {
    try {
      const u = new URL(url);
      return u.hostname + (u.pathname !== "/" ? u.pathname : "");
    } catch { return url; }
  }

  function timeAgo(ts) {
    const s = Math.floor((Date.now() - ts) / 1000);
    if (s < 60)   return `${s}s ago`;
    if (s < 3600)  return `${Math.floor(s / 60)}m ago`;
    if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
    return `${Math.floor(s / 86400)}d ago`;
  }

  function hexToRgb(hex) {
    return [parseInt(hex.slice(1,3),16), parseInt(hex.slice(3,5),16), parseInt(hex.slice(5,7),16)];
  }
  function lerpColor(a, b, t) {
    const [ar,ag,ab] = hexToRgb(a), [br,bg,bb] = hexToRgb(b);
    const r=Math.round(ar+(br-ar)*t), g=Math.round(ag+(bg-ag)*t), bl=Math.round(ab+(bb-ab)*t);
    return `#${r.toString(16).padStart(2,"0")}${g.toString(16).padStart(2,"0")}${bl.toString(16).padStart(2,"0")}`;
  }

  // ─── Starfield ───────────────────────────────────────────────
  function initStarfield() {
    const cv = $("starfield"), ctx = cv.getContext("2d");
    let stars = [], w, h;
    function resize() {
      w = cv.width = window.innerWidth;
      h = cv.height = window.innerHeight;
      stars = Array.from({ length: Math.floor(w * h / 5200) }, () => ({
        x: Math.random()*w, y: Math.random()*h,
        r: Math.random()*1.5+0.1,
        ph: Math.random()*Math.PI*2,
        sp: Math.random()*0.004+0.001,
        dep: Math.random(),
      }));
    }
    function draw() {
      ctx.clearRect(0, 0, w, h);
      stars.forEach(s => {
        s.ph += s.sp;
        const a = 0.12 + Math.abs(Math.sin(s.ph)) * (0.25 + s.dep * 0.45);
        const tint = s.dep > 0.55 ? "185,220,255" : "140,175,215";
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r*(0.4+s.dep*0.7), 0, Math.PI*2);
        ctx.fillStyle = `rgba(${tint},${a})`;
        ctx.fill();
      });
      requestAnimationFrame(draw);
    }
    resize(); window.addEventListener("resize", resize); draw();
  }

  // ─── Heatmap color ───────────────────────────────────────────
  function heatColor(id) {
    const deg = (S.adjDir.get(id) || { total: 0 }).total;
    const t = S.maxDeg > 0 ? Math.min(deg / S.maxDeg, 1) : 0;
    return t < 0.5 ? lerpColor("#1e40af", "#ca8a04", t*2) : lerpColor("#ca8a04", "#dc2626", (t-0.5)*2);
  }

  // ─── Node factory ────────────────────────────────────────────
  function createNode(node) {
    if (!T) return; // safety guard — return undefined lets ForceGraph3D use its default sphere

    const isRoot = node.group === 1;
    const isSel  = node.id === S.selId;
    const inPath = S.pathNodes.has(node.id);
    const isSrc  = node.id === S.pathSrc && S.pathActive;
    const isTgt  = node.id === S.pathTgt && S.pathNodes.size > 0;

    const hasSearch = S.hits.size > 0;
    const hasPath   = S.pathNodes.size > 0;
    const hasIso    = S.isolateSet.size > 0;
    const dimmed =
      (hasSearch && !S.hits.has(node.id)) ||
      (hasPath   && !inPath && node.id !== S.pathSrc) ||
      (hasIso    && !S.isolateSet.has(node.id));

    const color = (S.heatmap && !node._demo) ? heatColor(node.id) : (GC[node.group] || "#64748b");
    const radius = node._demo ? 4 : isRoot ? 6.2 : node.group === 3 ? 5.2 : 4.5;
    const grp = new T.Group();

    // Core sphere
    const eInt   = dimmed ? 0.05 : (isSel || inPath) ? 0.9 : isRoot ? 0.65 : 0.45;
    const cOpacity = dimmed ? 0.18 : 0.97;
    grp.add(new T.Mesh(
      new T.SphereGeometry(radius, 24, 24),
      new T.MeshPhongMaterial({
        color: new T.Color(color),
        emissive: new T.Color(color),
        emissiveIntensity: eInt,
        shininess: 120,
        transparent: cOpacity < 1,
        opacity: cOpacity,
      })
    ));

    // Glow halo
    const gOpacity = dimmed ? 0.02 : (isSel || inPath) ? 0.22 : isRoot ? 0.12 : 0.1;
    grp.add(new T.Mesh(
      new T.SphereGeometry(isRoot ? radius*1.75 : radius*1.65, 16, 16),
      new T.MeshBasicMaterial({ color: new T.Color(color), transparent: true, opacity: gOpacity, depthWrite: false })
    ));

    // Ring for root or selected
    if (!dimmed && (isRoot || isSel)) {
      const rRadius  = isRoot ? radius*1.55 : radius*1.9;
      const rOpacity = isRoot ? (isSel ? 0.55 : 0.28) : 0.5;
      const ring = new T.Mesh(
        new T.TorusGeometry(rRadius, 0.07, 8, 52),
        new T.MeshBasicMaterial({ color: isRoot ? 0xfcd34d : new T.Color(color), transparent: true, opacity: rOpacity, depthWrite: false })
      );
      ring.rotation.x = Math.PI / 2;
      grp.add(ring);
    }

    // Path source marker (gold ring)
    if (isSrc) {
      const m = new T.Mesh(
        new T.TorusGeometry(radius*2.1, 0.09, 8, 52),
        new T.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.65, depthWrite: false })
      );
      m.rotation.x = Math.PI / 2; grp.add(m);
    }

    // Path target marker (rose ring)
    if (isTgt) {
      const m = new T.Mesh(
        new T.TorusGeometry(radius*2.1, 0.09, 8, 52),
        new T.MeshBasicMaterial({ color: 0xf87171, transparent: true, opacity: 0.65, depthWrite: false })
      );
      m.rotation.x = Math.PI / 2; grp.add(m);
    }

    // Bookmark ring — gold pulsing marker
    if (!dimmed && S.bookmarks.has(node.id)) {
      const m = new T.Mesh(
        new T.TorusGeometry(radius*2.4, 0.1, 8, 52),
        new T.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.8, depthWrite: false })
      );
      m.rotation.x = Math.PI / 3; grp.add(m);
    }

    // Search match — white outer shimmer
    if (hasSearch && S.hits.has(node.id)) {
      grp.add(new T.Mesh(
        new T.SphereGeometry(radius*2.3, 14, 14),
        new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.07, depthWrite: false })
      ));
    }

    return grp;
  }

  // ─── Demo data ───────────────────────────────────────────────
  function demoData() {
    return {
      nodes: [
        {id:"origin",group:1},{id:"int-a",group:2},{id:"int-b",group:2},
        {id:"int-c",group:2},{id:"int-d",group:2},
        {id:"ext-a",group:3},{id:"ext-b",group:3},
      ],
      links: [
        {source:"origin",target:"int-a"},{source:"origin",target:"int-b"},
        {source:"origin",target:"int-c"},{source:"int-a",target:"int-d"},
        {source:"int-b",target:"ext-a"},{source:"int-c",target:"ext-b"},
        {source:"int-d",target:"ext-a"},{source:"ext-a",target:"ext-b"},
      ],
      _demo: true,
    };
  }

  // ─── Graph init ──────────────────────────────────────────────
  function initGraph() {
    if (typeof ForceGraph3D !== "function") {
      $("load-error").classList.add("visible");
      setEngStat("Offline", false); return;
    }

    S.graph = ForceGraph3D()($("graph-container"))
      .backgroundColor("rgba(0,0,0,0)")
      .showNavInfo(false)
      .enableNodeDrag(true)
      .enableNavigationControls(true)
      .nodeLabel(n => (n._demo || !S.labels) ? "" : shortUrl(n.id))
      .nodeThreeObject(createNode)
      .nodeThreeObjectExtend(false)
      .linkColor(lnkColor)
      .linkWidth(lnkWidth)
      .linkOpacity(0.65)
      .linkCurvature(0.12)
      .linkDirectionalParticles(3)
      .linkDirectionalParticleWidth(2)
      .linkDirectionalParticleSpeed(0.008)
      .linkDirectionalParticleColor(lnkParticleColor)
      .onNodeClick(handleNodeClick)
      .onBackgroundClick(() => {
        if (S.pathActive && S.pathPhase >= 1) return;
        S.selId = null; hideTel(); refreshNodes();
      });

    // ── Resolve THREE ─────────────────────────────────────────────────────
    // 3d-force-graph bundles its own Three.js and may not expose window.THREE.
    // We extract it by inspecting the scene object children which are created
    // by the library's internal THREE — their constructors are the real classes.
    const scene = S.graph.scene();

    // Strategy 1: window.THREE (works if three.min.js loaded before or lib exposes it)
    if (window.THREE) {
      T = window.THREE;
    }

    // Strategy 2: get THREE namespace by walking up from a scene child's prototype
    if (!T && scene.children && scene.children.length > 0) {
      try {
        // The scene itself IS a THREE.Scene — its constructor IS THREE.Scene
        // We can reconstruct the THREE namespace from what 3d-force-graph exposes:
        const r = S.graph.renderer();
        // renderer has .WebGLRenderer class reference we can use to reach THREE
        if (r && r.constructor) {
          // Confirmed: we have WebGLRenderer. Now grab THREE via the graph's _lights
          const lights = scene.children.filter(c => c.isLight || c.type && c.type.includes('Light'));
          if (lights.length > 0 && lights[0].constructor) {
            // The scene object's prototype chain gives us direct class access
            // We just need the namespace — use a direct global scan
            for (const key of Object.keys(window)) {
              const v = window[key];
              if (v && v.Scene && v.WebGLRenderer && v.Color && v.Vector3) {
                T = v; break;
              }
            }
          }
        }
      } catch(_) {}
    }

    // Strategy 3: Check if 3d-force-graph exposed THREE on ForceGraph3D itself
    if (!T) {
      try {
        if (typeof ForceGraph3D._three !== 'undefined') T = ForceGraph3D._three;
      } catch(_) {}
    }

    if (!T) {
      console.warn('NovaMap: THREE not found — custom node shapes disabled, scan still works.');
    }

    try {
      if (T) {
        scene.fog = new T.FogExp2(0x010108, 0.0013);
        scene.add(
          new T.AmbientLight(0x8899bb, 0.45),
          Object.assign(new T.DirectionalLight(0xffffff, 0.7), { position: new T.Vector3(100, 150, 80) }),
          Object.assign(new T.PointLight(0x5eead4, 0.45, 650), { position: new T.Vector3(-80, -40, 120) }),
          Object.assign(new T.PointLight(0xc084fc, 0.28, 550), { position: new T.Vector3(80, 60, -100) }),
        );
      }
    } catch(e) { console.warn('NovaMap: scene lighting error', e); }

    S.graph.d3Force("charge").strength(-230);
    S.graph.d3Force("link").distance(90);

    const demo = demoData();
    S.isDemo = true; S.fullData = demo;
    buildAdj(demo); applyGraph(demo);
    S.graph.cameraPosition({ x:0, y:50, z:240 }, { x:0, y:0, z:0 }, 2500);
    setEngStat("Ready", true);
    startCoords();
  }

  // ─── Graph data helpers ──────────────────────────────────────
  function applyGraph(data) {
    S.gData = data;
    S.graph.graphData(data);
    refreshNodes();
  }

  function rebuildGraph() {
    if (!S.fullData || S.fullData._demo) return;
    const nodes = S.fullData.nodes.filter(n => S.visGroups.has(n.group));
    const visIds = new Set(nodes.map(n => n.id));
    const links = S.fullData.links.filter(l => {
      const s = typeof l.source === "object" ? l.source.id : l.source;
      const t = typeof l.target === "object" ? l.target.id : l.target;
      return visIds.has(s) && visIds.has(t);
    });
    applyGraph({ nodes, links });
    updateStats({ nodes, links });
  }

  function refreshNodes() {
    if (!S.graph) return;
    // Re-register all three accessors to force a full re-render
    S.graph.nodeThreeObject(createNode).linkColor(lnkColor).linkWidth(lnkWidth);
  }

  // ─── Adjacency ───────────────────────────────────────────────
  function buildAdj(data) {
    S.adjDir.clear(); S.adjBi.clear(); S.maxDeg = 1;
    data.nodes.forEach(n => {
      S.adjDir.set(n.id, { in: 0, out: 0, total: 0 });
      S.adjBi.set(n.id, new Set());
    });
    data.links.forEach(l => {
      const s = typeof l.source === "object" ? l.source.id : l.source;
      const t = typeof l.target === "object" ? l.target.id : l.target;
      if (S.adjDir.has(s)) { S.adjDir.get(s).out++; S.adjDir.get(s).total++; }
      if (S.adjDir.has(t)) { S.adjDir.get(t).in++;  S.adjDir.get(t).total++; }
      if (S.adjBi.has(s)) S.adjBi.get(s).add(t);
      if (S.adjBi.has(t)) S.adjBi.get(t).add(s);
    });
    S.adjDir.forEach(v => { if (v.total > S.maxDeg) S.maxDeg = v.total; });
  }

  // ─── Stats panel ─────────────────────────────────────────────
  function updateStats(data) {
    $("stat-nodes").textContent = data.nodes.length;
    $("stat-links").textContent = data.links.length;
    const c = { 1: 0, 2: 0, 3: 0 };
    data.nodes.forEach(n => { if (c[n.group] != null) c[n.group]++; });
    const tot = data.nodes.length || 1;
    $("stat-root").textContent     = c[1];
    $("stat-internal").textContent = c[2];
    $("stat-external").textContent = c[3];
    $("bar-root").style.width     = `${c[1]/tot*100}%`;
    $("bar-internal").style.width = `${c[2]/tot*100}%`;
    $("bar-external").style.width = `${c[3]/tot*100}%`;

    // Risk distribution
    let hi = 0, md = 0, lo = 0;
    data.nodes.forEach(n => {
      const t = S.maxDeg > 0 ? (S.adjDir.get(n.id)||{total:0}).total / S.maxDeg : 0;
      if (t >= 0.6) hi++; else if (t >= 0.3) md++; else lo++;
    });
    $("risk-hi-cnt").textContent = hi;
    $("risk-md-cnt").textContent = md;
    $("risk-lo-cnt").textContent = lo;
    $("risk-hi-bar").style.width = `${hi/tot*100}%`;
    $("risk-md-bar").style.width = `${md/tot*100}%`;
    $("risk-lo-bar").style.width = `${lo/tot*100}%`;

    $("intel-rail").style.display = "flex";
    const rc = $("risk-card");
    if (rc) rc.style.display = "";
  }

  // ─── Feature 1: Node Search ───────────────────────────────────
  function doSearch(q) {
    S.query = q.toLowerCase().trim();
    const sc = $("search-count");
    if (!S.query || S.isDemo) {
      S.hits.clear();
      sc.style.display = "none";
      refreshNodes(); return;
    }
    S.hits.clear();
    (S.gData?.nodes || []).forEach(n => {
      if (n.id.toLowerCase().includes(S.query)) S.hits.add(n.id);
    });
    sc.textContent = S.hits.size;
    sc.style.display = S.hits.size > 0 ? "block" : "none";
    if (S.hits.size === 0) toast("No nodes match that query", "info");
    refreshNodes();
    if (S.hits.size === 1) {
      const id = [...S.hits][0];
      const node = (S.gData?.nodes || []).find(n => n.id === id);
      if (node) { S.selId = id; focusNode(node); showTel(node); }
    }
  }

  // ─── Feature 2: Visibility Filters ───────────────────────────
  window.APP = {
    toggleFilter(group) {
      if (!S.fullData || S.fullData._demo) return;
      if (S.visGroups.has(group)) {
        if (S.visGroups.size === 1) { toast("At least one group must stay visible", "info"); return; }
        S.visGroups.delete(group);
      } else {
        S.visGroups.add(group);
      }
      ["root","int","ext"].forEach((k, i) => {
        const g = i + 1;
        const row = $(`flt-${k}`);
        if (row) row.classList.toggle("dimmed", !S.visGroups.has(g));
      });
      clearPath(); clearIsolate();
      rebuildGraph();
    }
  };

  // ─── Feature 3: Path Tracer (BFS) ────────────────────────────
  function startPathMode() {
    S.pathActive = true; S.pathPhase = 1;
    S.pathSrc = null; S.pathTgt = null;
    S.pathNodes.clear(); S.pathEdges.clear();
    $("btn-path-mode").classList.add("path-on");
    $("path-banner").classList.add("active");
    $("pb-src").textContent = "Source"; $("pb-src").style.opacity = "0.4";
    $("pb-tgt").textContent = "Target"; $("pb-tgt").style.opacity = "0.4";
    $("pb-status").textContent = "Click a source node";
    $("pb-result").style.display = "none";
    refreshNodes();
    toast("Path tracer active — click a source node", "info");
  }

  function clearPath() {
    S.pathActive = false; S.pathPhase = 0;
    S.pathSrc = null; S.pathTgt = null;
    S.pathNodes.clear(); S.pathEdges.clear();
    $("btn-path-mode").classList.remove("path-on");
    $("path-banner").classList.remove("active");
    refreshNodes();
  }

  function findPath(srcId, tgtId) {
    const visIds = new Set((S.gData?.nodes || []).map(n => n.id));
    const visited = new Set([srcId]);
    const queue = [[srcId]];
    while (queue.length) {
      const path = queue.shift();
      const cur = path[path.length - 1];
      if (cur === tgtId) return path;
      for (const nbr of (S.adjBi.get(cur) || new Set())) {
        if (!visited.has(nbr) && visIds.has(nbr)) {
          visited.add(nbr); queue.push([...path, nbr]);
        }
      }
    }
    return null;
  }

  function handlePathClick(node) {
    if (S.pathPhase === 1) {
      S.pathSrc = node.id; S.pathPhase = 2;
      $("pb-src").textContent = shortUrl(node.id); $("pb-src").style.opacity = "1";
      $("pb-status").textContent = "Now click a target node";
      refreshNodes();
    } else if (S.pathPhase === 2) {
      if (node.id === S.pathSrc) { toast("Source and target must differ", "info"); return; }
      S.pathTgt = node.id;
      $("pb-tgt").textContent = shortUrl(node.id); $("pb-tgt").style.opacity = "1";
      const path = findPath(S.pathSrc, S.pathTgt);
      if (!path) {
        toast("No path found between these nodes", "err");
        $("pb-status").textContent = "No path found";
        S.pathPhase = 1; S.pathTgt = null;
        $("pb-tgt").textContent = "Target"; $("pb-tgt").style.opacity = "0.4";
        return;
      }
      path.forEach(id => S.pathNodes.add(id));
      for (let i = 0; i < path.length - 1; i++) {
        S.pathEdges.add(`${path[i]}→${path[i+1]}`);
        S.pathEdges.add(`${path[i+1]}→${path[i]}`);
      }
      const hops = path.length - 1;
      $("pb-status").textContent = `Path found · ${hops} hop${hops !== 1 ? "s" : ""}`;
      $("pb-result").style.display = "flex";
      $("pb-hops").textContent = hops;
      S.pathPhase = 0;
      refreshNodes();
      toast(`Path: ${path.map(shortUrl).join(" → ")}`, "ok");
      showPathTelemetry(path, hops);
    }
  }

  function showPathTelemetry(path, hops) {
    $("tel-badge").textContent = `Path · ${hops} hops`;
    $("tel-badge").className = "badge badge-root";
    $("tel-url").textContent = `${shortUrl(path[0])} → ${shortUrl(path[path.length-1])}`;
    $("tel-conn").textContent = hops;
    $("tel-io").innerHTML = `
      <div class="tel-io-r"><span class="io-k">Total hops</span><span class="io-v">${hops}</span></div>
      <div class="tel-io-r"><span class="io-k">Nodes in path</span><span class="io-v">${path.length}</span></div>`;
    const nb = $("nbr-list");
    nb.innerHTML = "";
    $("nbr-label").textContent = `Path Nodes (${path.length})`;
    path.forEach((id, i) => {
      const grp = (S.fullData?.nodes || []).find(n => n.id === id)?.group || 2;
      const div = document.createElement("div");
      div.className = "nbr-item";
      div.innerHTML = `<span class="nbr-pip" style="background:${GC[grp]};box-shadow:0 0 5px ${GC[grp]}"></span><span class="nbr-url" title="${id}">${i+1}. ${shortUrl(id)}</span>`;
      div.onclick = () => {
        const n = (S.gData?.nodes || []).find(x => x.id === id);
        if (n) focusNode(n);
      };
      nb.appendChild(div);
    });
    $("tel-panel").classList.add("open");
  }

  // ─── Feature 4: Risk Heatmap ──────────────────────────────────
  function toggleHeatmap() {
    S.heatmap = !S.heatmap;
    $("btn-heatmap").classList.toggle("on", S.heatmap);
    refreshNodes();
    if (S.heatmap) toast("Heatmap: blue=low risk · yellow=medium · red=high", "info");
    if (S.selId) {
      const n = (S.gData?.nodes || []).find(x => x.id === S.selId);
      if (n) { if (S.heatmap) updateTelRisk(n); }
    }
  }

  function updateTelRisk(node) {
    const deg = (S.adjDir.get(node.id) || { total: 0 }).total;
    const pct = S.maxDeg > 0 ? (deg / S.maxDeg * 100).toFixed(0) : 0;
    const level = pct >= 60 ? "High" : pct >= 30 ? "Medium" : "Low";
    $("tel-io").innerHTML = `
      <div class="tel-io-r"><span class="io-k">Risk Score</span><span class="io-v">${pct}%</span></div>
      <div class="tel-io-r"><span class="io-k">Risk Level</span><span class="io-v">${level}</span></div>
      <div class="tel-io-r"><span class="io-k">Connections</span><span class="io-v">${deg}</span></div>`;
  }

  // ─── Feature 5: Isolate Mode ──────────────────────────────────
  function isolateNode(id) {
    if (S.isolateId === id) { clearIsolate(); return; }
    S.isolateId = id;
    S.isolateSet.clear();
    S.isolateSet.add(id);
    (S.adjBi.get(id) || new Set()).forEach(n => S.isolateSet.add(n));
    $("btn-isolate").classList.add("active");
    $("btn-isolate").innerHTML = `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="4"/></svg> Unisolate`;
    refreshNodes();
    toast(`Isolated: ${shortUrl(id)} + ${S.isolateSet.size - 1} neighbors`, "info");
  }

  function clearIsolate() {
    S.isolateId = null; S.isolateSet.clear();
    $("btn-isolate").classList.remove("active");
    $("btn-isolate").innerHTML = `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="4"/></svg> Isolate`;
    refreshNodes();
  }

  // ─── Feature 6: Scan History ──────────────────────────────────
  function getHistory() {
    try { return JSON.parse(localStorage.getItem(HIST_KEY) || "[]"); } catch { return []; }
  }
  function saveHistory(url, data) {
    const hist = getHistory();
    hist.unshift({
      url, domain: shortUrl(url),
      nodeCount: data.nodes.length,
      linkCount: data.links.length,
      ts: Date.now(),
      data: JSON.stringify({ nodes: data.nodes, links: data.links }),
    });
    localStorage.setItem(HIST_KEY, JSON.stringify(hist.slice(0, 8)));
    renderHistory();
  }
  function renderHistory() {
    const list = $("hist-list");
    const hist = getHistory();
    if (!hist.length) { list.innerHTML = '<p class="hist-empty">No scans recorded yet</p>'; return; }
    list.innerHTML = "";
    hist.forEach((item, i) => {
      const d = document.createElement("div");
      d.className = "hist-item";
      d.innerHTML = `
        <span class="hist-dot"></span>
        <span class="hist-domain">${item.domain}</span>
        <span class="hist-meta">${item.nodeCount}n · ${timeAgo(item.ts)}</span>
        <button class="hist-load">Load</button>
        <button class="hist-del" title="Delete">×</button>`;
      d.querySelector(".hist-load").onclick = e => { e.stopPropagation(); loadFromHistory(i); };
      d.querySelector(".hist-del").onclick  = e => { e.stopPropagation(); deleteHistory(i); };
      list.appendChild(d);
    });
  }
  function loadFromHistory(idx) {
    const item = getHistory()[idx];
    if (!item) return;
    try {
      const data = JSON.parse(item.data);
      S.fullData = data; S.isDemo = false; S.scanUrl = item.url;
      S.visGroups = new Set([1, 2, 3]);
      ["root","int","ext"].forEach(k => { const r = $(`flt-${k}`); if (r) r.classList.remove("dimmed"); });
      buildAdj(data); applyGraph(data); updateStats(data);
      clearPath(); clearIsolate(); S.hits.clear();
      $("welcome-screen").classList.add("hidden");
      showTargetChip(item.url);
      $("live-indicator").style.display = "flex";
      setEngStat("Active", true);
      $("status-depth").textContent = `Mapped · ${data.nodes.length} nodes`;
      $("btn-export").disabled = false;
      toast(`Loaded: ${item.domain}`, "ok");
      $("hist-panel").classList.remove("open");
    } catch { toast("Failed to load history entry", "err"); }
  }
  function deleteHistory(idx) {
    const hist = getHistory();
    hist.splice(idx, 1);
    localStorage.setItem(HIST_KEY, JSON.stringify(hist));
    renderHistory();
  }

  // ─── Feature 7: Export JSON ───────────────────────────────────
  function exportData() {
    if (!S.fullData || S.fullData._demo) { toast("Scan a target first", "info"); return; }
    const data = S.gData || S.fullData;
    const out = {
      meta: {
        target: S.scanUrl, exportedAt: new Date().toISOString(),
        nodeCount: data.nodes.length, linkCount: data.links.length,
        activeFilters: [...S.visGroups],
      },
      nodes: data.nodes.map(n => ({
        id: n.id, group: n.group, label: GL[n.group] || "",
        degree: (S.adjDir.get(n.id) || { total: 0 }).total,
        bookmarked: S.bookmarks.has(n.id),
      })),
      links: data.links.map(l => ({
        source: typeof l.source === "object" ? l.source.id : l.source,
        target: typeof l.target === "object" ? l.target.id : l.target,
      })),
      bookmarks: [...S.bookmarks],
    };
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: "application/json" }));
    a.download = `novamap-${shortUrl(S.scanUrl).replace(/[^a-z0-9]/gi, "-")}-${Date.now()}.json`;
    a.click();
    toast(`Exported ${data.nodes.length} nodes (${S.bookmarks.size} bookmarked)`, "ok");
  }

  // ─── Feature 8: Labels ───────────────────────────────────────
  function toggleLabels() {
    S.labels = !S.labels;
    $("btn-labels").classList.toggle("on", S.labels);
    if (S.graph) S.graph.nodeLabel(n => (n._demo || !S.labels) ? "" : shortUrl(n.id));
  }

  // ─── Feature 9: Bookmarks ────────────────────────────────────
  function loadBookmarks() {
    try { JSON.parse(localStorage.getItem(BOOK_KEY) || "[]").forEach(id => S.bookmarks.add(id)); } catch {}
  }
  function saveBookmarks() {
    localStorage.setItem(BOOK_KEY, JSON.stringify([...S.bookmarks]));
  }
  function toggleBookmark(id) {
    if (!id || S.isDemo) return;
    S.bookmarks.has(id) ? S.bookmarks.delete(id) : S.bookmarks.add(id);
    saveBookmarks();
    refreshNodes();
    updateBookmarkBtn(id);
    toast(S.bookmarks.has(id) ? `Bookmarked: ${shortUrl(id)}` : `Removed bookmark`, "ok");
  }
  function updateBookmarkBtn(id) {
    const btn = $("btn-bookmark");
    if (!btn) return;
    const isB = id && S.bookmarks.has(id);
    btn.classList.toggle("bookmarked", isB);
    btn.innerHTML = `<svg width="11" height="11" viewBox="0 0 24 24" fill="${isB ? '#f59e0b' : 'none'}" stroke="currentColor" stroke-width="2"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg> ${isB ? 'Bookmarked' : 'Bookmark'}`;
  }

  // ─── Fit View ────────────────────────────────────────────────
  function fitView() {
    if (S.graph) S.graph.zoomToFit(1200, 80);
  }

  // ─── Telemetry Panel ─────────────────────────────────────────
  function showTel(node) {
    if (node._demo) return;
    const adj = S.adjDir.get(node.id) || { in: 0, out: 0, total: 0 };
    $("tel-badge").textContent = GL[node.group] || "Unknown";
    $("tel-badge").className = `badge ${GB[node.group] || "badge-int"}`;
    $("tel-url").textContent = node.id;
    $("tel-conn").textContent = adj.total;

    if (S.heatmap) {
      updateTelRisk(node);
    } else {
      $("tel-io").innerHTML = `
        <div class="tel-io-r"><span class="io-k">Inbound</span><span class="io-v">${adj.in}</span></div>
        <div class="tel-io-r"><span class="io-k">Outbound</span><span class="io-v">${adj.out}</span></div>`;
    }

    // Bookmark button state
    updateBookmarkBtn(node.id);

    // Neighbors
    const nbrs = [...(S.adjBi.get(node.id) || new Set())];
    $("nbr-label").textContent = `Neighbors (${nbrs.length})`;
    const nb = $("nbr-list");
    nb.innerHTML = "";
    if (!nbrs.length) {
      nb.innerHTML = `<p style="font:10px/1 'JetBrains Mono',mono;color:var(--t3);padding:8px 4px">No connections</p>`;
    } else {
      nbrs.slice(0, 12).forEach(id => {
        const nNode = (S.gData?.nodes || []).find(n => n.id === id);
        const grp = nNode?.group || 2;
        const isOut = (S.gData?.links || []).some(l => {
          const s = typeof l.source === "object" ? l.source.id : l.source;
          const t = typeof l.target === "object" ? l.target.id : l.target;
          return s === node.id && t === id;
        });
        const isIn = (S.gData?.links || []).some(l => {
          const s = typeof l.source === "object" ? l.source.id : l.source;
          const t = typeof l.target === "object" ? l.target.id : l.target;
          return s === id && t === node.id;
        });
        const dir = isOut && isIn ? "⇄" : isOut ? "→" : "←";
        const div = document.createElement("div");
        div.className = "nbr-item";
        div.innerHTML = `
          <span class="nbr-pip" style="background:${GC[grp]};box-shadow:0 0 5px ${GC[grp]}"></span>
          <span class="nbr-url" title="${id}">${shortUrl(id)}</span>
          <span class="nbr-dir">${dir}</span>`;
        div.onclick = () => {
          if (nNode) { S.selId = nNode.id; focusNode(nNode); showTel(nNode); refreshNodes(); }
        };
        nb.appendChild(div);
      });
      if (nbrs.length > 12) {
        const p = document.createElement("p");
        p.style.cssText = "font:9.5px 'JetBrains Mono',mono;color:var(--t3);padding:6px 4px;text-align:center";
        p.textContent = `+${nbrs.length - 12} more`;
        nb.appendChild(p);
      }
    }

    // Isolate button state
    const isIso = S.isolateId === node.id;
    $("btn-isolate").classList.toggle("active", isIso);
    $("btn-isolate").innerHTML = isIso
      ? `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="4"/></svg> Unisolate`
      : `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="4"/></svg> Isolate`;

    $("tel-panel").classList.add("open");
  }

  function hideTel() { $("tel-panel").classList.remove("open"); }

  // ─── Node click ──────────────────────────────────────────────
  function handleNodeClick(node) {
    if (node._demo) { toast("Scan a target domain to explore real topology", "info"); return; }
    if (S.pathActive && (S.pathPhase === 1 || S.pathPhase === 2)) {
      handlePathClick(node); return;
    }
    S.selId = node.id; refreshNodes(); focusNode(node); showTel(node);
  }

  // ─── Camera ──────────────────────────────────────────────────
  function introCamera() {
    if (!S.graph) return;
    S.graph.cameraPosition({ x:0, y:60, z:950 }, { x:0, y:0, z:0 }, 0);
    setTimeout(() => S.graph.cameraPosition({ x:0, y:40, z:280 }, { x:0, y:0, z:0 }, 3200), 300);
  }

  function focusNode(node) {
    if (!S.graph || !node) return;
    const nx = node.x || 0, ny = node.y || 0, nz = node.z || 0;
    const dist = 125, len = Math.hypot(nx, ny, nz) || 1, r = 1 + dist / len;
    S.graph.cameraPosition({ x: nx*r, y: ny*r+20, z: nz*r }, { x: nx, y: ny, z: nz }, CAM_FOCUS);
  }

  // ─── Misc ────────────────────────────────────────────────────
  function setEngStat(text, ok) {
    const el = $("engine-status");
    el.textContent = text; el.className = `sv ${ok ? "ok" : "warn"}`;
  }

  function startCoords() {
    if (S.coordsTimer) clearInterval(S.coordsTimer);
    S.coordsTimer = setInterval(() => {
      if (!S.graph) return;
      try {
        const p = S.graph.cameraPosition();
        if (p) $("status-coords").textContent = `${p.x.toFixed(0)} · ${p.y.toFixed(0)} · ${p.z.toFixed(0)}`;
      } catch {}
    }, 500);
  }

  function setScanning(active, txt) {
    $("scan-overlay").classList.toggle("active", active);
    $("scan-btn").disabled = active;
    if (txt) $("scan-status").textContent = txt;
  }

  function showTargetChip(url) {
    $("target-url").textContent = shortUrl(url);
    $("target-chip").classList.add("visible");
  }

  // ─── Scan ────────────────────────────────────────────────────
  async function runScan(rawUrl) {
    const url = normalizeUrl(rawUrl);
    if (!url) { toast("Enter a valid domain or URL"); return; }
    if (!S.graph) { toast("3D engine not loaded — refresh the page"); return; }

    setScanning(true, "Establishing connection…");
    hideTel(); clearPath(); clearIsolate();
    S.selId = null; S.hits.clear();
    $("search-input").value = "";
    $("search-count").style.display = "none";
    $("welcome-screen").classList.add("hidden");
    setEngStat("Scanning", false);

    try {
      setScanning(true, "Crawling surface · BFS depth 50…");
      const res = await fetch("/api/map", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url, max_nodes: parseInt($("depth-select")?.value || 50) }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        const d = body?.detail?.[0]?.msg || body?.detail || `HTTP ${res.status}`;
        throw new Error(typeof d === "string" ? d : JSON.stringify(d));
      }
      if (!body?.nodes?.length) throw new Error("No nodes discovered — target may be unreachable");

      S.fullData = body; S.isDemo = false; S.scanUrl = url;
      S.visGroups = new Set([1, 2, 3]);
      ["root","int","ext"].forEach(k => { const r = $(`flt-${k}`); if (r) r.classList.remove("dimmed"); });
      buildAdj(body); applyGraph(body); updateStats(body);
      showTargetChip(url);
      $("live-indicator").style.display = "flex";
      setEngStat("Active", true);
      $("status-depth").textContent = `Mapped · ${body.nodes.length} nodes`;
      $("btn-export").disabled = false;
      saveHistory(url, body);
      toast(`Mapped — ${body.nodes.length} nodes, ${body.links.length} links`, "ok");
      introCamera();
    } catch (err) {
      toast(err.message || "Scan failed"); setEngStat("Error", false);
    } finally {
      setScanning(false);
    }
  }

  // ─── Events ──────────────────────────────────────────────────
  function bindEvents() {
    $("scan-form").addEventListener("submit", e => { e.preventDefault(); runScan($("url-input").value); });
    $("close-tel").addEventListener("click", () => { hideTel(); S.selId = null; refreshNodes(); });

    let searchTimer;
    $("search-input").addEventListener("input", e => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => doSearch(e.target.value), 220);
    });
    $("search-input").addEventListener("keydown", e => { if (e.key === "Escape") { e.target.value = ""; doSearch(""); } });

    $("btn-path-mode").addEventListener("click", () => {
      if (S.pathActive) clearPath();
      else { if (S.isDemo || !S.gData) { toast("Scan a target first", "info"); return; } startPathMode(); }
    });
    $("btn-heatmap").addEventListener("click", () => {
      if (S.isDemo || !S.gData) { toast("Scan a target first", "info"); return; }
      toggleHeatmap();
    });
    $("btn-labels").addEventListener("click", toggleLabels);
    $("btn-fit").addEventListener("click", fitView);
    $("btn-export").addEventListener("click", exportData);
    $("btn-history").addEventListener("click", () => {
      renderHistory();
      $("hist-panel").classList.toggle("open");
    });

    $("pb-cancel").addEventListener("click", clearPath);
    $("hist-close").addEventListener("click", () => $("hist-panel").classList.remove("open"));

    $("btn-bookmark").addEventListener("click", () => toggleBookmark(S.selId));
    $("btn-copy-url").addEventListener("click", () => {
      if (!S.selId) return;
      navigator.clipboard.writeText(S.selId).then(() => {
        const btn = $("btn-copy-url");
        btn.classList.add("copied");
        btn.textContent = "✓ Copied";
        setTimeout(() => { btn.classList.remove("copied"); btn.innerHTML = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg> Copy URL'; }, 1800);
        toast("URL copied to clipboard", "ok");
      });
    });
    $("btn-isolate").addEventListener("click", () => {
      if (!S.selId) return;
      S.isolateId === S.selId ? clearIsolate() : isolateNode(S.selId);
    });
    $("btn-path-from").addEventListener("click", () => {
      if (!S.selId || S.isDemo) return;
      S.pathActive = true; S.pathPhase = 2; S.pathSrc = S.selId;
      S.pathNodes.clear(); S.pathEdges.clear();
      $("btn-path-mode").classList.add("path-on");
      $("path-banner").classList.add("active");
      $("pb-src").textContent = shortUrl(S.selId); $("pb-src").style.opacity = "1";
      $("pb-tgt").textContent = "Target"; $("pb-tgt").style.opacity = "0.4";
      $("pb-status").textContent = "Now click a target node";
      $("pb-result").style.display = "none";
      refreshNodes();
      toast(`Source set: ${shortUrl(S.selId)} — click target`, "info");
    });
    $("btn-open-url").addEventListener("click", () => { if (S.selId) window.open(S.selId, "_blank", "noopener"); });

    document.addEventListener("keydown", e => {
      if (e.key === "Escape") { hideTel(); if (S.pathActive) clearPath(); $("hist-panel").classList.remove("open"); }
      if (e.key === "f" || e.key === "F") fitView();
      if ((e.key === "h" || e.key === "H") && !S.isDemo) toggleHeatmap();
      if (e.key === "l" || e.key === "L") toggleLabels();
    });

    document.addEventListener("click", e => {
      const hp = $("hist-panel"), hb = $("btn-history");
      if (hp.classList.contains("open") && !hp.contains(e.target) && !hb.contains(e.target))
        hp.classList.remove("open");
    });
  }

  // ─── Init ────────────────────────────────────────────────────
  initStarfield();
  loadBookmarks();
  bindEvents();
  renderHistory();
  initGraph();

})();
