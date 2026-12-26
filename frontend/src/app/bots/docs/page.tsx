"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ArrowRight, BookOpen, Bot, Check, Copy, Play, Shield } from "lucide-react";
import { ZirraLogo } from "@/components/ZirraLogo";

const METHODS = [
  {
    name: "getMe",
    method: "GET / POST",
    desc: "دریافت اطلاعات کامل ربات و دستورهای ثبت‌شده.",
    sampleBody: "{}",
  },
  {
    name: "sendMessage",
    method: "POST",
    desc: "ارسال پیام متنی به کاربر، گروه یا کانال.",
    sampleBody: JSON.stringify({ chat_id: 1, text: "سلام از طرف ربات زیرا چت! 🚀" }, null, 2),
  },
  {
    name: "sendPoll",
    method: "POST",
    desc: "ارسال نظرسنجی تعاملی با نوار درصد زنده.",
    sampleBody: JSON.stringify(
      { chat_id: 2, question: "نظرتان درباره زیرا چت؟", options: ["عالی", "بسیار سریع"], is_anonymous: true },
      null,
      2
    ),
  },
  {
    name: "getUpdates",
    method: "GET / POST",
    desc: "دریافت آخرین پیام‌ها و آپدیت‌های ربات (Long Polling).",
    sampleBody: "{}",
  },
  {
    name: "setWebhook",
    method: "POST",
    desc: "ثبت آدرس Webhook HTTPS با امضای امنیتی HMAC-SHA256.",
    sampleBody: JSON.stringify({ url: "https://example.com/zirra-webhook" }, null, 2),
  },
  {
    name: "setMyCommands",
    method: "POST",
    desc: "تنظیم منوی دستورهای ربات.",
    sampleBody: JSON.stringify(
      { commands: [{ command: "start", description: "شروع" }, { command: "help", description: "راهنما" }] },
      null,
      2
    ),
  },
  {
    name: "getChat",
    method: "POST",
    desc: "دریافت مشخصات چت، گروه یا کانال.",
    sampleBody: JSON.stringify({ chat_id: 2 }, null, 2),
  },
];

