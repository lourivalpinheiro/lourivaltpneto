import type { NextConfig } from "next";

// As chaves (GEMINI_API_KEY, GROQ_API_KEY, SESSION_SECRET...) ficam no .env da raiz do projeto
// e são carregadas no servidor por src/lib/server/env-raiz.ts.

const nextConfig: NextConfig = {
  // Painel privado e totalmente dinâmico: sem Cache Components.
  poweredByHeader: false,
  experimental: {
    serverActions: { bodySizeLimit: "4mb" }, // upload da foto de perfil
  },
  serverExternalPackages: ["@langchain/langgraph", "@langchain/core", "@langchain/google-genai", "@langchain/groq", "@langchain/langgraph-checkpoint-postgres", "pg", "postgres"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
