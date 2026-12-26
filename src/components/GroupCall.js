'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Icon from './icons.js';
import { Avatar, toast } from './ui.js';
import { api } from '@/lib/api.js';

const RTC_CFG = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] };

// Group voice/video call: mesh WebRTC over room signals (polling + negotiation).
export default function GroupCall({ chat, me, t, lang, callType = 'voice', initialRoom = null, onClose }) {
  const [room, setRoom] = useState(initialRoom);
  const [members, setMembers] = useState([]);
  const [streams, setStreams] = useState({}); // userId -> MediaStream (remote)
  const [localStream, setLocalStream] = useState(null);
  const [muted, setMuted] = useState(false);
  const [camOn, setCamOn] = useState(callType === 'video');
  const [sharing, setSharing] = useState(false);
  const [ready, setReady] = useState(false);
  const [err, setErr] = useState('');

  const roomRef = useRef(initialRoom);
  const localRef = useRef(null);
  const pcsRef = useRef(new Map()); // userId -> {pc, joinedAt}
  const offeredRef = useRef(new Set());
  const lastSignalRef = useRef(0);
  const screenRef = useRef(null);
  const membersRef = useRef([]);
  const closedRef = useRef(false);

  const fa = lang === 'fa';

  const sendSignal = useCallback(async (toUserId, kind, data) => {
    const r = roomRef.current;
    if (!r) return;
    try { await api(`/rooms/${r.id}/signal`, { method: 'POST', body: { chatId: chat.id, toUserId, kind, data } }); } catch {}
  }, [chat.id]);

  const closePc = useCallback((uid) => {
    const e = pcsRef.current.get(uid);
    if (e) { try { e.pc.close(); } catch {} pcsRef.current.delete(uid); }
    offeredRef.current.delete(uid);
    setStreams((s) => { const n = { ...s }; delete n[uid]; return n; });
  }, []);

  const createPc = useCallback((other) => {
    const uid = other.user.id;
    if (pcsRef.current.has(uid)) return pcsRef.current.get(uid).pc;
    const pc = new RTCPeerConnection(RTC_CFG);
    pcsRef.current.set(uid, { pc, joinedAt: other.joinedAt || 0 });
    if (localRef.current) localRef.current.getTracks().forEach((tr) => pc.addTrack(tr, localRef.current));
    pc.ontrack = (ev) => {
      const st = ev.streams[0];
      if (st) setStreams((s) => ({ ...s, [uid]: st }));
    };
    pc.onicecandidate = (ev) => {
      if (ev.candidate) sendSignal(uid, 'candidate', { candidate: ev.candidate.toJSON() });
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') closePc(uid);
    };
    return pc;
  }, [closePc, sendSignal]);

  const maybeOffer = useCallback(async (other) => {
    const uid = other.user.id;
    if (uid === me.id || offeredRef.current.has(uid)) return;
    const mine = membersRef.current.find((m) => m.user.id === me.id);
    // Earlier joiner offers (prevents glare).
    if (mine && other.joinedAt && mine.joinedAt && mine.joinedAt > other.joinedAt) return;
    const pc = createPc(other);
    if (pc.signalingState !== 'stable') return;
    offeredRef.current.add(uid);
    try {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await sendSignal(uid, 'offer', { sdp: pc.localDescription });
    } catch { offeredRef.current.delete(uid); }
  }, [createPc, me.id, sendSignal]);

  const processSignal = useCallback(async (sig) => {
    const from = sig.fromUserId;
    if (!from || from === me.id) return;
    if (sig.toUserId && sig.toUserId !== me.id) return;
    const other = membersRef.current.find((m) => m.user.id === from) || { user: { id: from }, joinedAt: 0 };
    const pc = createPc(other);
    try {
      if (sig.kind === 'offer') {
        if (pc.signalingState === 'have-local-offer') {
          if (me.id < from) return; // impolite peer keeps its offer
          try { await pc.setLocalDescription({ type: 'rollback' }); } catch {}
        }
        await pc.setRemoteDescription(new RTCSessionDescription(sig.data.sdp));
        const ans = await pc.createAnswer();
        await pc.setLocalDescription(ans);
        await sendSignal(from, 'answer', { sdp: pc.localDescription });
      } else if (sig.kind === 'answer') {
        if (pc.signalingState === 'have-local-offer') await pc.setRemoteDescription(new RTCSessionDescription(sig.data.sdp));
      } else if (sig.kind === 'candidate') {
        if (sig.data.candidate) await pc.addIceCandidate(new RTCIceCandidate(sig.data.candidate)).catch(() => {});
      } else if (sig.kind === 'bye') {
        closePc(from);
      }
    } catch {}
  }, [createPc, closePc, me.id, sendSignal]);

  const poll = useCallback(async () => {
    const r = roomRef.current;
    if (!r || closedRef.current) return;
    try {
      const [mem, sig] = await Promise.all([
        api(`/rooms/${r.id}/members`),
        api(`/rooms/${r.id}/signals?after=${lastSignalRef.current}`),
      ]);
      const list = mem.members || [];
      membersRef.current = list;
      setMembers(list);
      // prune departed peers
      const ids = new Set(list.map((m) => m.user.id));
      for (const uid of [...pcsRef.current.keys()]) if (!ids.has(uid)) closePc(uid);
      for (const s of sig.signals || []) { lastSignalRef.current = Math.max(lastSignalRef.current, s.id); processSignal(s); }
      for (const m of list) maybeOffer(m);
    } catch {}
  }, [closePc, maybeOffer, processSignal]);

  // boot: join/create room + local media
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        let r = initialRoom;
        if (!r) {
          const created = await api('/rooms', { method: 'POST', body: { chatId: chat.id, type: callType } });
          r = created.room;
        } else {
          await api(`/rooms/${r.id}/join`, { method: 'POST', body: {} });
        }
        if (cancelled) return;
        roomRef.current = r;
        setRoom(r);
        let stream = null;
        try {
          stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: callType === 'video' });
        } catch {
          try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { /* join listen-only */ }
        }
        if (cancelled) { stream?.getTracks().forEach((x) => x.stop()); return; }
        localRef.current = stream;
        setLocalStream(stream);
        setReady(true);
        poll();
      } catch (e) {
        if (!cancelled) setErr(e.code || 'call_failed');
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!ready) return;
    const iv = setInterval(poll, 1500);
    return () => clearInterval(iv);
  }, [ready, poll]);

  const leave = useCallback(async () => {
    if (closedRef.current) return;
    closedRef.current = true;
    const r = roomRef.current;
    sendSignal(0, 'bye', {});
    if (r) { try { await api(`/rooms/${r.id}/leave`, { method: 'POST', body: { chatId: chat.id } }); } catch {} }
    for (const e of pcsRef.current.values()) { try { e.pc.close(); } catch {} }
    pcsRef.current.clear();
    localRef.current?.getTracks().forEach((x) => x.stop());
    screenRef.current?.getTracks().forEach((x) => x.stop());
    onClose?.();
  }, [chat.id, onClose, sendSignal]);

  useEffect(() => () => {
    // component unmount without explicit leave → best effort cleanup
    if (!closedRef.current) {
      closedRef.current = true;
      for (const e of pcsRef.current.values()) { try { e.pc.close(); } catch {} }
      localRef.current?.getTracks().forEach((x) => x.stop());
      screenRef.current?.getTracks().forEach((x) => x.stop());
    }
  }, []);

  async function toggleShare() {
    try {
      if (sharing) {
        // back to camera
        screenRef.current?.getTracks().forEach((x) => x.stop());
        screenRef.current = null;
        const camTrack = localRef.current?.getVideoTracks()[0];
        for (const { pc } of pcsRef.current.values()) {
          const sender = pc.getSenders().find((s) => s.track && s.track.kind === 'video');
          if (sender && camTrack) await sender.replaceTrack(camTrack);
        }
        setSharing(false);
      } else {
        const scr = await navigator.mediaDevices.getDisplayMedia({ video: true });
        screenRef.current = scr;
        const vTrack = scr.getVideoTracks()[0];
        vTrack.onended = () => toggleShare();
        for (const { pc } of pcsRef.current.values()) {
          const sender = pc.getSenders().find((s) => s.track && s.track.kind === 'video');
          if (sender) await sender.replaceTrack(vTrack);
          else if (localRef.current) { stream_add(pc, vTrack); }
        }
        setSharing(true);
        toast(fa ? 'اشتراک صفحه شروع شد' : 'Screen sharing started', 'check');
      }
    } catch { toast(fa ? 'اشتراک صفحه ناموفق بود' : 'Screen share failed', 'x'); }
  }
  function stream_add(pc, track) {
    try { pc.addTrack(track, new MediaStream([track])); } catch {}
  }

  function toggleMute() {
    const st = localRef.current?.getAudioTracks()[0];
    if (st) { st.enabled = !st.enabled; setMuted(!st.enabled); }
  }
  async function toggleCam() {
    const st = localRef.current?.getVideoTracks()[0];
    if (st) { st.enabled = !st.enabled; setCamOn(st.enabled); }
  }

  const tiles = [
    { user: me, stream: localStream, local: true },
    ...members.filter((m) => m.user.id !== me.id).map((m) => ({ user: m.user, stream: streams[m.user.id] || null })),
  ];

  return (
    <div className="gcall-overlay">
      <div className="gcall-head">
        <span className="gcall-dot" />
        <b>{chat.title || t('groupCall')}</b>
        <span style={{ color: 'var(--text2)', fontSize: 12.5 }}>{members.length} {fa ? 'عضو در تماس' : 'in call'}</span>
        <span style={{ flex: 1 }} />
        <button className="icon-btn" onClick={leave} aria-label={fa ? 'خروج' : 'Leave'}><Icon name="x" size={20} /></button>
      </div>

      {err ? (
        <div className="gcall-err">⚠️ {fa ? 'اتصال تماس برقرار نشد' : 'Could not join the call'} ({err})</div>
      ) : (
        <div className="gcall-grid">
          {tiles.map((tl) => (
            <div key={tl.user.id} className="gcall-tile">
              {tl.stream && (tl.local || true) ? (
                <VideoView stream={tl.stream} muted={tl.local} />
              ) : (
                <div className="gcall-avatar"><Avatar user={tl.user} size={72} /></div>
              )}
              <span className="gcall-name">{tl.local ? (fa ? 'شما' : 'You') : tl.user.name}</span>
            </div>
          ))}
          {tiles.length === 1 && <div className="gcall-wait">{fa ? 'منتظر پیوستن دیگران…' : 'Waiting for others to join…'}</div>}
        </div>
      )}

      <div className="gcall-controls">
        <button className={'gcall-btn' + (muted ? ' off' : '')} onClick={toggleMute} aria-label="mic"><Icon name={muted ? 'micOff' : 'mic'} size={22} /></button>
        {room?.type === 'video' && (
          <button className={'gcall-btn' + (!camOn ? ' off' : '')} onClick={toggleCam} aria-label="camera"><Icon name={camOn ? 'video' : 'videoOff'} size={22} /></button>
        )}
        <button className={'gcall-btn' + (sharing ? ' active' : '')} onClick={toggleShare} aria-label={t('screenShare')}><Icon name="screen" size={22} /></button>
        <button className="gcall-btn hangup" onClick={leave} aria-label={t('endCall')}><Icon name="phoneOff" size={22} /></button>
      </div>
    </div>
  );
}

function VideoView({ stream, muted }) {
  const ref = useRef(null);
  useEffect(() => { if (ref.current && stream) ref.current.srcObject = stream; }, [stream]);
  return <video ref={ref} autoPlay playsInline muted={muted} className="gcall-video" />;
}
