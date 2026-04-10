"""
MotoTrack — Toll Price Scraper (Custo Zero)
============================================
Scrapes toll prices from PE concessionaires, parses with Gemini 1.5 Flash
(free tier — no google_search tool), and syncs to the MotoTrack API.

Usage:
  python scraper.py

Environment variables required:
  GEMINI_API_KEY     — Google AI Studio key (free tier)
  MOTOTRACK_API_URL  — e.g. https://your-server.com  (no trailing slash)
  ADMIN_SYNC_KEY     — value of ADMIN_SYNC_KEY on the server

Run manually or via GitHub Actions cron (see toll-scraper.yml).
"""

import os
import json
import logging
import time
import requests
import google.generativeai as genai
from bs4 import BeautifulSoup

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
)
log = logging.getLogger(__name__)

# ─── Configuration ──────────────────────────────────────────────────────────

GEMINI_API_KEY    = os.environ["GEMINI_API_KEY"]
MOTOTRACK_API_URL = os.environ["MOTOTRACK_API_URL"].rstrip("/")
ADMIN_SYNC_KEY    = os.environ["ADMIN_SYNC_KEY"]

# Free tier: gemini-1.5-flash, no tools → stays within 1500 req/day quota
genai.configure(api_key=GEMINI_API_KEY)
GEMINI_MODEL = genai.GenerativeModel("gemini-1.5-flash")

HEADERS = {
    "User-Agent": "MotoTrack-TollBot/1.0 (price monitoring; contact: dev@mototrack.app)",
    "Accept-Language": "pt-BR,pt;q=0.9",
}

# ─── Concessionárias ────────────────────────────────────────────────────────

SOURCES = [
    {
        "slug":          "rota-do-atlantico-pe",
        "name":          "Rota do Atlântico",
        "highway":       "PE-060",
        "concessionaire":"Rota do Atlântico S.A.",
        "state":         "PE",
        "lat":           -8.7588,
        "lng":           -35.1038,
        "source_url":    "https://www.rotadoatlantico.com.br/tarifas.php",
        "has_weekend":   False,
    },
    {
        "slug":          "rota-dos-coqueiros-pe",
        "name":          "Rota dos Coqueiros",
        "highway":       "PE-049",
        "concessionaire":"Rota dos Coqueiros S.A.",
        "state":         "PE",
        "lat":           -7.8337,
        "lng":           -34.9143,
        "source_url":    "https://www.rotadoscoqueiros.com.br/tarifas.php",
        "has_weekend":   True,  # FDS tariff differs
    },
]

# ─── HTML scraping ───────────────────────────────────────────────────────────

def fetch_html(url: str, retries: int = 3) -> str | None:
    """Download page HTML with retry logic for connection errors."""
    for attempt in range(1, retries + 1):
        try:
            resp = requests.get(url, headers=HEADERS, timeout=20)
            resp.raise_for_status()
            resp.encoding = resp.apparent_encoding
            log.info(f"Fetched {url} ({len(resp.text)} bytes)")
            return resp.text
        except requests.exceptions.ConnectionError as e:
            log.warning(f"Connection error [{attempt}/{retries}]: {e}")
        except requests.exceptions.HTTPError as e:
            log.warning(f"HTTP error [{attempt}/{retries}]: {e}")
        except requests.exceptions.Timeout:
            log.warning(f"Timeout [{attempt}/{retries}]: {url}")
        if attempt < retries:
            time.sleep(5 * attempt)
    log.error(f"Failed to fetch {url} after {retries} attempts")
    return None


def extract_text(html: str) -> str:
    """Strip HTML tags and return clean visible text, keeping table structure."""
    soup = BeautifulSoup(html, "html.parser")
    # Remove scripts, styles, nav, footer — keep main content
    for tag in soup(["script", "style", "nav", "footer", "header"]):
        tag.decompose()
    lines = []
    for elem in soup.find_all(["table", "tr", "td", "th", "p", "h1", "h2", "h3", "li"]):
        text = elem.get_text(separator=" ", strip=True)
        if text:
            lines.append(text)
    return "\n".join(dict.fromkeys(lines))  # deduplicate while preserving order

# ─── Gemini parsing ──────────────────────────────────────────────────────────

