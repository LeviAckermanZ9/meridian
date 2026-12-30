"""Download the SatNOGS Optical archive, the current catalogue and the satellite registry."""
import argparse, concurrent.futures as cf, io, json, os, zipfile, requests

BUCKET = 'https://pub-ace0a918977843e5a065d3239b3ae105.r2.dev/'
API = 'https://optical.satnogs.org/api/v1/'
# Amateur elements for objects absent from the public catalogue; used only to withhold them.
WITHHELD = 'https://www.mmccants.org/tles/classfd.zip'
SATCAT = 'https://huggingface.co/datasets/juliensimon/space-track-satcat/resolve/main/data/satcat.parquet'


def get(url, out, refresh=False):
    if os.path.exists(out) and not refresh:
        return
    err = None
    for _ in range(4):
        try:
            r = requests.get(url, timeout=180)
            r.raise_for_status()
            with open(out + '.tmp', 'wb') as f:
                f.write(r.content)
            os.replace(out + '.tmp', out)
            return
        except requests.RequestException as e:
            err = e
    raise RuntimeError(f'could not fetch {url}: {err}')


def main(work):
    os.makedirs(work, exist_ok=True)
    get(BUCKET + 'products/index.json', f'{work}/index.json', True)
    get(API + 'elements?format=tle', f'{work}/cat.tle', True)
    get(SATCAT, f'{work}/satcat.parquet')
    r = requests.get(WITHHELD, timeout=60); r.raise_for_status()
    zipfile.ZipFile(io.BytesIO(r.content)).extract('classfd.tle', work)
    sessions = json.load(open(f'{work}/index.json'))['sessions']

    def one(s):
        d = f"{work}/raw/{s['session']}"
        os.makedirs(d, exist_ok=True)
        stamp = f'{d}/source.txt'
        fresh = not os.path.exists(stamp) or open(stamp).read() != s['manifest']
        get(BUCKET + s['tracks'], f'{d}/tracks.parquet', fresh)
        get(BUCKET + s['measurements'], f'{d}/m.parquet', fresh)
        with open(stamp, 'w') as f:
            f.write(s['manifest'])

    with cf.ThreadPoolExecutor(8) as ex:
        list(ex.map(one, sessions))
    print(f'{len(sessions)} sessions ready')


if __name__ == '__main__':
    p = argparse.ArgumentParser()
    p.add_argument('--work', default='work', help='working directory for downloads and caches')
    main(p.parse_args().work)
