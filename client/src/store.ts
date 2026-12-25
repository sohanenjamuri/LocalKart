import { configureStore } from "@reduxjs/toolkit";
import { createApi, fetchBaseQuery } from "@reduxjs/toolkit/query/react";
export type User = {
  id: string;
  name: string;
  email: string;
  role: "customer" | "vendor" | "admin";
  verified: boolean;
  phone?: string;
  gender?: string;
  priceAlerts?: boolean;
  dark?: boolean;
  language?: string;
  emailUpdates?: boolean;
  pendingEmail?: string;
};
export type Session = { user: User; accessToken: string };
let access = "";
export const currentToken = () => access;
export const apiRoot = import.meta.env.VITE_API_URL || "/api/v1";
export async function marketRequest<T>(
  path: string,
  method = "GET",
  data?: object,
  position?: string,
  key?: string,
): Promise<T> {
  const file = data instanceof File;
  const response = await fetch(apiRoot + path, {
    method,
    credentials: "include",
    headers: {
      ...(key ? { "Idempotency-Key": key } : {}),
      ...(position ? { "x-position": position } : {}),
      ...(access ? { Authorization: "Bearer " + access } : {}),
      ...(data
        ? { "Content-Type": file ? data.type : "application/json" }
        : {}),
    },
    body: file ? data : JSON.stringify(data),
  });
  if (
    response.ok &&
    response.headers.get("content-type")?.includes("application/pdf")
  )
    return (await response.blob()) as T;
  const result = await response.json().catch(() => ({}));
  if (!response.ok)
    throw Object.assign(new Error(result.message || "Request failed"), {
      status: response.status,
      storeStatus: result.storeStatus,
    });
  return result;
}
export function setToken(value: string) {
  access = value;
}
const base = fetchBaseQuery({
  baseUrl: import.meta.env.VITE_API_URL || "/api/v1",
  credentials: "include",
  prepareHeaders: (h) => {
    if (access) h.set("authorization", "Bearer " + access);
  },
});
export const api = createApi({
  baseQuery: base,
  endpoints: (b) => ({
    action: b.mutation<Session, { path: string; data?: object }>({
      query: ({ path, data }) => ({
        url: "auth/" + path,
        method: "POST",
        body: data || {},
      }),
    }),
    profile: b.mutation<User, { role: string; name?: string }>({
      query: ({ role, name }) =>
        name
          ? { url: "users/profile", method: "PATCH", body: { name } }
          : role + "/dashboard",
    }),
  }),
});
export const store = configureStore({
  reducer: { [api.reducerPath]: api.reducer },
  middleware: (g) => g().concat(api.middleware),
});
