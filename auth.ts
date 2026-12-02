import NextAuth, { type NextAuthConfig } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import MicrosoftEntraID from "next-auth/providers/microsoft-entra-id";
import { getToken } from "next-auth/jwt";
import { cookies, headers } from "next/headers";
import { getEnv } from "@/lib/env";
import { logger } from "@/lib/logger";

declare module "next-auth/jwt" {
  interface JWT {
    accessToken?: string;
    refreshToken?: string;
    expiresAt?: number;
  }
}

const GRAPH_SCOPES = "openid profile email offline_access User.Read OnlineMeetings.ReadWrite";

async function refreshMicrosoftToken(refreshToken: string): Promise<{
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
} | null> {
  const env = getEnv();
  if (!env.AUTH_MICROSOFT_ENTRA_ID_ISSUER) return null;
  const issuerBase = env.AUTH_MICROSOFT_ENTRA_ID_ISSUER.replace(/\/+$/, "").replace(/\/v2\.0$/, "");
  const res = await fetch(`${issuerBase}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env.AUTH_MICROSOFT_ENTRA_ID_ID ?? "",
      client_secret: env.AUTH_MICROSOFT_ENTRA_ID_SECRET ?? "",
      grant_type: "refresh_token",
      refresh_token: refreshToken,
      scope: GRAPH_SCOPES,
    }),
  });
  if (!res.ok) {
    logger.warn({ status: res.status }, "auth.graph_refresh_failed");
    return null;
  }
  const body = (await res.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
  };
  if (!body.access_token) return null;
  return {
    accessToken: body.access_token,
    refreshToken: body.refresh_token ?? refreshToken,
    expiresAt: Math.floor(Date.now() / 1000) + (body.expires_in ?? 3600),
  };
}

function buildConfig(): NextAuthConfig {
  const env = getEnv();
  // Behind Docker and a reverse proxy the server only sees its bind address; pin the public URL explicitly.
  process.env.AUTH_URL ??= env.APP_URL;
  const providers: NextAuthConfig["providers"] = [];

  if (env.AUTH_MICROSOFT_ENTRA_ID_ID && env.AUTH_MICROSOFT_ENTRA_ID_SECRET && env.AUTH_MICROSOFT_ENTRA_ID_ISSUER) {
    providers.push(
      MicrosoftEntraID({
        clientId: env.AUTH_MICROSOFT_ENTRA_ID_ID,
        clientSecret: env.AUTH_MICROSOFT_ENTRA_ID_SECRET,
        issuer: env.AUTH_MICROSOFT_ENTRA_ID_ISSUER,
        authorization: { params: { scope: GRAPH_SCOPES } },
      }),
    );
  }

  if (env.AUTH_DEV_LOGIN) {
    // Development convenience for the mock provider. Never enable on a public deployment.
    providers.push(
      Credentials({
        id: "dev",
        name: "Dev login",
        credentials: { email: { label: "Email", type: "email" } },
        authorize: async (c) => {
          const email = String(c?.email ?? "").trim().toLowerCase();
          if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return null;
          return { id: email, email, name: email.split("@")[0] };
        },
      }),
    );
  }

  return {
    providers,
    session: { strategy: "jwt", maxAge: 8 * 3600 },
    pages: { signIn: "/login" },
    trustHost: true,
    callbacks: {
      // Microsoft tokens live only inside the encrypted session cookie; they are never copied into the session object
      // that /api/auth/session returns to the browser.
      async jwt({ token, account }) {
        if (account?.provider === "microsoft-entra-id") {
          token.accessToken = account.access_token;
          token.refreshToken = account.refresh_token;
          token.expiresAt = account.expires_at;
          return token;
        }
        if (token.accessToken && token.expiresAt && token.expiresAt * 1000 <= Date.now() + 60_000 && token.refreshToken) {
          const refreshed = await refreshMicrosoftToken(token.refreshToken);
          if (refreshed) {
            token.accessToken = refreshed.accessToken;
            token.refreshToken = refreshed.refreshToken;
            token.expiresAt = refreshed.expiresAt;
          }
        }
        return token;
      },
    },
  };
}

export const { handlers, auth, signIn, signOut } = NextAuth(() => buildConfig());

/** Server-only: returns a valid Microsoft Graph access token for the signed-in host, refreshing if needed. */
export async function getGraphAccessToken(): Promise<string | undefined> {
  const env = getEnv();
  const secure = env.APP_URL.startsWith("https://");
  const token = await getToken({
    req: { headers: await headers() } as never,
    secret: env.AUTH_SECRET,
    secureCookie: secure,
    salt: secure ? "__Secure-authjs.session-token" : "authjs.session-token",
  });
  void cookies;
  if (!token?.accessToken) return undefined;
  if (token.expiresAt && token.expiresAt * 1000 > Date.now() + 60_000) return token.accessToken;
  if (!token.refreshToken) return undefined;

  const refreshed = await refreshMicrosoftToken(token.refreshToken);
  return refreshed?.accessToken;
}
