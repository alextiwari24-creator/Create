export async function safeReadJson<T>(res: Response): Promise<T> {
  const text = await res.text();
  if (!text) return {} as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    if (!res.ok) {
      throw new Error(
        `Server returned HTTP ${res.status}. Backend actions require the DomainCraft server.`
      );
    }
    throw new Error('Received an unexpected non-JSON response from the server.');
  }
}
