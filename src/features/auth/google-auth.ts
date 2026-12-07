import { GoogleSignin, isSuccessResponse, statusCodes } from '@react-native-google-signin/google-signin';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Platform } from 'react-native';

/**
 * Đăng nhập Google trên Android (04/12/2026).
 *
 * Hai project Firebase tách riêng theo chốt của Hưng:
 * - Push/thông báo: `finteen-mobile` (qua google-services.json, không đụng ở đây).
 * - Đăng nhập: `finteen-fa26` — BE (FIREBASE_PROJECT_ID) chỉ nhận ID token của project này.
 *
 * Vì vậy token Google KHÔNG dùng trực tiếp: đổi sang Firebase ID token của `finteen-fa26` rồi
 * mới gửi BE (`/api/auth/login/google`). Việc đổi làm bằng REST Identity Toolkit
 * (`accounts:signInWithIdp`) thay vì cài SDK `firebase` — một lời gọi mạng, không cần lưu phiên,
 * không vướng chuyện Metro chọn bản build web/React Native của SDK.
 */

/** Web client ID của project `finteen-fa26` (OAuth client loại Web, không phải Android client). */
export const GOOGLE_WEB_CLIENT_ID =
  '880789172774-2ld7a3q8lpb6v197no0f3t7s38sd6p8v.apps.googleusercontent.com';

/** Cấu hình web của `finteen-fa26` — giá trị công khai, nằm trong app web. */
const FIREBASE_WEB_CONFIG = {
  projectId: 'finteen-fa26',
  appId: '1:880789172774:web:0a605a14bcf98074676ce7',
  storageBucket: 'finteen-fa26.firebasestorage.app',
  apiKey: 'AIzaSyALonrzBX_HOv2YSR6yrNvfLarME_w115c',
  authDomain: 'finteen-fa26.firebaseapp.com',
  messagingSenderId: '880789172774',
} as const;

const SIGN_IN_WITH_IDP_URL =
  `https://identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=${FIREBASE_WEB_CONFIG.apiKey}`;

/** Expo Go không có native module + SHA-1 của bản build → ẩn nút. */
export const googleSignInAvailable =
  Platform.OS === 'android' && Constants.executionEnvironment !== ExecutionEnvironment.StoreClient;

/** Người dùng bấm ra ngoài hộp chọn tài khoản — không phải lỗi, chỉ là chưa đăng nhập. */
export class GoogleSignInCancelled extends Error {
  constructor() {
    super('Đã huỷ đăng nhập Google.');
    this.name = 'GoogleSignInCancelled';
  }
}

let configured = false;

function ensureConfigured() {
  if (configured) return;
  GoogleSignin.configure({
    webClientId: GOOGLE_WEB_CLIENT_ID,
    offlineAccess: false,
    scopes: ['profile', 'email'],
  });
  configured = true;
}

type IdpResponse = { idToken?: string; error?: { message?: string } };

/** Đổi Google ID token → Firebase ID token của `finteen-fa26` (thứ BE kiểm được). */
async function exchangeForFirebaseIdToken(googleIdToken: string): Promise<string> {
  let response: Response;
  try {
    response = await fetch(SIGN_IN_WITH_IDP_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        postBody: `id_token=${encodeURIComponent(googleIdToken)}&providerId=google.com`,
        requestUri: 'http://localhost',
        returnIdpCredential: true,
        returnSecureToken: true,
      }),
    });
  } catch {
    throw new Error('Không kết nối được tới Firebase. Kiểm tra mạng rồi thử lại.');
  }

  const body = (await response.json().catch(() => null)) as IdpResponse | null;
  if (!response.ok) {
    if (body?.error?.message === 'EMAIL_EXISTS') {
      // Tài khoản web đã tạo Firebase user cùng email nhưng khác nhà cung cấp.
      throw new Error('Email này đã có tài khoản khác trên Firebase. Hãy đăng nhập bằng mật khẩu.');
    }
    throw new Error('Firebase không xác nhận được tài khoản Google này. Thử lại hoặc dùng mật khẩu.');
  }
  if (!body?.idToken) {
    throw new Error('Firebase không trả về mã đăng nhập. Thử lại hoặc dùng mật khẩu.');
  }
  return body.idToken;
}

/**
 * Mở hộp chọn tài khoản Google, lấy Firebase ID token của `finteen-fa26`.
 * Ném {@link GoogleSignInCancelled} khi người dùng huỷ.
 */
export async function requestFirebaseIdToken(): Promise<string> {
  ensureConfigured();

  try {
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
  } catch {
    throw new Error('Máy chưa có Google Play Services nên không đăng nhập Google được.');
  }

  // The legacy Android SDK remembers the last account and may return it without
  // showing the chooser. This button is an explicit interactive sign-in, so
  // clear only the app's Google session first to let the user choose again.
  try {
    await GoogleSignin.signOut();
  } catch {
    throw new Error('Không thể đặt lại tài khoản Google đã chọn. Hãy thử lại.');
  }

  const response = await GoogleSignin.signIn().catch((error: unknown) => {
    if (isErrorWithCode(error) && error.code === statusCodes.SIGN_IN_CANCELLED) {
      throw new GoogleSignInCancelled();
    }
    throw new Error('Không mở được hộp chọn tài khoản Google. Thử lại.');
  });

  if (!isSuccessResponse(response)) throw new GoogleSignInCancelled();

  const googleIdToken = response.data.idToken;
  if (!googleIdToken) {
    throw new Error('Google không trả về mã đăng nhập. Thử lại hoặc dùng mật khẩu.');
  }

  return exchangeForFirebaseIdToken(googleIdToken);
}

/** Cần cho nhánh lỗi: phân biệt "người dùng huỷ" với lỗi thật. */
function isErrorWithCode(error: unknown): error is { code: string } {
  return typeof error === 'object' && error !== null && 'code' in error;
}
