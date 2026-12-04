const security = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=()" },
];

export default {
  output: "standalone",
  turbopack: { root: import.meta.dirname },
  headers: async () => [{ source: "/:path*", headers: security }],
};
