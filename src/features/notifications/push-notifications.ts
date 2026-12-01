import * as Notifications from "expo-notifications";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { deviceTokenApi } from "@/api/device-tokens";

/**
 * Kênh thông báo Android. Phải trùng `channel_id` mà BE gửi
 * (`PushService.ANDROID_CHANNEL_ID` bên do-an-BE); lệch tên là Android 8+ bỏ tin.
 */
export const PUSH_CHANNEL_ID = "default";

/**
 * Token đã đăng ký với BE. Giữ cả trên đĩa: app bị kill rồi mở lại thì biến trong
 * RAM mất, nếu chỉ dựa vào RAM thì lúc đăng xuất không biết token nào để xoá và
 * tài khoản cũ vẫn nhận tin trên máy này.
 */
const TOKEN_KEY = "finteen.push.device-token.v1";
let cachedToken: string | null = null;

async function rememberToken(token: string) {
  cachedToken = token;
  try {
    if (Platform.OS === "web") globalThis.localStorage?.setItem(TOKEN_KEY, token);
    else await SecureStore.setItemAsync(TOKEN_KEY, token);
  } catch (error) {
    console.warn("[push] không lưu được token thiết bị:", error);
  }
}

async function readRememberedToken(): Promise<string | null> {
  if (cachedToken) return cachedToken;
  try {
    if (Platform.OS === "web") return globalThis.localStorage?.getItem(TOKEN_KEY) ?? null;
    return (await SecureStore.getItemAsync(TOKEN_KEY)) || null;
  } catch {
    return null;
  }
}

/** Máy chưa từng ghi nhớ token (bản cũ) — hỏi thẳng FCM, không cần quyền thông báo. */
async function readCurrentFcmToken(): Promise<string | null> {
  if (Platform.OS !== "android") return null;
  try {
    const { data } = await Notifications.getDevicePushTokenAsync();
    return data ? String(data) : null;
  } catch {
    return null;
  }
}

/**
 * App đang mở thì tin vẫn phải hiện. Không đặt handler này, Android chỉ rung ở
 * notification tray còn banner trong app thì không có.
 */
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

/**
 * Lấy token FCM của máy này (native token, không phải Expo push token) để BE gửi
 * trực tiếp qua Firebase Admin SDK.
 *
 * Android 13+ chỉ hiện hộp thoại xin quyền sau khi đã có ít nhất một channel, và
 * `getDevicePushTokenAsync` cũng cần channel tồn tại trước — nên tạo channel trước.
 *
 * Trả null khi người dùng từ chối quyền hoặc máy không có Google Play Services.
 */
export async function getDevicePushToken(): Promise<string | null> {
  if (Platform.OS !== "android") {
    return null;
  }

  await Notifications.setNotificationChannelAsync(PUSH_CHANNEL_ID, {
    name: "Thông báo học tập",
    importance: Notifications.AndroidImportance.HIGH,
  });

  let { status } = await Notifications.getPermissionsAsync();
  if (status !== "granted") {
    ({ status } = await Notifications.requestPermissionsAsync());
  }
  if (status !== "granted") {
    return null;
  }

  const { data } = await Notifications.getDevicePushTokenAsync();
  return data ? String(data) : null;
}

/**
 * Lấy token và gửi lên BE. Chỉ gọi khi đã đăng nhập (API cần Bearer token); lỗi
 * mạng để chỗ gọi log, không chặn màn hình.
 */
export async function registerDevicePushToken(): Promise<void> {
  const token = await getDevicePushToken();
  if (!token) return;
  await rememberToken(token);
  await deviceTokenApi.register(token);
}

/** FCM cấp token mới: gửi ngay để BE cập nhật dòng của máy này. */
export async function syncDevicePushToken(token: string): Promise<void> {
  if (!token) return;
  await rememberToken(token);
  await deviceTokenApi.register(token);
}

/**
 * Đăng xuất: xoá token của máy này khỏi BE để không nhận tin của tài khoản cũ.
 * Không có token thì thôi; lỗi mạng chỉ log (lần đăng nhập sau token sẽ đổi chủ).
 */
export async function unregisterDevicePushToken(): Promise<void> {
  const token = cachedToken ?? (await readRememberedToken()) ?? (await readCurrentFcmToken());
  cachedToken = null;
  if (!token) return;
  try {
    await deviceTokenApi.unregister(token);
    // Xoá dòng thành công (hoặc token không còn thuộc tài khoản này) thì quên luôn.
    if (Platform.OS === "web") globalThis.localStorage?.removeItem(TOKEN_KEY);
    else await SecureStore.deleteItemAsync(TOKEN_KEY).catch(() => undefined);
  } catch (error) {
    // Giữ token trên đĩa để lần đăng xuất sau còn thử lại.
    console.warn("[push] không xoá được token khỏi BE:", error);
  }
}

/**
 * Xoá tin của app còn nằm trong khay hệ thống. Khay Android không biết tài khoản:
 * đăng xuất rồi đăng nhập tài khoản khác mà không xoá thì tin của tài khoản cũ vẫn
 * hiện ở màn khoá / thanh thông báo.
 */
export async function clearPushNotifications(): Promise<void> {
  if (Platform.OS === "web") return;
  try {
    await Notifications.dismissAllNotificationsAsync();
    await Notifications.setBadgeCountAsync(0);
  } catch (error) {
    console.warn("[push] không xoá được thông báo cũ:", error);
  }
}
