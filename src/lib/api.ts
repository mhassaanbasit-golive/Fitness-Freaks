export class ApiError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status: number
  ) {
    super(message);
  }
}

export async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers ?? {});
  headers.set('X-FF-Client', 'portal');
  if (init?.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, {
    ...init,
    headers,
    credentials: 'same-origin',
  });

  const text = await res.text();
  let json: { ok?: boolean; data?: T; error?: { code?: string; message?: string } } | null = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    throw new ApiError('NETWORK_ERROR', 'Server returned an unexpected response.', res.status);
  }

  if (!res.ok || !json?.ok) {
    throw new ApiError(
      json?.error?.code ?? 'REQUEST_FAILED',
      json?.error?.message ?? 'Something went wrong. Please try again.',
      res.status
    );
  }

  return json.data as T;
}
