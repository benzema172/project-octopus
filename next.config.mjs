function safeOrigin(value) {
  try {
    return value ? new URL(value).origin : null;
  } catch {
    return null;
  }
}

const connectSources = [
  "'self'",
  "https://*.supabase.co",
  "https://*.r2.cloudflarestorage.com",
  safeOrigin(process.env.NEXT_PUBLIC_SUPABASE_URL),
  safeOrigin(process.env.R2_ENDPOINT)
].filter(Boolean);

const scriptSources = ["'self'", "'unsafe-inline'"];

if (process.env.NODE_ENV !== "production") {
  scriptSources.push("'unsafe-eval'");
}

const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src ${scriptSources.join(" ")}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://tile.openstreetmap.org", // TenderLoop map imagery only; no external scripts.
  "font-src 'self' data:",
  `connect-src ${connectSources.join(" ")}`,
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "upgrade-insecure-requests"
].join("; ");

const octopusBuildTimestamp = new Date().toISOString();
const octopusBuildCommit = process.env.VERCEL_GIT_COMMIT_SHA || process.env.GITHUB_SHA || "local";

/** @type {import('next').NextConfig} */
const nextConfig = {
  agentRules: false,
  serverExternalPackages: ["unpdf"],
  reactStrictMode: true,
  poweredByHeader: false,
  env: {
    NEXT_PUBLIC_OCTOPUS_BUILD_TIMESTAMP: octopusBuildTimestamp,
    NEXT_PUBLIC_OCTOPUS_BUILD_COMMIT: octopusBuildCommit
  },
  experimental: {
    optimizePackageImports: ["lucide-react"],
    serverActions: {
      bodySizeLimit: "2mb"
    }
  },
  async headers() {
    return [
      {
        // The source invoice stream is intentionally embeddable only by this app.
        // Keep every other page and API endpoint unframeable.
        source: "/((?!api/company/invoice-quick-preview/file(?:/|$)).*)",
        headers: [
          { key: "Content-Security-Policy", value: contentSecurityPolicy },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-DNS-Prefetch-Control", value: "off" },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" }
        ]
      },
      {
        // WebAssembly permission is scoped to the isolated OCR assets, not normal application pages.
        source: "/tender-ocr-v7/:path*",
        headers: [{ key: "Content-Security-Policy", value: "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; worker-src 'self'; object-src 'none'; frame-ancestors 'none'" }]
      },
      {
        // Dedicated local companion only: no general app access to loopback or remote model endpoints.
        source: "/tender-ollama-v1/:path*",
        headers: [{ key: "Content-Security-Policy", value: "default-src 'none'; script-src 'self'; style-src 'self'; connect-src http://127.0.0.1:11435; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" }, {key:"Referrer-Policy",value:"no-referrer"}, {key:"Cache-Control",value:"no-store"}]
      },
      {
        // Static semantic worker cannot initiate any network request, including same-origin APIs.
        source: "/tender-semantic-v1/:path*",
        headers: [{ key: "Content-Security-Policy", value: "default-src 'none'; script-src 'self'; connect-src 'none'; worker-src 'none'; object-src 'none'; frame-ancestors 'none'" }, {key:"Referrer-Policy",value:"no-referrer"}]
      },
      {
        // Independent local sparse model; inference worker has no network access.
        source: "/tender-sparse-v1/:path*",
        headers: [{ key: "Content-Security-Policy", value: "default-src 'none'; script-src 'self'; connect-src 'none'; worker-src 'none'; object-src 'none'; frame-ancestors 'none'" }, {key:"Referrer-Policy",value:"no-referrer"}]
      },
      {
        source: "/api/company/invoice-quick-preview/file",
        headers: [
          { key: "Content-Security-Policy", value: contentSecurityPolicy.replace("frame-ancestors 'none'", "frame-ancestors 'self'") },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Cache-Control", value: "private, no-store" },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" }
        ]
      }
    ];
  }
};

export default nextConfig;
