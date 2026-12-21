import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import {
  auth,
  clearCachedToken as clearWorkspaceCachedToken,
  getCurrentUser as getWorkspaceCurrentUser,
  logout as workspaceLogout,
  SCOPES,
} from '../../services/workspaceAuth';

export const SHEETS_SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
];

let isSigningIn = false;
let cachedAccessToken: string | null = null;
let cachedTokenExpiresAt = 0;

type AuthListener = (user: User | null, token: string | null) => void;
const authListeners = new Set<AuthListener>();

function notifyListeners() {
  const token = getAccessToken();
  for (const listener of authListeners) {
    listener(auth.currentUser, token);
  }
}

function setMemoryToken(token: string | null, expiresInSeconds = 3500) {
  cachedAccessToken = token;
  cachedTokenExpiresAt = token
    ? Date.now() + Math.max(60, expiresInSeconds - 60) * 1000
    : 0;
  notifyListeners();
}

export const initAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: (user: User | null) => void
) => {
  const listener: AuthListener = (user, token) => {
    if (user && token) {
      onAuthSuccess?.(user, token);
    } else {
      onAuthFailure?.(user);
    }
  };
  authListeners.add(listener);

  const unsubscribeFirebase = onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      const validToken = getAccessToken();
      if (validToken) {
        onAuthSuccess?.(user, validToken);
      } else if (!isSigningIn) {
        onAuthFailure?.(user);
      }
    } else {
      cachedAccessToken = null;
      cachedTokenExpiresAt = 0;
      onAuthFailure?.(null);
    }
  });

  return () => {
    authListeners.delete(listener);
    unsubscribeFirebase();
  };
};

export const googleSignIn = async (options?: {
  forceAccountSelect?: boolean;
  loginHint?: string | null;
}): Promise<{
  user: User;
  accessToken: string;
}> => {
  try {
    isSigningIn = true;
    const signInProvider = new GoogleAuthProvider();
    for (const scope of SCOPES) {
      signInProvider.addScope(scope);
    }
    const params: Record<string, string> = {};
    if (options?.forceAccountSelect) {
      params.prompt = 'select_account';
    }
    if (options?.loginHint) {
      params.login_hint = options.loginHint;
    }
    if (Object.keys(params).length > 0) {
      signInProvider.setCustomParameters(params);
    }

    const result = await signInWithPopup(auth, signInProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Không lấy được quyền truy cập Google Sheets từ phiên đăng nhập.');
    }

    setMemoryToken(credential.accessToken, 3500);
    return { user: result.user, accessToken: credential.accessToken };
  } finally {
    isSigningIn = false;
  }
};

export const ensureAccessToken = async (): Promise<string> => {
  const current = getAccessToken();
  if (current) return current;
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Vui lòng đăng nhập Google để cấp quyền ghi vào Google Sheet.');
  }
  const res = await googleSignIn({ loginHint: user.email });
  return res.accessToken;
};

export const getAccessToken = (): string | null => {
  if (!cachedAccessToken) return null;
  if (cachedTokenExpiresAt && Date.now() >= cachedTokenExpiresAt) {
    cachedAccessToken = null;
    cachedTokenExpiresAt = 0;
    return null;
  }
  return cachedAccessToken;
};

export const getCurrentUser = (): User | null => {
  return getWorkspaceCurrentUser();
};

export const clearCachedToken = () => {
  cachedAccessToken = null;
  cachedTokenExpiresAt = 0;
  clearWorkspaceCachedToken();
  notifyListeners();
};

export const logout = async () => {
  cachedAccessToken = null;
  cachedTokenExpiresAt = 0;
  await workspaceLogout();
  notifyListeners();
};
