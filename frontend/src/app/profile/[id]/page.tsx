"use client";

import React, { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { ArrowRight, Loader2 } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { User } from "@/lib/types";
import { ProfilePanel } from "@/components/ProfilePanel";

export default function ProfilePage() {
  const params = useParams();
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const id = String(params?.id || "me");

  useEffect(() => {
    apiFetch<{ user: User }>(`/api/v1/users/${encodeURIComponent(id)}`)
      .then((res) => setUser(res.user))
      .catch((e) => setErr(e.message || "کاربر پیدا نشد."));
  }, [id]);

  if (err) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[var(--zirra-bg)] p-6 text-center">
        <p className="text-sm font-semibold text-rose-600">{err}</p>
        <button
          onClick={() => router.back()}
          className="inline-flex items-center gap-2 rounded-2xl bg-sky-600 px-5 py-2.5 text-sm font-bold text-white"
        >
          <ArrowRight className="h-4 w-4" /> بازگشت
        </button>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--zirra-bg)]">
        <Loader2 className="h-8 w-8 animate-spin text-sky-600" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--zirra-bg)]">
      <ProfilePanel
        user={user}
        isStandalonePage
        onBack={() => {
          if (typeof window !== "undefined" && window.history.length > 1) router.back();
          else router.push("/");
        }}
      />
    </div>
  );
}
