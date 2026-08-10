'use client';

import { account } from '@/lib/appwrite/client';

/**
 * Wraps fetch with an Appwrite JWT so API routes can identify the caller.
 * Handles session expiry by redirecting to login with a clear message.
 */
export async function authedFetch(url: string, init: RequestInit = {}) {
  let jwt: string;

  try {
    const token = await account.createJWT();
    jwt = token.jwt;
  } catch (err: any) {
    // Session has expired or user is not logged in
    console.warn('[authedFetch] JWT creation failed — session expired:', err.message);
    // Redirect to login with a message
    if (typeof window !== 'undefined') {
      const current = encodeURIComponent(window.location.pathname + window.location.search);
      window.location.href = `/login?expired=1&next=${current}`;
    }
    throw new Error('Your session has expired. Please sign in again.');
  }

  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${jwt}`);
  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, { ...init, headers });

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const message = body.error ?? `Request failed (${res.status})`;

    // Surface permission errors clearly
    if (res.status === 403) {
      throw new Error(`Permission denied: ${message}`);
    }
    if (res.status === 401) {
      if (typeof window !== 'undefined') {
        window.location.href = '/login?expired=1';
      }
      throw new Error('Session expired. Please sign in again.');
    }

    throw new Error(message);
  }

  return res.json();
}
