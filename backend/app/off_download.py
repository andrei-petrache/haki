"""Download Open Food Facts' data export, for app/off_import.py to read.

    python -m app.off_download FILE

FILE appears, under its own name, only once the whole export has arrived and
unpacks to its end: a download that fails or is cut short leaves no file, so
the import that follows has nothing to write. An earlier FILE is replaced only
then too. Its date is the export's own (Last-Modified), which the import
stores as each row's fetched_at.

One plain GET, over HTTPS, at most MAX_BYTES. It reads no settings and no
secret: its container gets none.
"""

import argparse
import gzip
import logging
import os
import sys
import urllib.request
import zlib
from email.utils import parsedate_to_datetime
from http.client import HTTPException
from pathlib import Path
from typing import Any

logger = logging.getLogger("app.off_download")

URL = "https://static.openfoodfacts.org/data/en.openfoodfacts.org.products.csv.gz"
USER_AGENT = "nutrition-app-data-import"  # generic: names nobody
TIMEOUT_SECONDS = 60  # for one read; the Job's deadline limits the whole
CHUNK_BYTES = 1024 * 1024
# 1.58 GB in December 2026. Below the volume's 2Gi (off-import-cronjob.yaml),
# so a file grown too big is refused before it is downloaded
MAX_BYTES = 2_000_000_000


class BadDownload(ValueError):
    """The server answered with something that is not the whole export."""


class CutShort(OSError):
    """Fewer bytes came than promised; trying again may help."""


class HttpsOnly(urllib.request.HTTPRedirectHandler):
    """Their server redirects to its storage: follow, but never to plain HTTP."""

    def redirect_request(self, req: Any, fp: Any, code: Any, msg: Any, *rest: Any):
        _, newurl = rest
        if not newurl.startswith("https://"):
            raise BadDownload("redirected away from HTTPS")
        return super().redirect_request(req, fp, code, msg, *rest)


opener = urllib.request.build_opener(HttpsOnly)


def save(response: Any, part: Path) -> None:
    """Write the answer to `part`, whole and with the export's date, or raise."""
    length = response.headers.get("Content-Length") or ""
    if not length.isdecimal():
        raise BadDownload("the server does not say how long the file is")
    if int(length) > MAX_BYTES:
        raise BadDownload(f"{length} bytes, over the limit of {MAX_BYTES}")
    try:
        modified = parsedate_to_datetime(response.headers.get("Last-Modified") or "")
    except ValueError as error:
        raise BadDownload("the server does not say how old the file is") from error
    received = 0
    with part.open("wb") as file:
        while chunk := response.read(CHUNK_BYTES):
            received += len(chunk)
            if received > int(length):
                raise BadDownload("more bytes than the server promised")
            file.write(chunk)
    if received < int(length):
        raise CutShort(f"cut short: {received} of {length} bytes")
    os.utime(part, (modified.timestamp(), modified.timestamp()))


def verify(path: Path) -> None:
    """Unpack the file to its end, which checks its length and checksum."""
    try:
        with gzip.open(path, "rb") as file:
            while file.read(CHUNK_BYTES):
                pass
    except (EOFError, gzip.BadGzipFile, zlib.error) as error:
        raise BadDownload(f"not a whole gzip file: {error}") from error


def download(path: Path) -> None:
    """Put the export at `path`, or raise and leave `path` as it was."""
    part = path.with_name(path.name + ".part")
    request = urllib.request.Request(URL, headers={"User-Agent": USER_AGENT})
    try:
        with opener.open(request, timeout=TIMEOUT_SECONDS) as response:
            save(response, part)
        verify(part)
        part.replace(path)
    finally:
        part.unlink(missing_ok=True)


# Exit codes; 2 as the import's (app/off_import.py)
EXIT_OK = 0
EXIT_BAD_DATA = 2  # not the export, or too big: a retry cannot help
EXIT_DOWNLOAD = 5  # network, server or disk; a retry may help


def main(argv: list[str] | None = None) -> int:
    """Run the download; return one of the EXIT_* codes."""
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    parser = argparse.ArgumentParser(prog="python -m app.off_download")
    parser.add_argument("file", type=Path, help="where to put the export")
    path = parser.parse_args(argv).file
    try:
        download(path)
    except BadDownload as error:
        logger.error("Refused: %s", error)
        return EXIT_BAD_DATA
    except (OSError, HTTPException) as error:
        logger.error("Download failed: %s: %s", type(error).__name__, error)
        return EXIT_DOWNLOAD
    logger.info("Downloaded %d bytes", path.stat().st_size)
    return EXIT_OK


if __name__ == "__main__":
    sys.exit(main())
