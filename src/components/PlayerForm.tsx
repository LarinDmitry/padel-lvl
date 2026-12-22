import { DEFAULT_REGION, REGIONS } from '../lib/regions';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  adminPlayerLinks,
  ownPlayerLinks,
  createPlayer,
  deleteOwnPhoto,
  getMySelfSkills,
  playerByTelegram,
  saveLinks,
  setMySkills,
  syncPlayer,
  updatePlayer,
  uploadCardSource,
  uploadPhoto,
  uploadVoice,
} from '../lib/api';
import { href } from '../lib/router';
import { emptySkills, hasAnySkill, missingSkills, type Skills } from '../lib/skills';
import { SkillsEditor } from './SkillsEditor';
import { useAuth } from '../lib/auth';
import { normalizeDropballUrl } from '../lib/dropball';
import { parseNum } from '../lib/format';
import { LEVELS } from '../lib/levels';
import { normalizeTelegram } from '../lib/telegram';
import type { Gender, Player, PlayerPro } from '../lib/types';
import { CameraCapture } from './CameraCapture';
import { Modal } from './Modal';
import { PhotoCropper } from './PhotoCropper';
import { RankedinPicker } from './RankedinPicker';
import { VoiceRecorder } from './VoiceRecorder';
import { FULL_NAME_MAX, fullNameProblem, normalizeName, surnameFirst } from '../lib/names';

interface Props {
  /** Гравець, якого редагують; без нього — створення. */
  player?: Player;
  /** Pro-дані гравця, якого редагують, якщо користувачу їх видно. */
  pro?: PlayerPro | null;
  /** Самореєстрація: Telegram береться зі входу, доступні самооцінка й голос. */
  self?: boolean;
  onClose: () => void;
  onSaved: (player: Player) => void;
}

