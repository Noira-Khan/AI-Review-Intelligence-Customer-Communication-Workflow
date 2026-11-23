# Review data

`sample_reviews.csv` is the public review file for the default run. The window used in the checked-in outputs is 12 weeks ending 2026-11-23, which keeps reviews from 2026-08-31 through 2026-11-23.

Rows dated earlier stay in the file so the date filter is visible. One row repeats `RV-WF3-01` on purpose. It is the same public post, not a second customer. The workflow drops it as `duplicate_review`.

`public_handle` is the public attribution. It is not copied into the pulse quotes.

`fixtures/` contains synthetic rows for the guard tests. Do not treat those rows as customer evidence. `six_theme_synthetic.csv` exists only to show that more than five theme groups collapse to five. `no_fee_reviews.csv` is a shortened fixture where no fee family reaches three reviews.

`source_extracts/` holds the SEBI, AMFI, and HDFC text retrieved on 2026-11-23. The local explainer uses the SEBI and AMFI excerpts. The n8n workflow fetches the live URLs again and withholds the explainer if the fetched text does not contain the required phrases.
