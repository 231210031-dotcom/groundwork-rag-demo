"use client";

import { useEffect, useState } from "react";
import styles from "./page.module.css";

type Source = { citation: number; title: string; source: string; section: string; text: string; relevance: number };
type Result = { answer: string; sources: Source[]; timingMs: number; usage: { inputTokens: number; outputTokens: number; estimatedCost: number } };

function getWorkspaceId() {
  let id = localStorage.getItem("grounded-rag-workspace");
  if (!id) { id = crypto.randomUUID(); localStorage.setItem("grounded-rag-workspace", id); }
  return id;
}

export default function Home() {
  const [workspaceId, setWorkspaceId] = useState("");
  const [text, setText] = useState("");
  const [title, setTitle] = useState("");
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  useEffect(() => setWorkspaceId(getWorkspaceId()), []);

  async function ingest() {
    if (!text.trim() || !workspaceId) return;
    setBusy("index"); setNotice("");
    try {
      const response = await fetch("/api/ingest", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, title, source: title || "Pasted text", workspaceId }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Indexing failed");
      setNotice(`Indexed ${data.chunks} chunk${data.chunks === 1 ? "" : "s"} from “${data.title}”.`);
      setText(""); setTitle("");
    } catch (error) { setNotice(error instanceof Error ? error.message : "Indexing failed"); }
    finally { setBusy(""); }
  }

  async function ask() {
    if (!question.trim() || !workspaceId) return;
    setBusy("query"); setNotice(""); setResult(null);
    try {
      const response = await fetch("/api/query", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ question, workspaceId }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Query failed");
      setResult(data);
    } catch (error) { setNotice(error instanceof Error ? error.message : "Query failed"); }
    finally { setBusy(""); }
  }

  async function readFile(file?: File) {
    if (!file) return;
    if (!/\.(txt|md|markdown)$/i.test(file.name)) { setNotice("For this demo, upload a .txt or .md file."); return; }
    setTitle(file.name.replace(/\.[^.]+$/, "")); setText(await file.text()); setNotice(`Loaded ${file.name}. Review the text, then index it.`);
  }

  return <main className={styles.shell}>
    <header className={styles.top}><a className={styles.brand} href="#"><span className={styles.mark}>G</span> Groundwork</a><span className={styles.tag}>SOURCE GROUNDED ANSWERS</span></header>
    <section className={styles.hero}><div className={styles.kicker}><span /> PRIVATE RESEARCH WORKSPACE</div><h1>Answers with<br/><em>receipts.</em></h1><p className={styles.intro}>Bring your own notes and documents. Ask a question, then follow every answer back to its source.</p></section>
    <div className={styles.layout}>
      <section className={styles.panel}><div className={styles.panelHead}><div><div className={styles.step}>01 / YOUR KNOWLEDGE</div><h2>Add a source</h2></div><span className={styles.smallBadge}>TEXT · MD</span></div>
        <label className={styles.label} htmlFor="title">Source title</label><input id="title" className={styles.input} placeholder="e.g. Product handbook" value={title} onChange={e => setTitle(e.target.value)} />
        <label className={styles.label} htmlFor="sourceText">Paste text</label><textarea id="sourceText" className={styles.textarea} placeholder="Paste an article, notes, or a document excerpt here…" value={text} onChange={e => setText(e.target.value)} />
        <div className={styles.sourceActions}><label className={styles.upload}>↑ <span>Choose .txt or .md</span><input type="file" accept=".txt,.md,.markdown,text/plain,text/markdown" onChange={e => readFile(e.target.files?.[0])} /></label><span className={styles.muted}>{text.length.toLocaleString()} chars</span></div>
        <button className={styles.primary} disabled={busy !== "" || text.trim().length < 20} onClick={ingest}>{busy === "index" ? <><i className={styles.spin}/> Embedding & indexing…</> : "Index this source  ↗"}</button>
        <p className={styles.hint}>Your sources stay in a private workspace key in this browser.</p>
      </section>

      <section className={`${styles.panel} ${styles.queryPanel}`}><div className={styles.panelHead}><div><div className={styles.step}>02 / ASK YOUR SOURCES</div><h2>What do you need?</h2></div><span className={styles.live}><span/> RAG ONLINE</span></div>
        <label className={styles.label} htmlFor="question">Your question</label><textarea id="question" className={`${styles.textarea} ${styles.question}`} placeholder="Ask a specific question about the sources you added…" value={question} onChange={e => setQuestion(e.target.value)} onKeyDown={e => { if ((e.ctrlKey || e.metaKey) && e.key === "Enter") ask(); }} />
        <div className={styles.askFoot}><span className={styles.muted}>⌘ Enter to ask</span><button className={styles.primary} disabled={busy !== "" || question.trim().length < 3} onClick={ask}>{busy === "query" ? <><i className={styles.spin}/> Searching…</> : "Find an answer  ↗"}</button></div>
        {notice && <div className={styles.notice} role="status">{notice}</div>}
        {result && <div className={styles.answer}><div className={styles.answerTop}><span className={styles.answerLabel}>✳ GROUNDED RESPONSE</span><span className={styles.muted}>{result.timingMs} ms</span></div><p className={styles.answerText}>{result.answer}</p>
          {result.sources.length > 0 && <><div className={styles.sourcesHead}><span>REFERENCED SOURCES</span><span>{result.sources.length} passages</span></div><div className={styles.sources}>{result.sources.map(s => <article className={styles.source} key={s.citation}><span className={styles.cite}>[{s.citation}]</span><div><div className={styles.sourceTitle}>{s.title}<span>{s.section}</span></div><p>{s.text}</p></div></article>)}</div></>}
          <div className={styles.metrics}><span>INPUT <b>{result.usage.inputTokens}</b> tokens</span><span>OUTPUT <b>{result.usage.outputTokens}</b> tokens</span><span>EST. COST <b>${result.usage.estimatedCost.toFixed(5)}</b></span></div>
        </div>}
      </section>
    </div>
    <footer className={styles.footer}><span>GROUNDWORK <i>·</i> GROUNDED GENERATION</span><span>Bring sources. Leave with clarity.</span></footer>
  </main>;
}
