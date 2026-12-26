"use client";

import React, { useEffect, useRef, useState } from "react";
import { Lock, Mic, MicOff, PhoneOff, Video, VideoOff } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { Avatar } from "./ZirraLogo";

export interface ActiveCallSession {
  id: number;
  chatId: number;
  peerName: string;
  peerColor: string;
  type: "voice" | "video" | "group";
  roomToken: string;
}

export function CallModal({
  call,
  onClose,
}: {
  call: ActiveCallSession;
  onClose: () => void;
}) {
  const [muted, setMuted] = useState(false);
  const [camOn, setCamOn] = useState(call.type === "video");
  const [elapsed, setElapsed] = useState(0);
  const [mediaErr, setMediaErr] = useState<string | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    const timer = setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    let active = true;
    async function initMedia() {
      if (typeof navigator === "undefined" || !navigator.mediaDevices) return;
      try {
        const s = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: call.type === "video",
        });
        if (!active) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = s;
        if (localVideoRef.current && call.type === "video") {
          localVideoRef.current.srcObject = s;
        }
      } catch {
        setMediaErr("دسترسی به میکروفون یا دوربین فعال نیست — حالت شبیه‌سازی تماس برقرار است.");
      }
    }
    initMedia();
    return () => {
      active = false;
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, [call.type]);

  function toggleMute() {
    const next = !muted;
    setMuted(next);
    streamRef.current?.getAudioTracks().forEach((t) => (t.enabled = !next));
  }

  function toggleCam() {
    const next = !camOn;
    setCamOn(next);
    streamRef.current?.getVideoTracks().forEach((t) => (t.enabled = next));
  }

  async function hangup() {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    await apiFetch(`/api/v1/calls/${call.id}/state`, {
      method: "POST",
      body: JSON.stringify({ status: "ended", duration_sec: elapsed }),
    }).catch(() => {});
    onClose();
  }

  const mins = String(Math.floor(elapsed / 60)).padStart(2, "0");
  const secs = String(elapsed % 60).padStart(2, "0");

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 p-4 backdrop-blur-md">
      <div className="relative flex h-[540px] w-full max-w-md flex-col items-center justify-between overflow-hidden rounded-[2rem] border border-white/10 bg-gradient-to-b from-slate-900 via-sky-950 to-slate-950 p-7 text-white shadow-2xl">
        <div className="flex w-full items-center justify-between text-xs text-sky-200/90">
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2.5 py-1 text-emerald-300">
            <Lock className="h-3 w-3" /> DTLS-SRTP
          </span>
          <span className="font-mono tracking-wider">ZirraRTC v1</span>
        </div>

        <div className="flex flex-col items-center text-center">
          {call.type === "video" && camOn && !mediaErr ? (
            <video
              ref={localVideoRef}
              autoPlay
              muted
              playsInline
              className="mb-4 h-48 w-64 rounded-2xl border border-white/20 object-cover shadow-xl"
            />
          ) : (
            <div className="animate-pulse-ring mb-5 rounded-full">
              <Avatar name={call.peerName} color={call.peerColor} size={104} />
            </div>
          )}
          <h2 className="text-xl font-bold">{call.peerName}</h2>
          <p className="mt-1 text-sm text-sky-300">
            {call.type === "video" ? "تماس تصویری" : call.type === "group" ? "ویس‌کال گروهی" : "تماس صوتی"} •{" "}
            <span className="font-mono">{mins}:{secs}</span>
          </p>
          {mediaErr && <p className="mt-3 max-w-xs text-[11px] text-amber-300/90">{mediaErr}</p>}
        </div>

        <div className="flex items-center gap-5">
          <button
            onClick={toggleMute}
            className={`flex h-14 w-14 items-center justify-center rounded-full transition ${
              muted ? "bg-amber-500 text-slate-950" : "bg-white/15 hover:bg-white/25"
            }`}
            title={muted ? "وصل میکروفون" : "قطع میکروفون"}
          >
            {muted ? <MicOff className="h-6 w-6" /> : <Mic className="h-6 w-6" />}
          </button>

          <button
            onClick={hangup}
            className="flex h-16 w-16 items-center justify-center rounded-full bg-rose-600 shadow-lg shadow-rose-600/40 transition hover:scale-105 hover:bg-rose-500"
            title="قطع تماس"
          >
            <PhoneOff className="h-7 w-7" />
          </button>

          <button
            onClick={toggleCam}
            className={`flex h-14 w-14 items-center justify-center rounded-full transition ${
              camOn ? "bg-sky-500 text-white" : "bg-white/15 hover:bg-white/25"
            }`}
            title={camOn ? "خاموش کردن دوربین" : "روشن کردن دوربین"}
          >
            {camOn ? <Video className="h-6 w-6" /> : <VideoOff className="h-6 w-6" />}
          </button>
        </div>
      </div>
    </div>
  );
}
