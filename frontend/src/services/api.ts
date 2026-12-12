/// <reference types="vite/client" />

import axios from "axios";

// VITE_API_URL is the deployed backend origin, e.g. https://autodrop-idqj.onrender.com.
// It may also be given with the /api suffix already included; the normalizer below
// guarantees the final base ends with exactly one /api so requests never duplicate it.
// VITE_API_BASE is kept for backwards compatibility; "/api" is the local/dev proxy default.
const RAW_API_URL = String(
  import.meta.env.VITE_API_URL ?? import.meta.env.VITE_API_BASE ?? ""
).trim();

function normalizeApiBase(raw: string): string {
  if (!raw) return "/api";
  const trimmed = raw.replace(/\/+$/, "");
  return /\/api$/i.test(trimmed) ? trimmed : `${trimmed}/api`;
}

export const API_BASE = normalizeApiBase(RAW_API_URL);

if (import.meta.env.PROD && !RAW_API_URL) {
  // Fail loudly instead of silently sending API calls to the frontend origin.
  console.error(
    "[api] VITE_API_URL is not set. API requests will hit the frontend origin instead of the backend. " +
      "Set VITE_API_URL to the backend origin (e.g. https://your-service.onrender.com)."
  );
}

export const api = axios.create({
  baseURL: API_BASE,
  withCredentials: true,
  headers: {
    "Content-Type": "application/json",
  },
});

// Attach auth token if available (fallback for non-cookie setups)
api.interceptors.request.use((config: any) => {
  const token = localStorage.getItem("ali_ds_token");
  if (token && config.headers) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (res) => res,
  (error: any) => {
    if (error.response?.status === 401) {
      localStorage.removeItem("ali_ds_token");
      if (typeof window !== "undefined" && window.location.pathname !== "/login") {
        window.location.href = "/login";
      }
    }
    return Promise.reject(error);
  }
);

export type ApiError = {
  error?: string;
  message?: string;
  [key: string]: any;
};

export function extractErrorMessage(error: unknown): string {
  const axiosError = error as any;
  if (axiosError.response?.data) {
    return axiosError.response.data.error ?? axiosError.response.data.message ?? axiosError.message;
  }
  return axiosError?.message ?? "An unexpected error occurred";
}
