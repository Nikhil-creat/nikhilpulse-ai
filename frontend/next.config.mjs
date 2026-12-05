const security = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=()" },
];

// Cloudflare build: static export served by the Worker, which sets headers from edge/dist/_headers.
const edge = process.env.NEXT_PUBLIC_EDGE === "1";

export default {
  output: edge ? "export" : "standalone",
  turbopack: { root: import.meta.dirname },
  ...(edge ? {} : { headers: async () => [{ source: "/:path*", headers: security }] }),
};
