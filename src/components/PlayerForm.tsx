import { useEffect, useMemo, useState } from 'react';
import { LEVELS } from '../lib/levels';
import { normalizeDropballUrl } from '../lib/dropball';
import { parseNum } from '../lib/format';
import { store } from '../lib/store';
import { syncExternal } from '../lib/sync';
import { fetchTelegramAvatar, normalizeTelegram } from '../lib/telegram';
import { emptyPlayerInput, type Gender, type Player, type PlayerInput } from '../lib/types';
import { Modal } from './Modal';
import { PhotoCropper } from './PhotoCropper';
import { RankedinPicker } from './RankedinPicker';

interface Props {
  player?: Player;
  onClose: () => void;
  onSaved: (player: Player) => void;
}

export function PlayerForm({ player, onClose, onSaved }: Props) {
  const initial = player ?? emptyPlayerInput();
  const [form, setForm] = useState({
    full_name: initial.full_name,
    telegram: initial.telegram ? `@${initial.telegram}` : '',
    city: initial.city ?? '',
    gender: (initial.gender ?? '') as Gender | '',
    self_level: initial.self_level?.toString() ?? '',
    rankedin_id: initial.rankedin_id,
    racketid_rating: initial.racketid_rating?.toString() ?? '',
    pado_elo: initial.pado_elo?.toString() ?? '',
    pado_level: initial.pado_level?.toString() ?? '',
    dropball_url: initial.dropball_url ?? '',
    dropball_rating: initial.dropball_rating?.toString() ?? '',
  });
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((f) => ({ ...f, [key]: value }));

  const [photoBlob, setPhotoBlob] = useState<Blob | null>(null);
  const [cropSource, setCropSource] = useState<Blob | null>(null);
  const [tgLoading, setTgLoading] = useState(false);
  const [tgMessage, setTgMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const photoPreview = useMemo(() => (photoBlob ? URL.createObjectURL(photoBlob) : initial.photo_url || null), [photoBlob, initial.photo_url]);
  useEffect(() => () => {
    if (photoBlob && photoPreview) URL.revokeObjectURL(photoPreview);
  }, [photoBlob, photoPreview]);

  const tg = normalizeTelegram(form.telegram);

  const loadFromTelegram = async () => {
    if (!tg) return;
    setTgLoading(true);
    setTgMessage(null);
    const blob = await fetchTelegramAvatar(tg);
    setTgLoading(false);
    if (blob) setCropSource(blob);
    else setTgMessage('Не удалось получить фото: профиль скрыт или фото нет. Загрузите фото вручную.');
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (form.full_name.trim().length < 2) return setError('Укажите имя и фамилию');
    if (form.telegram.trim() && !tg) return setError('Telegram: укажите @username или ссылку t.me/…');
    if (!photoBlob && !initial.photo_url) return setError('Без фото добавить игрока нельзя');
    const dropballUrl = form.dropball_url.trim() ? normalizeDropballUrl(form.dropball_url) : null;
    if (form.dropball_url.trim() && !dropballUrl) return setError('DropBall: нужна ссылка вида https://dropball.app/player/…');

    setSaving(true);
    try {
      const photo_url = photoBlob ? await store.uploadPhoto(photoBlob) : initial.photo_url;
      const rankedinChanged = form.rankedin_id !== initial.rankedin_id;
      const data: Partial<PlayerInput> = {
        full_name: form.full_name.trim().replace(/\s+/g, ' '),
        telegram: tg,
        photo_url,
        city: form.city.trim() || null,
        gender: form.gender || null,
        self_level: form.self_level ? Number(form.self_level) : null,
        rankedin_id: form.rankedin_id,
        racketid_rating: parseNum(form.racketid_rating),
        pado_elo: parseNum(form.pado_elo) == null ? null : Math.round(parseNum(form.pado_elo)!),
        pado_level: parseNum(form.pado_level),
        dropball_url: dropballUrl,
        dropball_rating: parseNum(form.dropball_rating),
      };
      if (rankedinChanged) {
        Object.assign(data, {
          rankedin_player_id: null,
          rankedin_skill: null,
          rankedin_fed_skill: null,
          rankedin_fed_name: null,
          upf_points: null,
          upf_place: null,
          upf_category: null,
        });
      }

      let saved = player
        ? await store.updatePlayer(player.id, data)
        : await store.createPlayer({ ...emptyPlayerInput(), ...data } as PlayerInput);

      const needSync = rankedinChanged || (dropballUrl && dropballUrl !== initial.dropball_url);
      if (needSync) {
        const { patch } = await syncExternal({ ...saved, rankedin_player_id: rankedinChanged ? null : saved.rankedin_player_id });
        if (Object.keys(patch).length) saved = await store.updatePlayer(saved.id, patch);
      }
      onSaved(saved);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal title={player ? 'Редактировать игрока' : 'Добавить игрока'} onClose={onClose} wide>
      {cropSource ? (
        <PhotoCropper
          source={cropSource}
          onCancel={() => setCropSource(null)}
          onDone={(b) => {
            setPhotoBlob(b);
            setCropSource(null);
          }}
        />
      ) : (
        <form className="form" onSubmit={submit}>
          <section className="form__photo">
            <div className="photo-slot">{photoPreview ? <img src={photoPreview} alt="" /> : <span>Нет фото</span>}</div>
            <div className="stack">
              <label className="btn">
                Загрузить фото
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
              <button type="button" className="btn" disabled={!tg || tgLoading} onClick={loadFromTelegram}>
                {tgLoading ? 'Загружаю…' : 'Взять из Telegram'}
              </button>
              {tgMessage && <p className="hint">{tgMessage}</p>}
              <p className="hint">Фото обязательно. После загрузки его можно обрезать.</p>
            </div>
          </section>

          <div className="grid2">
            <label>
              Имя и фамилия *
              <input value={form.full_name} onChange={(e) => set('full_name', e.target.value)} placeholder="напр. Иван Петров" required />
            </label>
            <label>
              Telegram
              <input value={form.telegram} onChange={(e) => set('telegram', e.target.value)} placeholder="@username" />
            </label>
            <label>
              Город
              <input value={form.city} onChange={(e) => set('city', e.target.value)} placeholder="напр. Киев" />
            </label>
            <label>
              Пол
              <select value={form.gender} onChange={(e) => set('gender', e.target.value as Gender | '')}>
                <option value="">—</option>
                <option value="m">Мужской</option>
                <option value="f">Женский</option>
              </select>
            </label>
            <label className="span2">
              Самооценка игрока
              <select value={form.self_level} onChange={(e) => set('self_level', e.target.value)}>
                <option value="">Не указана</option>
                {LEVELS.map((l) => (
                  <option key={l.value} value={l.value}>
                    {l.code} — {l.title}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <fieldset>
            <legend>Rankedin и рейтинг УПФ</legend>
            <p className="hint">Привяжите профиль, и рейтинг Rankedin с очками УПФ подтянутся автоматически.</p>
            <RankedinPicker value={form.rankedin_id} defaultQuery={form.full_name} onChange={(v) => set('rankedin_id', v)} />
          </fieldset>

          <fieldset>
            <legend>Другие сервисы</legend>
            <p className="hint">У Racket ID и PADO нет открытого API, поэтому их значения вводятся вручную.</p>
            <div className="grid3">
              <label>
                Racket ID
                <input inputMode="decimal" value={form.racketid_rating} onChange={(e) => set('racketid_rating', e.target.value)} placeholder="напр. 1767" />
              </label>
              <label>
                PADO ELO
                <input inputMode="numeric" value={form.pado_elo} onChange={(e) => set('pado_elo', e.target.value)} placeholder="напр. 1500" />
              </label>
              <label>
                PADO LVL
                <input inputMode="decimal" value={form.pado_level} onChange={(e) => set('pado_level', e.target.value)} placeholder="напр. 3.25" />
              </label>
              <label className="span2">
                DropBall: ссылка на профиль
                <input value={form.dropball_url} onChange={(e) => set('dropball_url', e.target.value)} placeholder="https://dropball.app/player/…" />
              </label>
              <label>
                DropBall рейтинг
                <input inputMode="decimal" value={form.dropball_rating} onChange={(e) => set('dropball_rating', e.target.value)} placeholder="авто или вручную" />
              </label>
            </div>
          </fieldset>

          {error && <p className="error">{error}</p>}
          <div className="row gap end">
            <button type="button" className="btn" onClick={onClose}>
              Отмена
            </button>
            <button type="submit" className="btn btn--primary" disabled={saving}>
              {saving ? 'Сохраняю…' : player ? 'Сохранить' : 'Добавить'}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
