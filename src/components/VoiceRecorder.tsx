import { useEffect, useRef, useState } from 'react';

// Запис короткої фрази з мікрофона (MediaRecorder). Голос потім слухають користувачі Pro.

const MAX_SECONDS = 20;

const PHRASES = [
  'Сьогодні чудова погода для паделу.',
  'Моя улюблена позиція на корті — ліворуч.',
  'Найкращий удар у паделі — це бандеха.',
  "Я завжди граю чесно і за своїм рівнем.",
  "Після гри ми з партнером завжди п'ємо каву.",
];

interface Props {
  name: string;
  onRecorded: (blob: Blob) => void;
}

export function VoiceRecorder({ name, onRecorded }: Props) {
  const [phrase] = useState(() => PHRASES[Math.floor(Math.random() * PHRASES.length)]);
  const [state, setState] = useState<'idle' | 'recording' | 'done'>('idle');
  const [seconds, setSeconds] = useState(0);
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const recRef = useRef<MediaRecorder | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      recRef.current?.stream.getTracks().forEach((t) => t.stop());
      if (url) URL.revokeObjectURL(url);
    },
    [url],
  );

  const start = async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'].find((m) => MediaRecorder.isTypeSupported(m));
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        if (timerRef.current) window.clearInterval(timerRef.current);
        const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
        if (url) URL.revokeObjectURL(url);
        setUrl(URL.createObjectURL(blob));
        setState('done');
        onRecorded(blob);
      };
      recRef.current = rec;
      rec.start();
      setSeconds(0);
      setState('recording');
      timerRef.current = window.setInterval(() => {
        setSeconds((s) => {
          if (s + 1 >= MAX_SECONDS) rec.state === 'recording' && rec.stop();
          return s + 1;
        });
      }, 1000);
    } catch (e) {
      setError(
        (e as DOMException).name === 'NotAllowedError'
          ? 'Доступ до мікрофона заборонено. Дозвольте його в налаштуваннях браузера.'
          : 'Не вдалося увімкнути мікрофон.',
      );
    }
  };

  const stop = () => recRef.current?.state === 'recording' && recRef.current.stop();

  return (
    <div className="voice">
      <p className="voice__script">
        «Привіт, мене звати <b>{spokenName(name) || '…'}</b>, я граю в падел … років. {phrase}»
      </p>
      <div className="row gap">
        {state !== 'recording' ? (
          <button type="button" className="btn" onClick={start}>
            🎙 {state === 'done' ? 'Перезаписати' : 'Записати голос'}
          </button>
        ) : (
          <button type="button" className="btn btn--rec" onClick={stop}>
            ⏹ Зупинити ({MAX_SECONDS - seconds} с)
          </button>
        )}
        {url && state === 'done' && <audio src={url} controls />}
      </div>
      {error && <p className="error small">{error}</p>}
    </div>
  );
}

/** «Петренко Іван» → «Іван Петренко»: у профілі спершу прізвище, а вголос природніше ім'я першим (PROFILE-NEW-12). */
function spokenName(name: string | null | undefined): string {
  const w = (name ?? '').trim().split(/\s+/).filter(Boolean);
  return w.length >= 2 ? [...w.slice(1), w[0]].join(' ') : w.join(' ');
}
