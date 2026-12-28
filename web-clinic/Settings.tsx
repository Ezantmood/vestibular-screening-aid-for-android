import { useState, useEffect, type ReactNode } from 'react';
import {
  BookOpen,
  Upload,
  MessageSquare,
  ShieldCheck,
  UserRound,
  SlidersHorizontal,
  ChevronDown,
  History,
  UsersRound,
  type LucideIcon,
  Fingerprint,
  Cloud,
  Download,
  Trash2,
} from 'lucide-react';
import { logoMime, logoBytesMatch, logoRejection } from '../src/clinic/logo';
import { backUpSample, restoreSample } from '../src/clinic/sampleBackup';
import type { Lang, Role, NormGroup } from '../src/clinic/types';
import { resultDate } from '../src/clinic/reportValues';
import { useClinic } from './context';
import { tr } from '../web/ui';
import { actionLabel, messageFor } from './strings';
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

function SettingSection({
  id,
  icon: Icon,
  title,
  hint,
  children,
}: {
  id: string;
  icon: LucideIcon;
  title: string;
  hint: string;
  children: ReactNode;
}) {
  return (
    <details className="setting-section" name="workspace-settings">
      <summary data-testid={'settings-' + id}>
        <Icon aria-hidden="true" />
        <span>
          <strong>{title}</strong>
          <small>{hint}</small>
        </span>
        <ChevronDown aria-hidden="true" />
      </summary>
      <div className="stack setting-controls">{children}</div>
    </details>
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
  const [sample, setSample] = useState('');
  const [supported, setSupported] = useState(false);
  useEffect(() => {
    void hasPlatformLock().then(setSupported);
  }, []);
  const disabled = busy || working;
  async function transfer(action: 'save' | 'restore') {
    if (!settings.cloudBackup || disabled) return;
    setWorking(true);
    setSample('');
    try {
      if (action === 'save') {
        await backUpSample(who.uid);
        setSample(tx('Fixed example saved.', 'Đã lưu mẫu cố định.'));
      } else {
        const fixed = await restoreSample(who.uid);
        setSample(
          fixed
            ? 'Smooth pursuit ' + fixed.pursuit + ' / Saccades ' + fixed.saccade
            : tx('No saved example.', 'Chưa có mẫu.'),
        );
      }
    } catch (error) {
      notify(messageFor(lang, error), true);
    } finally {
      setWorking(false);
    }
  }
  const date = (value: string) => resultDate(value, lang);
  return (
    <>
      <div className="panel-head line">
        <h1>{tx('Settings', 'Cài đặt')}</h1>
        <button className="secondary" data-testid="feedback" onClick={() => setFeedback(true)}>
          <MessageSquare />
          {tx('Feedback', 'Phản hồi')}
        </button>
      </div>
      <div className="settings-page stack">
        <section
          className="settings-offline"
          aria-label={tx('Offline access', 'Sử dụng ngoại tuyến')}
        >
          <OfflineFiles lang={lang} />
          <p>
            {tx(
              'Signs out after 15 minutes of inactivity. Clearing site data can permanently delete records.',
              'Tự đăng xuất sau 15 phút không hoạt động. Xóa dữ liệu trang có thể làm mất hồ sơ vĩnh viễn.',
            )}
          </p>
          {settings.wipeOnLogout && (
            <strong role="status">
              {tx(
                'Erasing local records on manual sign-out is enabled.',
                'Đã bật xóa hồ sơ trên máy khi xác nhận đăng xuất thủ công.',
              )}
            </strong>
          )}
        </section>
        <div className="task-panel">
          <SettingSection
            id="profile"
            icon={UserRound}
            title={tx('Clinician profile', 'Hồ sơ chuyên viên')}
            hint={profile.email}
          >
            <small>
              {profile.role === 'admin'
                ? tx('Administrator', 'Quản trị')
                : tx('Clinician', 'Chuyên viên')}
            </small>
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
                <small>PNG / JPEG, 1.5 MB</small>
              </label>
              <button disabled={disabled} type="submit" data-testid="save-staff">
                {tx('Save profile', 'Lưu hồ sơ')}
              </button>
            </form>
          </SettingSection>
          <SettingSection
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
            <button className="secondary" onClick={guide}>
              <BookOpen />
              {tx('Review the guide', 'Xem hướng dẫn')}
            </button>
          </SettingSection>
          <SettingSection
            id="privacy"
            icon={ShieldCheck}
            title={tx('Local data and device lock', 'Dữ liệu và khóa thiết bị')}
            hint={tx(
              'Sign-out options and supported passkeys',
              'Tùy chọn đăng xuất và khóa truy cập',
            )}
          >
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
          <SettingSection
            id="sample"
            icon={Cloud}
            title={tx('Sample backup', 'Sao lưu mẫu')}
            hint={tx(
              'Fixed example only. No record backup.',
              'Chỉ sao lưu ví dụ cố định, không sao lưu hồ sơ.',
            )}
          >
            <p>
              {tx(
                'Only the fixed example can be transferred. This does not back up charts, recordings or settings.',
                'Chỉ truyền được mẫu cố định. Tính năng này không sao lưu hồ sơ, bản ghi hay cài đặt.',
              )}
            </p>
            <label className="check">
              <input
                type="checkbox"
                data-testid="sample"
                disabled={disabled}
                checked={settings.cloudBackup}
                onChange={(e) => {
                  setSample('');
                  void commit({ type: 'settings', patch: { cloudBackup: e.target.checked } });
                }}
              />
              {tx('Enable sample backup', 'Bật sao lưu mẫu')}
            </label>
            {settings.cloudBackup && (
              <>
                <div className="action-line">
                  <button
                    className="secondary"
                    disabled={disabled}
                    data-testid="upload"
                    onClick={() => void transfer('save')}
                  >
                    <Upload />
                    {tx('Save example', 'Lưu mẫu')}
                  </button>
                  <button
                    className="secondary"
                    disabled={disabled}
                    data-testid="fetch"
                    onClick={() => void transfer('restore')}
                  >
                    <Download />
                    {tx('Restore example', 'Đọc mẫu')}
                  </button>
                </div>
                <p role="status">{sample}</p>
              </>
            )}
          </SettingSection>
          {profile.role === 'admin' && (
            <SettingSection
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
            id="activity"
            icon={History}
            title={tx('Activity on this browser', 'Hoạt động tại trình duyệt')}
            hint={tx('Local account and record actions', 'Lịch sử thao tác với tài khoản và hồ sơ')}
          >
            <div className="log-panel">
              <ol data-testid="activity">
                {view.activity.map((entry, i) => {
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
      </div>
      <Feedback open={feedback} close={() => setFeedback(false)} />
    </>
  );
}
