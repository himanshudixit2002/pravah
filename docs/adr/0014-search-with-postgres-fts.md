# ADR-0014: Search with tsvector + pg_trgm behind a SearchIndex port

Status: Accepted · Date: 2026-10-21

## Decision

The `marketplace` module keeps a denormalised `search_documents` table (businesses, products, offers) with a weighted `tsvector` column and trigram indexes for typo tolerance. Reads go through the `SearchIndex` port (`PostgresSearchIndex`); event handlers keep documents fresh. A dedicated engine (Meilisearch, Typesense) can replace the adapter later without touching callers.
