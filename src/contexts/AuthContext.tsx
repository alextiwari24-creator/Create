import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
} from 'firebase/firestore';
import { auth, db, googleProvider } from '../firebase';
import type { DomainSite, SiteRevision } from '../types';
import {
  formatSubdomain,
  SAFE_DOMAIN_LABEL_REGEX,
  sanitizeDomainLabel,
  sanitizeDomainTld,
} from '../utils/domain';
import { handleFirestoreError, OperationType } from '../utils/firestoreErrors';

interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  isSigningIn: boolean;
  authError: string | null;
  syncedSiteIds: string[];
  cloudSites: DomainSite[];
  isCloudSyncing: boolean;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  syncSiteToAccount: (site: DomainSite) => Promise<void>;
  removeSiteFromAccount: (siteId: string) => Promise<void>;
  clearAuthError: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
  return SAFE_ID_REGEX.test(cleaned) ? cleaned : 'site';
}

function sanitizeStringArray(arr: unknown, maxItems: number, maxItemLen: number): string[] {
  if (!Array.isArray(arr)) return [];
  const out: string[] = [];
  for (const item of arr) {
    if (typeof item === 'string') {
      const trimmed = item.trim().slice(0, maxItemLen);
      if (trimmed) out.push(trimmed);
      if (out.length >= maxItems) break;
    }
  }
  return out;
}

function sanitizeSitePayload(site: DomainSite, ownerId: string) {
  const id = sanitizeId(site.id);
  const safeOwnerId = sanitizeId(ownerId);
  const domainName = sanitizeDomainLabel(site.domainName || 'mysite');
  const tld = sanitizeDomainTld(site.tld || '.com');
  const fullDomain = formatSubdomain(domainName, tld).slice(0, 120);
  const title = (site.title || fullDomain).trim().slice(0, 160) || fullDomain;
  const summary = (site.summary || '').trim().slice(0, 1000);
  const html = typeof site.html === 'string' ? site.html.slice(0, 500000) : '';
  const sections = sanitizeStringArray(site.sections, 30, 160);
  const palette = sanitizeStringArray(site.palette, 16, 40);

  if (!SAFE_DOMAIN_LABEL_REGEX.test(domainName)) {
    throw new Error('Invalid domain name format for account sync.');
  }

  return {
    id,
    ownerId: safeOwnerId,
    domainName,
    tld,
    fullDomain,
    title,
    summary,
    html,
    sections,
    palette,
  };
}

function sanitizeChatMessagePayload(
  rev: SiteRevision,
  siteId: string,
  ownerId: string
) {
  const id = sanitizeId(rev.id);
  const safeSiteId = sanitizeId(siteId);
  const safeOwnerId = sanitizeId(ownerId);
  return {
    id,
    siteId: safeSiteId,
    ownerId: safeOwnerId,
    prompt: (rev.prompt || '').slice(0, 20000),
    summary: (rev.summary || '').slice(0, 10000),
    attachmentNames: sanitizeStringArray(rev.attachmentNames, 20, 200),
    modelUsed: (rev.modelUsed || 'gemini-4-hydrogen').slice(0, 80),
    fallbackUsed: Boolean(rev.fallbackUsed),
    createdAtIso: (rev.createdAt || new Date().toISOString()).slice(0, 64),
  };
}

function timestampToIso(value: unknown, fallbackIso?: string): string {
  if (
    value &&
    typeof value === 'object' &&
    'toDate' in value &&
    typeof (value as Timestamp).toDate === 'function'
  ) {
    return (value as Timestamp).toDate().toISOString();
  }
  if (typeof value === 'string' && value.trim()) {
    return value;
  }
  return fallbackIso || new Date().toISOString();
}

