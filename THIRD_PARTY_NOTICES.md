# Third-party notices

The MIT licence in `LICENSE` covers the source code. The data and images below remain under their own terms.

## Satellite observations

`public/data/*.json` (except `sky.json`) is derived from observations by [SatNOGS Optical contributors](https://optical.satnogs.org), licensed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The observations were cleaned, downsampled and processed into orbits. These derived files are shared under the same licence.

## Reference orbits and registry

Reference orbital elements and catalogue data come from [Space-Track.org](https://www.space-track.org) (18th Space Defense Squadron, USSPACECOM), accessed through SatNOGS Optical. The elements in `src/data/catalog.json` and the object metadata come from [CelesTrak](https://celestrak.org).

## Stars and constellations

`public/data/sky.json` is a reduced version of the star and constellation data in [d3-celestial](https://github.com/ofrohn/d3-celestial).

- Stars: XHIP, An Extended Hipparcos Compilation (Anderson & Francis, 2012), VizieR V/137D.
- Constellation figures: [International Astronomical Union](https://www.iau.org), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), with modifications by Olaf Frohn.

```
Copyright (c) 2015, Olaf Frohn
All rights reserved.

Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following disclaimer in the documentation and/or other materials provided with the distribution.

3. Neither the name of the copyright holder nor the names of its contributors may be used to endorse or promote products derived from this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

## Earth textures

`public/textures/earth-day.jpg` and `earth-night.jpg` are resized from the example images in [three-globe](https://github.com/vasturiano/three-globe) (MIT, Copyright (c) 2019 Vasco Asturiano).
