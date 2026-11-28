# Source list

Checked on 23 November 2026. Review sources are public posts. Fee sources are the pages used for the explainer. The HDFC page was opened and did not yield a scheme table, so it is not a verified rate source.

## Authoritative fee sources

The default run explains brokerage, because that is the charge the Play reviews repeat.

0. Groww — Pricing, checked 28 November 2026  
   https://groww.in/pricing  
   Role: equity brokerage of ₹20 or 0.1% per executed order, whichever is lower, minimum ₹5; DP charges; 18% GST; direct mutual funds at zero charges. Excerpt: `data/source_extracts/groww_pricing_2026-11-28.txt`.

0b. Groww Help — How much does Groww charge for stocks?, checked 28 November 2026  
   https://groww.in/help/stocks,-f&o,-ipo-&-mtf/sx-demat-account/how-much-does-groww-charge-for-stocks-1  
   Role: the same brokerage formula and the DP split. Excerpt: `data/source_extracts/groww_stock_charges_help_2026-11-28.txt`.

These remain the sources for an expense-ratio run:

1. SEBI (Mutual Funds) Regulations, 2026, amended up to 10 October 2026  
   https://www.sebi.gov.in/sebi_data/attachdocs/oct-2026/1792659909505.pdf  
   Role: definition of total expense ratio, regulation 66 base expense ratio and brokerage limits, regulation 67, regulation 70(4) disclosure. Excerpt: `data/source_extracts/sebi_mf_regulations_2026_excerpt.txt`.

2. AMFI — Total Expense Ratio (TER) of Mutual Fund Schemes  
   https://www.amfiindia.com/ter-of-mf-schemes  
   Role: BER, brokerage, transaction cost, and statutory levies as separate annualized items; direct-plan base expense ratio excludes distribution commission. The retrieved page printed GST as `XX%`. Excerpt: `data/source_extracts/amfi_ter_page_excerpt.txt`.

## Review sources

3. Reddit — expense-ratio discrepancy between INDmoney and Groww, 13 September 2026  
   https://old.reddit.com/r/mutualfunds/comments/1wf3x68/expense_ratio_discrepancy_between_indmoney_vs/

4. Reddit — different apps showing different returns and expenses, 9 September 2026  
   https://old.reddit.com/r/mutualfunds/comments/1wbnvj6/different_apps_different_returns/

5. Reddit — Groww demat folio, TPIN, and SIP after opting out, 22 September 2026  
   https://old.reddit.com/r/mutualfunds/comments/1wnnwn1/is_there_a_way_to_keep_icici_nasdaq_100_sip_if_i/

6. HDFC Mutual Fund — Total Expense Ratio statutory disclosure  
   https://www.hdfcfund.com/statutory-disclosure/total-expense-ratio-of-mutual-fund-schemes/reports  
   Role: the page where HDFC publishes scheme TER. Opened 23 November 2026. The retrieved text had the heading and contact details only. No scheme rate from this page is used. Note: `data/source_extracts/hdfc_ter_page_note.txt`.

## Other attribution, not part of the six

These URLs are the remaining rows in `data/sample_reviews.csv`. They are review sources, not fee authority.

- https://old.reddit.com/r/mutualfunds/comments/1w6sd9y/payment_time_cutoff/
- https://old.reddit.com/r/MutualfundsIndia/comments/1wm21zn/converting_mf_to_direct/
- https://play.google.com/store/apps/details?id=com.nextbillion.groww&hl=en
- https://old.reddit.com/r/mutualfunds/comments/1vdfj0i/mfs_comparison_data_is_a_scam/ (outside the default window)
- https://old.reddit.com/r/mutualfunds/comments/1vm4snz/difference_in_expenses_ratio_on_zerodha_and_groww/ (outside the default window)
- https://old.reddit.com/r/mutualfunds/comments/1rqqwhx/groww_vs_bank/ (March 2026 exit-load post, outside the default window)

Direct requests to Reddit on 23 November 2026 returned a login wall. The CSV uses the indexed public wording retrieved that day, with handles kept in `public_handle` for attribution.
