import * as SecureStore from 'expo-secure-store';
import { createContext, type PropsWithChildren, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { ApiError, authApi, type Account, type AccountPlan, type TokenResult } from '@/api';
import { setApiAccessToken, setApiUnauthorizedHandler } from '@/api/client';
import { unregisterDevicePushToken, clearPushNotifications } from '@/features/notifications/push-notifications';
import { GoogleSignInCancelled, requestFirebaseIdToken } from '@/features/auth/google-auth';

const SESSION_KEY = 'finteen.account.session.v1';
const MOBILE_ROLE_ERROR_MESSAGE =
  'Ứng dụng này chỉ dành cho phụ huynh và giáo viên. Vui lòng đăng nhập bằng tài khoản phù hợp.';
const ALLOWED_MOBILE_ROLES = new Set(['PARENT', 'TEACHER', 'ACCOUNT', 'USER']);

class UnsupportedMobileRoleError extends Error {
  constructor() {
    super(MOBILE_ROLE_ERROR_MESSAGE);
    this.name = 'UnsupportedMobileRoleError';
  }
}

export type AccountRole = AccountPlan;
export type Session = {
  account: Account;
  accountId: string;
  email: string;
  displayName: string;
  role: AccountRole;
  token: string;
  accessToken: string;
  expiresAt: number;
};
type Result = { ok: true; hasPlan?: boolean } | { ok: false; message: string; code?: number | null };
type AuthContextValue = { isLoading: boolean; session: Session | null; refreshAccount: () => Promise<Result>; register: (email: string, password: string, displayName: string, phone?: string) => Promise<Result>; verifyRegistration: (email: string, otp: string) => Promise<Result>; resendVerification: (email: string) => Promise<Result>; setRole: (role: AccountRole) => Promise<Result>; signIn: (email: string, password: string) => Promise<Result>; signInWithGoogle: () => Promise<Result>; changePassword: (oldPassword: string, newPassword: string) => Promise<Result>; signOut: () => Promise<void> };
const AuthContext = createContext<AuthContextValue | null>(null);

function messageOf(error: unknown) { return error instanceof ApiError || error instanceof Error ? error.message : 'Đã có lỗi xảy ra. Vui lòng thử lại.'; }
function isInvalidSession(error: unknown) { return error instanceof ApiError && error.code === 3003; }
function normalizeRole(role: string) {
  return role.trim().toUpperCase().replace(/^ROLE_/, '');
}

function assertMobileAccess(account: Account) {
  const roles = Array.isArray(account.roles)
    ? account.roles.map(normalizeRole).filter(Boolean)
    : [];
  const plans = Array.isArray(account.plans) ? account.plans : [];

  if (
    roles.some((role) => !ALLOWED_MOBILE_ROLES.has(role)) ||
    plans.some((plan) => plan !== 'PARENT' && plan !== 'TEACHER')
  ) {
    throw new UnsupportedMobileRoleError();
  }
}

function allowedRole(account: Account, preferred?: AccountRole) {
  assertMobileAccess(account);
  if (preferred && account.plans.includes(preferred)) return preferred;
  return account.plans.find((plan) => plan === 'PARENT' || plan === 'TEACHER') ?? 'PARENT';
}
async function readStoredSession() {
  const value = Platform.OS === 'web' ? globalThis.localStorage?.getItem(SESSION_KEY) ?? null : await SecureStore.getItemAsync(SESSION_KEY);
  if (!value) return null;
  try { const session = JSON.parse(value) as Session; return session.accessToken && session.expiresAt > Date.now() ? session : null; } catch { return null; }
}
async function storeSession(session: Session | null) {
  if (Platform.OS === 'web') {
    if (session) globalThis.localStorage?.setItem(SESSION_KEY, JSON.stringify(session)); else globalThis.localStorage?.removeItem(SESSION_KEY);
  } else if (session) await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(session)); else await SecureStore.deleteItemAsync(SESSION_KEY);
}

