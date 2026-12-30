<div align="center">

<img src="docs/assets/banner.svg" width="100%" alt="Meridian: orbit determination for unidentified satellites" />

<br/>

<img src="docs/assets/badges.svg" alt="Next.js 16, TypeScript 5, Three.js r187, Python 3.12, MIT License" />

<br/>

<p><a href="#overview">Overview</a> &nbsp;|&nbsp; <a href="#features">Features</a> &nbsp;|&nbsp; <a href="#method">How it works</a> &nbsp;|&nbsp; <a href="#results">Results</a> &nbsp;|&nbsp; <a href="#start">Getting started</a> &nbsp;|&nbsp; <a href="#pipeline">Pipeline</a></p>

</div>

<a id="overview"></a>

<br/>

<p><img src="docs/assets/h-overview.svg" width="100%" alt="Overview" /></p>

On a clear night, volunteer sky cameras record hundreds of satellite passes, and some of them match nothing in the public catalogue. **Meridian** takes those short passes, usually around 20 seconds long, determines which ones belong to the same object, identifies the object where possible, and predicts where it will appear next.

Observations come from [SatNOGS Optical](https://optical.satnogs.org), an open network operated by the Libre Space Foundation.

<img src="docs/assets/overview.svg" width="100%" alt="Archive from August to December 2026: 120 nights, 4,763,848 measurements, 8 stations, 927 fitted orbits" />

<a id="features"></a>

<br/>

<p><img src="docs/assets/h-features.svg" width="100%" alt="Features" /></p>

<img src="docs/assets/features.svg" width="100%" alt="Features: object explorer, orbit solver, live forecast scoring, night replay, orbital census, catalogue and TLE export, validation, station health" />

An earlier close-approach screening demo is available at `/desk`.

<a id="method"></a>

<br/>

<p><img src="docs/assets/h-method.svg" width="100%" alt="How it works" /></p>

<img src="docs/assets/pipeline.svg" width="100%" alt="Pipeline: ingest, clean, estimate, link, identify, predict" />

A camera measures direction only. Meridian converts those angles into orbits in stages and accepts a link once a third pass confirms it.

<img src="docs/assets/linking.svg" width="100%" alt="One pass fits many orbits, two passes narrow them down, a third confirms one" />

<details>
<summary><b>Method details</b></summary>

<br/>

1. **Cleaning.** Tracks with at least 20 points over 6 seconds are filtered with RANSAC. Tracks that mix more than one object are split.
2. **Initial orbit.** Each pass gets a circular solution from its line of sight and angular rate.
3. **Propagation.** A mean-element model with secular and first-order short-period J2 terms stays within about 0.4 km RMS of SGP4 over two days for near-circular LEO.
4. **Association.** Coplanar pairs are enumerated over revolution counts and fitted with a batched Levenberg–Marquardt solver. Confirmed triplets are then extended pass by pass.
5. **Identification.** Unidentified passes are attached to reference orbits fitted from known objects' own sightings, or matched to the public catalogue for the most recent 45 days. Older chains are compared by orbital plane.
6. **Prediction.** An empirical, altitude-scaled drag term is fitted on the earlier half of the archive and evaluated on the later half.

</details>

<a id="results"></a>

<br/>

<p><img src="docs/assets/h-results.svg" width="100%" alt="Results" /></p>

<img src="docs/assets/metrics.svg" width="100%" alt="98.6% link precision, 97.0% clean orbits, 99.9% identification accuracy, 0.76 km next-day error" />

| Metric | Value |
| --- | :---: |
| Linked passes grouped correctly (blind test on 19,210 known passes) | **98.6%** (4,096 / 4,154) |
| Linked orbits containing a single object | **97.0%** (992 / 1,023) |
| Correct identifications on hidden passes | **99.9%** (1,452 / 1,454) |
| Median single-pass altitude error | **4 km** |
| Median forward prediction error, under 1.5 days | **0.76 km** |
| Unidentified passes identified or linked | **426** / 4,948 |

<img src="docs/assets/forecast.svg" width="100%" alt="Median forward prediction error by lead time, with and without the drag model" />

<img src="docs/assets/census.svg" width="100%" alt="Scatter plot of observed passes by altitude and inclination" />

> **Scope.** All orbits recovered from unidentified passes correspond to previously tracked objects or groups. Orbits that match objects absent from the public catalogue are counted but not published.

<details>
<summary><b>Limitations</b></summary>

<br/>

- Covers near-circular orbits below roughly 2,600 km.
- Manoeuvres between passes usually break a chain.
- Coverage is limited to a few sites in the Netherlands and Greece on clear nights.
- Exported TLEs are fitted to the first day of each orbit and carry no drag term.

</details>

<a id="start"></a>

<br/>

<p><img src="docs/assets/h-start.svg" width="100%" alt="Getting started" /></p>

Requires **Node.js 22.12** or later.

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

| Command | Action |
| --- | --- |
| `npm run dev` | Start the development server |
| `npm run build` | Create a production build |
| `npm start` | Serve the production build |
| `npm test` | Run the test suite |
| `npm run lint` | Lint the source |

> **Deployment.** The app reads precomputed results from `public/data`. The `/api/score` route fetches recent observations for the Forecast view, so use a host that supports Next.js server routes, such as Vercel.

<details>
<summary><b>Project layout</b></summary>

```text
├── .github/workflows/    CI
├── docs/assets/          README graphics
├── pipeline/             Python processing pipeline
├── public/data/          Precomputed results used by the app
└── src/
    ├── app/              Next.js routes
    ├── components/desk/  Close-approach demo
    ├── components/obs/   Main interface
    └── lib/orbit/        Orbit model, solver and TLE export
```

</details>

<a id="pipeline"></a>

<br/>

<p><img src="docs/assets/h-pipeline.svg" width="100%" alt="Pipeline" /></p>

Run the pipeline only when you want to refresh the results. It was tested with Python 3.12.

```bash
cd pipeline
python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt

python fetch.py                  # downloads about 500 MB into pipeline/work
python clean.py
python run.py
python export.py
```

`run.py` caches each stage in the work directory and uses multiple processes on Linux and macOS. On Windows it runs in a single process.

<details>
<summary><b>Module reference</b></summary>

<br/>

| Module | Purpose |
| --- | --- |
| `fetch.py` | Downloads observations, current elements and the satellite registry |
| `clean.py` | RANSAC outlier removal and splitting of mixed tracks |
| `model.py` | Mean-element propagator with secular and short-period J2 terms |
| `link.py` | Single-pass solutions, pair search, triplet confirmation and chain extension |
| `identify.py` | Reference orbits from known passes and catalogue matching |
| `forecast.py` | Forward prediction test and empirical drag correction |
| `run.py`, `export.py` | Orchestration and JSON export |

</details>

Run the pipeline tests from the repository root:

```bash
pip install pytest && python -m pytest pipeline
```

<a id="license"></a>

<br/>

<p><img src="docs/assets/h-license.svg" width="100%" alt="Data and licence" /></p>

| Item | Details |
| --- | --- |
| **Observations** | [SatNOGS Optical contributors](https://optical.satnogs.org), CC BY-SA 4.0 |
| **Reference orbits** | [Space-Track.org](https://www.space-track.org) |
| **Full credits** | [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) |
| **Security** | [SECURITY.md](SECURITY.md) |
| **Code** | [MIT License](LICENSE), Copyright 2026 Archie Bakshi |

<img src="docs/assets/footer.svg" width="100%" alt="Meridian, built by Archie Bakshi" />
