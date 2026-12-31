# Groundwork — answers with receipts

A small source-grounded RAG app. Paste text or upload a `.txt`/`.md` document, index it in a free Weaviate Cloud database, then ask a question. The answer is generated from reranked passages and includes inline `[n]` citations linked to displayed source excerpts.

## Architecture

```mermaid
flowchart LR
  U[Browser: paste or upload] --> I[Next.js ingest API]
  I --> C[800 token chunks / 100 overlap]
  C --> E[Gemini Embedding 001]
  E --> V[(Weaviate Cloud self-provided vector collection)]
  Q[Browser question] --> R[Next.js query API]
  R --> E
  E --> V
  V -->|top 12, workspace filter| RR[Cohere Rerank v3.5]
  RR -->|best 5 passages| L[Gemini 3.5 Flash-Lite]
  L --> A[Answer, inline citations, source excerpts]
```

## Index and retrieval configuration

| Setting | Value |
| --- | --- |
| Provider / collection | Weaviate Cloud / `GroundworkGeminiChunk` (override with `WEAVIATE_COLLECTION`) |
| Vector | 1536 dimensions, cosine distance |
| Embeddings | Google Gemini API `gemini-embedding-001`, retrieval document/query task types, 1536 output dimensions |
| Chunking | `js-tiktoken` (`gpt-4o` encoding), 800 tokens, 100 token overlap; final short chunk retained |
| Payload | `workspaceId`, `documentId`, `version`, `title`, `source`, `section`, `position`, `text` |
| Upsert | Deterministic UUID derived from workspace, source, content version, and chunk position. Objects are replaced on re-index; older versions of that source are deleted after new chunks are stored. |
| Retrieval | Weaviate vector similarity top 12 filtered by browser workspace UUID |
| Reranker | Cohere `rerank-v3.5`, top 5; skip generation if best score is below 0.12 |
| Answer model | Google Gemini API `gemini-3.5-flash-lite`, temperature 0.1; citation-grounding instructions and no-answer response |

The collection is created automatically on first ingest. The browser generates a random workspace UUID and sends it to the API; Weaviate filters retrieval by that ID. This is an anonymous demo workspace partition, not user authentication or a security boundary for sensitive data.

## Quick start

1. Create a free Weaviate Cloud database (no credit card required), a Gemini API key from Google AI Studio, and a Cohere API key.
2. Copy `.env.example` to `.env.local` and fill in the values.
3. Install and start: `npm install`, then `npm run dev`.
4. Open `http://localhost:3000`, add a source, and ask a question.

All provider calls run in Next.js server routes. Keep provider keys out of browser code and source control. The app uses the official `@weaviate/node` client; set the Vercel runtime to Node.js 22 or newer. The API accepts up to 200,000 characters per source. Text and Markdown uploads are parsed in the browser; PDF parsing is outside this demo's scope.

## Evaluation (small manual gold set)

| # | Question | Expected evidence / answer | Expected citation |
| --- | --- | --- | --- |
| 1 | What chunk size and overlap does Groundwork use? | 800 tokens with a 100 token overlap. | Chunking configuration source |
| 2 | Which embedding model and vector size are configured? | Gemini `gemini-embedding-001`, 1536 dimensions. | Embeddings and index configuration |
| 3 | How many candidates are initially retrieved? | 12 Weaviate candidates. | Retrieval configuration |
| 4 | Which reranker is used and how many passages reach the LLM? | Cohere `rerank-v3.5`; best 5 passages. | Reranker configuration |
| 5 | What happens when the sources don't support an answer? | The app says it could not find enough relevant information and asks the user to try a source-covered topic. | No-answer behavior |

Run the five questions against source text containing the corresponding facts. The expected success rate is 5/5 when those facts are indexed verbatim; this is a smoke-test gold set, not a broad quality benchmark. Precision/recall has not been measured on a labeled retrieval corpus. Relevant passages are surfaced by dense retrieval then reranked; the 0.12 cutoff is a simple heuristic and may need calibration for a real corpus.

## Hosting

Deploy this repository as a Next.js project on Vercel. Add the variables in `.env.example` to the host's server environment, then deploy. No keys are needed to render the first screen; indexing and querying require the provider keys and a reachable Weaviate database. `WEAVIATE_URL` is the REST Endpoint shown on the database dashboard. Create a Weaviate API key in the database's API Keys panel.

## Remarks

- Provider free-tier quotas and model availability can change. The displayed cost uses rough Gemini paid-tier token rates and excludes Cohere reranking and Weaviate Cloud hosting. Eligible Gemini API free-tier requests may have no token charge, subject to Google's quotas.
- Google's Gemini API free tier may use submitted content to improve Google products. Don't submit sensitive documents unless your account's terms and settings are appropriate for that data.
- Re-index sources after changing the embedding model. Vectors from different embedding models cannot be mixed in the same search space.
- Chunking uses the GPT-4o tokenizer for predictable token boundaries. Embedding costs and latency scale with the number of chunks; ingestion is sequential and intended for small candidate-sized documents.
- The anonymous local workspace ID keeps casual users' results separated but is not authentication. A production version should add identity, per-user authorization, quotas, and deletion controls.
- The five-question gold set covers configuration facts, not varied domain documents. Next steps: add file parsing for PDFs, batch embedding, a labeled retrieval evaluation set, and authenticated workspace management.

## Submission links

- Live URL: pending deployment and provider credentials.
- Public GitHub repository: pending repository URL / publication.
- Resume: add your resume URL here before submission.