GEMINI_PROMPT = """Você é um extrator de dados estruturados.
Analise o texto de uma página de tarifas de pedágio brasileiro e retorne APENAS um JSON válido — sem markdown, sem explicações.

Formato esperado (com preços em float, usando ponto como separador decimal):
{{
  "price_car": 0.0,
  "price_moto": 0.0,
  "price_car_weekend": null,
  "price_moto_weekend": null
}}

Regras:
- "price_car" = tarifa de automóvel / carro / categoria 2 em dias úteis
- "price_moto" = tarifa de motocicleta / moto / categoria 1 em dias úteis
- "price_car_weekend" = tarifa de carro em finais de semana/feriados (null se não houver)
- "price_moto_weekend" = tarifa de moto em finais de semana/feriados (null se não houver)
- Se um valor não estiver presente, use null
- Retorne SOMENTE o JSON, sem texto adicional

Texto da página:
---
{text}
---"""


def parse_with_gemini(text: str, source_name: str) -> dict | None:
    """Send scraped text to Gemini 1.5 Flash and parse the JSON response."""
    prompt = GEMINI_PROMPT.format(text=text[:8000])  # cap at 8k chars — well within context
    try:
        response = GEMINI_MODEL.generate_content(
            prompt,
            generation_config=genai.GenerationConfig(
                temperature=0,           # deterministic output
                max_output_tokens=256,   # prices fit in ~100 tokens
            ),
        )
        raw = response.text.strip()
        # Strip any accidental markdown fences
        if raw.startswith("```"):
            raw = raw.split("```")[1]
            if raw.startswith("json"):
                raw = raw[4:]
        parsed = json.loads(raw)
        log.info(f"Gemini parsed [{source_name}]: {parsed}")
        return parsed
    except json.JSONDecodeError as e:
        log.error(f"Gemini returned invalid JSON for [{source_name}]: {e}\nRaw: {raw!r}")
        return None
    except Exception as e:
        log.error(f"Gemini API error for [{source_name}]: {e}")
        return None

# ─── API sync ────────────────────────────────────────────────────────────────

def sync_to_api(records: list[dict]) -> None:
    """POST the extracted records to POST /tolls/sync on the MotoTrack server."""
    url = f"{MOTOTRACK_API_URL}/tolls/sync"
    try:
        resp = requests.post(
            url,
            json=records,
            headers={**HEADERS, "x-admin-key": ADMIN_SYNC_KEY, "Content-Type": "application/json"},
            timeout=15,
        )
        resp.raise_for_status()
        result = resp.json()
        log.info(f"Sync complete: {result}")
    except requests.exceptions.RequestException as e:
        log.error(f"API sync failed: {e}")
        raise

# ─── Main ────────────────────────────────────────────────────────────────────

def main() -> None:
    log.info("=== MotoTrack Toll Scraper started ===")
    records = []

    for source in SOURCES:
        log.info(f"Processing: {source['name']} ({source['source_url']})")

        html = fetch_html(source["source_url"])
        if html is None:
            log.warning(f"Skipping {source['name']} — site unreachable")
            continue

        text = extract_text(html)
        if len(text) < 50:
            log.warning(f"Extracted text too short for {source['name']} — possible site change")
            continue

        prices = parse_with_gemini(text, source["name"])
        if prices is None:
            log.warning(f"Skipping {source['name']} — could not parse prices")
            continue

        # Validate that we got at least car and moto prices
        if not prices.get("price_car") or not prices.get("price_moto"):
            log.warning(f"Incomplete prices for {source['name']}: {prices}")
            continue

        record = {
            "slug":              source["slug"],
            "name":              source["name"],
            "highway":           source["highway"],
            "concessionaire":    source["concessionaire"],
            "state":             source["state"],
            "lat":               source["lat"],
            "lng":               source["lng"],
            "priceCar":          float(prices["price_car"]),
            "priceMoto":         float(prices["price_moto"]),
            "priceCarWeekend":   float(prices["price_car_weekend"])  if prices.get("price_car_weekend")  else None,
            "priceMotoWeekend":  float(prices["price_moto_weekend"]) if prices.get("price_moto_weekend") else None,
            "sourceUrl":         source["source_url"],
        }
        records.append(record)
        log.info(f"Ready: {source['name']} → carro R${record['priceCar']:.2f} | moto R${record['priceMoto']:.2f}")

        # Polite delay between requests — avoid hammering concessionaires
        time.sleep(2)

    if not records:
        log.warning("No records to sync — all sources failed or returned no data")
        return

    log.info(f"Syncing {len(records)} record(s) to API...")
    sync_to_api(records)
    log.info("=== Done ===")


if __name__ == "__main__":
    main()
