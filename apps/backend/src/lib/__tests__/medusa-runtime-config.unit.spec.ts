import { buildMedusaHttpConfig, isCommercePreviewHealthOnly } from "../medusa-runtime-config";

describe("buildMedusaHttpConfig", () => {
  it("keeps local CORS defaults and development secret fallbacks outside production-like environments", () => {
    const config = buildMedusaHttpConfig({
      NODE_ENV: "development",
    });

    expect(config.storeCors).toContain("http://localhost:3001");
    expect(config.adminCors).toContain("http://localhost:9000");
    expect(config.authCors).toContain("http://localhost:8000");
    expect(config.jwtSecret).toBe("supersecret");
    expect(config.cookieSecret).toBe("supersecret");
  });

  it("uses only explicit CORS origins in staging", () => {
    const config = buildMedusaHttpConfig({
      APP_ENV: "staging",
      STORE_CORS: " https://store.staging.example.com ,https://store.staging.example.com",
      ADMIN_CORS: "https://api.staging.example.com",
      AUTH_CORS: "https://store.staging.example.com, https://api.staging.example.com",
      JWT_SECRET: "staging-jwt-secret-with-at-least-32-chars",
      COOKIE_SECRET: "staging-cookie-secret-with-at-least-32",
    });

    expect(config.storeCors).toBe("https://store.staging.example.com");
    expect(config.adminCors).toBe("https://api.staging.example.com");
    expect(config.authCors).toBe(
      "https://store.staging.example.com,https://api.staging.example.com",
    );
    expect(config.storeCors).not.toContain("localhost");
    expect(config.authCors).not.toContain("127.0.0.1");
  });

  describe.each(["preview", "commerce-preview", "custom-environment"])("%s release runtime", (appEnv) => {
    const previewEnv = {
      NODE_ENV: "production",
      APP_ENV: appEnv,
      STORE_CORS: "https://store.preview.example.test",
      ADMIN_CORS: "https://api.preview.example.test",
      AUTH_CORS: "https://store.preview.example.test,https://api.preview.example.test",
      JWT_SECRET: "synthetic-jwt-key-only-for-runtime-config-tests",
      COOKIE_SECRET: "synthetic-cookie-key-only-for-runtime-config-tests",
    };

    it("uses the configured HTTPS origins only", () => {
      const config = buildMedusaHttpConfig(previewEnv);
      expect(config.storeCors).toBe(previewEnv.STORE_CORS);
      expect(config.adminCors).toBe(previewEnv.ADMIN_CORS);
      expect(config.authCors).toBe(previewEnv.AUTH_CORS);
    });

    it("requires all origins and non-placeholder runtime credentials", () => {
      expect(() => buildMedusaHttpConfig({ ...previewEnv, AUTH_CORS: "" }))
        .toThrow(`AUTH_CORS is required in ${appEnv}`);
      expect(() => buildMedusaHttpConfig({ ...previewEnv, JWT_SECRET: "" }))
        .toThrow(`JWT_SECRET is required in ${appEnv}`);
      expect(() => buildMedusaHttpConfig({ ...previewEnv, COOKIE_SECRET: "changeme" }))
        .toThrow(`COOKIE_SECRET must not use a development placeholder in ${appEnv}`);
    });
  });

  it("keeps explicit commerce preview strict even outside the Compose launcher", () => {
    expect(() => buildMedusaHttpConfig({ APP_ENV: "commerce-preview" }))
      .toThrow("STORE_CORS is required in commerce-preview");
  });

  it("accepts Coolify Medusa secret aliases during staging image builds", () => {
    const config = buildMedusaHttpConfig({
      APP_ENV: "staging",
      STORE_CORS: "https://store.staging.example.com",
      ADMIN_CORS: "https://api.staging.example.com",
      AUTH_CORS: "https://store.staging.example.com,https://api.staging.example.com",
      MEDUSA_JWT_SECRET: "staging-jwt-secret-from-coolify-alias-64-chars",
      MEDUSA_COOKIE_SECRET: "staging-cookie-secret-from-coolify-alias-64-chars",
    });

    expect(config.jwtSecret).toBe(
      "staging-jwt-secret-from-coolify-alias-64-chars",
    );
    expect(config.cookieSecret).toBe(
      "staging-cookie-secret-from-coolify-alias-64-chars",
    );
  });

  it("requires explicit CORS values in production-like environments", () => {
    expect(() =>
      buildMedusaHttpConfig({
        APP_ENV: "production",
        STORE_CORS: "https://store.example.com",
        ADMIN_CORS: "https://api.example.com",
        JWT_SECRET: "production-jwt-secret-with-at-least-32",
        COOKIE_SECRET: "production-cookie-secret-at-least-32",
      }),
    ).toThrow("AUTH_CORS is required in production");
  });

  it("rejects missing or development secrets in production-like environments", () => {
    expect(() =>
      buildMedusaHttpConfig({
        APP_ENV: "staging",
        STORE_CORS: "https://store.staging.example.com",
        ADMIN_CORS: "https://api.staging.example.com",
        AUTH_CORS: "https://store.staging.example.com,https://api.staging.example.com",
        JWT_SECRET: "supersecret",
        COOKIE_SECRET: "staging-cookie-secret-with-at-least-32",
      }),
    ).toThrow("JWT_SECRET must not use a development placeholder in staging");

    expect(() =>
      buildMedusaHttpConfig({
        NODE_ENV: "production",
        STORE_CORS: "https://store.example.com",
        ADMIN_CORS: "https://api.example.com",
        AUTH_CORS: "https://store.example.com,https://api.example.com",
        COOKIE_SECRET: "production-cookie-secret-at-least-32",
      }),
    ).toThrow("JWT_SECRET is required in production");
  });

  it("rejects copied placeholder secrets in production-like environments", () => {
    expect(() =>
      buildMedusaHttpConfig({
        APP_ENV: "staging",
        STORE_CORS: "https://store.staging.example.com",
        ADMIN_CORS: "https://api.staging.example.com",
        AUTH_CORS: "https://store.staging.example.com,https://api.staging.example.com",
        JWT_SECRET: "replace_with_staging_random_64_char_secret",
        COOKIE_SECRET: "staging-cookie-secret-with-at-least-32",
      }),
    ).toThrow("JWT_SECRET must not use a development placeholder in staging");
  });
});

describe("isCommercePreviewHealthOnly", () => {
  const bootstrap = {
    APP_ENV: "commerce-preview",
    NODE_ENV: "production",
    COMMERCE_PREVIEW_HEALTH_ONLY: "true",
  };

  it("allows only explicit isolated production bootstrap; full profiles are unchanged", () => {
    expect(isCommercePreviewHealthOnly(bootstrap)).toBe(true);
    expect(isCommercePreviewHealthOnly({ APP_ENV: "commerce-preview", NODE_ENV: "production" })).toBe(false);
    expect(isCommercePreviewHealthOnly({ APP_ENV: "production", NODE_ENV: "production", STRIPE_SECRET_KEY: "fixture" })).toBe(false);
    expect(() => isCommercePreviewHealthOnly({ ...bootstrap, APP_ENV: "staging" })).toThrow();
    expect(() => isCommercePreviewHealthOnly({ ...bootstrap, NODE_ENV: "development" })).toThrow();
  });

  it.each(["STRIPE_SECRET_KEY", "NEXT_PUBLIC_STRIPE_KEY", "STRIPE_WEBHOOK_SECRET"])(
    "fails closed when %s is set",
    (key) => {
      expect(() => isCommercePreviewHealthOnly({ ...bootstrap, [key]: "inert-fixture" })).toThrow();
    },
  );
});
