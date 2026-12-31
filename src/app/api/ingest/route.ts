import { NextResponse } from "next/server";
import { COLLECTION, connectWeaviate, ensureCollection, geminiEmbedding, hash, makePointId, splitIntoChunks } from "@/lib/rag";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request) {
  let client: Awaited<ReturnType<typeof connectWeaviate>> | undefined;
  try {
    const { text, title, source, workspaceId } = await request.json();
    if (typeof text !== "string" || text.trim().length < 20) return NextResponse.json({ error: "Add at least 20 characters of source text." }, { status: 400 });
    if (text.length > 200_000) return NextResponse.json({ error: "Each document is limited to 200,000 characters." }, { status: 413 });
    if (typeof workspaceId !== "string" || workspaceId.length < 20) return NextResponse.json({ error: "Invalid workspace. Refresh the page and retry." }, { status: 400 });
    const safeTitle = (typeof title === "string" && title.trim() ? title.trim() : "Untitled source").slice(0, 160);
    const safeSource = (typeof source === "string" && source.trim() ? source.trim() : safeTitle).slice(0, 200);
    const documentId = hash(`${workspaceId}:${safeSource}`);
    const version = hash(text.trim());
    const chunks = splitIntoChunks(text.trim(), safeTitle, safeSource);

    client = await connectWeaviate();
    await ensureCollection(client);
    const collection = client.collections.use(COLLECTION);
    const previous = await collection.query.fetchObjects({ filters: collection.filter.byProperty("documentId").equal(documentId), limit: 1000 });
    const previousById = new Set(previous.objects.map((object) => String(object.uuid)));
    const ids = new Set<string>();
    for (const chunk of chunks) {
      const id = makePointId(workspaceId, safeSource, chunk.position, version);
      ids.add(id);
      const vector = await geminiEmbedding(chunk.text, "RETRIEVAL_DOCUMENT");
      const object = { id, properties: { workspaceId, documentId, version, title: chunk.title, source: chunk.source, section: chunk.section, position: chunk.position, text: chunk.text }, vectors: vector };
      if (previousById.has(id)) await collection.data.replace(object);
      else await collection.data.insert(object);
    }
    for (const object of previous.objects) {
      const id = String(object.uuid);
      if (!ids.has(id)) await collection.data.deleteById(id);
    }
    return NextResponse.json({ chunks: chunks.length, title: safeTitle, tokens: chunks.reduce((sum, c) => sum + c.text.length / 4, 0) });
  } catch (error) {
    console.error("ingest_error", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not index this source." }, { status: 500 });
  } finally {
    client?.close();
  }
}
