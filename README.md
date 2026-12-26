# Edge Map

See which Cloudflare data centre serves your connection over IPv4 and IPv6,
whether it is in Canada, and how it changes over time. Runs entirely in the
browser. Published at `coolcode.ca/edge-map/`.

## Using the tool

<!-- coolcode:guide -->
Check the response time next to each centre, then use Colo Check to compare several requests on two networks.
Measure from Langley, another city or coordinates you enter locally. Compare the nearest airport points with the centres that answered, then follow a Canadian code to its airport record. The large labelled dots show which Cloudflare centres answered your browser over IPv4 or IPv6. Choose World or North America, then select a dot or a city for a closer look. Locations use nearby airports. Turn on “Remember my results in this browser” to compare checks over time and download a CSV. Saved history excludes your IP address.
<!-- /coolcode:guide -->

Choose **Keep this check** to hold just the centre codes in the open page.
Try another connection, then choose **Check again**. The comparison counts
only endpoints that answered both times. Clear it or reload to forget the
kept codes. This works with history off. After zooming, **Show all answers**
returns to the overview without sending another request.

[Compare response times over IPv4 and IPv6 and save labelled network runs](https://coolcode.ca/edge-map/colocheck/).

Each endpoint can fail on its own: the IPv6 one fails on networks without IPv6,
and **This page's own domain** only answers when coolcode.ca is proxied through
Cloudflare (on plain GitHub Pages it shows "trace unavailable at this URL").
Browsers or extensions can also refuse a cross-site request; the table says so
rather than guessing.

The map plots each data centre at the airport it is named after. Cloudflare's
exact facility locations are not published per city, so treat positions as
approximate.

The distance panel uses great-circle kilometres. Langley is an example. No location permission is requested and typed coordinates stay in memory. Town presets live in web/app.mjs. The airports dictionary in web/config.json maps Canadian centre codes to Flight Weather airport record IDs. Rebuild to refresh the Canadian code guide and sitemap.

## Expand or customize

The map uses simplified public domain [Natural Earth country outlines](https://www.naturalearthdata.com/downloads/110m-cultural-vectors/110m-admin-0-countries/) bundled with the page. No tile service is needed. To regenerate `web/countries.mjs`, download the [1:110m archive](https://naturalearth.s3.amazonaws.com/110m_cultural/ne_110m_admin_0_countries.zip) and run `python3 scripts/world.py /path/to/archive.zip` with GDAL installed. The script pins the reviewed archive checksum. Review any new version and run the browser tests before replacing it.

Connection settings live in `web/config.json`.

| Setting | Meaning |
| --- | --- |
| `home_country` | Two-letter country; an edge outside it is flagged when the trace's `loc` is this country |
| `endpoints` | Trace URLs to check. Each needs a unique `id`, a `label`, and a `url` ending in `/cdn-cgi/trace` (`https://…` or root-relative `/cdn-cgi/trace`). `note` is optional |
| `timeout_seconds` | Per-endpoint timeout |
| `history_limit` | Most checks kept in the browser history |
| `colos` | Airport code → `city`, `country`, `lat`, `lon`. Codes not listed still show, without a city or map point |

Add any Cloudflare-fronted site as another endpoint, for example:

```json
{"id": "cira", "label": "cira.ca", "url": "https://www.cira.ca/cdn-cgi/trace"}
```

Only sites that allow cross-site requests to their trace will answer. Add a
data centre you see that isn't listed:

```json
"YXX": {"city": "Abbotsford", "country": "CA", "lat": 49.03, "lon": -122.36}
```

Commit to `main`; **Browser tool · Check and publish** rebuilds and redeploys.
There is no scheduled refresh: every check is live from the visitor's browser.

A server-side drift logger (scheduled checks from a fixed line, such as your
TELUS connection) is not part of this page, because GitHub Actions runs in
GitHub's data centres, not on your line.

## Development

```sh
node --test tests/*.test.mjs
python3 -m unittest discover -s tests -v
python3 scripts/build.py
python3 -m http.server 8000 --directory dist
```

`tests/browser_smoke.py` mocks the Cloudflare endpoints.

## Files

| Path | Purpose |
| --- | --- |
| `web/config.json` | Endpoints, home country, limits and data centre locations |
| `web/model.mjs` | Trace parsing, detour logic, projection, history |
| `web/app.mjs` | Requests, table, map and history DOM |
| `tool.json` | Catalogue record for coolcode.ca |

## Collection maintenance

The catalogue, imported README guide, repository audit, sitemap, Cloudflare
visitor registry and Linux refresh watchdog are managed in
[jsdyer/jsdyer.github.io](https://github.com/jsdyer/jsdyer.github.io).
Follow its [tool lifecycle checklist](https://github.com/jsdyer/jsdyer.github.io/blob/main/docs/tool-lifecycle.md)
when changing this tool's identity, source, deployment, inputs or refresh schedule.
The independent scheduler must actually be installed on the Linux server; a
GitHub schedule guard alone cannot guarantee refreshes continue.

The `loc` value is Cloudflare's geolocation of your IP, not proof of your
physical location. Airport-code coordinates are approximate serving locations;
a missing trace response does not prove a site is outside Cloudflare. Stored
history is opt-in, contains no IP addresses, and is validated when restored.
If browser storage fails, the page says the check was not saved. No scheduled
collector or watchdog dispatch is needed for these browser-only checks.

## Colo Check

[Open Colo Check](https://coolcode.ca/edge-map/colocheck/) · [Implementation and data sources](merged/colocheck/README.md)

This repository now builds and publishes both views. Edit the feature in `merged/colocheck/web`.
Keep the original `colocheck` measurement ID and saved preferences. The parent build
includes the feature under `/edge-map/colocheck/`. Run the parent tests and build above
and check the feature by running the following commands from this repository.

```sh
cd merged/colocheck
node --test tests/*.test.mjs
python3 -m unittest discover -s tests
python3 scripts/build.py
```

The Pages workflow publishes both from main. The previous top-level route is retained
for bookmarks. The nested build uses the legacy manifest internally so existing saved
settings and tests remain compatible.