export default function BotDocsPage() {
  const [token, setToken] = useState("");
  const [selectedMethod, setSelectedMethod] = useState("getMe");
  const [body, setBody] = useState("{}");
  const [result, setResult] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  async function runTest() {
    if (!token.trim()) {
      setResult(JSON.stringify({ ok: false, description: "ابتدا توکن ربات خود را از بخش ربات‌ساز وارد کنید." }, null, 2));
      return;
    }
    try {
      const resp = await fetch(`/bot${token.trim()}/${selectedMethod}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: body || "{}",
      });
      const json = await resp.json();
      setResult(JSON.stringify(json, null, 2));
    } catch (e: any) {
      setResult(JSON.stringify({ ok: false, error: e.message }, null, 2));
    }
  }

  const curlSnippet = `curl -X POST "https://zirra.ir/bot<BOT_TOKEN>/sendMessage" \\
  -H "Content-Type: application/json" \\
  -d '{"chat_id": 1, "text": "سلام از ربات زیرا چت!"}'`;

  return (
    <div className="min-h-screen bg-[var(--zirra-bg)] text-[var(--zirra-text)]">
      <header className="zirra-glass sticky top-0 z-20 border-b border-[var(--zirra-border)] px-4 py-3">
        <div className="mx-auto flex max-w-5xl items-center justify-between">
          <div className="flex items-center gap-3">
            <ZirraLogo size={36} />
            <div>
              <h1 className="flex items-center gap-1.5 text-sm font-bold">
                <BookOpen className="h-4 w-4 text-sky-600" /> مستندات رسمی ZirraBot API v1
              </h1>
              <p className="text-[11px] text-[var(--zirra-muted)]">راهنمای اتصال ربات‌های زیرا چت — zirra.ir</p>
            </div>
          </div>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--zirra-surface-2)] px-3 py-1.5 text-xs font-bold hover:bg-sky-50"
          >
            <ArrowRight className="h-4 w-4" /> بازگشت به پیام‌رسان
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6">
        <section className="rounded-3xl bg-gradient-to-l from-slate-900 via-sky-950 to-indigo-950 p-6 text-white shadow-xl">
          <div className="flex items-center gap-2 text-xs font-bold text-sky-300">
            <Bot className="h-4 w-4" /> BASE ENDPOINT
          </div>
          <div dir="ltr" className="mt-2 rounded-2xl bg-black/40 p-3 font-mono text-sm text-emerald-300">
            https://zirra.ir/bot&lt;YOUR_BOT_TOKEN&gt;/&lt;METHOD_NAME&gt;
          </div>
          <div className="mt-3 flex flex-wrap gap-3 text-[11px] text-slate-300">
            <span className="inline-flex items-center gap-1">
              <Shield className="h-3.5 w-3.5 text-emerald-400" /> امضای وبهوک: <code>X-Zirra-Bot-Signature (HMAC-SHA256)</code>
            </span>
          </div>
        </section>

        {/* Interactive API Tester */}
        <section className="rounded-3xl border border-[var(--zirra-border)] bg-[var(--zirra-surface)] p-5 shadow-sm">
          <h2 className="mb-3 flex items-center gap-2 text-base font-bold">
            <Play className="h-4 w-4 text-emerald-600" /> تستر زنده Bot API
          </h2>
          <div className="grid gap-3 md:grid-cols-2">
            <input
              dir="ltr"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="توکن ربات (مثلاً 1:abc...)"
              className="rounded-2xl border border-[var(--zirra-border)] bg-[var(--zirra-surface-2)] px-3.5 py-2.5 text-left font-mono text-xs outline-none focus:border-sky-500"
            />
            <select
              value={selectedMethod}
              onChange={(e) => {
                setSelectedMethod(e.target.value);
                const found = METHODS.find((m) => m.name === e.target.value);
                if (found) setBody(found.sampleBody);
              }}
              className="rounded-2xl border border-[var(--zirra-border)] bg-[var(--zirra-surface-2)] px-3.5 py-2.5 font-mono text-xs outline-none focus:border-sky-500"
            >
              {METHODS.map((m) => (
                <option key={m.name} value={m.name}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>
          <textarea
            dir="ltr"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={4}
            className="mt-3 w-full rounded-2xl border border-[var(--zirra-border)] bg-slate-950 p-3 text-left font-mono text-xs text-sky-200 outline-none"
          />
          <div className="mt-3 flex justify-end">
            <button
              onClick={runTest}
              className="inline-flex items-center gap-1.5 rounded-2xl bg-gradient-to-l from-emerald-600 to-sky-600 px-5 py-2.5 text-xs font-bold text-white shadow"
            >
              <Play className="h-3.5 w-3.5" /> اجرای درخواست
            </button>
          </div>
          {result && (
            <pre dir="ltr" className="mt-3 max-h-64 overflow-auto rounded-2xl bg-slate-950 p-4 text-left font-mono text-xs text-emerald-300">
              {result}
            </pre>
          )}
        </section>

        {/* Methods Grid */}
        <section className="grid gap-3 md:grid-cols-2">
          {METHODS.map((m) => (
            <div key={m.name} className="rounded-2xl border border-[var(--zirra-border)] bg-[var(--zirra-surface)] p-4 shadow-sm">
              <div className="flex items-center justify-between">
                <code dir="ltr" className="text-sm font-bold text-sky-600">
                  {m.name}
                </code>
                <span className="rounded-lg bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  {m.method}
                </span>
              </div>
              <p className="mt-1.5 text-xs text-[var(--zirra-muted)]">{m.desc}</p>
              <pre dir="ltr" className="mt-2 overflow-auto rounded-xl bg-[var(--zirra-surface-2)] p-2.5 text-left font-mono text-[10px]">
                {m.sampleBody}
              </pre>
            </div>
          ))}
        </section>

        {/* Sample cURL */}
        <section className="rounded-3xl border border-[var(--zirra-border)] bg-[var(--zirra-surface)] p-5">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-sm font-bold">نمونه درخواست سریع (cURL)</h3>
            <button
              onClick={() => {
                navigator.clipboard?.writeText(curlSnippet).catch(() => {});
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
              className="inline-flex items-center gap-1 rounded-xl bg-sky-50 px-3 py-1 text-xs font-bold text-sky-700"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? "کپی شد" : "کپی"}
            </button>
          </div>
          <pre dir="ltr" className="overflow-auto rounded-2xl bg-slate-950 p-4 text-left font-mono text-xs text-sky-200">
            {curlSnippet}
          </pre>
        </section>
      </main>
    </div>
  );
}
