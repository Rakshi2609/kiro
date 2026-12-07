import {
  AuthenticationCreds,
  AuthenticationState,
  BufferJSON,
  initAuthCreds,
  SignalDataTypeMap,
} from '@whiskeysockets/baileys';
import axios from 'axios';

/**
 * Custom Baileys AuthenticationState persisted directly inside our backend database
 * (`whatsapp_auth_sessions` table in PostgreSQL/SQLite) using BufferJSON serialization.
 */
export async function useDbAuthState(
  backendUrl: string,
  sessionId: string,
): Promise<{
  state: AuthenticationState;
  saveCreds: () => Promise<void>;
  clearSession: () => Promise<void>;
}> {
  const baseRoot = backendUrl.replace(/\/$/, '');
  const base = `${baseRoot}/api/v1/wa-auth/${encodeURIComponent(sessionId)}`;
  const memoryCache = new Map<string, any>();

  // Wait for backend DB API to be ready before loading creds so a cold start never overwrites DB creds
  for (let attempt = 0; attempt < 30; attempt += 1) {
    try {
      await axios.get(`${baseRoot}/api/v1/health`, { timeout: 2000 });
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 500));
    }
  }

  const readData = async (key: string): Promise<any | null> => {
    if (memoryCache.has(key)) {
      return memoryCache.get(key);
    }
    let lastErr: any = null;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      try {
        const res = await axios.get(`${base}/${encodeURIComponent(key)}`, { timeout: 5000 });
        if (!res.data?.found || !res.data?.auth_value) {
          return null;
        }
        const parsed = JSON.parse(res.data.auth_value, BufferJSON.reviver);
        memoryCache.set(key, parsed);
        return parsed;
      } catch (err: any) {
        lastErr = err;
        await new Promise((r) => setTimeout(r, 300));
      }
    }
    if (key === 'creds' && lastErr) {
      throw lastErr;
    }
    return null;
  };

  const writeData = async (key: string, data: any): Promise<void> => {
    memoryCache.set(key, data);
    const serialized = JSON.stringify(data, BufferJSON.replacer);
    try {
      await axios.put(
        `${base}/${encodeURIComponent(key)}`,
        { auth_value: serialized },
        { timeout: 5000 },
      );
    } catch (err: any) {
      console.error(`[WA DB Auth] Failed to persist key ${key}: ${err?.message}`);
    }
  };

  const removeData = async (key: string): Promise<void> => {
    memoryCache.delete(key);
    try {
      await axios.delete(`${base}/${encodeURIComponent(key)}`, { timeout: 5000 });
    } catch (err: any) {
      console.error(`[WA DB Auth] Failed to delete key ${key}: ${err?.message}`);
    }
  };

  const creds: AuthenticationCreds = (await readData('creds')) || initAuthCreds();

  return {
    state: {
      creds,
      keys: {
        get: async <T extends keyof SignalDataTypeMap>(type: T, ids: string[]) => {
          const data: { [id: string]: SignalDataTypeMap[T] } = {};
          await Promise.all(
            ids.map(async (id) => {
              const value = await readData(`${type}-${id}`);
              if (value) {
                data[id] = value;
              }
            }),
          );
          return data;
        },
        set: async (data) => {
          const tasks: Promise<void>[] = [];
          for (const category of Object.keys(data)) {
            for (const id of Object.keys(data[category] || {})) {
              const value = data[category][id];
              const key = `${category}-${id}`;
              tasks.push(value ? writeData(key, value) : removeData(key));
            }
          }
          await Promise.all(tasks);
        },
      },
    },
    saveCreds: async () => {
      await writeData('creds', creds);
    },
    clearSession: async () => {
      memoryCache.clear();
      try {
        await axios.delete(base, { timeout: 5000 });
      } catch {
        // Ignore if backend is offline during reset
      }
    },
  };
}
