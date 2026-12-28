import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Lang } from '../clinic/types';

const KEY = 'app-language';

export async function loadLanguage(): Promise<Lang> {
  return (await AsyncStorage.getItem(KEY)) === 'en' ? 'en' : 'vi';
}

export async function saveLanguage(language: Lang) {
  await AsyncStorage.setItem(KEY, language);
}

export const registrationSessionError =
  'Đã tạo tài khoản nhưng chưa lưu được phiên trên máy. Hãy đăng nhập lại.';

const translations: Record<string, string> = {
  [registrationSessionError]:
    'Account created. The session could not be saved on this device. Please sign in again.',
  'Chưa lưu được phiên trên máy. Kiểm tra dung lượng rồi thử lại.':
    'Could not save this session. Check your device storage and try again.',
  'Đã xóa hồ sơ trên máy nhưng chưa xóa được logo.':
    'Local records were erased, but the logo could not be removed.',
  'Không mở được Firebase Auth.': 'Could not start sign-in.',
  'Hãy nhập email.': 'Enter your email.',
  'Email chưa đúng định dạng.': 'Enter a valid email address.',
  'Hãy nhập mật khẩu.': 'Enter your password.',
  'Mật khẩu cần ít nhất 8 ký tự.': 'Use at least 8 characters.',
  'Mật khẩu cần có chữ và chữ số.': 'Use both letters and numbers.',
  'Mật khẩu nhập lại chưa khớp.': 'The passwords do not match.',
  'Chưa có cấu hình Firebase.': 'Sign-in is not configured.',
  'Tài khoản đã tạo, nhưng email xác nhận chưa gửi được. Hãy bấm gửi lại.':
    'Account created. Could not send verification email. Try resending.',
  'Nếu email đã đăng ký, hãy mở hộp thư để đặt lại mật khẩu.':
    'If the address is registered, check your inbox for a reset link.',
  'Đã gửi lại email xác nhận.': 'Verification email sent again.',
  'Email chưa được xác nhận. Hãy mở liên kết trong hộp thư.':
    'Open the verification link in your email first.',
  'Chưa mở khóa được bằng sinh trắc học.': 'Biometric unlock did not complete.',
  'Chưa bật đăng nhập nhanh.': 'Quick sign-in was not enabled.',
  'Chưa lưu được lựa chọn. Hãy thử lại.': 'Could not save your choice. Try again.',
  'Phiên đã hết hạn sau 15 phút không sử dụng. Hãy đăng nhập lại.':
    'Signed out after 15 minutes of inactivity. Sign in again.',
  'Email này đã có tài khoản.': 'This address already has an account.',
  'Mật khẩu cần ít nhất 8 ký tự, có chữ và chữ số.':
    'Use at least 8 characters with letters and numbers.',
  'Email hoặc mật khẩu không đúng.': 'The email or password is incorrect.',
  'Tài khoản này đã bị khóa.': 'This account is disabled.',
  'Thử lại quá nhiều lần. Hãy đợi một lát.': 'Too many attempts. Try again later.',
  'Không có mạng. Đăng ký, đăng nhập và đặt lại mật khẩu cần mạng.':
    'Connect to the Internet to register, sign in or reset your password.',
  'Đăng ký bằng email chưa được bật trên Firebase.': 'Email registration is unavailable.',
};

export function authMessage(language: Lang, message: string) {
  return language === 'en'
    ? (translations[message] ?? 'Could not complete this action. Try again.')
    : message;
}
