type RuntimeEnv = Record<string, string | undefined>;

const developmentCorsDefaults = {
  storeCors: [
    "http://localhost:3001",
    "http://127.0.0.1:3001",
    "http://localhost:8000",
  ],
  adminCors: ["http://localhost:9000", "http://127.0.0.1:9000"],
  authCors: [
    "http://localhost:3001",
    "http://127.0.0.1:3001",
    "http://localhost:9000",
    "http://127.0.0.1:9000",
    "http://localhost:8000",
  ],
} as const;

const weakSecretValues = new Set([
  "changeme",
  "change-me",
  "password",
  "replace-with-random-64-char-secret",
  "secret",
  "supersecret",
]);

function isWeakSecret(value: string) {
  const normalized = value.toLowerCase();

  return (
    normalized.length < 32 ||
    weakSecretValues.has(normalized) ||
    normalized.includes("replace") ||
    normalized.includes("example")
  );
}

function getSecretValues(
  env: RuntimeEnv,
  name: "JWT_SECRET" | "COOKIE_SECRET",
) {
  const aliasName = `MEDUSA_${name}`;

  return [env[name], env[aliasName]]
    .map((value) => value?.trim())
    .filter((value): value is string => Boolean(value));
}

function getRuntimeName(env: RuntimeEnv) {
  return (env.APP_ENV || env.NODE_ENV || "development").toLowerCase();
}

export const isCommercePreview = (env: RuntimeEnv = process.env) =>
  env.APP_ENV?.trim().toLowerCase() === "commerce-preview";

/** A private bootstrap validates health without loading a payment SDK/provider. */
export function isCommercePreviewHealthOnly(env: RuntimeEnv = process.env) {
  if (env.COMMERCE_PREVIEW_HEALTH_ONLY !== "true") return false;
  if (!isCommercePreview(env) || env.NODE_ENV !== "production") {
    throw new Error("Health-only bootstrap requires the commerce-preview production runtime");
  }
  if ([env.STRIPE_SECRET_KEY, env.NEXT_PUBLIC_STRIPE_KEY, env.STRIPE_WEBHOOK_SECRET].some(Boolean)) {
    throw new Error("Health-only bootstrap cannot be configured with Stripe credentials");
  }
  return true;
}

const PREVIEW_ORIGIN = "https://commerce-preview.3dbytetech.com.au";

/** Sandbox opt-in only. Non-preview Stripe configuration is unchanged. */
export function getMedusaStripeOptions(env: RuntimeEnv = process.env) {
  const healthOnly = isCommercePreviewHealthOnly(env);
  const requested = env.COMMERCE_PREVIEW_STRIPE_SANDBOX === "true";
  const apiKey = env.STRIPE_SECRET_KEY;
  const webhookSecret = env.STRIPE_WEBHOOK_SECRET;
  if (!requested) {
    return healthOnly || isCommercePreview(env) ? undefined : { apiKey, webhookSecret };
  }
  if (
    env.APP_ENV !== "commerce-preview" ||
    env.NODE_ENV !== "production" ||
    env.COMMERCE_PREVIEW_HEALTH_ONLY !== "false" ||
    env.STORE_CORS !== PREVIEW_ORIGIN ||
    env.STOREFRONT_URL !== PREVIEW_ORIGIN ||
    env.ORDER_EMAILS_ENABLED !== "false" ||
    !/^[sr]k_test_[A-Za-z0-9_]{16,256}$/.test(apiKey ?? "") ||
    !/^whsec_[A-Za-z0-9_]{16,256}$/.test(webhookSecret ?? "") ||
    !/^pk_test_[A-Za-z0-9_]{16,256}$/.test(env.NEXT_PUBLIC_STRIPE_KEY ?? "")
  ) {
    // Prefixes gate mode. Pairing with the isolated Stripe sandbox still
    // requires a separately verified operator preflight.
    throw new Error("Stripe sandbox requires isolated preview and complete test credentials");
  }
  return { apiKey, webhookSecret };
}

/** Durable event processing is available only in the isolated signed-hook candidate. */
export function getPreviewStripeEventBusOptions(env: RuntimeEnv = process.env) {
  if (env.COMMERCE_PREVIEW_STRIPE_PROCESS_WEBHOOKS !== "true") return undefined;
  if (
    env.COMMERCE_PREVIEW_STRIPE_SANDBOX !== "true" ||
    env.MEDUSA_WORKER_MODE !== "shared" ||
    env.REDIS_URL !== "redis://redis:6379/0"
  ) {
    throw new Error("Sandbox webhook processing requires the private shared Medusa and Redis");
  }
  getMedusaStripeOptions(env); // Enforce complete test-only credentials and isolated runtime.
  return { redisUrl: env.REDIS_URL, queueName: "commerce-preview-stripe-events" };
}

function isProductionLike(env: RuntimeEnv) {
  const appEnv = env.APP_ENV?.toLowerCase();
  // An isolated preview is a production build, not a development runtime.
  // A deployment label may keep staging strict, but cannot relax release builds.
  return (
    env.NODE_ENV === "production" ||
    appEnv === "staging" ||
    appEnv === "production" ||
    isCommercePreview(env)
  );
}

function parseCorsOrigins(value: string | undefined) {
  return Array.from(
    new Set(
      (value || "")
        .split(",")
        .map((origin) => origin.trim())
        .filter(Boolean),
    ),
  );
}

function readCorsValue(
  env: RuntimeEnv,
  name: "STORE_CORS" | "ADMIN_CORS" | "AUTH_CORS",
  developmentDefaults: readonly string[],
) {
  const configuredOrigins = parseCorsOrigins(env[name]);

  if (isProductionLike(env)) {
    if (configuredOrigins.length === 0) {
      throw new Error(`${name} is required in ${getRuntimeName(env)}`);
    }

    return configuredOrigins.join(",");
  }

  return Array.from(
    new Set([...configuredOrigins, ...developmentDefaults]),
  ).join(",");
}

export function resolveRuntimeSecret(
  name: "JWT_SECRET" | "COOKIE_SECRET",
  env: RuntimeEnv = process.env,
) {
  const values = getSecretValues(env, name);
  const value = values.find((candidate) => !isWeakSecret(candidate));

  if (!isProductionLike(env)) {
    return values[0] || "supersecret";
  }

  if (!value) {
    throw new Error(
      values.length === 0
        ? `${name} is required in ${getRuntimeName(env)}`
        : `${name} must not use a development placeholder in ${getRuntimeName(env)}`,
    );
  }

  return value;
}

export function buildMedusaHttpConfig(env: RuntimeEnv = process.env) {
  return {
    storeCors: readCorsValue(
      env,
      "STORE_CORS",
      developmentCorsDefaults.storeCors,
    ),
    adminCors: readCorsValue(
      env,
      "ADMIN_CORS",
      developmentCorsDefaults.adminCors,
    ),
    authCors: readCorsValue(
      env,
      "AUTH_CORS",
      developmentCorsDefaults.authCors,
    ),
    jwtSecret: resolveRuntimeSecret("JWT_SECRET", env),
    cookieSecret: resolveRuntimeSecret("COOKIE_SECRET", env),
  };
}
