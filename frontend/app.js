const MAX_ACTIVE_GRID = 4;
const SNAPSHOT_REFRESH_MS = 10000;
const FAV_STORAGE_KEY = "gods_eye_favorites";

const STATUS_COLORS = {
  online: "#3fb950",
  offline: "#f85149",
  placeholder: "#d29922",
  unknown: "#8b949e",
};

const state = {
  cameras: [],
  selectedCamera: null,
  favoritesOnly: false,
  favorites: new Set(loadFavorites()),
  gridIds: [],
  hlsInstances: new Map(),
  snapshotTimers: new Map(),
};

const els = {
  searchInput: document.getElementById("searchInput"),
  categoryFilter: document.getElementById("categoryFilter"),
  statusFilter: document.getElementById("statusFilter"),
  favToggleBtn: document.getElementById("favToggleBtn"),
  gridToggleBtn: document.getElementById("gridToggleBtn"),
  healthBtn: document.getElementById("healthBtn"),
  addBtn: document.getElementById("addBtn"),
  detailPanel: document.getElementById("detailPanel"),
  detailTitle: document.getElementById("detailTitle"),
  detailMeta: document.getElementById("detailMeta"),
  singlePlayer: document.getElementById("singlePlayer"),
  playBtn: document.getElementById("playBtn"),
  pinGridBtn: document.getElementById("pinGridBtn"),
  favBtn: document.getElementById("favBtn"),
  deleteBtn: document.getElementById("deleteBtn"),
  closeDetailBtn: document.getElementById("closeDetailBtn"),
  gridDrawer: document.getElementById("gridDrawer"),
  gridSlots: document.getElementById("gridSlots"),
  clearGridBtn: document.getElementById("clearGridBtn"),
  statsText: document.getElementById("statsText"),
  noticeText: document.getElementById("noticeText"),
  addDialog: document.getElementById("addDialog"),
  addForm: document.getElementById("addForm"),
  closeModalBtn: document.getElementById("closeModalBtn"),
  cancelModalBtn: document.getElementById("cancelModalBtn"),
  formError: document.getElementById("formError"),
};

const map = L.map("map", {
  worldCopyJump: true,
}).setView([1.5, 110.0], 4);

L.tileLayer("https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png", {
  attribution: "&copy; OpenStreetMap &copy; CARTO",
  maxZoom: 19,
}).addTo(map);

const clusterGroup = L.markerClusterGroup({
  showCoverageOnHover: false,
  maxClusterRadius: 45,
});
map.addLayer(clusterGroup);

