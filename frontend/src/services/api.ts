/// <reference types="vite/client" />

import axios from "axios";

// VITE_API_URL is the deployed backend origin (e.g. https://<service>.onrender.com/api).
// VITE_API_BASE is kept for backwards compatibility; "/api" is the local/dev proxy default.
const API_BASE = (
  import.meta.env.VITE_API_URL ??
  import.meta.env.VITE_API_BASE ??
  "/api"
).replace(/\/+$/, "");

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
