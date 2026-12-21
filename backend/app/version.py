"""The API's version, in one place: the app reports it (/docs,
/openapi.json) and the barcode lookup names it in its User-Agent."""

# Without it FastAPI reports its default, "0.1.0", which looks like the
# v0.1.0 release. The last release is v0.1.1; Workouts came after it, so
# this is the next minor, not released yet.
API_VERSION = "0.2.0.dev0"
