# Vendor and Laptop Recommendation Platform

n8n procurement decision support: AI requirement extraction and feedback analysis, deterministic quotation scoring, workload suitability, warranty and allocation. Does not place orders.

## Architecture
Five workflows: procurement (16 nodes), employee feedback (17), vendor feedback (20), employee scoring (7), vendor reliability (7). Google Sheets database, Groq structured extraction, LangSmith tracing. Procurement threshold 90, workload threshold 85. OS and GPU preferences enforced, Apple Silicon media acceleration evaluated separately. Price tiers independent of hardware preference.

## Setup
Import the ten database CSVs into Google Sheets tabs named after each file. Import the five workflow JSONs into n8n, reconnect Google Sheets, Groq and LangSmith credentials, replace YOUR_SPREADSHEET_ID and YOUR_*_WORKFLOW_ID placeholders and reselect tabs and subworkflow references. Run both scoring engines before activating portals. Run npm test for static checks.

## Limitations
Public portfolio snapshot, not a production backup. Synthetic quotations and vendors, selected synthetic feedback with free text removed, reset summaries and header-only private transaction tables. Credentials excluded. No authentication or stock reservation. No-review default 100 with zero confidence can favor unreviewed models. Workload scores are estimates, not benchmarks. Fresh instance import and live execution not verified.
