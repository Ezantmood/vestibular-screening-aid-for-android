import { useState, useEffect, useRef, type ReactNode } from 'react';
import {
  BookOpen,
  MessageSquare,
  ShieldCheck,
  UserRound,
  SlidersHorizontal,
  ArrowLeft,
  ChevronRight,
  History,
  UsersRound,
  type LucideIcon,
  Fingerprint,
  Trash2,
} from 'lucide-react';
import { logoMime, logoBytesMatch, logoRejection } from '../src/clinic/logo';
import type { Lang, Role, NormGroup } from '../src/clinic/types';
import { resultDate } from '../src/clinic/reportValues';
import { useClinic } from './context';
import { dialogTrigger, tr } from '../web/ui';
import { actionLabel } from './strings';
import { OfflineFiles } from './OfflineFiles';
import { Feedback } from './Feedback';
import { hasPlatformLock, setUpLocalLock } from './unlock';

async function readLogo(file: File) {
  const mime = logoMime(file.type, file.name);
  if (
    !mime ||
    logoRejection(file.size, mime) ||
    !logoBytesMatch(new Uint8Array(await file.slice(0, 12).arrayBuffer()), mime)
  )
    throw Error('logo');
  const src = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = src;
    await image.decode();
    if (
      !image.naturalWidth ||
      !image.naturalHeight ||
      image.naturalWidth * image.naturalHeight > 16000000
    )
      throw Error('logo');
    const ratio = Math.min(1, 500 / image.naturalWidth, 360 / image.naturalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(ratio * image.naturalWidth));
    canvas.height = Math.max(1, Math.round(ratio * image.naturalHeight));
    const drawing = canvas.getContext('2d');
    if (!drawing) throw Error('canvas');
    drawing.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png');
  } finally {
    URL.revokeObjectURL(src);
  }
}

type Section = 'profile' | 'preferences' | 'privacy' | 'access' | 'activity';

function SettingSection({
  id,
  icon: Icon,
  title,
  hint,
  children,
  selected,
  open,
}: {
  id: Section;
  icon: LucideIcon;
  title: string;
  hint: string;
  children: ReactNode;
  selected: Section | null;
  open: (section: Section) => void;
}) {
  if (selected)
    return selected === id ? (
      <section className="stack setting-controls" aria-labelledby="section-title">
        <h1 id="section-title">{title}</h1>
        {children}
      </section>
    ) : null;
  return (
    <button
      className="setting-section"
      id={'settings-' + id}
      data-testid={'settings-' + id}
      onClick={() => open(id)}
    >
      <Icon aria-hidden="true" />
      <span>
        <strong>{title}</strong>
        <small>{hint}</small>
      </span>
      <ChevronRight aria-hidden="true" />
    </button>
  );
}

