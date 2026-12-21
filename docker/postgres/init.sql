-- Enable pgvector (semantic vector search) and pg_trgm (typo-tolerant text search)
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
