# Gods-Eye

A lightweight, map-based **public camera aggregator** dashboard for cataloging and monitoring officially published, publicly accessible camera feeds (such as traffic/ATCS systems, weather stations, ports, tourism streams, and public YouTube Live broadcasts).

> **Note & Scope:** Gods-Eye is **not** a tool for hacking, scanning, or accessing private CCTV networks. Only add streams and embeds that are officially published for public viewing and comply with their source's terms of use.

## Features

- **Interactive World Map:** Dark-themed map with marker clustering built on Leaflet and Leaflet.markercluster (CARTO Dark Matter basemap).
- **On-Demand Lazy Loading:** Streams are never played all at once; feeds only load when you explicitly click **Putar Siaran** (Play) or pin them to the grid.
- **Multi-Format Playback:** Supports HLS (`.m3u8` via `hls.js`), privacy-enhanced YouTube Live embeds, official `iframe` embeds, and auto-refreshing snapshot images (every 10 seconds).
- **2×2 Monitoring Grid:** View up to **4 active streams** simultaneously while keeping RAM and bandwidth usage manageable, with automatic HLS/timer cleanup when slots are closed.
- **Link Health Checker:** Checks whether cataloged public URLs are reachable (`online`, `offline`, `placeholder`, or `unknown`) via the UI, REST API, or CLI.
- **Filtering & Favorites:** Search by city, country, location, or source; filter by category (`traffic`, `weather`, `port`, `tourism`, `other`) and status; bookmark favorites locally in the browser (`localStorage`).
- **Built-in Catalog Management:** Add new public cameras or remove entries directly from the interface, persisted in SQLite.

## Tech Stack

- **Backend:** Python 3.10+, FastAPI, Uvicorn, HTTPX, Pydantic, SQLite
- **Frontend:** HTML, CSS, vanilla JavaScript, Leaflet 1.9.4, Leaflet.markercluster 1.5.3, HLS.js

## Project Structure

```text
Gods-Eye/
├── .gitignore
├── LICENSE
├── README.md
├── requirements.txt
├── backend/
│   ├── __init__.py
│   ├── db.py              # SQLite schema, seeding, and CRUD operations
│   ├── health_check.py    # Asynchronous public URL health checker
│   └── main.py            # FastAPI server and REST API endpoints
├── data/
│   └── seed_cameras.json  # Sample placeholder locations loaded on first run
└── frontend/
    ├── index.html         # Dashboard layout and add-camera modal
    ├── style.css          # Dark UI styling
    └── app.js             # Map rendering, lazy player, grid, and API calls
```

> On first startup, `data/gods_eye.db` is created automatically and seeded from `data/seed_cameras.json`. The database file is excluded from Git via `.gitignore`.

## Getting Started

### Prerequisites

- Python 3.10 or newer
- Git

### Installation & Running Locally

1. **Clone the repository**

   ```bash
   git clone [https://github.com/Artscho/Gods-Eye.git](https://github.com/Artscho/Gods-Eye.git)
   cd Gods-Eye
   ```

2. **Create a virtual environment and install dependencies**

   **Linux / macOS / WSL:**
   ```bash
   python3 -m venv .venv
   source .venv/bin/activate
   pip install -r requirements.txt
   ```

   **Windows (PowerShell):**
   ```powershell
   python -m venv .venv
   .venv\Scripts\Activate.ps1
   pip install -r requirements.txt
   ```

3. **Start the server**

   ```bash
   uvicorn backend.main:app --reload
   ```

4. **Open the dashboard**

   Visit `http://127.0.0.1:8000` in your browser. Interactive API docs are available at `http://127.0.0.1:8000/docs`.

## Running the Health Checker via CLI

To check all cataloged camera URLs outside the web UI (for example, on a schedule with `cron`):

```bash
python -m backend.health_check
```

By default, the checker runs up to 10 concurrent checks with an 8-second request timeout.

## Supported Stream Types

| `stream_type` | Description |
| :--- | :--- |
| `hls` | Direct public `.m3u8` HLS video stream URL |
| `youtube
