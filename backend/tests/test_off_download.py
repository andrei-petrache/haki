"""The download of Open Food Facts' export (app/off_download.py). Nothing here
touches the network, and the file is made up."""

import gzip
import io
import os
import subprocess
import sys
import urllib.error
import urllib.request
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest

from app import off_download
from app.off_download import EXIT_BAD_DATA, EXIT_DOWNLOAD, EXIT_OK, main

MODIFIED = "Thu, 01 Oct 2026 06:00:00 GMT"
EXPORT = gzip.compress(b"code\tproduct_name\n" + os.urandom(5000))


class Answer(io.BytesIO):
    """What the server sends: a body and its headers."""

    def __init__(self, body: bytes, **headers: str | None) -> None:
        super().__init__(body)
        given = {"Content-Length": str(len(body)), "Last-Modified": MODIFIED}
        given |= {name.replace("_", "-"): v for name, v in headers.items()}
        self.headers = {name: v for name, v in given.items() if v is not None}


def serve(monkeypatch: pytest.MonkeyPatch, answer: Any) -> list[Any]:
    """Answer every request with `answer` (raised if an error); list them."""
    requests: list[Any] = []

    def open_(request: Any, timeout: float) -> Any:
        requests.append(request)
        if isinstance(answer, Exception):
            raise answer
        return answer

    monkeypatch.setattr(off_download.opener, "open", open_)
    return requests


def test_the_whole_export_is_saved_with_its_own_date(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    requests = serve(monkeypatch, Answer(EXPORT))
    file = tmp_path / "products.csv.gz"

    code = main([str(file)])

    assert code == EXIT_OK
    assert file.read_bytes() == EXPORT
    modified = datetime.fromtimestamp(file.stat().st_mtime, UTC)
    assert modified == datetime(2026, 10, 1, 6, tzinfo=UTC)
    assert [r.get_header("User-agent") for r in requests] == [off_download.USER_AGENT]
    assert list(tmp_path.iterdir()) == [file]


@pytest.mark.parametrize(
    ("answer", "code"),
    [
        (Answer(EXPORT[:-9], Content_Length=str(len(EXPORT))), EXIT_DOWNLOAD),
        (urllib.error.URLError("no route"), EXIT_DOWNLOAD),
        (TimeoutError(), EXIT_DOWNLOAD),
        (Answer(EXPORT[:-9]), EXIT_BAD_DATA),
        (Answer(EXPORT[:-8] + b"\0" * 8), EXIT_BAD_DATA),
        (Answer(b"<html>Maintenance</html>"), EXIT_BAD_DATA),
        (Answer(EXPORT, Content_Length="10"), EXIT_BAD_DATA),
        (Answer(EXPORT, Content_Length=None), EXIT_BAD_DATA),
        (Answer(EXPORT, Content_Length="2000000001"), EXIT_BAD_DATA),
        (Answer(EXPORT, Last_Modified=None), EXIT_BAD_DATA),
    ],
    ids=[
        "cut short",
        "no network",
        "too slow",
        "a short file, sent whole",
        "wrong checksum",
        "a page, not a file",
        "longer than promised",
        "no length",
        "too big",
        "no date",
    ],
)
def test_a_bad_download_leaves_no_file_to_import(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path, answer: Any, code: int
) -> None:
    serve(monkeypatch, answer)

    result = main([str(tmp_path / "products.csv.gz")])

    assert result == code
    assert list(tmp_path.iterdir()) == []


def test_a_bad_download_keeps_the_earlier_file(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    file = tmp_path / "products.csv.gz"
    file.write_bytes(b"earlier")
    serve(monkeypatch, Answer(EXPORT[:-9]))

    main([str(file)])

    assert file.read_bytes() == b"earlier"


def test_a_redirect_must_stay_on_https() -> None:
    request = urllib.request.Request(off_download.URL)
    handler = off_download.HttpsOnly()

    followed = handler.redirect_request(
        request, None, 302, "Found", {}, "https://storage.example.test/file"
    )

    assert followed is not None and followed.host == "storage.example.test"
    with pytest.raises(off_download.BadDownload, match="away from HTTPS"):
        handler.redirect_request(
            request, None, 302, "Found", {}, "http://storage.example.test/file"
        )


def test_the_command_needs_no_settings(tmp_path: Path) -> None:
    result = subprocess.run(
        [sys.executable, "-c", "import app.off_download"],
        cwd=Path(off_download.__file__).parents[1],
        env={"PATH": os.environ["PATH"]},
        capture_output=True,
        text=True,
    )

    assert result.returncode == 0, result.stderr
