import { createHash } from "node:crypto";
import { encodingForModel } from "js-tiktoken";
import weaviate, { dataType, vectors } from "@weaviate/node";

export const CHUNK_TOKENS = 800;
export const CHUNK_OVERLAP = 100;
const encoder = encodingForModel("gpt-4o");

export type Chunk = { text: string; position: number; section: string; title: string; source: string };
export const COLLECTION = process.env.WEAVIATE_COLLECTION || "GroundworkGeminiChunk";

export async function connectWeaviate() {
  return weaviate.connectToWeaviateCloud(env("WEAVIATE_URL"), {
    authCredentials: new weaviate.ApiKey(env("WEAVIATE_API_KEY")),
    timeout: { init: 10, query: 30, insert: 60 },
  });
}

export async function ensureCollection(client: Awaited<ReturnType<typeof connectWeaviate>>) {
  if (await client.collections.exists(COLLECTION)) return;
  try {
    await client.collections.create({
      name: COLLECTION,
      vectorizers: vectors.selfProvided(),
      properties: [
        { name: "workspaceId", dataType: dataType.UUID },
        { name: "documentId", dataType: dataType.TEXT },
        { name: "version", dataType: dataType.TEXT },
        { name: "title", dataType: dataType.TEXT },
        { name: "source", dataType: dataType.TEXT },
        { name: "section", dataType: dataType.TEXT },
        { name: "position", dataType: dataType.INT },
        { name: "text", dataType: dataType.TEXT },
      ],
    });
  } catch (error) {
    // Concurrent first requests can race to create the same collection.
    if (!(await client.collections.exists(COLLECTION))) throw error;
  }
}

export function splitIntoChunks(text: string, title: string, source: string): Chunk[] {
  const tokens = encoder.encode(text);
  const chunks: Chunk[] = [];
  const step = CHUNK_TOKENS - CHUNK_OVERLAP;
  for (let start = 0; start < tokens.length; start += step) {
    const content = encoder.decode(tokens.slice(start, start + CHUNK_TOKENS)).trim();
    if (!content) continue;
    chunks.push({ text: content, position: chunks.length, title, source, section: `Chunk ${chunks.length + 1}` });
    if (start + CHUNK_TOKENS >= tokens.length) break;
  }
  return chunks;
}

export function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function makePointId(workspaceId: string, source: string, position: number, version: string): string {
  const hex = hash(`${workspaceId}:${source}:${position}:${version}`).slice(0, 32).split("");
  hex[12] = "5";
  hex[16] = ((parseInt(hex[16], 16) & 3) | 8).toString(16);
  const compact = hex.join("");
  return `${compact.slice(0, 8)}-${compact.slice(8, 12)}-${compact.slice(12, 16)}-${compact.slice(16, 20)}-${compact.slice(20)}`;
}

export function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Server is missing ${name}. Add it in the host environment variables.`);
  return value;
}

export async function geminiEmbedding(input: string, taskType: "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY"): Promise<number[]> {
  const response = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:embedContent", {
    method: "POST", headers: { "x-goog-api-key": env("GEMINI_API_KEY"), "Content-Type": "application/json" },
    body: JSON.stringify({ model: "models/gemini-embedding-001", content: { parts: [{ text: input }] }, taskType, outputDimensionality: 1536 }),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error?.message || `Embedding request failed (${response.status})`);
  const values = data.embedding?.values;
  if (!Array.isArray(values) || values.length !== 1536) throw new Error("Gemini returned an unexpected embedding vector.");
  return values as number[];
}

