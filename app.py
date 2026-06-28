import time
import requests
import xml.etree.ElementTree as ET
from flask import Flask, jsonify, render_template, request

app = Flask(__name__)

FEED_URL = "https://docs.cloud.google.com/feeds/bigquery-release-notes.xml"
CACHE_DURATION = 300  # 5 minutes cache

cache = {
    "data": None,
    "timestamp": 0
}

def fetch_and_parse_feed(force_refresh=False):
    now = time.time()
    if not force_refresh and cache["data"] and (now - cache["timestamp"] < CACHE_DURATION):
        return cache["data"], "cache"
    
    try:
        headers = {"User-Agent": "BigQueryReleaseNotesViewer/1.0"}
        response = requests.get(FEED_URL, headers=headers, timeout=10)
        response.raise_for_status()
        
        root = ET.fromstring(response.content)
        ns = {'atom': 'http://www.w3.org/2005/Atom'}
        
        entries = []
        for entry in root.findall('atom:entry', ns):
            title = entry.find('atom:title', ns)
            entry_id = entry.find('atom:id', ns)
            updated = entry.find('atom:updated', ns)
            content = entry.find('atom:content', ns)
            
            # Find alternate link
            link_href = ""
            for link in entry.findall('atom:link', ns):
                # Look for rel="alternate" or empty rel (default alternate)
                rel = link.attrib.get('rel', 'alternate')
                if rel == 'alternate':
                    link_href = link.attrib.get('href', '')
                    if link_href:
                        break
            if not link_href:
                # Fallback to the first link if no rel alternate is specified explicitly
                first_link = entry.find('atom:link', ns)
                if first_link is not None:
                    link_href = first_link.attrib.get('href', '')
            
            entries.append({
                "id": entry_id.text if entry_id is not None else "",
                "title": title.text if title is not None else "",
                "updated": updated.text if updated is not None else "",
                "link": link_href,
                "content": content.text if content is not None else ""
            })
            
        cache["data"] = entries
        cache["timestamp"] = now
        return entries, "fresh"
    except Exception as e:
        # Fallback to cache if available
        if cache["data"]:
            return cache["data"], f"fallback-error: {str(e)}"
        raise e

@app.route("/")
def index():
    return render_template("index.html")

@app.route("/api/releases")
def api_releases():
    force_refresh = request.args.get("refresh", "false").lower() == "true"
    try:
        data, source = fetch_and_parse_feed(force_refresh)
        return jsonify({
            "success": True,
            "source": source,
            "timestamp": cache["timestamp"],
            "data": data
        })
    except Exception as e:
        return jsonify({
            "success": False,
            "error": str(e)
        }), 500

if __name__ == "__main__":
    # Using 5001 to avoid default AirPlay conflicts on macOS
    app.run(debug=True, host="0.0.0.0", port=5001)