export function AuthProvider({ children }: PropsWithChildren) {
  const [session, setSession] = useState<Session | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const clearingSession = useRef<Promise<void> | null>(null);
  function clearSession() {
    if (clearingSession.current) return clearingSession.current;
    const operation = (async () => {
      await unregisterDevicePushToken().catch(() => undefined);
      await clearPushNotifications().catch(() => undefined);
      setApiAccessToken(null);
      setSession(null);
      await storeSession(null);
    })().finally(() => { clearingSession.current = null; });
    clearingSession.current = operation;
    return operation;
  }
  useEffect(() => {
    setApiUnauthorizedHandler(clearSession);
    return () => setApiUnauthorizedHandler(null);
  }, []);
  async function establishSession(token: TokenResult, preferredRole?: AccountRole) {
    if (!token.accessToken || !(token.expiresIn > 0)) throw new ApiError('Máy chủ chưa trả phiên đăng nhập hợp lệ.');
    setApiAccessToken(token.accessToken);
    try {
      const account = await authApi.me();
      const role = allowedRole(account, preferredRole);
      const next: Session = {
        account,
        accountId: account.id,
        email: account.email,
        displayName: account.displayName,
        role,
        token: token.accessToken,
        accessToken: token.accessToken,
        expiresAt: Date.now() + token.expiresIn * 1000,
      };
      setSession(next); await storeSession(next);
      // Đăng nhập mới: dọn tin của phiên trước còn trong khay hệ thống.
      await clearPushNotifications();
      return next;
    } catch (error) {
      setApiAccessToken(null);
      setSession(null);
      await storeSession(null);
      throw error;
    }
  }
  useEffect(() => {
    void (async () => {
      const saved = await readStoredSession();
      if (!saved) { await storeSession(null); return; }
      setApiAccessToken(saved.accessToken);
      try {
        const account = await authApi.me();
        const role = allowedRole(account, saved.role);
        const refreshed: Session = { ...saved, account, accountId: account.id, email: account.email, displayName: account.displayName, role };
        setSession(refreshed); await storeSession(refreshed);
      }
      catch (error) {
        if (isInvalidSession(error) || error instanceof UnsupportedMobileRoleError) await clearSession();
        else setSession(saved);
      }
    })().finally(() => setIsLoading(false));
  }, []);
  const value = useMemo<AuthContextValue>(() => ({
    isLoading, session,
    async refreshAccount() {
      try {
        if (!session) throw new ApiError('Vui lòng đăng nhập lại.');
        const account = await authApi.me();
        const next = { ...session, account, role: allowedRole(account, session.role) };
        setSession(next);
        await storeSession(next);
        return { ok: true };
      } catch (error) {
        if (error instanceof UnsupportedMobileRoleError || isInvalidSession(error)) await clearSession();
        return { ok: false, message: messageOf(error) };
      }
    },
    async register(email, password, displayName, phone) { try { await authApi.register(email, password, displayName, phone); return { ok: true }; } catch (error) { return { ok: false, message: messageOf(error) }; } },
    async verifyRegistration(email, otp) { try { const next = await establishSession(await authApi.verify(email, otp)); return { ok: true, hasPlan: next.account.plans.length > 0 }; } catch (error) { return { ok: false, message: messageOf(error) }; } },
    async resendVerification(email) { try { await authApi.resendVerification(email); return { ok: true }; } catch (error) { return { ok: false, message: messageOf(error) }; } },
    async setRole(role) {
      if (!session?.account.plans.includes(role)) return { ok: false, message: 'Tài khoản chưa có gói cho vai trò này.' };
      const next = { ...session, role };
      setSession(next); await storeSession(next);
      return { ok: true };
    },
    async signIn(email, password) { try { const next = await establishSession(await authApi.login(email, password)); return { ok: true, hasPlan: next.account.plans.length > 0 }; } catch (error) { return { ok: false, message: messageOf(error), code:error instanceof ApiError?error.code:null }; } },
    /**
     * Google Sign-In trên Android → Firebase ID token của `finteen-fa26` → BE.
     * 3020: email đã có tài khoản mật khẩu, KHÔNG tự gộp — hướng dẫn đăng nhập bằng mật khẩu.
     */
    async signInWithGoogle() {
      try {
        const next = await establishSession(await authApi.loginGoogle(await requestFirebaseIdToken()));
        return { ok: true, hasPlan: next.account.plans.length > 0 };
      } catch (error) {
        if (error instanceof GoogleSignInCancelled) return { ok: false, message: error.message };
        if (error instanceof ApiError && error.code === 3020) {
          return { ok: false, message: 'Email này đã có tài khoản mật khẩu. Hãy đăng nhập bằng mật khẩu, rồi liên kết Google trong mục Tài khoản.', code: 3020 };
        }
        return { ok: false, message: messageOf(error), code: error instanceof ApiError ? error.code : null };
      }
    },
    async changePassword(oldPassword, newPassword) { try { await establishSession(await authApi.changePassword(oldPassword, newPassword),session?.role); return { ok: true }; } catch (error) { return { ok: false, message: messageOf(error) }; } },
    async signOut() { await clearSession(); },
  }), [isLoading, session]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
export function useAuth() { const value = useContext(AuthContext); if (!value) throw new Error('useAuth must be used inside AuthProvider'); return value; }