export function PlayerForm({ player, pro, self, onClose, onSaved }: Props) {
  const { profile, session, refresh, isAdmin } = useAuth();
  const isOwner = !!player && player.owner_id === session?.user.id;
  const selfMode = self || isOwner;
  const [touch] = useState(() => typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches);
  // Без Pro поточні посилання беремо окремо: адмін — через RPC, власник — зі свого рядка player_pro,
  // автор незатребуваного профілю їх не бачить (null): база однаково дописує лише порожні поля.
  const [adminLinks, setAdminLinks] = useState<Pick<PlayerPro, 'rankedin_id' | 'dropball_url' | 'racketid_rating' | 'pado_elo'> | null | undefined>(
    undefined,
  );
  const linksBase = pro ?? adminLinks ?? null;
  // Посилання можна задати під час створення; під час правки — лише якщо поточні значення відомі (інакше затремо їх порожніми).
  const canEditLinks = !player || pro != null || adminLinks !== undefined;

  const [form, setForm] = useState({
    full_name: player?.full_name ?? (self && profile?.display_name ? surnameFirst(profile.display_name) : ''),
    telegram: player ? `@${player.telegram}` : self && profile ? `@${profile.telegram}` : '',
    // новий гравець — Київ за замовчуванням (поки майже всі звідти)
    city: player ? (player.city ?? '') : DEFAULT_REGION,
    gender: (player?.gender ?? '') as Gender | '',
    country: player?.country ?? 'UA',
    self_level: player?.self_level?.toString() ?? '',
    rankedin_id: pro?.rankedin_id ?? null,
    racketid_rating: pro?.racketid_rating?.toString() ?? '',
    pado_elo: pro?.pado_elo?.toString() ?? '',
    dropball_url: pro?.dropball_url ?? '',
  });
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((f) => ({ ...f, [key]: value }));

  const [photoBlob, setPhotoBlob] = useState<Blob | null>(null);
  // ширший кадр того самого фото — для вирізання фону під картку гравця
  const [cardSrcBlob, setCardSrcBlob] = useState<Blob | null>(null);
  const [cropSource, setCropSource] = useState<Blob | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [voiceBlob, setVoiceBlob] = useState<Blob | null>(null);
  const [skills, setSkills] = useState<Skills>(emptySkills());
  const [skillsTouched, setSkillsTouched] = useState(false);
  useEffect(() => {
    if (player && isOwner)
      getMySelfSkills(player.id).then((s) => {
        if (s) setSkills({ attack: s.attack, defense: s.defense, technique: s.technique, tactics: s.tactics, speed: s.speed, mental: s.mental });
      });
  }, [player, isOwner]);

  useEffect(() => {
    if (!player || pro) return;
    const uid = session?.user.id;
    const load = isAdmin
      ? adminPlayerLinks(player.id)
      : isOwner
        ? ownPlayerLinks(player.id)
        : !player.owner_id && uid && player.created_by === uid
          ? adminPlayerLinks(player.id) // автор гравця без власника (PROFILE-EDIT-01): бачить, що вже вказано
          : null;
    if (!load) return;
    load
      .then((l) => {
        setAdminLinks(l);
        if (l)
          setForm((f) => ({
            ...f,
            rankedin_id: l.rankedin_id ?? null,
            racketid_rating: l.racketid_rating?.toString() ?? '',
            pado_elo: l.pado_elo?.toString() ?? '',
            dropball_url: l.dropball_url ?? '',
          }));
      })
      .catch(() => setAdminLinks(undefined));
  }, [player, pro, isAdmin, isOwner, session]);

  // Один гравець на Telegram-нік: перевіряємо, поки вводять нік нового гравця.
  const [dupe, setDupe] = useState<{ id: string; full_name: string } | null>(null);
  const tgNick = normalizeTelegram(form.telegram);
  useEffect(() => {
    setDupe(null);
    if (!tgNick || (player && player.telegram === tgNick)) return;
    const t = setTimeout(() => {
      playerByTelegram(tgNick).then((p) => setDupe(p && p.id !== player?.id ? p : null));
    }, 350);
    return () => clearTimeout(t);
  }, [tgNick, player]);
  const [consent, setConsent] = useState(!!player);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const created = useRef<Player | null>(null);

  const photoPreview = useMemo(() => (photoBlob ? URL.createObjectURL(photoBlob) : player?.photo_url || null), [photoBlob, player?.photo_url]);
  useEffect(
    () => () => {
      if (photoBlob && photoPreview) URL.revokeObjectURL(photoPreview);
    },
    [photoBlob, photoPreview],
  );

  const tg = normalizeTelegram(form.telegram);
  // Після створення змінюються лише прізвище та ім'я, фото, місто, стать і самооцінка. Telegram — ні,
  // зовнішні рейтинги можна лише дописати (заповнені не змінюються), голос записується один раз.
  // Адміністратор може правити все. Ті самі правила перевіряє база.
  const editing = !!player && !isAdmin;
  const telegramLocked = selfMode || editing;
  const voiceLocked = !!pro?.voice_path;
  const lock = {
    rankedin: editing && !!linksBase?.rankedin_id,
    racketid: editing && linksBase?.racketid_rating != null,
    pado: editing && linksBase?.pado_elo != null,
    dropball: editing && !!linksBase?.dropball_url,
  };
  const lockTitle = 'Уже вказано, змінити не можна';

  // підказка про помилку застаріває, щойно користувач щось виправив
  useEffect(() => setError(null), [form, skills, photoBlob]);

  // Фото з буфера обміну: Ctrl+V зі скриншотом / скопійованим зображенням одразу відкриває обрізку.
  // Текст у поля вставляється як звичайно — перехоплюємо лише зображення.
  const photoStep = !cropSource && !cameraOpen;
  const [pasteError, setPasteError] = useState<string | null>(null);
  useEffect(() => {
    if (!photoStep) return;
    const onPaste = (e: ClipboardEvent) => {
      const img = [...(e.clipboardData?.items ?? [])].find((i) => i.kind === 'file' && i.type.startsWith('image/'));
      const file = img?.getAsFile();
      if (!file) return;
      e.preventDefault();
      setPasteError(null);
      setCropSource(file);
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, [photoStep]);

  const canReadClipboard = typeof navigator !== 'undefined' && typeof navigator.clipboard?.read === 'function';
  const pasteFromClipboard = async () => {
    setPasteError(null);
    try {
      for (const item of await navigator.clipboard.read()) {
        const type = item.types.find((t) => t.startsWith('image/'));
        if (type) {
          setCropSource(await item.getType(type));
          return;
        }
      }
      setPasteError('У буфері обміну немає зображення: скопіюйте фото або зробіть скриншот і спробуйте ще раз.');
    } catch {
      setPasteError('Браузер не дав прочитати буфер обміну. Натисніть Ctrl+V (на Mac — ⌘V) на цій сторінці.');
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const nameProblem = fullNameProblem(form.full_name);
    if (nameProblem) return setError(nameProblem);
    if (!tg) return setError('Вкажіть Telegram: @username або посилання t.me/…');
    if (dupe && dupe.id !== created.current?.id) return setError(`Гравець @${tg} уже є в базі`);
    if (skillsTouched && hasAnySkill(skills) && missingSkills(skills) > 0)
      return setError(`Оцініть усі шість навичок (залишилось ${missingSkills(skills)}) або приберіть оцінки`);
    if (!photoBlob && !player?.photo_url) return setError('Без фото додати гравця не можна');
    if (selfMode && !consent) return setError('Потрібна згода на зберігання фото та голосу');
    const dropballUrl = form.dropball_url.trim() ? normalizeDropballUrl(form.dropball_url) : null;
    if (form.dropball_url.trim() && !dropballUrl) return setError('DropBall: потрібне посилання на кшталт https://dropball.app/player/…');
    // перевіряємо рейтинги до збереження: інакше гравець уже створений, а посилання не збережуться (PROFILE-NEW-01)
    const racketid = parseNum(form.racketid_rating);
    const pado = parseNum(form.pado_elo);
    if (form.racketid_rating.trim() && (racketid == null || racketid <= 0 || racketid >= 100000))
      return setError('Racket ID: вкажіть рейтинг числом, наприклад 1767');
    if (form.pado_elo.trim() && (pado == null || pado <= 0 || pado >= 100000)) return setError('PADO: вкажіть ELO числом, наприклад 1392');

    setSaving(true);
    try {
      // повторна спроба після часткової помилки: фото вже завантажене разом зі створеним гравцем
      const reuse = !player && created.current != null;
      const photo_url = reuse ? created.current!.photo_url : photoBlob ? await uploadPhoto(photoBlob) : player!.photo_url;
      const data = {
        full_name: normalizeName(form.full_name),
        telegram: tg,
        photo_url,
        city: form.city.trim() || null,
        gender: form.gender || null,
        country: form.country || 'UA',
        self_level: selfMode && form.self_level ? Number(form.self_level) : selfMode ? null : (player?.self_level ?? null),
      };
      // якщо гравця вже створено попередньою спробою, а далі щось не вдалося — оновлюємо його, а не створюємо вдруге
      const existing = player ?? created.current;
      const saved = existing ? await updatePlayer(existing.id, data) : await createPlayer(data);
      if (!player) created.current = saved;
      if (photoBlob && player?.photo_url && player.photo_url !== photo_url) await deleteOwnPhoto(player.photo_url).catch((e) => console.warn(e)); // не блокуємо збереження
      // фон для картки вирізається заздалегідь (GitHub Actions) — у фоні, збереження профілю на нього не чекає (PROFILE-NEW-06)
      if (photoBlob && cardSrcBlob && !reuse) void uploadCardSource(saved.id, cardSrcBlob).catch((e) => console.warn(e));

      // далі незалежні кроки — паралельно, а рейтинги із зовнішніх сервісів підтягуються у фоні
      const steps: Promise<unknown>[] = [];
      if (canEditLinks) {
        const links = {
          rankedin_id: form.rankedin_id,
          dropball_url: dropballUrl,
          racketid_rating: parseNum(form.racketid_rating),
          pado_elo: parseNum(form.pado_elo) == null ? null : Math.round(parseNum(form.pado_elo)!),
        };
        const base = linksBase;
        const changed =
          !base ||
          links.rankedin_id !== base.rankedin_id ||
          links.dropball_url !== base.dropball_url ||
          links.racketid_rating !== (base.racketid_rating == null ? null : Number(base.racketid_rating)) ||
          links.pado_elo !== base.pado_elo;
        const hasAny = Object.values(links).some((v) => v != null);
        if (changed && (hasAny || base)) {
          steps.push(
            saveLinks(saved.id, links).then(() => {
              if (links.rankedin_id || links.dropball_url) void syncPlayer(saved.id, true).catch(() => []);
            }),
          );
        }
      }

      if (voiceBlob && saved.owner_id === session?.user.id) steps.push(uploadVoice(saved.id, voiceBlob));
      if (skillsTouched && saved.owner_id === session?.user.id) steps.push(setMySkills(skills));
      await Promise.all(steps);
      if (selfMode) await refresh();
      onSaved(saved);
    } catch (err) {
      const msg = (err as Error).message;
      setError(created.current ? `Профіль створено, але не все збереглося: ${msg}. Виправте й натисніть ще раз.` : msg);
    } finally {
      setSaving(false);
    }
  };

  // свій профіль — «Мій профіль», а не «Редагувати гравця» (PROFILE-EDIT-10)
  const title = player ? (isOwner ? 'Мій профіль' : 'Редагувати гравця') : self ? 'Мій профіль гравця' : 'Додати гравця';

  return (
    <Modal title={title} onClose={onClose} wide>
      {cropSource ? (
        <PhotoCropper
          source={cropSource}
          onCancel={() => setCropSource(null)}
          onDone={(b, src) => {
            setPhotoBlob(b);
            setCardSrcBlob(src);
            setCropSource(null);
          }}
        />
      ) : cameraOpen ? (
        <CameraCapture
          onCancel={() => setCameraOpen(false)}
          onCapture={(b) => {
            setCameraOpen(false);
            setCropSource(b);
          }}
        />
      ) : (
        <form className="form" onSubmit={submit}>
          {!player && !self && (
            <p className="hint">
              Ви додаєте іншого гравця. Коли він сам увійде через Telegram з цим @username, профіль перейде до нього, і він зможе
              вказати самооцінку та записати голос.
            </p>
          )}
          <section className="form__photo">
            <div className="photo-slot">{photoPreview ? <img src={photoPreview} alt="" /> : <span>Немає фото</span>}</div>
            <div className="stack">
              <button type="button" className="btn btn--primary" onClick={() => setCameraOpen(true)}>
                📷 Зробити фото
              </button>
              <label className="btn">
                Завантажити файл
                <input
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) setCropSource(f);
                    e.target.value = '';
                  }}
                />
              </label>
              {canReadClipboard && (
                <button type="button" className="btn" onClick={() => void pasteFromClipboard()}>
                  📋 Вставити з буфера
                </button>
              )}
              <p className="hint">
                Фото обов'язкове: зробіть селфі або завантажте знімок, де добре видно обличчя.
                {/* на телефоні клавіатурного скорочення немає (PROFILE-EDIT-10) */}
                {!touch && ' Скопійоване фото чи скриншот можна вставити просто сюди — Ctrl+V (на Mac — ⌘V).'}
              </p>
              {pasteError && <p className="error small">{pasteError}</p>}
            </div>
          </section>

          <div className="grid2">
            <label>
              Прізвище та ім'я *
              <input value={form.full_name} onChange={(e) => set('full_name', e.target.value)} onBlur={() => set('full_name', normalizeName(form.full_name))} placeholder="напр. Петренко Іван" maxLength={FULL_NAME_MAX} required />
            </label>
            <label>
              Telegram *
              <input
                value={form.telegram}
                onChange={(e) => set('telegram', e.target.value)}
                placeholder="@username"
                required
                readOnly={telegramLocked}
                title={telegramLocked ? 'Telegram змінити не можна' : undefined}
                aria-invalid={!!dupe}
              />
              {dupe && (
                <span className="error small">
                  Гравець @{tgNick} уже є в базі: <a href={href.player(dupe.id)}>{dupe.full_name}</a>
                </span>
              )}
            </label>
            <label>
              Область
              <select value={form.city} onChange={(e) => set('city', e.target.value)}>
                <option value="">Не вказано</option>
                {REGIONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Стать
              <select value={form.gender} onChange={(e) => set('gender', e.target.value as Gender | '')}>
                <option value="">—</option>
                <option value="m">Чоловіча</option>
                <option value="f">Жіноча</option>
              </select>
            </label>
            {selfMode && (
              <label className="span2">
                Самооцінка
                <select value={form.self_level} onChange={(e) => set('self_level', e.target.value)}>
                  <option value="">Не вказана</option>
                  {LEVELS.map((l) => (
                    <option key={l.value} value={l.value}>
                      {l.code} — {l.title}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          {selfMode && (
            <fieldset>
              <legend>Мої навички</legend>
              <p className="hint">Оцініть себе від 1 до 10 за всіма шістьма навичками (або залиште всі порожніми). Інші гравці теж можуть оцінити ваші навички, порівняння видно в Pro.</p>
              <SkillsEditor
                value={skills}
                onChange={(v) => {
                  setSkills(v);
                  setSkillsTouched(true);
                }}
              />
              {hasAnySkill(skills) && missingSkills(skills) > 0 && (
                <p className="hint small">Залишилось оцінити: {missingSkills(skills)}.</p>
              )}
            </fieldset>
          )}

          {selfMode && (
            <fieldset>
              <legend>Голос</legend>
              {voiceLocked ? (
                <p className="hint">✓ Голос записано. Перезаписати його не можна.</p>
              ) : (
                <>
                  <p className="hint">
                    Запишіть коротку фразу, щоб вас можна було впізнати за голосом. Записати можна лише один раз. Прослухати
                    запис можуть лише користувачі Pro.
                  </p>
                  <VoiceRecorder name={form.full_name} onRecorded={setVoiceBlob} />
                </>
              )}
            </fieldset>
          )}

          {canEditLinks ? (
            <>
              <fieldset>
                <legend>Rankedin і рейтинг УПФ</legend>
                <p className="hint">Прив'яжіть профіль — і рейтинг Rankedin, і очки УПФ підтягнуться автоматично.</p>
                <RankedinPicker value={form.rankedin_id} locked={lock.rankedin} defaultQuery={form.full_name} onChange={(v) => set('rankedin_id', v)} />
              </fieldset>

              <fieldset>
                <legend>Інші сервіси</legend>
                <p className="hint">Racket ID і PADO не дають забрати рейтинг автоматично, тому його вводять вручну. DropBall підтягується за посиланням.{player && !isAdmin && ' Уже вказані значення змінити чи видалити не можна, порожні можна заповнити.'}</p>
                <div className="grid3">
                  <label>
                    Racket ID
                    <input inputMode="decimal" disabled={lock.racketid} title={lock.racketid ? lockTitle : undefined} value={form.racketid_rating} onChange={(e) => set('racketid_rating', e.target.value)} placeholder="напр. 1767" />
                  </label>
                  <label>
                    PADO
                    <input inputMode="numeric" disabled={lock.pado} title={lock.pado ? lockTitle : undefined} value={form.pado_elo} onChange={(e) => set('pado_elo', e.target.value)} placeholder="напр. 1392" />
                  </label>
                  <label>
                    DropBall: посилання на профіль
                    <input disabled={lock.dropball} title={lock.dropball ? lockTitle : undefined} value={form.dropball_url} onChange={(e) => set('dropball_url', e.target.value)} placeholder="https://dropball.app/player/…" />
                  </label>
                </div>
              </fieldset>
            </>
          ) : (
            <p className="hint">Рейтинги з інших сервісів заповнюють власник профілю, користувачі Pro та адміністратори.</p>
          )}

          {selfMode && !player && (
            <label className="consent">
              <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
              <span>Погоджуюсь на зберігання мого фото та запису голосу в Padel LVL для перевірки рівня гравців.</span>
            </label>
          )}

          <div className="form__footer">
          {error && <p className="error">{error}</p>}
          <div className="row gap end">
            <button type="button" className="btn" onClick={onClose}>
              Скасувати
            </button>
            <button type="submit" className="btn btn--primary" disabled={saving}>
              {saving ? 'Зберігаю…' : player ? 'Зберегти' : self ? 'Створити профіль' : 'Додати'}
            </button>
          </div>
          </div>
        </form>
      )}
    </Modal>
  );
}
