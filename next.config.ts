export default {
  logging: { incomingRequests: { ignore: [/^\/drive-return(?:[/?]|$)/] } },
  async headers() {
    return [
      {
        source: "/drive-return",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "Cache-Control", value: "private, no-store" },
        ],
      },
    ];
  },
  devIndicators: false,
  agentRules: false,
  experimental: { agentUpgrade: false },
};
