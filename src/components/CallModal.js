'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Icon from './icons.js';
import { Avatar } from './ui.js';
import { api, toast } from '@/lib/api.js';
import { fmtDuration } from '@/lib/format.js';

const ICE = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }] };

export default function CallModal({ info, me, t, lang, busRef, onClose, onEnded }) {
  // info: {callId, other, type, chatId, direction: 'in'|'out'}
  const [phase, setPhase] = useState(info.direction === 'in' ? 'ringing-in' : 'calling');
  const [muted, setMuted] = useState(false);
  const [camOff, setCamOff] = useState(info.type !== 'video');
  const [speaker, setSpeaker] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [remoteVideo, setRemoteVideo] = useState(false);
  const [swapped, setSwapped] = useState(false);
  const [endStatus, setEndStatus] = useState('');

  const pcRef = useRef(null);
  const localStreamRef = useRef(null);
  const localRef = useRef(null);
  const remoteRef = useRef(null);
  const phaseRef = useRef(phase);
  const pendingOfferRef = useRef(null);
  const lastSignalIdRef = useRef(0);
  const finishedRef = useRef(false);
  const ringAudioRef = useRef(null);
  const answeredAtRef = useRef(null);
  const facingRef = useRef('user');

  const other = info.other;
  const setPhaseBoth = (p) => { phaseRef.current = p; setPhase(p); };

  const sendSignal = useCallback(async (kind, data) => {
    try { await api(`/calls/${info.callId}/signal`, { method: 'POST', body: { kind, data } }); } catch {}
  }, [info.callId]);
  const setStatus = useCallback(async (status) => {
    try { await api(`/calls/${info.callId}/status`, { method: 'PATCH', body: { status } }); } catch {}
  }, [info.callId]);

  const stopRingtone = () => {
    if (ringAudioRef.current) { clearInterval(ringAudioRef.current); ringAudioRef.current = null; }
  };
  const startRingtone = useCallback(() => {
    stopRingtone();
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const beep = () => {
        if (finishedRef.current) return;
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.value = 440; o.type = 'sine';
        g.gain.setValueAtTime(0.0001, ctx.currentTime);
        g.gain.exponentialRampToValueAtTime(0.12, ctx.currentTime + 0.05);
        g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.7);
        o.connect(g).connect(ctx.destination);
        o.start(); o.stop(ctx.currentTime + 0.75);
      };
      beep();
      ringAudioRef.current = setInterval(beep, 2200);
    } catch {}
  }, []);

  const cleanup = useCallback(() => {
    stopRingtone();
    localStreamRef.current?.getTracks().forEach((x) => x.stop());
    localStreamRef.current = null;
    try { pcRef.current?.close(); } catch {}
    pcRef.current = null;
  }, []);

  const finish = useCallback((status) => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    stopRingtone();
    cleanup();
    setEndStatus(status);
    setPhaseBoth('ended');
    onEnded?.(status);
    setTimeout(() => onClose(), 1400);
  }, [cleanup, onClose, onEnded]);

  const makePc = useCallback(() => {
    const pc = new RTCPeerConnection(ICE);
    pc.ontrack = (e) => {
      setRemoteVideo(e.streams[0]?.getVideoTracks().length > 0);
      if (remoteRef.current) remoteRef.current.srcObject = e.streams[0];
    };
    pc.onicecandidate = (e) => { if (e.candidate) sendSignal('ice', e.candidate); };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected' && !answeredAtRef.current) {
        answeredAtRef.current = Date.now();
        setPhaseBoth('active');
      }
      if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
        // keep trying briefly; if still active phase, end after delay handled by user
      }
    };
    pcRef.current = pc;
    return pc;
  }, [sendSignal]);

  const getMedia = useCallback(async (withVideo) => {
    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
        video: withVideo ? { facingMode: facingRef.current, width: { ideal: 1280 }, height: { ideal: 720 } } : false,
      });
    } catch (e) {
      if (withVideo) {
        toast(t('cameraDenied'), 'videoOff');
        return navigator.mediaDevices.getUserMedia({ audio: true });
      }
      throw e;
    }
  }, [t]);

  const startOutgoing = useCallback(async () => {
    try {
      const stream = await getMedia(info.type === 'video');
      localStreamRef.current = stream;
      if (localRef.current) localRef.current.srcObject = stream;
      const pc = makePc();
      stream.getTracks().forEach((tr) => pc.addTrack(tr, stream));
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await sendSignal('offer', { sdp: pc.localDescription });
    } catch {
      toast(t('cameraDenied'), 'micOff');
      finish('ended');
    }
  }, [getMedia, info.type, makePc, sendSignal, t, finish]);

  const acceptIncoming = useCallback(async () => {
    stopRingtone();
    try {
      const stream = await getMedia(info.type === 'video');
      localStreamRef.current = stream;
      if (localRef.current) localRef.current.srcObject = stream;
      makePc();
      stream.getTracks().forEach((tr) => pcRef.current.addTrack(tr, stream));
      await setStatus('answered');
      answeredAtRef.current = Date.now();
      setPhaseBoth('active');
      const offer = pendingOfferRef.current;
      if (offer) {
        pendingOfferRef.current = null;
        await pcRef.current.setRemoteDescription(new RTCSessionDescription(offer));
        const answer = await pcRef.current.createAnswer();
        await pcRef.current.setLocalDescription(answer);
        await sendSignal('answer', { sdp: pcRef.current.localDescription });
      }
    } catch {
      toast(t('cameraDenied'), 'micOff');
      finish('rejected');
    }
  }, [getMedia, info.type, makePc, sendSignal, setStatus, t, finish]);

  const handleSignal = useCallback(async ({ kind, data, id }) => {
    if (id) lastSignalIdRef.current = Math.max(lastSignalIdRef.current, id);
    const pc = pcRef.current;
    try {
      if (kind === 'offer') {
        if (phaseRef.current === 'ringing-in' || !pc) { pendingOfferRef.current = data?.sdp; return; }
        await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        await sendSignal('answer', { sdp: pc.localDescription });
      } else if (kind === 'answer') {
        if (pc && pc.signalingState !== 'stable') await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
        if (!answeredAtRef.current) { answeredAtRef.current = Date.now(); setPhaseBoth('active'); setStatus('answered'); }
      } else if (kind === 'ice') {
        if (pc) await pc.addIceCandidate(new RTCIceCandidate(data)).catch(() => {});
      }
    } catch {}
  }, [sendSignal, setStatus]);

  useEffect(() => {
    busRef.current = {
      onSignal: handleSignal,
      onState: (call) => {
        if (call.status === 'ended' || call.status === 'rejected' || call.status === 'missed' || call.status === 'busy') {
          finish(call.status);
        }
      },
    };
    return () => { busRef.current = null; };
  }, [busRef, handleSignal, finish]);

  // init flows
  useEffect(() => {
    if (info.direction === 'out') { startOutgoing(); startRingtone(); }
    else startRingtone();
    return () => { stopRingtone(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // cleanup on unmount
  useEffect(() => () => { finishedRef.current = true; cleanup(); }, [cleanup]);

  // timer
  useEffect(() => {
    if (phase !== 'active') return;
    const id = setInterval(() => {
      if (answeredAtRef.current) setElapsed(Math.round((Date.now() - answeredAtRef.current) / 1000));
    }, 500);
    return () => clearInterval(id);
  }, [phase]);

  // polling fallback for signals
  useEffect(() => {
    if (phase === 'ended') return;
    const id = setInterval(async () => {
      try {
        const r = await api(`/calls/${info.callId}/signals?after=${lastSignalIdRef.current}`);
        for (const s of r.signals || []) {
          if (s.from !== me.id) handleSignal({ kind: s.kind, data: s.data, id: s.id });
          else lastSignalIdRef.current = Math.max(lastSignalIdRef.current, s.id);
        }
      } catch {}
    }, 2800);
    return () => clearInterval(id);
  }, [phase, info.callId, me.id, handleSignal]);

  async function toggleMute() {
    const st = localStreamRef.current;
    if (!st) return;
    const track = st.getAudioTracks()[0];
    if (track) { track.enabled = !track.enabled; setMuted(!track.enabled); }
  }
  async function toggleCam() {
    const st = localStreamRef.current;
    if (!st) return;
    const vt = st.getVideoTracks()[0];
    if (vt) { vt.enabled = !vt.enabled; setCamOff(!vt.enabled); return; }
    const ns = await getMedia(true).catch(() => null);
    if (ns) {
      localStreamRef.current = ns;
      if (localRef.current) localRef.current.srcObject = ns;
      const sender = pcRef.current?.getSenders().find((s) => s.track?.kind === 'video');
      const track = ns.getVideoTracks()[0];
      if (sender && track) await sender.replaceTrack(track);
      setCamOff(false);
    }
  }
  async function switchCamera() {
    facingRef.current = facingRef.current === 'user' ? 'environment' : 'user';
    const st = localStreamRef.current;
    if (!st) return;
    const old = st.getVideoTracks()[0];
    const ns = await getMedia(true).catch(() => null);
    if (!ns) return;
    const track = ns.getVideoTracks()[0];
    const sender = pcRef.current?.getSenders().find((s) => s.track?.kind === 'video');
    if (sender) await sender.replaceTrack(track);
    if (localRef.current) localRef.current.srcObject = ns;
    localStreamRef.current = ns;
    old?.stop();
  }
  async function toggleSpeaker() {
    const next = !speaker;
    setSpeaker(next);
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const out = devices.find((d) => d.kind === 'audiooutput');
      if (out && remoteRef.current?.setSinkId) await remoteRef.current.setSinkId(out.deviceId);
    } catch {}
  }
  async function endCall(status = 'ended') {
    if (status === 'ended') await setStatus('ended');
    else if (status === 'rejected') await setStatus('rejected');
    finish(status);
  }

  const active = phase === 'active' || phase === 'calling';
  return (
    <div className="call-screen">
      {info.type === 'video' && (
        <>
          <div className="call-remote">
            <video ref={remoteRef} autoPlay playsInline style={{ display: remoteVideo || phase === 'active' ? 'block' : 'none' }} />
          </div>
          <div className={'call-local' + (swapped ? ' swapped' : '')} onClick={() => setSwapped(!swapped)} style={{ cursor: 'pointer' }}>
            <video ref={localRef} autoPlay playsInline muted style={{ opacity: camOff ? 0.25 : 1 }} />
            {camOff && <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}><Icon name="videoOff" size={26} /></div>}
          </div>
        </>
      )}
      {info.type !== 'video' && <video ref={localRef} autoPlay playsInline muted style={{ display: 'none' }} />}
      {info.type === 'video' && !remoteVideo && phase !== 'ended' && (
        <div className="call-remote" style={{ display: 'grid', placeItems: 'center', pointerEvents: 'none' }}>
          <div />
        </div>
      )}
      {(info.type === 'voice' || !remoteVideo) && phase !== 'ended' && (
        <div className="call-center" style={info.type === 'video' && phase === 'active' ? { opacity: 0, pointerEvents: 'none' } : undefined}>
          <div className="call-avatar-anim">
            <Avatar user={other} size={118} />
          </div>
          <h2 style={{ margin: '0 0 4px', fontSize: 24 }}>{other?.name || ''}</h2>
          <div style={{ opacity: .85, fontWeight: 700 }}>
            {phase === 'ringing-in' ? `${t('incomingCall')} · ${info.type === 'video' ? t('videoCall') : t('voiceCall')}`
              : phase === 'calling' ? t('ringing')
              : phase === 'active' ? fmtDuration(elapsed, lang)
              : ''}
          </div>
        </div>
      )}
      {phase === 'ended' && (
        <div className="call-center">
          <h2>{endStatus === 'rejected' ? t('rejected') : endStatus === 'missed' ? t('missedCall') : t('endedCall')}</h2>
          <p style={{ opacity: .85 }}>{fmtDuration(elapsed, lang)}</p>
        </div>
      )}

      <div className="call-controls">
        {phase === 'ringing-in' ? (
          <>
            <div className="call-ctl">
              <button className="cir end" onClick={() => endCall('rejected')} aria-label={t('rejected')}><Icon name="phoneOff" size={28} style={{ transform: 'rotate(135deg)' }} /></button>
              <span>{t('rejected')}</span>
            </div>
            <div className="call-ctl">
              <button className="cir answer" onClick={acceptIncoming} aria-label={t('answered')}><Icon name="phone" size={30} /></button>
              <span>{t('answered')}</span>
            </div>
          </>
        ) : phase !== 'ended' && (
          <>
            <div className="call-ctl">
              <button className={'cir' + (muted ? ' off' : '')} onClick={toggleMute} aria-label="mute"><Icon name={muted ? 'micOff' : 'mic'} size={25} /></button>
              <span>{muted ? t('callMuted') : 'Mic'}</span>
            </div>
            {info.type === 'video' && (
              <>
                <div className="call-ctl">
                  <button className={'cir' + (camOff ? ' off' : '')} onClick={toggleCam} aria-label="camera"><Icon name={camOff ? 'videoOff' : 'video'} size={25} /></button>
                  <span>{camOff ? t('camOff') : 'Cam'}</span>
                </div>
                <div className="call-ctl">
                  <button className="cir" onClick={switchCamera} aria-label={t('switchCamera')}><Icon name="switchCam" size={24} /></button>
                  <span>{t('switchCamera')}</span>
                </div>
              </>
            )}
            <div className="call-ctl">
              <button className={'cir' + (speaker ? ' off' : '')} onClick={toggleSpeaker} aria-label={t('speaker')}><Icon name="volume" size={24} /></button>
              <span>{t('speaker')}</span>
            </div>
            <div className="call-ctl">
              <button className="cir end" onClick={() => endCall('ended')} aria-label={t('endCall')}><Icon name="phoneOff" size={28} style={{ transform: 'rotate(135deg)' }} /></button>
              <span>{t('endCall')}</span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
