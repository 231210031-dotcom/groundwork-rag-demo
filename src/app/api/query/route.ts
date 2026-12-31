import { NextResponse } from "next/server";
import { COLLECTION, connectWeaviate, ensureCollection, env, geminiEmbedding } from "@/lib/rag";

export const runtime = "nodejs";
export const maxDuration = 60;
type Passage = { text: string; title: string; source: string; section: string; position: number };

export async function POST(request: Request) {
  const started = Date.now();
  let client: Awaited<ReturnType<typeof connectWeaviate>> | undefined;
  try {
    const { question, workspaceId } = await request.json();
    if (typeof question !== "string" || question.trim().length < 3) return NextResponse.json({ error: "Enter a question with at least 3 characters." }, { status: 400 });
    if (typeof workspaceId !== "string" || workspaceId.length < 20) return NextResponse.json({ error: "Invalid workspace. Refresh and retry." }, { status: 400 });
    client = await connectWeaviate();
    await ensureCollection(client);
    const collection = client.collections.use(COLLECTION);
    const vector = await geminiEmbedding(question.trim(), "RETRIEVAL_QUERY");
    const search = await collection.query.nearVector(vector, {
      limit: 12,
      filters: collection.filter.byProperty("workspaceId").equal(workspaceId),
      returnMetadata: ["distance"],
    });
    const hits = search.objects.map((object) => ({
      payload: object.properties as Passage,
      distance: object.metadata?.distance ?? 2,
    }));
    if (!hits.length) return NextResponse.json({ answer: "I don’t have any indexed sources in this workspace yet. Add a source above, then ask again.", sources: [], timingMs: Date.now() - started, usage: { inputTokens: 0, outputTokens: 0, estimatedCost: 0 } });

    const rerankResponse = await fetch("https://api.cohere.com/v2/rerank", {
      method: "POST", headers: { Authorization: `Bearer ${env("COHERE_API_KEY")}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: "rerank-v3.5", query: question.trim(), documents: hits.map((h) => h.payload.text), top_n: 5 }),
    });
    const rerankData = await rerankResponse.json();
    if (!rerankResponse.ok) throw new Error(rerankData.message || `Cohere rerank failed (${rerankResponse.status})`);
    const selected = (rerankData.results || []).map((r: { index: number; relevance_score: number }) => ({ ...hits[r.index], relevance: r.relevance_score }));
    if (!selected.length || selected[0].relevance < 0.12) return NextResponse.json({ answer: "I couldn’t find enough relevant information in the indexed sources to answer that. Try asking about a topic covered by your sources.", sources: [], timingMs: Date.now() - started, usage: { inputTokens: 0, outputTokens: 0, estimatedCost: 0 } });

    const context = selected.map((h: { payload: Passage }, i: number) => `[${i + 1}] ${h.payload.title} — ${h.payload.section}\n${h.payload.text}`).join("\n\n");
    const prompt = `Answer the user's question using only the supplied source excerpts. Cite every factual claim with inline source numbers like [1]. Never invent a citation. If the excerpts do not support an answer, say so clearly.\n\nEXCERPTS:\n${context}\n\nQUESTION: ${question.trim()}`;
    const llmResponse = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${process.env.GEMINI_CHAT_MODEL || "gemini-3.5-flash-lite"}:generateContent`, {
      method: "POST", headers: { "x-goog-api-key": env("GEMINI_API_KEY"), "Content-Type": "application/json" },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: "You are a careful research assistant. Ground every factual claim in the provided excerpts and include inline citations." }] }, contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig: { temperature: 0.1, maxOutputTokens: 700 } }),
    });
    const llmData = await llmResponse.json();
    if (!llmResponse.ok) throw new Error(llmData.error?.message || `LLM request failed (${llmResponse.status})`);
    const answer = llmData.candidates?.[0]?.content?.parts?.map((part: { text?: string }) => part.text || "").join("").trim() || "I could not produce an answer from these sources.";
    const usage = llmData.usageMetadata || {};
    const inputTokens = usage.promptTokenCount || Math.ceil(prompt.length / 4);
    const outputTokens = usage.candidatesTokenCount || Math.ceil(answer.length / 4);
    // Approximate Gemini paid-tier rates; free-tier access has separate quotas. Excludes reranking and hosting.
    const estimatedCost = inputTokens * 0.0000003 + outputTokens * 0.0000025 + Math.ceil(question.length / 4) * 0.00000015;
    const sources = selected.map((h: { payload: Passage; relevance: number }, i: number) => ({ citation: i + 1, title: h.payload.title, source: h.payload.source, section: h.payload.section, text: h.payload.text, relevance: h.relevance }));
    return NextResponse.json({ answer, sources, timingMs: Date.now() - started, usage: { inputTokens, outputTokens, estimatedCost } });
  } catch (error) {
    console.error("query_error", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "The query failed. Please try again." }, { status: 500 });
  } finally {
    client?.close();
  }
}
