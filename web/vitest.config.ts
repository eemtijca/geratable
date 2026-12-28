// Configuração enxuta do Vitest para os testes de contrato da Fase 1.
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/testes/**/*.test.ts"],
  },
});