export function Settings({ guide }: { guide: () => void }) {
  const { lang, who, view, commit, busy, notify } = useClinic(),
    tx = tr(lang);
  const { settings, profile } = view;
  const [form, setForm] = useState({
    name: profile.name,
    specialty: profile.specialty,
    workplace: profile.workplace,
  });
  const [logo, setLogo] = useState(view.logo);
  const [working, setWorking] = useState(false);
  const [feedback, setFeedback] = useState(false);
  const [supported, setSupported] = useState(false);
  useEffect(() => {
    void hasPlatformLock().then(setSupported);
  }, []);
  const [selected, select] = useState<Section | null>(null);
  const returnTo = useRef<{ id: Section; top: number } | null>(null);
  const navigation = {
    selected,
    open: (id: Section) => {
      returnTo.current = { id, top: window.scrollY };
      select(id);
    },
  };
  useEffect(() => {
    if (!selected) {
      const last = returnTo.current;
      if (last) {
        returnTo.current = null;
        window.scrollTo(0, last.top);
        document.getElementById('settings-' + last.id)?.focus({ preventScroll: true });
      }
      return;
    }
    window.scrollTo(0, 0);
    document.getElementById('settings-back')?.focus({ preventScroll: true });
    const back = (event: KeyboardEvent) => {
      if (
        event.key === 'Escape' &&
        !document.querySelector('dialog[open]') &&
        !(event.target instanceof HTMLSelectElement)
      )
        select(null);
    };
    window.addEventListener('keydown', back);
    return () => window.removeEventListener('keydown', back);
  }, [selected]);
  const edited =
    form.name !== profile.name ||
    form.specialty !== profile.specialty ||
    form.workplace !== profile.workplace ||
    logo !== view.logo;
  const disabled = busy || working;
  const date = (value: string) => resultDate(value, lang);
  return (
    <>
      {selected ? (
        <button
          id="settings-back"
          data-testid="settings-back"
          className="back plain"
          onClick={() => select(null)}
        >
          <ArrowLeft aria-hidden="true" />
          {tx('All settings', 'Tất cả cài đặt')}
        </button>
      ) : (
        <div className="task-heading">
          <h1>{tx('Settings', 'Cài đặt')}</h1>
          <button
            className="secondary"
            data-testid="feedback"
            {...dialogTrigger}
            onClick={() => setFeedback(true)}
          >
            <MessageSquare aria-hidden="true" />
            {tx('Feedback', 'Phản hồi')}
          </button>
        </div>
      )}
      <div className="settings-page stack">
        <div className="task-panel">
          <SettingSection
            {...navigation}
            id="profile"
            icon={UserRound}
            title={tx('Account', 'Tài khoản')}
            hint={
              edited ? tx('Unsaved changes', 'Có thay đổi chưa lưu') : profile.name || profile.email
            }
          >
            <div className="account-identity">
              <strong>{profile.name || profile.email}</strong>
              <small>
                {profile.name && profile.email + ' | '}
                {profile.role === 'admin'
                  ? tx('Administrator', 'Quản trị')
                  : tx('Clinician', 'Chuyên viên')}
              </small>
            </div>
            <form
              className="stack"
              method="post"
              onSubmit={(e) => {
                e.preventDefault();
                void commit({ type: 'profile', fields: form, logo }, true);
              }}
            >
              <label>
                {tx('Name', 'Họ tên')}
                <input
                  value={form.name}
                  autoComplete="off"
                  maxLength={80}
                  data-testid="staff-name"
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              </label>
              <label>
                {tx('Specialty', 'Chuyên khoa')}
                <input
                  value={form.specialty}
                  maxLength={90}
                  data-testid="specialty"
                  onChange={(e) => setForm({ ...form, specialty: e.target.value })}
                />
              </label>
              <label>
                {tx('Clinic or workplace', 'Cơ sở làm việc')}
                <input
                  value={form.workplace}
                  maxLength={90}
                  data-testid="workplace"
                  onChange={(e) => setForm({ ...form, workplace: e.target.value })}
                />
              </label>
              {logo && (
                <div className="line">
                  <img className="clinic-logo" src={logo} alt={tx('Clinic logo', 'Logo cơ sở')} />
                  <button className="plain" type="button" onClick={() => setLogo(undefined)}>
                    <Trash2 />
                    {tx('Remove', 'Gỡ')}
                  </button>
                </div>
              )}
              <label>
                {tx('Clinic logo', 'Logo cơ sở')}
                <input
                  data-testid="logo"
                  type="file"
                  accept="image/png,image/jpeg"
                  disabled={disabled}
                  onChange={async (e) => {
                    const file = e.currentTarget.files?.[0];
                    if (!file) return;
                    e.currentTarget.value = '';
                    setWorking(true);
                    try {
                      setLogo(await readLogo(file));
                    } catch {
                      notify(
                        tx(
                          'Choose a PNG or JPEG logo up to 1.5 MB.',
                          'Chọn PNG hoặc JPEG tối đa 1,5 MB.',
                        ),
                        true,
                      );
                    } finally {
                      setWorking(false);
                    }
                  }}
                />
                <small>{tx('PNG or JPEG, up to 1.5 MB', 'PNG hoặc JPEG, tối đa 1,5 MB')}</small>
              </label>
              <button disabled={disabled} type="submit" data-testid="save-staff">
                {tx('Save profile', 'Lưu hồ sơ')}
              </button>
            </form>
          </SettingSection>
          <SettingSection
            {...navigation}
            id="preferences"
            icon={SlidersHorizontal}
            title={tx('Preferences', 'Tùy chọn')}
            hint={tx(
              'Language, reference group and sound',
              'Ngôn ngữ, nhóm tham chiếu và âm thanh',
            )}
          >
            <label>
              {tx('Language', 'Ngôn ngữ')}
              <select
                data-testid="lang"
                disabled={disabled}
                value={lang}
                onChange={(e) =>
                  void commit({ type: 'settings', patch: { language: e.target.value as Lang } })
                }
              >
                <option value="en">English</option>
                <option value="vi">Tiếng Việt</option>
              </select>
            </label>
            <label>
              {tx('Reference group', 'Nhóm tham chiếu')}
              <select
                data-testid="group"
                disabled={disabled}
                value={settings.normGroup}
                onChange={(e) =>
                  void commit({
                    type: 'settings',
                    patch: { normGroup: e.target.value as NormGroup },
                  })
                }
              >
                <option value="adult">{tx('Adult Western', 'Người lớn phương Tây')}</option>
                <option value="older-adult">{tx('Older adult', 'Người cao tuổi')}</option>
              </select>
              <small>
                {tx(
                  'Experimental thresholds for future tests only.',
                  'Ngưỡng thử nghiệm, áp dụng cho bài làm sau.',
                )}
              </small>
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={!!settings.confirmationSound}
                disabled={disabled}
                onChange={(e) =>
                  void commit({ type: 'settings', patch: { confirmationSound: e.target.checked } })
                }
              />
              {tx('Soft sound after saving or exporting', 'Âm nhẹ sau khi lưu hoặc xuất PDF')}
            </label>
            <button className="secondary" {...dialogTrigger} onClick={guide}>
              <BookOpen />
              {tx('Review the guide', 'Xem hướng dẫn')}
            </button>
          </SettingSection>
          <SettingSection
            {...navigation}
            id="privacy"
            icon={ShieldCheck}
            title={tx('Local data and device lock', 'Dữ liệu và khóa thiết bị')}
            hint={tx(
              'Sign-out options and supported passkeys',
              'Tùy chọn đăng xuất và khóa truy cập',
            )}
          >
            <p>
              {tx(
                'Signs out after 15 minutes of inactivity. Clearing site data can permanently delete records.',
                'Tự đăng xuất sau 15 phút không hoạt động. Xóa dữ liệu trang có thể làm mất hồ sơ vĩnh viễn.',
              )}
            </p>
            <label className="check">
              <input
                type="checkbox"
                data-testid="wipe"
                checked={settings.wipeOnLogout}
                disabled={disabled}
                onChange={(e) =>
                  void commit({ type: 'settings', patch: { wipeOnLogout: e.target.checked } })
                }
              />
              {tx(
                'Offer to erase my local records when I sign out',
                'Cho phép xóa hồ sơ của tôi tại máy khi đăng xuất',
              )}
            </label>
            <small>
              {tx(
                'Manual sign-out asks for confirmation. Expiry alone never erases records.',
                'Xác nhận riêng khi đăng xuất thủ công. Hết phiên không tự xóa hồ sơ.',
              )}
            </small>
            {supported || view.unlock ? (
              <>
                <button
                  disabled={disabled}
                  data-testid="passkey"
                  className="secondary"
                  onClick={async () => {
                    setWorking(true);
                    try {
                      const value = view.unlock ? undefined : await setUpLocalLock(who);
                      await commit({ type: 'passkey', value }, true);
                    } catch {
                      notify(
                        tx(
                          'Device unlock is unavailable or was cancelled. You can still use email and password.',
                          'Thiết bị chưa hỗ trợ hoặc đã hủy. Bạn vẫn có thể dùng email và mật khẩu.',
                        ),
                        true,
                      );
                    } finally {
                      setWorking(false);
                    }
                  }}
                >
                  <Fingerprint />
                  {view.unlock
                    ? tx('Disable device lock', 'Tắt khóa thiết bị')
                    : tx('Set up device lock', 'Bật khóa thiết bị')}
                </button>
                <small>
                  {tx(
                    'Reopen a valid session with a supported passkey. Leaving this tab locks it and discards unsaved work.',
                    'Dùng khóa truy cập để mở lại phiên còn hạn. Rời tab sẽ khóa và bỏ phần chưa lưu.',
                  )}
                </small>
              </>
            ) : (
              <small>
                {tx(
                  'Device unlock is unavailable in this browser.',
                  'Trình duyệt này chưa có mở khóa bằng thiết bị.',
                )}
              </small>
            )}
          </SettingSection>
          {profile.role === 'admin' && (
            <SettingSection
              {...navigation}
              id="access"
              icon={UsersRound}
              title={tx('Local access', 'Quyền trên trình duyệt')}
              hint={tx('Administrators and clinicians', 'Phân quyền quản trị và chuyên viên')}
            >
              <div data-testid="roles" className="stack">
                <p>
                  {tx(
                    'Admins can review all records stored in this browser. Clinicians see their own. The first verified account here is the first admin.',
                    'Quản trị viên xem được mọi hồ sơ trong trình duyệt này. Chuyên viên chỉ xem hồ sơ của mình. Tài khoản xác minh đầu tiên là quản trị viên đầu tiên.',
                  )}
                </p>
                {view.staff.map((s) => (
                  <label key={s.uid}>
                    {s.email}
                    <select
                      value={s.role}
                      disabled={disabled}
                      onChange={(e) =>
                        void commit({ type: 'role', uid: s.uid, role: e.target.value as Role })
                      }
                    >
                      <option value="clinician">{tx('Clinician', 'Chuyên viên')}</option>
                      <option value="admin">{tx('Administrator', 'Quản trị')}</option>
                    </select>
                  </label>
                ))}
              </div>
            </SettingSection>
          )}
          <SettingSection
            {...navigation}
            id="activity"
            icon={History}
            title={tx('Activity on this browser', 'Hoạt động tại trình duyệt')}
            hint={tx('Local account and record actions', 'Lịch sử thao tác với tài khoản và hồ sơ')}
          >
            <div className="log-panel">
              <ol data-testid="activity">
                {selected === 'activity' &&
                  view.activity.map((entry, i) => {
                    const member = view.staff.find((p) => p.uid === entry.uid);
                    return (
                      <li key={i}>
                        <strong>{actionLabel(lang, entry.action)}</strong>{' '}
                        <span>{member?.email}</span>
                        <small>{date(entry.at)}</small>
                      </li>
                    );
                  })}
              </ol>
            </div>
          </SettingSection>
        </div>
        {!selected && (
          <section
            className="settings-offline"
            aria-label={tx('Offline access', 'Sử dụng ngoại tuyến')}
          >
            <OfflineFiles lang={lang} />
            {settings.wipeOnLogout && (
              <strong role="status">
                {tx(
                  'Erasing local records on manual sign-out is enabled.',
                  'Đã bật xóa hồ sơ trên máy khi xác nhận đăng xuất thủ công.',
                )}
              </strong>
            )}
          </section>
        )}
      </div>
      <Feedback open={feedback} close={() => setFeedback(false)} />
    </>
  );
}
