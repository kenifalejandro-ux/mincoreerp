/** tests/uuid-sin-https.test.ts — sin https el navegador no trae `crypto.randomUUID` y la app no dejaba registrar. */
import { describe, expect, it } from "vitest";

import { uuidV4 } from "../client/src/config/uuidSinHttps";

describe("UUID sin https", () => {
  it("arma un UUID v4 válido y distinto cada vez", () => {
    const varios = Array.from({ length: 500 }, () => uuidV4());
    for (const u of varios) {
      expect(u).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    }
    expect(new Set(varios).size).toBe(varios.length);
  });
});
