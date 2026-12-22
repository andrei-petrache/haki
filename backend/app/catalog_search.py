"""How catalog names are matched: lower case, without diacritics.

The import stores search_text with these functions and the search endpoint
normalizes the query with the same ones, so "branza" finds "Brânză" and the
same plain LIKE runs on PostgreSQL and on the tests' SQLite.
"""

import re
import unicodedata

# Anything that is not a letter or a digit separates words
NON_WORD = re.compile(r"[^0-9a-z]+")


def normalize(text: str) -> str:
    """Lower case, diacritics removed, words separated by single spaces.

    "Ș", "ş" (the cedilla form older keyboards type) and "S" all become "s".
    """
    decomposed = unicodedata.normalize("NFKD", text.casefold())
    without_marks = "".join(c for c in decomposed if not unicodedata.combining(c))
    return NON_WORD.sub(" ", without_marks).strip()


def search_text(*names: str | None) -> str:
    """The text a catalog row is searched by: all its names, normalized.

    Wrapped in spaces, so " word" matches a word's start anywhere, the first
    word included.
    """
    return f" {' '.join(normalize(name) for name in names if name)} "


# Between the names of a catalog exercise's search_text, and around the synonyms
# of a food's. normalize() turns it into a space, so no query can hold one
NAME_SEPARATOR = "|"


def separated_search_text(*names: str | None) -> str:
    """search_text with every name set apart: " | bench press | impins | ".

    Words are found in it as in search_text, and a query can also be compared
    with a whole name, or with the start of one, whichever name it is.
    """
    words = [normalize(name) for name in names if name]
    separator = f" {NAME_SEPARATOR} "
    return f"{separator}{separator.join(words)}{separator}"


def whole_name(query: str) -> str:
    """What separated_search_text holds when one whole name is this normalized
    query: "| lapte |", which "lapte praf" is not."""
    return f"{NAME_SEPARATOR} {query} {NAME_SEPARATOR}"


def query_words(query: str) -> list[str]:
    """The words of a search query; every one must appear in a match."""
    return normalize(query).split()