async function ensureUserProfileSynced(firebaseUser: User): Promise<void> {
  if (!firebaseUser.emailVerified || !firebaseUser.email) return;

  const uid = sanitizeId(firebaseUser.uid);
  const displayName = (
    firebaseUser.displayName ||
    firebaseUser.email.split('@')[0] ||
    'User'
  )
    .trim()
    .slice(0, 120);
  const photoURL = (firebaseUser.photoURL || '').trim().slice(0, 1000);
  const email = firebaseUser.email.trim().slice(0, 320);

  const publicRef = doc(db, 'users', uid, 'public', 'profile');
  const publicPath = `users/${uid}/public/profile`;
  try {
    const publicSnap = await getDoc(publicRef);
    if (publicSnap.exists()) {
      await updateDoc(publicRef, {
        displayName,
        ...(photoURL ? { photoURL } : {}),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(publicRef, {
        uid,
        displayName,
        ...(photoURL ? { photoURL } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, publicPath);
  }

  const privateRef = doc(db, 'users', uid, 'private', 'account');
  const privatePath = `users/${uid}/private/account`;
  try {
    const privateSnap = await getDoc(privateRef);
    const providerId =
      firebaseUser.providerData[0]?.providerId?.slice(0, 64) || 'google.com';
    if (privateSnap.exists()) {
      await updateDoc(privateRef, {
        email,
        emailVerified: true,
        providerId,
        updatedAt: serverTimestamp(),
        lastSignInAt: serverTimestamp(),
      });
    } else {
      await setDoc(privateRef, {
        uid,
        email,
        emailVerified: true,
        providerId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        lastSignInAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, privatePath);
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [syncedSiteIds, setSyncedSiteIds] = useState<string[]>([]);
  const [cloudSites, setCloudSites] = useState<DomainSite[]>([]);
  const [isCloudSyncing, setIsCloudSyncing] = useState(false);

  const syncedMessageKeysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      syncedMessageKeysRef.current.clear();
      if (nextUser) {
        void ensureUserProfileSynced(nextUser).catch((err) => {
          console.error('Failed to sync Google profile:', err);
        });
      } else {
        setSyncedSiteIds([]);
        setCloudSites([]);
      }
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!authReady || !user || !user.emailVerified) {
      setSyncedSiteIds([]);
      setCloudSites([]);
      return;
    }

    const uid = sanitizeId(user.uid);
    const sitesPath = `users/${uid}/sites`;
    const sitesQuery = query(
      collection(db, 'users', uid, 'sites'),
      where('ownerId', '==', uid)
    );

    let cancelled = false;

    const unsubscribe = onSnapshot(
      sitesQuery,
      async (snapshot) => {
        if (cancelled) return;
        setSyncedSiteIds(snapshot.docs.map((d) => d.id));

        const restoredSites = await Promise.all(
          snapshot.docs.map(async (siteDoc) => {
            const data = siteDoc.data() as Record<string, unknown>;
            const siteId = sanitizeId(siteDoc.id);
            const msgPath = `users/${uid}/sites/${siteId}/messages`;
            let revisions: SiteRevision[] = [];
            try {
              const msgSnap = await getDocs(
                query(
                  collection(db, 'users', uid, 'sites', siteId, 'messages'),
                  where('ownerId', '==', uid)
                )
              );
              revisions = msgSnap.docs
                .map((msgDoc) => {
                  const m = msgDoc.data() as Record<string, unknown>;
                  const createdAt = timestampToIso(
                    m.createdAtIso,
                    timestampToIso(m.createdAt)
                  );
                  return {
                    id: String(m.id || msgDoc.id),
                    prompt: String(m.prompt || ''),
                    attachmentNames: Array.isArray(m.attachmentNames)
                      ? m.attachmentNames.map((n) => String(n))
                      : [],
                    summary: String(m.summary || ''),
                    modelUsed: m.modelUsed ? String(m.modelUsed) : undefined,
                    fallbackUsed: Boolean(m.fallbackUsed),
                    createdAt,
                  };
                })
                .sort(
                  (a, b) =>
                    new Date(a.createdAt).getTime() -
                    new Date(b.createdAt).getTime()
                );
            } catch (err) {
              handleFirestoreError(err, OperationType.LIST, msgPath);
            }

            const restoredDomainName = sanitizeDomainLabel(String(data.domainName || 'mysite'));
            const restoredTld = sanitizeDomainTld(String(data.tld || '.com'));
            const restoredFullDomain = formatSubdomain(restoredDomainName, restoredTld);

            const restored: DomainSite = {
              id: siteId,
              domainName: restoredDomainName,
              tld: restoredTld,
              fullDomain: restoredFullDomain,
              title: String(data.title || restoredFullDomain || 'Saved App'),
              summary: String(data.summary || ''),
              html: typeof data.html === 'string' ? data.html : '',
              sections: Array.isArray(data.sections)
                ? data.sections.map((s) => String(s))
                : [],
              palette: Array.isArray(data.palette)
                ? data.palette.map((p) => String(p))
                : [],
              revisions,
              attachments: [],
              published: true,
              createdAt: timestampToIso(data.createdAt),
              updatedAt: timestampToIso(data.updatedAt),
            };
            return restored;
          })
        );

        if (!cancelled) {
          restoredSites.sort(
            (a, b) =>
              new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
          );
          setCloudSites(restoredSites);
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, sitesPath);
      }
    );

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [authReady, user]);

  const signInWithGoogle = useCallback(async () => {
    setIsSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      const code =
        error && typeof error === 'object' && 'code' in error
          ? String((error as { code?: unknown }).code)
          : '';
      if (
        code === 'auth/popup-closed-by-user' ||
        code === 'auth/cancelled-popup-request'
      ) {
        return;
      }
      if (code === 'auth/popup-blocked') {
        setAuthError(
          'Google Sign-In popup was blocked by your browser. Please allow popups and try again.'
        );
      } else if (code === 'auth/unauthorized-domain') {
        setAuthError(
          'This domain is not yet authorized in Firebase Authentication settings.'
        );
      } else {
        setAuthError(
          error instanceof Error
            ? error.message
            : 'Unable to sign in with Google.'
        );
      }
    } finally {
      setIsSigningIn(false);
    }
  }, []);

  const signOutUser = useCallback(async () => {
    setAuthError(null);
    try {
      await signOut(auth);
    } catch (error) {
      setAuthError(
        error instanceof Error ? error.message : 'Unable to sign out.'
      );
    }
  }, []);

  const syncSiteToAccount = useCallback(async (site: DomainSite) => {
    const currentUser = auth.currentUser;
    if (!currentUser || !currentUser.emailVerified) return;

    const payload = sanitizeSitePayload(site, currentUser.uid);
    const sitePath = `users/${payload.ownerId}/sites/${payload.id}`;
    const siteRef = doc(db, 'users', payload.ownerId, 'sites', payload.id);

    setIsCloudSyncing(true);
    try {
      // 1. Write or update parent site document first so Master Gate exists for messages
      try {
        const snap = await getDoc(siteRef);
        if (snap.exists()) {
          await updateDoc(siteRef, {
            domainName: payload.domainName,
            tld: payload.tld,
            fullDomain: payload.fullDomain,
            title: payload.title,
            summary: payload.summary,
            html: payload.html,
            sections: payload.sections,
            palette: payload.palette,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(siteRef, {
            ...payload,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, sitePath);
      }

      // 2. Save every chat revision under /users/{uid}/sites/{siteId}/messages/{messageId}
      for (const rev of site.revisions || []) {
        const msgPayload = sanitizeChatMessagePayload(
          rev,
          payload.id,
          payload.ownerId
        );
        const cacheKey = `${payload.ownerId}:${payload.id}:${msgPayload.id}`;
        if (syncedMessageKeysRef.current.has(cacheKey)) {
          continue;
        }
        const msgPath = `${sitePath}/messages/${msgPayload.id}`;
        const msgRef = doc(
          db,
          'users',
          payload.ownerId,
          'sites',
          payload.id,
          'messages',
          msgPayload.id
        );
        try {
          const existingMsg = await getDoc(msgRef);
          if (existingMsg.exists()) {
            await updateDoc(msgRef, {
              prompt: msgPayload.prompt,
              summary: msgPayload.summary,
              attachmentNames: msgPayload.attachmentNames,
              modelUsed: msgPayload.modelUsed,
              fallbackUsed: msgPayload.fallbackUsed,
              updatedAt: serverTimestamp(),
            });
          } else {
            await setDoc(msgRef, {
              ...msgPayload,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
          syncedMessageKeysRef.current.add(cacheKey);
        } catch (error) {
          handleFirestoreError(error, OperationType.WRITE, msgPath);
        }
      }
    } finally {
      setIsCloudSyncing(false);
    }
  }, []);

  const removeSiteFromAccount = useCallback(async (siteId: string) => {
    const currentUser = auth.currentUser;
    if (!currentUser || !currentUser.emailVerified) return;

    const uid = sanitizeId(currentUser.uid);
    const id = sanitizeId(siteId);
    const sitePath = `users/${uid}/sites/${id}`;

    try {
      const msgSnap = await getDocs(
        query(
          collection(db, 'users', uid, 'sites', id, 'messages'),
          where('ownerId', '==', uid)
        )
      );
      for (const msgDoc of msgSnap.docs) {
        await deleteDoc(msgDoc.ref);
        syncedMessageKeysRef.current.delete(`${uid}:${id}:${msgDoc.id}`);
      }
      await deleteDoc(doc(db, 'users', uid, 'sites', id));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, sitePath);
    }
  }, []);

  const clearAuthError = useCallback(() => setAuthError(null), []);

  return (
    <AuthContext.Provider
      value={{
        user,
        authReady,
        isSigningIn,
        authError,
        syncedSiteIds,
        cloudSites,
        isCloudSyncing,
        signInWithGoogle,
        signOutUser,
        syncSiteToAccount,
        removeSiteFromAccount,
        clearAuthError,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside an AuthProvider.');
  }
  return ctx;
}
