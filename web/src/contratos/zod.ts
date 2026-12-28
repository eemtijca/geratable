// Instância única do Zod em modo sem compilação dinâmica (compatível com CSP estrita).
import { z } from "zod";

z.config({ jitless: true });

export { z };
