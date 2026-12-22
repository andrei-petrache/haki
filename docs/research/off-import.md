# Importing Open Food Facts' data export

Can the barcode cache (`off_products`) be filled from Open Food Facts' own
export, so that live lookups are only for the rest? Yes: for Romania it costs
almost nothing. Europe does not fit today's volumes.

- **Date:** every source read, and everything measured, on 22 December 2026,
  on the export of 21 December.
- **Status:** the import exists (`backend/app/off_import.py`). Nothing runs it.
- **Why:** their API allows 15 product reads a minute per IP address [2].

## The exports

| Format | Compressed size | Notes |
| --- | --- | --- |
| **CSV** (used here) | 1.58 GB (14.2 GB unpacked) | 4,977,482 products, 211 tab-separated columns. One name per product, in its main language |
| Parquet, on Hugging Face | 7.88 GB | Names in every language. Needs a Parquet library |
| JSONL | 14.28 GB | Everything the database has |
| MongoDB dump | 17.50 GB | The same data |
| Daily deltas, JSON | 15.5 MB for the newest | 13 files listed; the page promises the last 14 days. They do not show deletions |

Sizes come from the servers' own headers. The data page [1] still says about
0.9 GB and 9 GB for the CSV. Exports are generated nightly [1].

The CSV is the only full export under the 5 GB limit set for this work, and the
standard library reads it. The deltas could replace later full downloads, but they
have another format and a missed fortnight needs a full import anyway: not built.

## What they ask

- **Use the exports for bulk needs.** One API call should be one real scan, and
  scraping through the API is likely to be blocked [1].
- **Name the app in the User-Agent** when calling the API [2]. We do the same for
  a download.
- **Credit** Open Food Facts in the interface, with links to it and to the ODbL [1].
- **Send corrections back**, if the app collects them. Telling them about the
  reuse is welcome, not required [1].
- The data page names no download limit or preferred hour. One download per run,
  never in parallel, is our own rule.

## The licence

The database is under the ODbL 1.0, its contents under the DbCL [3]. This is our
reading, not legal advice:

- **Our table is a derived database.** Section 4.4(b) says so of extracting a
  substantial part into a new database, which a bulk import clearly does. So the
  table is under the ODbL too, and stays apart from our own data (4.5(a)).
- **An API answer** about one product is probably a *Produced Work*: it needs the
  notice (4.3), which every answer already carries.
- **Users may ask for** the whole table or the method of making it, free of
  charge over the internet (4.6). The method is public code. An imported table
  says less about what users scanned than one made only of lookups.
- **Before the first real run**, the text offered in
  [`docs/legal/README.md`](../legal/README.md), section 4, must change: it says
  the table holds "only products that a user looked up". It should name the
  import, the region, and that products without a name or all four values are
  left out.

## Measured

A product is **usable** with a valid barcode, a name, and energy, protein,
carbohydrates and fat that a food can have: the live lookup's own checks.

| | Romania | Europe |
| --- | --- | --- |
| Products sold there | 53,261 | 3,233,592 |
| Usable rows | **13,457** (25%) | **2,139,891** (66%) |
| Table and index, after the first import | 2.6 MB | 400 MB |
| The same, after every row was refreshed once | not measured | 561 MB |
| Added to one compressed `pg_dump` | 0.5 MB | 82 MB |
| Added to 29 nightly dumps | 14 MB | 2.4 GB |
| First import | 64 s | 288 s |
| Again | 57 s, nothing changed | 298 s, every row refreshed |
| WAL written, first import / refresh | 4 MB / not measured | 667 MB / 1,688 MB |
| Peak memory of the import | 108 MB | 109 MB |

Measured with the real import, on a throwaway PostgreSQL 18.7. "Europe" is the
list in `off_import.py`: the EU, the rest of the continent, without Russia and
Turkey. Countries are what contributors tagged, so a product sold in Romania but
tagged only for Germany is missed, and stays with the live lookup.

What follows:

- **Romania fits everywhere.** But three in four of its products lack a value or a
  name, so many scans will still go to the live lookup, and many of those
  will find an incomplete product there too.
- **Europe does not fit.** The dumps of 29 nights alone would be over twice the
  1 GiB backup volume, and the table would take about half of the database's
  1 GiB, before WAL. It would need larger volumes, or dumps without this table.

## Sources

All read on 22 December 2026. Their wiki refused automated reading, so its reuse
pages were not checked.

1. [Data, API and SDKs](https://world.openfoodfacts.org/data): formats, how
   often, deltas, what reusers are asked.
2. [API documentation](https://openfoodfacts.github.io/openfoodfacts-server/api/):
   rate limits, User-Agent.
3. [Terms of use](https://world.openfoodfacts.org/terms-of-use) and the
   [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/), sections 4.3-4.6.
4. [The Parquet export](https://huggingface.co/datasets/openfoodfacts/product-database)
   and the [list of deltas](https://static.openfoodfacts.org/data/delta/index.txt).
