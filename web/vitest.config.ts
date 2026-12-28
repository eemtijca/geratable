// Configuração do Vitest para contratos, domínio puro, estado local e importação.
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/testes/**/*.test.ts"],
    testTimeout: 20000,
    hookTimeout: 20000,
  },
});