function loadFavorites() {
  try {
    const raw = localStorage.getItem(FAV_STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveFavorites() {
  localStorage.setItem(FAV_STORAGE_KEY, JSON.stringify([...state.favorites]));
}

function setNotice(message) {
  els.noticeText.textContent = message;
}

function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = String(text ?? "");
  return div.innerHTML;
}

function isSafeHttpUrl(value) {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function extractYouTubeId(url) {
  try {
    const parsed = new URL(url);
    if (parsed.hostname.includes("youtu.be")) {
      const id = parsed.pathname.slice(1);
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (parsed.hostname.includes("youtube.com")) {
      const v = parsed.searchParams.get("v");
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const parts = parsed.pathname.split("/").filter(Boolean);
      const last = parts[parts.length - 1];
      if ((parts[0] === "embed" || parts[0] === "live") && /^[a-zA-Z0-9_-]{11}$/.test(last)) {
        return last;
      }
    }
  } catch {
    return null;
  }
  return null;
}

function cleanupStream(slotKey) {
  const hls = state.hlsInstances.get(slotKey);
  if (hls) {
    hls.destroy();
    state.hlsInstances.delete(slotKey);
  }
  const timer = state.snapshotTimers.get(slotKey);
  if (timer) {
    clearInterval(timer);
    state.snapshotTimers.delete(slotKey);
  }
}

function clearContainer(container, slotKey) {
  cleanupStream(slotKey);
  container.querySelectorAll("iframe").forEach((frame) => {
    frame.src = "about:blank";
  });
  container.querySelectorAll("video").forEach((video) => {
    video.pause();
    video.removeAttribute("src");
    video.load();
  });
  container.textContent = "";
}

function mountStreamPlayer(container, cam, slotKey) {
  clearContainer(container, slotKey);

  if (cam.stream_type === "placeholder" || !cam.stream_url) {
    const msg = document.createElement("div");
    msg.textContent = "Placeholder — belum ada URL siaran publik. Tambahkan tautan resmi untuk memutar.";
    container.appendChild(msg);
    return;
  }

  if (!isSafeHttpUrl(cam.stream_url)) {
    const msg = document.createElement("div");
    msg.textContent = "URL siaran tidak valid.";
    container.appendChild(msg);
    return;
  }

  if (cam.stream_type === "hls") {
    const video = document.createElement("video");
    video.controls = true;
    video.muted = true;
    video.autoplay = true;
    video.playsInline = true;
    container.appendChild(video);

    if (window.Hls && Hls.isSupported()) {
      const hls = new Hls({ maxBufferLength: 10 });
      hls.loadSource(cam.stream_url);
      hls.attachMedia(video);
      state.hlsInstances.set(slotKey, hls);
    } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
      video.src = cam.stream_url;
    } else {
      clearContainer(container, slotKey);
      container.textContent = "Browser tidak mendukung pemutaran HLS.";
    }
    return;
  }

  if (cam.stream_type === "youtube") {
    const videoId = extractYouTubeId(cam.stream_url);
    if (!videoId) {
      container.textContent = "Tautan YouTube tidak dikenali.";
      return;
    }
    const iframe = document.createElement("iframe");
    iframe.src = `https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&rel=0`;
    iframe.allow = "autoplay; encrypted-media; picture-in-picture";
    iframe.allowFullscreen = true;
    iframe.loading = "lazy";
    container.appendChild(iframe);
    return;
  }

  if (cam.stream_type === "iframe") {
    const iframe = document.createElement("iframe");
    iframe.src = cam.stream_url;
    iframe.loading = "lazy";
    iframe.referrerPolicy = "no-referrer";
    iframe.setAttribute("sandbox", "allow-scripts allow-same-origin allow-presentation");
    container.appendChild(iframe);
    return;
  }

  if (cam.stream_type === "snapshot") {
    const img = document.createElement("img");
    img.alt = cam.name;
    const refresh = () => {
      const u = new URL(cam.stream_url);
      u.searchParams.set("_t", String(Date.now()));
      img.src = u.toString();
    };
    refresh();
    container.appendChild(img);
    const timer = setInterval(refresh, SNAPSHOT_REFRESH_MS);
    state.snapshotTimers.set(slotKey, timer);
  }
}

async function fetchCameras() {
  const params = new URLSearchParams();
  const q = els.searchInput.value.trim();
  if (q) params.set("q", q);
  if (els.categoryFilter.value !== "all") params.set("category", els.categoryFilter.value);
  if (els.statusFilter.value !== "all") params.set("status", els.statusFilter.value);

  const res = await fetch(`/api/cameras?${params.toString()}`);
  if (!res.ok) throw new Error("Gagal mengambil daftar kamera.");
  const rows = await res.json();

  state.cameras = state.favoritesOnly
    ? rows.filter((c) => state.favorites.has(c.id))
    : rows;

  renderMap();
  updateStats();

  if (state.selectedCamera) {
    const refreshed = state.cameras.find((c) => c.id === state.selectedCamera.id);
    if (refreshed) {
      state.selectedCamera = refreshed;
      renderDetailMeta(refreshed);
    }
  }
}

function makeMarkerIcon(status) {
  const color = STATUS_COLORS[status] || STATUS_COLORS.unknown;
  return L.divIcon({
    className: "",
    html: `<div class="marker-dot" style="background:${color}"></div>`,
    iconSize: [14, 14],
    iconAnchor: [7, 7],
  });
}

function renderMap() {
  clusterGroup.clearLayers();

  for (const cam of state.cameras) {
    const marker = L.marker([cam.latitude, cam.longitude], {
      icon: makeMarkerIcon(cam.status),
      title: cam.name,
    });
    marker.on("click", () => selectCamera(cam));
    clusterGroup.addLayer(marker);
  }
}

function renderDetailMeta(cam) {
  els.detailTitle.textContent = cam.name;
  const badgeClass = `badge-${cam.status}`;
  els.detailMeta.innerHTML = `
    <div><strong>Lokasi:</strong> ${escapeHtml(cam.city)}, ${escapeHtml(cam.country)}</div>
    <div><strong>Koordinat:</strong> ${cam.latitude.toFixed(4)}, ${cam.longitude.toFixed(4)}</div>
    <div><strong>Kategori:</strong> ${escapeHtml(cam.category)} | <strong>Tipe:</strong> ${escapeHtml(cam.stream_type)}</div>
    <div><strong>Status:</strong> <span class="badge ${escapeHtml(badgeClass)}">${escapeHtml(cam.status)}</span></div>
    <div><strong>Sumber:</strong> ${escapeHtml(cam.official_source || "-")}</div>
    <div><strong>Catatan:</strong> ${escapeHtml(cam.notes || "-")}</div>
    <div><strong>Dicek:</strong> ${escapeHtml(cam.last_checked || "Belum pernah")}</div>
  `;
  const isFav = state.favorites.has(cam.id);
  els.favBtn.textContent = isFav ? "★ Favorit" : "☆ Favorit";
  els.pinGridBtn.textContent = state.gridIds.includes(cam.id) ? "Hapus dari Grid" : "+ Grid";
}

function selectCamera(cam) {
  state.selectedCamera = cam;
  els.detailPanel.classList.remove("hidden");
  renderDetailMeta(cam);
  clearContainer(els.singlePlayer, "single");
  els.singlePlayer.textContent = "Klik 'Putar Siaran' untuk memuat feed (lazy load).";
  setTimeout(() => map.invalidateSize(), 50);
}

function updateStats() {
  const counts = { online: 0, offline: 0, placeholder: 0, unknown: 0 };
  for (const cam of state.cameras) {
    counts[cam.status] = (counts[cam.status] || 0) + 1;
  }
  els.statsText.textContent =
    `Total: ${state.cameras.length} | Online: ${counts.online} | Offline: ${counts.offline} | ` +
    `Placeholder: ${counts.placeholder} | Grid: ${state.gridIds.length}/${MAX_ACTIVE_GRID}`;
  els.gridToggleBtn.textContent = `Grid (${state.gridIds.length}/${MAX_ACTIVE_GRID})`;
}

function renderGrid() {
  for (const key of [...state.hlsInstances.keys(), ...state.snapshotTimers.keys()]) {
    if (key.startsWith("grid-")) cleanupStream(key);
  }
  els.gridSlots.textContent = "";

  if (state.gridIds.length === 0) {
    const empty = document.createElement("div");
    empty.style.color = "#8b949e";
    empty.style.fontSize = "0.84rem";
    empty.textContent = "Belum ada kamera di grid. Klik titik kamera lalu pilih '+ Grid'.";
    els.gridSlots.appendChild(empty);
    updateStats();
    return;
  }

  for (const id of state.gridIds) {
    const cam = state.cameras.find((c) => c.id === id);
    if (!cam) continue;

    const card = document.createElement("div");
    card.className = "grid-card";

    const head = document.createElement("div");
    head.className = "grid-card-header";
    const title = document.createElement("span");
    title.textContent = cam.name;
    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "btn-icon";
    removeBtn.textContent = "×";
    removeBtn.addEventListener("click", () => {
      state.gridIds = state.gridIds.filter((gid) => gid !== id);
      cleanupStream(`grid-${id}`);
      renderGrid();
      if (state.selectedCamera) renderDetailMeta(state.selectedCamera);
    });
    head.append(title, removeBtn);

    const player = document.createElement("div");
    player.className = "player-box";
    card.append(head, player);
    els.gridSlots.appendChild(card);

    mountStreamPlayer(player, cam, `grid-${id}`);
  }
  updateStats();
}

let searchTimer;
els.searchInput.addEventListener("input", () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => fetchCameras().catch((e) => setNotice(e.message)), 250);
});

els.categoryFilter.addEventListener("change", () => fetchCameras().catch((e) => setNotice(e.message)));
els.statusFilter.addEventListener("change", () => fetchCameras().catch((e) => setNotice(e.message)));

els.favToggleBtn.addEventListener("click", () => {
  state.favoritesOnly = !state.favoritesOnly;
  els.favToggleBtn.classList.toggle("active", state.favoritesOnly);
  fetchCameras().catch((e) => setNotice(e.message));
});

els.gridToggleBtn.addEventListener("click", () => {
  const willShow = els.gridDrawer.classList.contains("hidden");
  els.gridDrawer.classList.toggle("hidden", !willShow);
  els.gridToggleBtn.classList.toggle("active", willShow);
  if (willShow) renderGrid();
});

els.clearGridBtn.addEventListener("click", () => {
  for (const id of state.gridIds) cleanupStream(`grid-${id}`);
  state.gridIds = [];
  renderGrid();
  if (state.selectedCamera) renderDetailMeta(state.selectedCamera);
});

els.closeDetailBtn.addEventListener("click", () => {
  clearContainer(els.singlePlayer, "single");
  state.selectedCamera = null;
  els.detailPanel.classList.add("hidden");
  setTimeout(() => map.invalidateSize(), 50);
});

els.playBtn.addEventListener("click", () => {
  if (!state.selectedCamera) return;
  mountStreamPlayer(els.singlePlayer, state.selectedCamera, "single");
});

els.pinGridBtn.addEventListener("click", () => {
  const cam = state.selectedCamera;
  if (!cam) return;

  if (state.gridIds.includes(cam.id)) {
    state.gridIds = state.gridIds.filter((id) => id !== cam.id);
    cleanupStream(`grid-${cam.id}`);
  } else {
    if (state.gridIds.length >= MAX_ACTIVE_GRID) {
      setNotice(`Grid penuh (maksimal ${MAX_ACTIVE_GRID} stream aktif).`);
      return;
    }
    state.gridIds.push(cam.id);
    els.gridDrawer.classList.remove("hidden");
    els.gridToggleBtn.classList.add("active");
  }
  renderDetailMeta(cam);
  renderGrid();
});

els.favBtn.addEventListener("click", () => {
  const cam = state.selectedCamera;
  if (!cam) return;
  if (state.favorites.has(cam.id)) {
    state.favorites.delete(cam.id);
  } else {
    state.favorites.add(cam.id);
  }
  saveFavorites();
  renderDetailMeta(cam);
  if (state.favoritesOnly) fetchCameras().catch((e) => setNotice(e.message));
});

els.deleteBtn.addEventListener("click", async () => {
  const cam = state.selectedCamera;
  if (!cam) return;
  if (!confirm(`Hapus kamera "${cam.name}" dari katalog?`)) return;

  const res = await fetch(`/api/cameras/${cam.id}`, { method: "DELETE" });
  if (!res.ok) {
    setNotice("Gagal menghapus kamera.");
    return;
  }
  clearContainer(els.singlePlayer, "single");
  state.gridIds = state.gridIds.filter((id) => id !== cam.id);
  state.favorites.delete(cam.id);
  saveFavorites();
  state.selectedCamera = null;
  els.detailPanel.classList.add("hidden");
  await fetchCameras();
  if (!els.gridDrawer.classList.contains("hidden")) renderGrid();
  setNotice("Kamera dihapus.");
});

els.healthBtn.addEventListener("click", async () => {
  els.healthBtn.disabled = true;
  els.healthBtn.textContent = "Mengecek...";
  try {
    const res = await fetch("/api/health-check", { method: "POST" });
    if (!res.ok) throw new Error("Gagal menjalankan health check.");
    const summary = await res.json();
    setNotice(
      `Health check selesai: ${summary.online} online, ${summary.offline} offline, ${summary.placeholder} placeholder.`
    );
    await fetchCameras();
  } catch (err) {
    setNotice(err.message);
  } finally {
    els.healthBtn.disabled = false;
    els.healthBtn.textContent = "Cek Status";
  }
});

els.addBtn.addEventListener("click", () => {
  els.formError.classList.add("hidden");
  els.addForm.reset();
  els.addDialog.showModal();
});

els.closeModalBtn.addEventListener("click", () => els.addDialog.close());
els.cancelModalBtn.addEventListener("click", () => els.addDialog.close());

els.addForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  els.formError.classList.add("hidden");
  const fd = new FormData(els.addForm);
  const payload = {
    name: fd.get("name").toString().trim(),
    city: fd.get("city").toString().trim(),
    country: fd.get("country").toString().trim(),
    latitude: Number(fd.get("latitude")),
    longitude: Number(fd.get("longitude")),
    category: fd.get("category").toString(),
    stream_type: fd.get("stream_type").toString(),
    stream_url: fd.get("stream_url").toString().trim(),
    official_source: fd.get("official_source").toString().trim(),
    notes: fd.get("notes").toString().trim(),
  };

  try {
    const res = await fetch("/api/cameras", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      const detail = typeof err.detail === "string" ? err.detail : "Periksa kembali isian form.";
      throw new Error(detail);
    }
    const created = await res.json();
    els.addDialog.close();
    await fetchCameras();
    map.setView([created.latitude, created.longitude], 12);
    selectCamera(created);
    setNotice(`Kamera "${created.name}" berhasil ditambahkan.`);
  } catch (err) {
    els.formError.textContent = err.message;
    els.formError.classList.remove("hidden");
  }
});

fetchCameras().catch((err) => setNotice(err.message));
