var __getOwnPropNames = Object.getOwnPropertyNames;
var __commonJS = (cb, mod) => function __require() {
  try {
    return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
  } catch (e) {
    throw mod = 0, e;
  }
};

// config.js
var require_config = __commonJS({
  "config.js"(exports2, module2) {
    require("dotenv").config();
    var config2 = {
      appName: "PROJECT SUNTIK",
      port: Number(process.env.PORT || 3e3),
      nodeEnv: process.env.NODE_ENV || "development",
      databaseUrl: process.env.DATABASE_URL,
      jwtSecret: process.env.JWT_SECRET,
      telegramBotToken: process.env.TELEGRAM_BOT_TOKEN || "",
      telegramAdminIds: (process.env.TELEGRAM_ADMIN_IDS || "").split(",").map((v) => v.trim()).filter(Boolean),
      corsOrigin: process.env.CORS_ORIGIN || "http://localhost:3000",
      publicBaseUrl: process.env.PUBLIC_BASE_URL || "http://localhost:3000",
      depositMin: Number(process.env.DEPOSIT_MIN || 1e4),
      referralPercent: Number(process.env.REFERRAL_PERCENT || 5),
      paymentInstructions: process.env.PAYMENT_INSTRUCTIONS || "Hubungi admin untuk instruksi pembayaran.",
      gatewayWebhookSecret: process.env.GATEWAY_WEBHOOK_SECRET || "",
      autoDepositExpireMinutes: Number(process.env.AUTO_DEPOSIT_EXPIRE_MINUTES || 60),
      contactWhatsapp: process.env.CONTACT_WHATSAPP || "",
      contactTelegram: process.env.CONTACT_TELEGRAM || "",
      enableWorker: process.env.ENABLE_WORKER !== "false"
    };
    if (!config2.databaseUrl) throw new Error("DATABASE_URL belum diatur.");
    if (!config2.jwtSecret || config2.jwtSecret.length < 32) {
      throw new Error("JWT_SECRET wajib diisi dengan minimal 32 karakter.");
    }
    module2.exports = Object.freeze(config2);
  }
});

// backend/db.js
var require_db = __commonJS({
  "backend/db.js"(exports2, module2) {
    var { PrismaClient } = require("@prisma/client");
    var prisma = new PrismaClient({
      log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"]
    });
    module2.exports = prisma;
  }
});

// backend/validators/auth.js
var require_auth = __commonJS({
  "backend/validators/auth.js"(exports2, module2) {
    var { z } = require("zod");
    var registerSchema = z.object({
      name: z.string().trim().min(2).max(80),
      email: z.email().max(190),
      password: z.string().min(10).max(128),
      referralCode: z.string().trim().max(60).optional()
    });
    var loginSchema = z.object({
      email: z.email().max(190),
      password: z.string().min(1).max(128)
    });
    module2.exports = { registerSchema, loginSchema };
  }
});

// backend/routes/auth.js
var require_auth2 = __commonJS({
  "backend/routes/auth.js"(exports2, module2) {
    var router = require("express").Router();
    var rateLimit2 = require("express-rate-limit");
    var authLimiter = rateLimit2({ windowMs: 15 * 6e4, limit: 30, standardHeaders: true, legacyHeaders: false });
    router.use(authLimiter);
    var bcrypt = require("bcryptjs");
    var jwt = require("jsonwebtoken");
    var prisma = require_db();
    var config2 = require_config();
    var { registerSchema, loginSchema } = require_auth();
    router.post("/register", async (req, res, next) => {
      try {
        const input = registerSchema.parse(req.body);
        const email = input.email.toLowerCase();
        const exists = await prisma.user.findUnique({ where: { email } });
        if (exists) return res.status(409).json({ error: "EMAIL_ALREADY_REGISTERED" });
        const passwordHash = await bcrypt.hash(input.password, 12);
        const referrer = input.referralCode ? await prisma.user.findUnique({ where: { referralCode: input.referralCode }, select: { id: true } }) : null;
        const user = await prisma.user.create({
          data: { name: input.name, email, passwordHash, referredById: referrer ? referrer.id : null },
          select: { id: true, name: true, email: true, role: true, balance: true, referralCode: true }
        });
        res.status(201).json({ user });
      } catch (err) {
        next(err);
      }
    });
    router.post("/login", async (req, res, next) => {
      try {
        const input = loginSchema.parse(req.body);
        const user = await prisma.user.findUnique({ where: { email: input.email.toLowerCase() } });
        if (!user || !user.isActive || !await bcrypt.compare(input.password, user.passwordHash)) {
          return res.status(401).json({ error: "INVALID_CREDENTIALS" });
        }
        const token = jwt.sign({ sub: user.id, role: user.role }, config2.jwtSecret, { expiresIn: "12h" });
        res.json({
          token,
          user: { id: user.id, name: user.name, email: user.email, role: user.role, balance: user.balance, referralCode: user.referralCode }
        });
      } catch (err) {
        next(err);
      }
    });
    module2.exports = router;
  }
});

// backend/routes/services.js
var require_services = __commonJS({
  "backend/routes/services.js"(exports2, module2) {
    var router = require("express").Router();
    var prisma = require_db();
    router.get("/", async (req, res, next) => {
      try {
        const { q, category } = req.query;
        const services = await prisma.service.findMany({
          where: {
            isActive: true,
            noDropVerified: true,
            ...category ? { category: String(category) } : {},
            ...q ? { name: { contains: String(q), mode: "insensitive" } } : {}
          },
          select: {
            id: true,
            code: true,
            name: true,
            category: true,
            description: true,
            pricePer1000: true,
            minQuantity: true,
            maxQuantity: true
          },
          orderBy: [{ category: "asc" }, { name: "asc" }]
        });
        res.json({ services });
      } catch (err) {
        next(err);
      }
    });
    router.get("/categories", async (_req, res, next) => {
      try {
        const categories = await prisma.category.findMany({
          where: { isActive: true, services: { some: { isActive: true, noDropVerified: true } } },
          orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
          select: { id: true, name: true, icon: true }
        });
        res.json({ categories });
      } catch (err) {
        next(err);
      }
    });
    router.get("/:id/stats", async (req, res, next) => {
      try {
        const svc = await prisma.service.findFirst({ where: { id: req.params.id, isActive: true, noDropVerified: true }, select: { id: true } });
        if (!svc) return res.status(404).json({ error: "SERVICE_NOT_FOUND" });
        const [groups, done] = await Promise.all([
          prisma.order.groupBy({ by: ["status"], where: { serviceId: svc.id }, _count: { _all: true } }),
          prisma.order.findMany({
            where: { serviceId: svc.id, status: "COMPLETED" },
            orderBy: { updatedAt: "desc" },
            take: 30,
            select: { createdAt: true, updatedAt: true, quantity: true }
          })
        ]);
        const counts = Object.fromEntries(groups.map((g) => [g.status, g._count._all]));
        const mins = done.map((o) => Math.max(1, Math.round((o.updatedAt - o.createdAt) / 6e4)));
        res.json({
          counts,
          total: groups.reduce((a, g) => a + g._count._all, 0),
          avgMinutes: mins.length ? Math.round(mins.reduce((a, b) => a + b, 0) / mins.length) : null,
          recent: done.slice(0, 3).map((o, i) => ({ minutes: mins[i], finishedAt: o.updatedAt, quantity: o.quantity }))
        });
      } catch (err) {
        next(err);
      }
    });
    module2.exports = router;
  }
});

// backend/middleware/auth.js
var require_auth3 = __commonJS({
  "backend/middleware/auth.js"(exports2, module2) {
    var jwt = require("jsonwebtoken");
    var config2 = require_config();
    var prisma = require_db();
    async function requireAuth(req, res, next) {
      try {
        const header = req.headers.authorization || "";
        const token = header.startsWith("Bearer ") ? header.slice(7) : null;
        if (!token) return res.status(401).json({ error: "AUTH_REQUIRED" });
        const payload = jwt.verify(token, config2.jwtSecret);
        const user = await prisma.user.findUnique({ where: { id: payload.sub } });
        if (!user || !user.isActive) return res.status(401).json({ error: "INVALID_ACCOUNT" });
        req.user = user;
        next();
      } catch {
        return res.status(401).json({ error: "INVALID_TOKEN" });
      }
    }
    function requireAdmin(req, res, next) {
      if (!req.user || !["ADMIN", "OWNER"].includes(req.user.role)) {
        return res.status(403).json({ error: "ADMIN_ONLY" });
      }
      next();
    }
    function requireOwner(req, res, next) {
      if (!req.user || req.user.role !== "OWNER") return res.status(403).json({ error: "OWNER_ONLY" });
      next();
    }
    module2.exports = { requireAuth, requireAdmin, requireOwner };
  }
});

// backend/lib/money.js
var require_money = __commonJS({
  "backend/lib/money.js"(exports2, module2) {
    var round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
    var ceil2 = (n) => Math.ceil(Number(n) * 100 - 1e-9) / 100;
    function httpError(status, message, extra = {}) {
      return Object.assign(new Error(message), { status, ...extra });
    }
    module2.exports = { round2, ceil2, httpError };
  }
});

// backend/lib/orders.js
var require_orders = __commonJS({
  "backend/lib/orders.js"(exports2, module2) {
    var prisma = require_db();
    var { ceil2, httpError } = require_money();
    function validLink(raw) {
      try {
        const u = new URL(raw);
        return ["http:", "https:"].includes(u.protocol) && String(raw).length <= 2048;
      } catch {
        return false;
      }
    }
    async function createOrder({ user, serviceId, serviceCode, targetUrl, quantity, idempotencyKey }) {
      if (!validLink(targetUrl)) throw httpError(400, "INVALID_LINK");
      if (!Number.isInteger(quantity) || quantity <= 0) throw httpError(400, "QUANTITY_OUT_OF_RANGE");
      const previous = await prisma.order.findUnique({ where: { idempotencyKey } });
      if (previous) {
        if (previous.userId !== user.id) throw httpError(409, "IDEMPOTENCY_KEY_IN_USE");
        return { order: previous, replayed: true };
      }
      const service = await prisma.service.findFirst({
        where: { ...serviceId ? { id: serviceId } : { code: serviceCode }, isActive: true, noDropVerified: true }
      });
      if (!service) throw httpError(404, "SERVICE_NOT_FOUND");
      if (quantity < service.minQuantity || quantity > service.maxQuantity)
        throw httpError(400, "QUANTITY_OUT_OF_RANGE", { min: service.minQuantity, max: service.maxQuantity });
      const charge = ceil2(Number(service.pricePer1000) * quantity / 1e3);
      if (!Number.isFinite(charge) || charge <= 0) throw httpError(400, "INVALID_CHARGE");
      const order = await prisma.$transaction(async (tx) => {
        const current = await tx.user.findUnique({ where: { id: user.id } });
        if (!current || !current.isActive || Number(current.balance) < charge) throw httpError(400, "INSUFFICIENT_BALANCE");
        await tx.user.update({ where: { id: user.id }, data: { balance: { decrement: charge } } });
        const o = await tx.order.create({ data: { userId: user.id, serviceId: service.id, targetUrl, quantity, charge, idempotencyKey } });
        await tx.ledgerEntry.create({ data: { userId: user.id, type: "ORDER", amount: -charge, reference: `order:${o.id}`, description: `Order ${o.code ?? o.id}` } });
        return o;
      }, { isolationLevel: "Serializable" });
      return { order, replayed: false };
    }
    module2.exports = { createOrder, validLink };
  }
});

// backend/routes/orders.js
var require_orders2 = __commonJS({
  "backend/routes/orders.js"(exports2, module2) {
    var router = require("express").Router();
    var { z } = require("zod");
    var prisma = require_db();
    var { requireAuth } = require_auth3();
    var { createOrder } = require_orders();
    var orderSchema = z.object({
      serviceId: z.string().min(1),
      targetUrl: z.string().max(2048),
      quantity: z.number().int().positive(),
      idempotencyKey: z.string().min(16).max(100)
    });
    router.post("/", requireAuth, async (req, res, next) => {
      try {
        const input = orderSchema.parse(req.body);
        const { order, replayed } = await createOrder({ user: req.user, ...input });
        res.status(replayed ? 200 : 201).json({ order, ...replayed ? { replayed: true } : {} });
      } catch (err) {
        next(err);
      }
    });
    router.get("/mine", requireAuth, async (req, res, next) => {
      try {
        const orders = await prisma.order.findMany({
          where: { userId: req.user.id },
          include: { service: { select: { name: true, category: true } } },
          orderBy: { createdAt: "desc" },
          take: 100
        });
        res.json({ orders });
      } catch (err) {
        next(err);
      }
    });
    module2.exports = router;
  }
});

// backend/lib/nodrop.js
var require_nodrop = __commonJS({
  "backend/lib/nodrop.js"(exports2, module2) {
    var POSITIVE_DROP = /\b(?:no|non|zero|anti|without)[\s_-]*drop(?:s|ped|ping)?\b|\bnodrop\b|\bnon[\s_-]?drop\b/gi;
    var PERMANENT = /\b(?:permanent|permanen|lifetime|seumur hidup)\b/i;
    var RISK_WORDS = /\b(?:drop|drops|dropped|dropping|unstable|not guaranteed|no guarantee|tanpa garansi|bisa turun|might|may fall)\b/i;
    var NEGATED_PERMANENT = /\b(?:not|bukan|tidak|non)[\s_-]*(?:permanent|permanen|lifetime)\b/i;
    function classify({ name = "", category = "", description = "" } = {}) {
      const text = `${name} ${category} ${description}`.toLowerCase();
      const hasNoDrop = new RegExp(POSITIVE_DROP.source, "i").test(text);
      const hasPermanent = PERMANENT.test(text) && !NEGATED_PERMANENT.test(text);
      if (!hasNoDrop && !hasPermanent) {
        return { ok: false, reason: "Tidak ada jaminan No Drop/Permanen pada nama atau deskripsi." };
      }
      const stripped = text.replace(POSITIVE_DROP, " ");
      if (RISK_WORDS.test(stripped)) {
        return { ok: false, reason: "Ada indikasi drop/tanpa garansi pada teks layanan." };
      }
      if (NEGATED_PERMANENT.test(text)) {
        return { ok: false, reason: "Teks menyatakan layanan bukan permanen." };
      }
      return { ok: true, reason: hasNoDrop ? "Terdeteksi No Drop." : "Terdeteksi Permanen." };
    }
    module2.exports = { classify };
  }
});

// backend/lib/provider.js
var require_provider = __commonJS({
  "backend/lib/provider.js"(exports2, module2) {
    var net = require("node:net");
    var ProviderError = class extends Error {
      constructor(message, definitive) {
        super(message);
        this.definitive = definitive;
      }
    };
    function assertSafeUrl(raw) {
      let u;
      try {
        u = new URL(raw);
      } catch {
        throw new ProviderError("URL provider tidak valid", true);
      }
      if (u.protocol !== "https:") throw new ProviderError("URL provider wajib https", true);
      const host = u.hostname.toLowerCase();
      const privateV4 = /^(10\.|127\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.)/;
      if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal") || net.isIP(host) && (privateV4.test(host) || host === "::1" || host.startsWith("fc") || host.startsWith("fd"))) {
        throw new ProviderError("Host provider tidak diizinkan", true);
      }
      return u.toString();
    }
    async function call(provider, params) {
      const url = assertSafeUrl(provider.apiUrl);
      let data;
      try {
        const res = await fetch(url, {
          method: "POST",
          body: new URLSearchParams({ key: provider.apiKey, ...params }),
          signal: AbortSignal.timeout(2e4),
          redirect: "error"
        });
        data = await res.json();
      } catch (err) {
        throw new ProviderError(`Provider tidak dapat dihubungi: ${err.message}`, false);
      }
      if (data && data.error) throw new ProviderError(String(data.error), true);
      return data;
    }
    module2.exports = {
      ProviderError,
      assertSafeUrl,
      listServices: (p) => call(p, { action: "services" }),
      balance: (p) => call(p, { action: "balance" }),
      addOrder: (p, { service, link, quantity }) => call(p, { action: "add", service, link, quantity }),
      orderStatus: (p, id) => call(p, { action: "status", order: id })
    };
  }
});

// backend/lib/webhook.js
var require_webhook = __commonJS({
  "backend/lib/webhook.js"(exports2, module2) {
    var crypto = require("node:crypto");
    var prisma = require_db();
    var provider = require_provider();
    var STATUS = { PENDING: "Pending", PROCESSING: "In progress", COMPLETED: "Completed", PARTIAL: "Partial", CANCELED: "Canceled", FAILED: "Canceled" };
    var sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    async function sendOrderWebhook(orderId) {
      const o = await prisma.order.findUnique({ where: { id: orderId }, include: { user: { select: { webhookUrl: true, webhookSecret: true } } } });
      const hook = o && o.user;
      if (!hook || !hook.webhookUrl || !hook.webhookSecret) return false;
      const url = provider.assertSafeUrl(hook.webhookUrl);
      const body = JSON.stringify({
        event: "order.updated",
        order: o.code,
        status: STATUS[o.status] || "Pending",
        remains: o.remains ?? 0,
        charge: Number(o.charge).toFixed(2),
        currency: "IDR",
        timestamp: (/* @__PURE__ */ new Date()).toISOString()
      });
      const signature = crypto.createHmac("sha256", hook.webhookSecret).update(body).digest("hex");
      for (const delay of [0, 2e3, 1e4]) {
        if (delay) await sleep(delay);
        try {
          const r = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json", "X-Signature": signature, "User-Agent": "PROJECT-SUNTIK-Webhook" },
            body,
            signal: AbortSignal.timeout(8e3),
            redirect: "error"
          });
          if (r.ok) return true;
        } catch {
        }
      }
      return false;
    }
    module2.exports = { sendOrderWebhook };
  }
});

// backend/lib/wallet.js
var require_wallet = __commonJS({
  "backend/lib/wallet.js"(exports2, module2) {
    var prisma = require_db();
    var config2 = require_config();
    var { round2, httpError } = require_money();
    async function approveDeposit(depositId, actorId = null) {
      return prisma.$transaction(async (tx) => {
        const claimed = await tx.deposit.updateMany({
          where: { id: depositId, status: "PENDING" },
          data: { status: "PAID", approvedById: actorId, paidAt: /* @__PURE__ */ new Date() }
        });
        if (claimed.count !== 1) {
          const exists = await tx.deposit.findUnique({ where: { id: depositId } });
          throw httpError(exists ? 409 : 404, exists ? "DEPOSIT_NOT_PENDING" : "DEPOSIT_NOT_FOUND");
        }
        const dep = await tx.deposit.findUnique({ where: { id: depositId } });
        const user = await tx.user.update({ where: { id: dep.userId }, data: { balance: { increment: dep.amount } } });
        await tx.ledgerEntry.create({ data: {
          userId: dep.userId,
          type: "DEPOSIT",
          amount: dep.amount,
          reference: `deposit:${dep.id}`,
          description: `Deposit ${dep.method}`
        } });
        if (user.referredById && config2.referralPercent > 0) {
          const paidBefore = await tx.deposit.count({ where: { userId: dep.userId, status: "PAID", id: { not: dep.id } } });
          if (paidBefore === 0) {
            const bonus = round2(Number(dep.amount) * config2.referralPercent / 100);
            if (bonus > 0) {
              await tx.user.update({ where: { id: user.referredById }, data: { balance: { increment: bonus } } });
              await tx.ledgerEntry.create({ data: {
                userId: user.referredById,
                type: "REFERRAL",
                amount: bonus,
                reference: `referral:${dep.id}`,
                description: `Bonus referral dari ${user.name}`
              } });
            }
          }
        }
        return { deposit: dep, user };
      });
    }
    async function finalizeOrder(orderId, status, { remains = null, errorMessage = null } = {}) {
      return prisma.$transaction(async (tx) => {
        const order = await tx.order.findUnique({ where: { id: orderId } });
        if (!order) throw httpError(404, "ORDER_NOT_FOUND");
        if (order.refundedAt && ["FAILED", "CANCELED", "PARTIAL"].includes(status)) return order;
        let refund = 0;
        if (status === "FAILED" || status === "CANCELED") refund = Number(order.charge);
        if (status === "PARTIAL" && remains > 0) refund = round2(Number(order.charge) * Math.min(remains, order.quantity) / order.quantity);
        const data = { status, remains, errorMessage, lastSyncedAt: /* @__PURE__ */ new Date() };
        if (refund > 0) {
          const claimed = await tx.order.updateMany({ where: { id: orderId, refundedAt: null }, data: { ...data, refundedAt: /* @__PURE__ */ new Date() } });
          if (claimed.count === 1) {
            await tx.user.update({ where: { id: order.userId }, data: { balance: { increment: refund } } });
            await tx.ledgerEntry.create({ data: {
              userId: order.userId,
              type: "REFUND",
              amount: refund,
              reference: `refund:${order.id}`,
              description: `Refund order ${order.id}`
            } });
          }
        } else {
          await tx.order.update({ where: { id: orderId }, data });
        }
        return tx.order.findUnique({ where: { id: orderId } });
      }).then((result) => {
        if (["COMPLETED", "PARTIAL", "CANCELED", "FAILED"].includes(status))
          require_webhook().sendOrderWebhook(orderId).catch(() => {
          });
        return result;
      });
    }
    module2.exports = { approveDeposit, finalizeOrder };
  }
});

// backend/lib/sync.js
var require_sync = __commonJS({
  "backend/lib/sync.js"(exports2, module2) {
    var prisma = require_db();
    var provider = require_provider();
    var { classify } = require_nodrop();
    var { ceil2 } = require_money();
    var PLATFORMS = [
      ["Instagram", /insta|\big\b/i],
      ["TikTok", /tik\s?tok/i],
      ["Telegram", /telegram/i],
      ["YouTube", /you\s?tube|\byt\b/i],
      ["Facebook", /face\s?book|\bfb\b/i],
      ["Twitter / X", /twitter|\bx\b\s|x\.com/i],
      ["Shopee", /shopee/i],
      ["Spotify", /spotify/i]
    ];
    var platformOf = (text) => (PLATFORMS.find(([, re]) => re.test(text)) || ["Lainnya"])[0];
    async function syncProvider(prov) {
      const list = await provider.listServices(prov);
      if (!Array.isArray(list)) throw new Error("Respons layanan provider tidak valid");
      const stats = { total: list.length, accepted: 0, rejected: 0, deactivated: 0, rejectedSamples: [] };
      const mult = Number(prov.rateMultiplier), markup = Number(prov.markupPercent);
      for (const item of list) {
        const providerServiceId = String(item.service);
        const verdict = classify({ name: item.name, category: item.category, description: item.desc || item.description });
        const existing = await prisma.service.findUnique({
          where: { providerId_providerServiceId: { providerId: prov.id, providerServiceId } }
        });
        if (!verdict.ok) {
          stats.rejected++;
          if (stats.rejectedSamples.length < 15) stats.rejectedSamples.push({ name: item.name, reason: verdict.reason });
          if (existing && existing.noDropSource === "FILTER" && (existing.isActive || existing.noDropVerified)) {
            await prisma.service.update({ where: { id: existing.id }, data: { isActive: false, noDropVerified: false, noDropNote: verdict.reason } });
            stats.deactivated++;
          }
          continue;
        }
        const rate = Number(item.rate) * mult;
        const sell = ceil2(rate * (1 + markup / 100));
        const platform = platformOf(`${item.category} ${item.name}`);
        const cat = await prisma.category.upsert({ where: { name: platform }, update: {}, create: { name: platform } });
        const min = Math.max(1, parseInt(item.min, 10) || 1), max = Math.max(min, parseInt(item.max, 10) || min);
        const common = {
          name: String(item.name).slice(0, 160),
          category: platform,
          categoryId: cat.id,
          description: String(item.desc || item.description || item.category || "").slice(0, 2e3),
          minQuantity: min,
          maxQuantity: max,
          providerRate: rate,
          noDropVerified: true,
          noDropSource: "FILTER",
          noDropNote: verdict.reason
        };
        if (existing) {
          await prisma.service.update({ where: { id: existing.id }, data: {
            ...common,
            ...existing.priceLocked ? {} : { pricePer1000: sell }
          } });
        } else {
          await prisma.service.create({ data: { ...common, pricePer1000: sell, providerId: prov.id, providerServiceId, isActive: true } });
        }
        stats.accepted++;
      }
      await prisma.provider.update({ where: { id: prov.id }, data: { lastSyncAt: /* @__PURE__ */ new Date() } });
      return stats;
    }
    module2.exports = { syncProvider, platformOf };
  }
});

// backend/lib/app-settings.js
var require_app_settings = __commonJS({
  "backend/lib/app-settings.js"(exports2, module2) {
    var crypto = require("node:crypto");
    var prisma = require_db();
    var config2 = require_config();
    var KEY = crypto.createHash("sha256").update(config2.jwtSecret).digest();
    function encrypt(value) {
      if (!value) return "";
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv("aes-256-gcm", KEY, iv);
      const data = Buffer.concat([cipher.update(String(value), "utf8"), cipher.final()]);
      return [iv.toString("base64"), cipher.getAuthTag().toString("base64"), data.toString("base64")].join(".");
    }
    function decrypt(value) {
      if (!value) return "";
      try {
        const [iv, tag, data] = String(value).split(".");
        const decipher = crypto.createDecipheriv("aes-256-gcm", KEY, Buffer.from(iv, "base64"));
        decipher.setAuthTag(Buffer.from(tag, "base64"));
        return Buffer.concat([decipher.update(Buffer.from(data, "base64")), decipher.final()]).toString("utf8");
      } catch {
        throw new Error("PAYMENT_SECRET_DECRYPT_FAILED");
      }
    }
    async function getSetting(key, fallback = null) {
      const row = await prisma.appSetting.findUnique({ where: { key } });
      return row ? row.value : fallback;
    }
    async function setSetting(key, value) {
      return prisma.appSetting.upsert({ where: { key }, create: { key, value }, update: { value } });
    }
    async function getPaymentSettings() {
      const raw = await getSetting("payment", {});
      return {
        manualEnabled: raw.manualEnabled !== false,
        autoEnabled: !!raw.autoEnabled,
        instructions: typeof raw.instructions === "string" ? raw.instructions : config2.paymentInstructions,
        depositMin: Number(raw.depositMin || config2.depositMin),
        depositMax: Number(raw.depositMax || 1e8),
        provider: "PAKASIR",
        project: raw.project || "",
        apiKeyEncrypted: raw.apiKeyEncrypted || "",
        webhookSecretEncrypted: raw.webhookSecretEncrypted || "",
        method: raw.method || "qris",
        qrisOnly: raw.qrisOnly !== false,
        apiKey: decrypt(raw.apiKeyEncrypted || ""),
        webhookSecret: decrypt(raw.webhookSecretEncrypted || "")
      };
    }
    async function getTelegramSettings() {
      const raw = await getSetting("telegram", null);
      const envToken = config2.telegramBotToken, envAdmins = config2.telegramAdminIds;
      if (!raw) return { configured: false, enabled: !!envToken, token: envToken, adminIds: envAdmins, welcomeText: "", notifyAdmins: true, source: envToken ? "env" : "none" };
      const panelToken = decrypt(raw.tokenEncrypted || "");
      const token = panelToken || envToken;
      return {
        configured: true,
        enabled: !!raw.enabled,
        token,
        adminIds: Array.isArray(raw.adminIds) ? raw.adminIds.map(String) : envAdmins,
        welcomeText: typeof raw.welcomeText === "string" ? raw.welcomeText : "",
        notifyAdmins: raw.notifyAdmins !== false,
        source: panelToken ? "panel" : envToken ? "env" : "none"
      };
    }
    module2.exports = { getSetting, setSetting, getPaymentSettings, getTelegramSettings, encrypt, decrypt };
  }
});

// backend/lib/notify.js
var require_notify = __commonJS({
  "backend/lib/notify.js"(exports2, module2) {
    var { getTelegramSettings } = require_app_settings();
    var send = (token, chatId, text) => fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text }),
      signal: AbortSignal.timeout(8e3)
    });
    async function notifyAdmins(text) {
      const s = await getTelegramSettings().catch(() => null);
      if (!s || !s.enabled || !s.token || !s.notifyAdmins) return;
      await Promise.all(s.adminIds.map((id) => send(s.token, id, text).catch(() => {
      })));
    }
    async function notifyUser(user, text) {
      if (!user?.telegramId) return;
      const s = await getTelegramSettings().catch(() => null);
      if (!s || !s.enabled || !s.token) return;
      await send(s.token, user.telegramId, text).catch(() => {
      });
    }
    module2.exports = { notifyAdmins, notifyUser, send };
  }
});

// backend/lib/pakasir.js
var require_pakasir = __commonJS({
  "backend/lib/pakasir.js"(exports2, module2) {
    var { getPaymentSettings } = require_app_settings();
    var BASE = "https://app.pakasir.com/api/v2";
    async function request(url, options = {}) {
      const r = await fetch(url, { ...options, signal: AbortSignal.timeout(15e3), redirect: "error" });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.message || data.error || `PAKASIR_HTTP_${r.status}`);
      return data;
    }
    async function createTransaction(orderId, amount) {
      const s = await getPaymentSettings();
      if (!s.autoEnabled || !s.project || !s.apiKey) throw new Error("AUTO_DEPOSIT_NOT_CONFIGURED");
      const method = "payment_link";
      const data = await request(`${BASE}/create-transaction/${encodeURIComponent(s.project)}/${encodeURIComponent(orderId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Api-Key": s.apiKey },
        body: JSON.stringify({ method, amount })
      });
      let paymentUrl = data.payment_link || null;
      if (paymentUrl && s.qrisOnly) paymentUrl += (paymentUrl.includes("?") ? "&" : "?") + "qris_only=1";
      return { ...data, paymentUrl };
    }
    async function getTransactionStatus(txnId) {
      const s = await getPaymentSettings();
      if (!s.project || !s.apiKey) throw new Error("PAKASIR_NOT_CONFIGURED");
      return request(`${BASE}/transaction-status/${encodeURIComponent(s.project)}/${encodeURIComponent(txnId)}`, {
        headers: { "X-Api-Key": s.apiKey }
      });
    }
    module2.exports = { createTransaction, getTransactionStatus };
  }
});

// backend/lib/deposits.js
var require_deposits = __commonJS({
  "backend/lib/deposits.js"(exports2, module2) {
    var crypto = require("node:crypto");
    var prisma = require_db();
    var config2 = require_config();
    var { httpError } = require_money();
    var { notifyAdmins } = require_notify();
    var { getPaymentSettings } = require_app_settings();
    var pakasir = require_pakasir();
    async function createDeposit({ user, amount, method = "MANUAL", note = "", idempotencyKey }) {
      if (!Number.isInteger(amount) || amount <= 0 || amount > 1e8) throw httpError(400, "INVALID_AMOUNT");
      if (!["MANUAL", "AUTO"].includes(method)) throw httpError(400, "INVALID_METHOD");
      const payment = await getPaymentSettings();
      if (amount < payment.depositMin) throw httpError(400, "AMOUNT_BELOW_MINIMUM", { min: payment.depositMin });
      if (amount > payment.depositMax) throw httpError(400, "AMOUNT_ABOVE_MAXIMUM", { max: payment.depositMax });
      if (method === "MANUAL" && !payment.manualEnabled) throw httpError(403, "MANUAL_DEPOSIT_DISABLED");
      if (method === "AUTO" && !payment.autoEnabled) throw httpError(503, "AUTO_DEPOSIT_NOT_CONFIGURED");
      const prev = await prisma.deposit.findUnique({ where: { idempotencyKey } });
      if (prev) {
        if (prev.userId !== user.id) throw httpError(409, "IDEMPOTENCY_KEY_IN_USE");
        return { deposit: prev, replayed: true };
      }
      if (await prisma.deposit.count({ where: { userId: user.id, status: "PENDING" } }) >= 5) throw httpError(429, "TOO_MANY_PENDING_DEPOSITS");
      const paymentRef = method === "AUTO" ? `PS-${crypto.randomBytes(9).toString("hex").toUpperCase()}` : null;
      const expiresAt = method === "AUTO" ? new Date(Date.now() + 30 * 6e4) : null;
      let deposit = await prisma.deposit.create({ data: {
        userId: user.id,
        amount,
        method,
        note: String(note).slice(0, 500),
        paymentRef,
        expiresAt,
        idempotencyKey
      } });
      if (method === "AUTO") {
        try {
          const tx = await pakasir.createTransaction(paymentRef, amount);
          if (!tx.paymentUrl && !tx.qr_string && !tx.va_number) throw new Error("PAKASIR_PAYMENT_DATA_MISSING");
          deposit = await prisma.deposit.update({ where: { id: deposit.id }, data: {
            paymentTxnId: tx.txn_id || null,
            paymentUrl: tx.paymentUrl,
            paymentMethod: tx.payment_method || payment.method,
            paymentTotal: tx.total_payment ?? amount,
            expiresAt: tx.expired_at ? new Date(tx.expired_at) : expiresAt
          } });
        } catch (e) {
          await prisma.deposit.update({ where: { id: deposit.id }, data: { status: "EXPIRED" } });
          throw httpError(502, `PAKASIR_CREATE_FAILED: ${e.message}`);
        }
      }
      notifyAdmins(`Deposit ${method} baru Rp${Number(deposit.amount).toLocaleString("id-ID")} dari ${user.email} (${deposit.id})`);
      return { deposit, replayed: false };
    }
    module2.exports = { createDeposit };
  }
});

// backend/lib/broadcast.js
var require_broadcast = __commonJS({
  "backend/lib/broadcast.js"(exports2, module2) {
    var prisma = require_db();
    var { httpError } = require_money();
    var { getTelegramSettings, setSetting } = require_app_settings();
    var { send } = require_notify();
    var running = false;
    var isBroadcasting = () => running;
    async function startBroadcast(text) {
      const s = await getTelegramSettings();
      if (!s.enabled || !s.token) throw httpError(400, "TELEGRAM_NOT_ENABLED");
      if (running) throw httpError(409, "BROADCAST_RUNNING");
      const users = await prisma.user.findMany({ where: { telegramId: { not: null }, isActive: true }, select: { telegramId: true }, take: 5e3 });
      running = true;
      (async () => {
        let sent = 0, failed = 0;
        for (const u of users) {
          try {
            const r = await send(s.token, u.telegramId, text);
            (await r.json()).ok ? sent++ : failed++;
          } catch {
            failed++;
          }
          await new Promise((r) => setTimeout(r, 60));
        }
        await setSetting("telegram_broadcast_last", { at: (/* @__PURE__ */ new Date()).toISOString(), total: users.length, sent, failed }).catch(() => {
        });
      })().finally(() => {
        running = false;
      });
      return { queued: users.length };
    }
    module2.exports = { startBroadcast, isBroadcasting };
  }
});

// backend/jobs/telegram-ui.js
var require_telegram_ui = __commonJS({
  "backend/jobs/telegram-ui.js"(exports2, module2) {
    var crypto = require("node:crypto");
    var prisma = require_db();
    var config2 = require_config();
    var { createOrder, validLink } = require_orders();
    var { createDeposit } = require_deposits();
    var { approveDeposit } = require_wallet();
    var { getPaymentSettings, getSetting } = require_app_settings();
    var { notifyUser } = require_notify();
    var { startBroadcast } = require_broadcast();
    var esc = (s) => String(s ?? "").replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
    var rp = (n) => "Rp" + Number(n || 0).toLocaleString("id-ID", { maximumFractionDigits: 2 });
    var num = (n) => Number(n || 0).toLocaleString("id-ID");
    var dt = (d) => new Date(d).toLocaleString("id-ID", { timeZone: "Asia/Jakarta", dateStyle: "short", timeStyle: "short" });
    var btn = (text, data) => ({ text, callback_data: data });
    var LINE = "\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501";
    var title = (t, sub) => `<b>${t}</b>
<code>AUTO ORDER PROJECT SUNTIK \u2022 ${sub}</code>
${LINE}`;
    var card = (rows, heading) => (heading ? `<b>${heading}</b>
` : "") + rows.map(([l, v]) => `\u25B8 <b>${l}</b> : ${v}`).join("\n");
    var STATUS = { PENDING: "\u23F3 Menunggu", PROCESSING: "\u{1F504} Diproses", COMPLETED: "\u2705 Selesai", PARTIAL: "\u{1F7E0} Sebagian", CANCELED: "\u274C Dibatalkan", FAILED: "\u274C Gagal" };
    var ERR = {
      INSUFFICIENT_BALANCE: "Saldo tidak cukup. Silakan deposit.",
      QUANTITY_OUT_OF_RANGE: "Jumlah di luar batas layanan.",
      INVALID_LINK: "Link target tidak valid.",
      SERVICE_NOT_FOUND: "Layanan tidak ditemukan / tidak aktif.",
      AMOUNT_BELOW_MINIMUM: "Nominal di bawah minimum deposit.",
      AMOUNT_ABOVE_MAXIMUM: "Nominal di atas maksimum deposit.",
      MANUAL_DEPOSIT_DISABLED: "Deposit manual sedang nonaktif.",
      AUTO_DEPOSIT_NOT_CONFIGURED: "Deposit otomatis belum aktif.",
      TOO_MANY_PENDING_DEPOSITS: "Terlalu banyak deposit pending (maks 5).",
      INVALID_AMOUNT: "Nominal tidak valid.",
      DEPOSIT_NOT_PENDING: "Deposit sudah diproses.",
      DEPOSIT_NOT_FOUND: "Deposit tidak ditemukan.",
      BROADCAST_RUNNING: "Broadcast sebelumnya masih berjalan."
    };
    var errText = (e) => ERR[e.message] || (String(e.message).startsWith("PAKASIR_CREATE_FAILED") ? "Gagal membuat pembayaran otomatis. Coba lagi atau pilih metode manual." : "Terjadi kesalahan. Coba lagi nanti.");
    var kb = (rows) => ({ inline_keyboard: rows });
    var httpsUrl = (u) => /^https:\/\/[^\s/]+/i.test(String(u || ""));
    var sessions = /* @__PURE__ */ new Map();
    var SESSION_TTL = 10 * 6e4;
    var setSession = (id, data) => sessions.set(String(id), { ...data, at: Date.now() });
    var getSession = (id) => {
      const s = sessions.get(String(id));
      if (s && Date.now() - s.at > SESSION_TTL) {
        sessions.delete(String(id));
        return null;
      }
      return s || null;
    };
    var clearSession = (id) => sessions.delete(String(id));
    async function show(b, chatId, messageId, text, keys) {
      const opts = { parse_mode: "HTML", disable_web_page_preview: true, reply_markup: keys };
      if (messageId) {
        try {
          return await b.editMessageText(text, { ...opts, chat_id: chatId, message_id: messageId });
        } catch (e) {
          if (/not modified/i.test(String(e.message))) return null;
        }
      }
      return b.sendMessage(chatId, text, opts);
    }
    function register(b, getCfg) {
      const adminIds = () => getCfg().adminIds || [];
      const userOf = (from) => prisma.user.findUnique({ where: { telegramId: String(from.id) } });
      const roles = (from, user) => {
        const byId = adminIds().includes(String(from.id));
        return { owner: byId || user?.role === "OWNER", staff: byId || ["OWNER", "ADMIN"].includes(user?.role) };
      };
      async function homeScreen(from, user) {
        const { staff } = roles(from, user);
        if (!user) {
          const rows2 = [[btn("\u{1F4DA} PANDUAN", "guide")]];
          if (httpsUrl(config2.publicBaseUrl)) rows2.unshift([{ text: "\u{1F310} BUKA WEBSITE", url: config2.publicBaseUrl }]);
          if (staff) rows2.push([btn("\u{1F451} OWNER MENU", "admin")]);
          return { text: `${title("\u{1F48E} AUTO ORDER PROJECT SUNTIK", "SELAMAT DATANG")}
${esc(getCfg().welcomeText) || "Semua layanan <b>NO DROP / PERMANEN</b>."}

\u{1F517} <b>Tautkan akun dulu</b>
Buka website \u203A Akun \u203A Hubungkan Telegram, lalu kirim <code>/link KODE</code> di sini.`, keys: kb(rows2) };
        }
        const cnt = (st) => prisma.order.count({ where: { userId: user.id, status: { in: st } } });
        const [run, ok, bad, members] = await Promise.all([cnt(["PENDING", "PROCESSING"]), cnt(["COMPLETED", "PARTIAL"]), cnt(["CANCELED", "FAILED"]), prisma.user.count()]);
        const uname = from.username ? "@" + esc(from.username) : esc(user.name);
        const intro = getCfg().welcomeText ? esc(getCfg().welcomeText) : "\u26A1 Pilih layanan, masukkan target, lalu pantau pesanan dari bot.";
        const text = `${title("\u{1F48E} AUTO ORDER PROJECT SUNTIK", "DASHBOARD")}
Halo, <b>${uname}</b> \u{1F44B}
${intro}

` + card([
          ["USERNAME", uname],
          ["ID TELE", `<code>${from.id}</code>`],
          ["SALDO", `<b>${rp(user.balance)}</b>`],
          ["PESANAN BERJALAN", num(run)],
          ["PESANAN SUKSES", num(ok)],
          ["PESANAN GAGAL", num(bad)],
          ["TOTAL MEMBER", num(members)]
        ], "\u{1F4CA} RINGKASAN AKUN");
        const rows = [
          [btn("\u{1F6D2} ORDER LAYANAN NO DROP \u{1F6D2}", "order")],
          [btn("\u{1F50E} CEK STATUS", "check"), btn("\u{1F4E6} RIWAYAT ORDER", "hist:0")],
          [btn("\u{1F4B3} DEPOSIT SALDO", "deposit"), btn("\u{1F464} PROFIL", "profile")],
          [btn("\u{1F4DA} PANDUAN", "guide")]
        ];
        if (staff) rows.push([btn("\u{1F451} OWNER MENU", "admin")]);
        return { text, keys: kb(rows) };
      }
      async function sendHome(chatId, from, messageId) {
        const user = await userOf(from);
        const s = await homeScreen(from, user);
        return show(b, chatId, messageId, s.text, s.keys);
      }
      const liveWhere = { isActive: true, noDropVerified: true };
      const categories = async () => (await prisma.service.groupBy({ by: ["category"], where: liveWhere, _count: { _all: true } })).sort((a, c) => a.category.localeCompare(c.category));
      const PAGE = 6;
      async function orderCategories() {
        const cats = await categories();
        if (!cats.length) return { text: `${title("\u{1F6D2} ORDER LAYANAN", "KATALOG")}
Katalog belum tersedia.`, keys: kb([[btn("\u{1F3E0} MENU UTAMA", "home")]]) };
        const rows = [];
        cats.forEach((c, i) => {
          const bt = btn(`${c.category} (${c._count._all})`, `oc:${i}:0`);
          i % 2 ? rows[rows.length - 1].push(bt) : rows.push([bt]);
        });
        rows.push([btn("\u{1F3E0} MENU UTAMA", "home")]);
        return { text: `${title("\u{1F6D2} ORDER LAYANAN", "PILIH KATEGORI")}
Semua layanan di katalog sudah lolos filter <b>No Drop / Permanen</b>.
Pilih kategori:`, keys: kb(rows) };
      }
      async function orderServices(ci, page) {
        const cats = await categories();
        const cat = cats[ci];
        if (!cat) return orderCategories();
        const total = cat._count._all, pages = Math.max(1, Math.ceil(total / PAGE));
        page = Math.min(Math.max(page, 0), pages - 1);
        const list = await prisma.service.findMany({ where: { ...liveWhere, category: cat.category }, orderBy: { code: "asc" }, skip: page * PAGE, take: PAGE });
        const body = list.map((s) => `<b>${esc(s.name.slice(0, 70))}</b>
   <code>ID ${s.code}</code> \u2022 <b>${rp(s.pricePer1000)}</b>/1.000 \u2022 Min ${num(s.minQuantity)} \u2022 Max ${num(s.maxQuantity)}`).join("\n\n");
        const rows = list.map((s) => [btn(`Pilih ID ${s.code} \u2014 ${s.name}`.slice(0, 60), `os:${s.code}:${ci}`)]);
        const nav = [];
        if (page > 0) nav.push(btn("\u2B05\uFE0F", `oc:${ci}:${page - 1}`));
        nav.push(btn(`${page + 1}/${pages}`, "noop"));
        if (page < pages - 1) nav.push(btn("\u27A1\uFE0F", `oc:${ci}:${page + 1}`));
        rows.push(nav, [btn("\u2B05\uFE0F KATEGORI", "order"), btn("\u{1F3E0} MENU UTAMA", "home")]);
        return { text: `${title(`\u{1F6D2} ${esc(cat.category).toUpperCase()}`, "DAFTAR LAYANAN")}
${body}`, keys: kb(rows) };
      }
      async function serviceDetail(code, ci) {
        const s = await prisma.service.findFirst({ where: { code, ...liveWhere } });
        if (!s) return { text: "Layanan tidak ditemukan / tidak aktif.", keys: kb([[btn("\u2B05\uFE0F KATEGORI", "order")]]) };
        return {
          text: `${title("\u{1F9E9} DETAIL LAYANAN", `ID ${s.code}`)}
` + card([["NAMA", esc(s.name)], ["KATEGORI", esc(s.category)], ["HARGA", `<b>${rp(s.pricePer1000)}</b> / 1.000`], ["MINIMUM", num(s.minQuantity)], ["MAKSIMUM", num(s.maxQuantity)], ["JAMINAN", "\u2705 No Drop / Permanen"]]) + (s.description ? `

${esc(s.description.slice(0, 400))}` : ""),
          keys: kb([[btn("\u{1F6D2} PESAN SEKARANG", `ob:${s.code}`)], [btn("\u2B05\uFE0F KEMBALI", `oc:${ci}:0`), btn("\u{1F3E0} MENU UTAMA", "home")]])
        };
      }
      const cancelRow = [btn("\u274C BATAL", "home")];
      function orderDetail(o) {
        return `${title("\u{1F50E} STATUS PESANAN", `#${o.code}`)}
` + card([
          ["LAYANAN", esc(o.service.name.slice(0, 80))],
          ["TARGET", `<code>${esc(o.targetUrl.slice(0, 120))}</code>`],
          ["JUMLAH", num(o.quantity)],
          ["BIAYA", rp(o.charge)],
          ["STATUS", STATUS[o.status] || o.status],
          ...o.remains != null ? [["SISA", num(o.remains)]] : [],
          ["DIBUAT", dt(o.createdAt)]
        ]) + (o.errorMessage ? `

\u26A0\uFE0F ${esc(o.errorMessage.slice(0, 200))}` : "");
      }
      async function history(user, page) {
        const total = await prisma.order.count({ where: { userId: user.id } }), pages = Math.max(1, Math.ceil(total / 5));
        page = Math.min(Math.max(page, 0), pages - 1);
        const list = await prisma.order.findMany({ where: { userId: user.id }, include: { service: { select: { name: true } } }, orderBy: { createdAt: "desc" }, skip: page * 5, take: 5 });
        const body = list.length ? list.map((o) => `<b>#${o.code}</b> ${STATUS[o.status] || o.status}
${esc(o.service.name.slice(0, 50))}
${num(o.quantity)} \u2022 ${rp(o.charge)} \u2022 ${dt(o.createdAt)}`).join("\n\n") : "Belum ada pesanan.";
        const rows = [];
        if (list.length) rows.push(list.map((o) => btn(`\u{1F50E} #${o.code}`, `st:${o.code}`)));
        const nav = [];
        if (page > 0) nav.push(btn("\u2B05\uFE0F", `hist:${page - 1}`));
        nav.push(btn(`${page + 1}/${pages}`, "noop"));
        if (page < pages - 1) nav.push(btn("\u27A1\uFE0F", `hist:${page + 1}`));
        rows.push(nav, [btn("\u{1F3E0} MENU UTAMA", "home")]);
        return { text: `${title("\u{1F4E6} RIWAYAT ORDER", `TOTAL ${num(total)}`)}
${body}`, keys: kb(rows) };
      }
      async function depositScreen() {
        const p = await getPaymentSettings();
        if (!p.manualEnabled && !p.autoEnabled) return { text: `${title("\u{1F4B3} DEPOSIT SALDO", "NONAKTIF")}
Deposit sedang dinonaktifkan. Hubungi admin.`, keys: kb([[btn("\u{1F3E0} MENU UTAMA", "home")]]) };
        const amounts = [1e4, 25e3, 5e4, 1e5, 25e4, 5e5].filter((a) => a >= p.depositMin && a <= p.depositMax);
        const rows = [];
        amounts.forEach((a, i) => {
          const bt = btn(rp(a), `dp:${a}`);
          i % 3 ? rows[rows.length - 1].push(bt) : rows.push([bt]);
        });
        rows.push([btn("\u270F\uFE0F NOMINAL LAIN", "dpc")], [btn("\u{1F3E0} MENU UTAMA", "home")]);
        return { text: `${title("\u{1F4B3} DEPOSIT SALDO", "PILIH NOMINAL")}
` + card([["MINIMUM", rp(p.depositMin)], ["MAKSIMUM", rp(p.depositMax)], ["METODE", [p.manualEnabled && "Manual (konfirmasi admin)", p.autoEnabled && "Otomatis (Pakasir)"].filter(Boolean).join(" \u2022 ")]]) + "\n\nPilih nominal atau ketik nominal sendiri:", keys: kb(rows) };
      }
      async function chooseMethod(amount) {
        const p = await getPaymentSettings();
        const rows = [];
        if (p.manualEnabled) rows.push([btn("\u{1F3E6} MANUAL (TRANSFER)", `dm:MANUAL:${amount}`)]);
        if (p.autoEnabled) rows.push([btn("\u26A1 OTOMATIS (QRIS)", `dm:AUTO:${amount}`)]);
        rows.push([btn("\u2B05\uFE0F UBAH NOMINAL", "deposit")]);
        return { text: `${title("\u{1F4B3} DEPOSIT SALDO", "PILIH METODE")}
Nominal: <b>${rp(amount)}</b>
Pilih metode pembayaran:`, keys: kb(rows), single: rows.length === 2 ? p.manualEnabled ? "MANUAL" : "AUTO" : null };
      }
      async function makeDeposit(user, amount, method) {
        const { deposit } = await createDeposit({ user, amount, method, note: "Via Telegram", idempotencyKey: `tg-dep-${user.id}-${crypto.randomUUID()}` });
        const rows = [];
        let body;
        if (method === "AUTO") {
          if (httpsUrl(deposit.paymentUrl)) rows.push([{ text: "\u{1F4B3} BAYAR SEKARANG", url: deposit.paymentUrl }]);
          body = card([["ID DEPOSIT", `<code>${deposit.id}</code>`], ["NOMINAL", rp(deposit.amount)], ["TOTAL BAYAR", `<b>${rp(deposit.paymentTotal ?? deposit.amount)}</b>`], ["BERLAKU S/D", deposit.expiresAt ? dt(deposit.expiresAt) : "-"]]) + `

Saldo masuk <b>otomatis</b> setelah pembayaran terkonfirmasi.${httpsUrl(deposit.paymentUrl) ? "" : `
Link bayar: ${esc(deposit.paymentUrl || "-")}`}`;
        } else {
          const p = await getPaymentSettings();
          body = card([["ID DEPOSIT", `<code>${deposit.id}</code>`], ["NOMINAL", `<b>${rp(deposit.amount)}</b>`], ["STATUS", "\u23F3 Menunggu konfirmasi admin"]]) + `

<b>Instruksi pembayaran</b>
${esc(p.instructions)}

Setelah transfer, admin akan memverifikasi dan saldo masuk.`;
        }
        rows.push([btn("\u{1F464} PROFIL", "profile"), btn("\u{1F3E0} MENU UTAMA", "home")]);
        return { text: `${title("\u2705 DEPOSIT DIBUAT", method === "AUTO" ? "OTOMATIS" : "MANUAL")}
${body}`, keys: kb(rows) };
      }
      const guideScreen = () => ({ text: `${title("\u{1F4DA} PANDUAN", "CARA PAKAI")}
<b>1.</b> Tautkan akun: website \u203A Akun \u203A Hubungkan Telegram, kirim <code>/link KODE</code>.
<b>2.</b> <b>Deposit</b> saldo lewat menu \u{1F4B3} DEPOSIT SALDO.
<b>3.</b> <b>Order</b>: pilih kategori \u203A layanan \u203A kirim link target \u203A jumlah \u203A konfirmasi.
<b>4.</b> Pantau lewat \u{1F50E} CEK STATUS atau \u{1F4E6} RIWAYAT ORDER.

\u2705 Semua layanan No Drop / Permanen (klaim provider).
\u26A0\uFE0F Target harus publik dan link benar. Pesanan yang sudah diproses tidak bisa dibatalkan; refund otomatis bila gagal/partial.
Butuh bantuan? Buat tiket di website.`, keys: kb([[btn("\u{1F3E0} MENU UTAMA", "home")]]) });
      const ownerBack = [btn("\u2B05\uFE0F OWNER MENU", "admin"), btn("\u{1F3E0} MENU UTAMA", "home")];
      async function adminScreen() {
        const [users, orders, pendingOrders, pendingDeposits2, openTickets, live, total, rev] = await Promise.all([
          prisma.user.count(),
          prisma.order.count(),
          prisma.order.count({ where: { status: "PENDING" } }),
          prisma.deposit.count({ where: { status: "PENDING" } }),
          prisma.ticket.count({ where: { status: { not: "CLOSED" } } }),
          prisma.service.count({ where: liveWhere }),
          prisma.service.count(),
          prisma.order.aggregate({ where: { status: { in: ["PROCESSING", "COMPLETED", "PARTIAL"] } }, _sum: { charge: true } })
        ]);
        return {
          text: `${title("\u{1F451} OWNER DASHBOARD", "PUSAT KONTROL")}
` + card([["MEMBER", num(users)], ["TOTAL ORDER", num(orders)], ["ORDER PENDING", num(pendingOrders)], ["DEPOSIT PENDING", num(pendingDeposits2)], ["TIKET TERBUKA", num(openTickets)], ["LAYANAN LIVE", `${num(live)} / ${num(total)}`], ["OMZET ORDER", `<b>${rp(rev._sum.charge || 0)}</b>`]]),
          keys: kb([
            [btn("\u{1F4CA} STATISTIK", "own:stats"), btn("\u{1F465} MEMBER", "own:users")],
            [btn(`\u{1F4E5} DEPOSIT PENDING (${pendingDeposits2})`, "own:dep")],
            [btn("\u{1F9FE} TRANSAKSI", "own:tx"), btn("\u{1F9E9} LAYANAN", "own:svc")],
            [btn("\u{1F4E3} BROADCAST", "own:bc"), btn("\u{1F916} STATUS BOT", "own:bot")],
            [btn("\u{1F504} REFRESH", "admin"), btn("\u{1F3E0} MENU UTAMA", "home")]
          ])
        };
      }
      async function ownerView(key) {
        if (key === "stats") {
          const g = await prisma.order.groupBy({ by: ["status"], _count: { _all: true }, _sum: { charge: true } });
          const dep = await prisma.deposit.aggregate({ where: { status: "PAID" }, _sum: { amount: true }, _count: { _all: true } });
          return { text: `${title("\u{1F4CA} STATISTIK", "RINGKAS")}
` + card(g.map((x) => [STATUS[x.status] || x.status, `${num(x._count._all)} \u2022 ${rp(x._sum.charge || 0)}`]), "ORDER PER STATUS") + "\n\n" + card([["DEPOSIT SUKSES", `${num(dep._count._all)} \u2022 ${rp(dep._sum.amount || 0)}`]], "DEPOSIT"), keys: kb([ownerBack]) };
        }
        if (key === "users") {
          const [total, active, linked, latest] = await Promise.all([prisma.user.count(), prisma.user.count({ where: { isActive: true } }), prisma.user.count({ where: { telegramId: { not: null } } }), prisma.user.findMany({ orderBy: { createdAt: "desc" }, take: 5 })]);
          return { text: `${title("\u{1F465} MEMBER", "RINGKAS")}
` + card([["TOTAL", num(total)], ["AKTIF", num(active)], ["TERHUBUNG TELEGRAM", num(linked)]]) + "\n\n<b>5 member terbaru</b>\n" + latest.map((u) => `\u2022 ${esc(u.name)} \u2014 ${esc(u.email)} (${rp(u.balance)})`).join("\n") + "\n\nKelola blokir/saldo/role di Owner Panel website.", keys: kb([ownerBack]) };
        }
        if (key === "tx") {
          const list = await prisma.ledgerEntry.findMany({ orderBy: { createdAt: "desc" }, take: 10, include: { user: { select: { email: true } } } });
          return { text: `${title("\u{1F9FE} TRANSAKSI", "10 TERAKHIR")}
` + (list.length ? list.map((x) => `${dt(x.createdAt)} \u2022 <b>${x.type}</b> ${rp(x.amount)}
   ${esc(x.user.email)} \u2014 ${esc(x.description.slice(0, 50))}`).join("\n") : "Belum ada transaksi."), keys: kb([ownerBack]) };
        }
        if (key === "svc") {
          const all = await prisma.service.groupBy({ by: ["category"], _count: { _all: true } }), live = await prisma.service.groupBy({ by: ["category"], where: liveWhere, _count: { _all: true } });
          const lm = Object.fromEntries(live.map((x) => [x.category, x._count._all]));
          return { text: `${title("\u{1F9E9} LAYANAN", "PER KATEGORI")}
` + (all.map((x) => `\u2022 <b>${esc(x.category)}</b>: ${num(lm[x.category] || 0)} live / ${num(x._count._all)}`).join("\n") || "Belum ada layanan.") + "\n\nSync provider &amp; atur harga di Owner Panel website.", keys: kb([ownerBack]) };
        }
        if (key === "bot") {
          const st = await getSetting("telegram_status", {}), linked = await prisma.user.count({ where: { telegramId: { not: null } } });
          return { text: `${title("\u{1F916} STATUS BOT", "TERHUBUNG WEB")}
` + card([["STATUS", "\u{1F7E2} Online"], ["BOT", st.username ? "@" + esc(st.username) : "-"], ["MODE", st.mode === "standalone" ? "Proses terpisah" : "Tertanam di server web"], ["ADMIN TERDAFTAR", num(adminIds().length)], ["MEMBER TERHUBUNG", num(linked)]]) + "\n\nToken, admin, dan teks sambutan diatur di Owner Panel \u203A Bot Telegram.", keys: kb([ownerBack]) };
        }
      }
      async function pendingDeposits() {
        const list = await prisma.deposit.findMany({ where: { status: "PENDING" }, include: { user: { select: { email: true } } }, orderBy: { createdAt: "asc" }, take: 8 });
        const rows = list.map((d) => [btn(`\u2705 ${rp(d.amount)}`, `own:da:${d.id}`), btn("\u274C TOLAK", `own:dr:${d.id}`)]);
        rows.push([btn("\u{1F504} REFRESH", "own:dep")], ownerBack);
        return { text: `${title("\u{1F4E5} DEPOSIT PENDING", `${list.length} MENUNGGU`)}
` + (list.length ? list.map((d) => `<b>${rp(d.amount)}</b> \u2022 ${d.method}
${esc(d.user.email)} \u2022 ${dt(d.createdAt)}
<code>${d.id}</code>`).join("\n\n") : "Tidak ada deposit pending."), keys: kb(rows) };
      }
      b.on("callback_query", async (q) => {
        const chatId = q.message?.chat.id, mid = q.message?.message_id, data = q.data || "", from = q.from;
        const answer = (text, alert = false) => b.answerCallbackQuery(q.id, text ? { text, show_alert: alert } : {}).catch(() => {
        });
        if (!chatId) return answer();
        try {
          if (data === "noop") return answer();
          const user = await userOf(from);
          const r = roles(from, user);
          const go = async (s, a) => {
            await answer(a);
            return show(b, chatId, mid, s.text, s.keys);
          };
          if (data === "home") {
            clearSession(from.id);
            return go(await homeScreen(from, user));
          }
          if (data === "guide") return go(guideScreen());
          if (data.startsWith("own:") || data === "admin") {
            if (!r.staff) return answer("\u26D4 Akses khusus admin/owner.", true);
            if (data === "admin") {
              clearSession(from.id);
              return go(await adminScreen());
            }
            const [, key, id] = data.split(":");
            if (key === "dep") return go(await pendingDeposits());
            if (key === "da") {
              try {
                const { deposit, user: u } = await approveDeposit(id, user?.id ?? null);
                notifyUser(u, `Deposit ${rp(deposit.amount)} disetujui. Saldo masuk.`);
                await answer("\u2705 Deposit disetujui");
              } catch (e) {
                await answer(errText(e), true);
              }
              const s = await pendingDeposits();
              return show(b, chatId, mid, s.text, s.keys);
            }
            if (key === "dr") {
              const x = await prisma.deposit.updateMany({ where: { id, status: "PENDING" }, data: { status: "REJECTED", approvedById: user?.id ?? null } });
              await answer(x.count ? "\u274C Deposit ditolak" : "Deposit sudah diproses", !x.count);
              const s = await pendingDeposits();
              return show(b, chatId, mid, s.text, s.keys);
            }
            if (key === "bc") {
              if (!r.owner) return answer("\u26D4 Broadcast khusus owner.", true);
              setSession(from.id, { step: "broadcast_text" });
              return go({ text: `${title("\u{1F4E3} BROADCAST", "TULIS PESAN")}
Kirim teks pengumuman (maks 1000 karakter). Dikirim ke semua member yang menautkan Telegram.`, keys: kb([[btn("\u274C BATAL", "admin")]]) });
            }
            if (key === "bcok") {
              if (!r.owner) return answer("\u26D4 Broadcast khusus owner.", true);
              const s = getSession(from.id);
              if (!s || s.step !== "broadcast_confirm") return answer("Sesi berakhir. Ulangi dari Owner Menu.", true);
              clearSession(from.id);
              try {
                const { queued } = await startBroadcast(s.text);
                return go({ text: `${title("\u{1F4E3} BROADCAST", "DIMULAI")}
Pesan dikirim bertahap ke <b>${num(queued)}</b> member.`, keys: kb([ownerBack]) });
              } catch (e) {
                return go({ text: `\u274C ${errText(e)}`, keys: kb([ownerBack]) });
              }
            }
            const v = await ownerView(key);
            if (v) return go(v);
            return answer();
          }
          if (!user) return answer("Tautkan akun dulu: kirim /link KODE.", true);
          if (!user.isActive) return answer("Akun dinonaktifkan.", true);
          if (data === "profile") return go({ text: `${title("\u{1F464} PROFIL MEMBER", "ACCOUNT OVERVIEW")}
` + card([["NAMA", esc(user.name)], ["EMAIL", esc(user.email)], ["TELEGRAM ID", `<code>${from.id}</code>`], ["SALDO", `<b>${rp(user.balance)}</b>`], ["TOTAL ORDER", num(await prisma.order.count({ where: { userId: user.id } }))], ["TERDAFTAR", dt(user.createdAt)]]), keys: kb([[btn("\u{1F4B0} TOP UP SALDO", "deposit")], [btn("\u{1F3E0} MENU UTAMA", "home")]]) });
          if (data === "order") return go(await orderCategories());
          let m;
          if (m = data.match(/^oc:(\d+):(\d+)$/)) return go(await orderServices(+m[1], +m[2]));
          if (m = data.match(/^os:(\d+):(\d+)$/)) return go(await serviceDetail(+m[1], +m[2]));
          if (m = data.match(/^ob:(\d+)$/)) {
            const s = await prisma.service.findFirst({ where: { code: +m[1], ...liveWhere } });
            if (!s) return answer("Layanan tidak tersedia.", true);
            setSession(from.id, { step: "order_target", code: s.code });
            return go({ text: `${title("\u{1F6D2} BUAT PESANAN", "LANGKAH 1/3")}
<b>${esc(s.name)}</b>

Kirim <b>link target</b> (http/https). Pastikan akun/postingan <b>publik</b>.`, keys: kb([cancelRow]) });
          }
          if (m = data.match(/^ok:(\w+)$/)) {
            const s = getSession(from.id);
            if (!s || s.step !== "order_confirm" || s.token !== m[1]) return answer("Sesi berakhir. Ulangi pesanan dari menu.", true);
            clearSession(from.id);
            await answer("Memproses...");
            try {
              const { order, replayed } = await createOrder({ user, serviceCode: s.code, targetUrl: s.target, quantity: s.qty, idempotencyKey: `tg-${s.token}` });
              return show(
                b,
                chatId,
                mid,
                `${title(replayed ? "\u2139\uFE0F PESANAN SUDAH ADA" : "\u2705 PESANAN DIBUAT", `#${order.code}`)}
` + card([["KODE ORDER", `<b>#${order.code}</b>`], ["JUMLAH", num(order.quantity)], ["BIAYA", rp(order.charge)], ["STATUS", STATUS[order.status]]]) + "\n\nPesanan diproses otomatis. Anda akan diberi tahu bila ada perubahan status.",
                kb([[btn("\u{1F50E} CEK STATUS", `st:${order.code}`), btn("\u{1F4E6} RIWAYAT", "hist:0")], [btn("\u{1F3E0} MENU UTAMA", "home")]])
              );
            } catch (e) {
              return show(b, chatId, mid, `${title("\u274C PESANAN GAGAL", "TIDAK DIPROSES")}
${errText(e)}`, kb([[btn("\u{1F4B3} DEPOSIT", "deposit"), btn("\u{1F3E0} MENU UTAMA", "home")]]));
            }
          }
          if (data === "check") {
            setSession(from.id, { step: "check_code" });
            return go({ text: `${title("\u{1F50E} CEK STATUS", "MASUKKAN KODE")}
Kirim <b>kode order</b> (angka), contoh <code>5000</code>.`, keys: kb([cancelRow]) });
          }
          if (m = data.match(/^st:(\d+)$/)) {
            const o = await prisma.order.findFirst({ where: { code: +m[1], userId: user.id }, include: { service: { select: { name: true } } } });
            return go({ text: o ? orderDetail(o) : "Order tidak ditemukan.", keys: kb([[btn("\u{1F4E6} RIWAYAT", "hist:0"), btn("\u{1F3E0} MENU UTAMA", "home")]]) });
          }
          if (m = data.match(/^hist:(\d+)$/)) return go(await history(user, +m[1]));
          if (data === "deposit") return go(await depositScreen());
          if (data === "dpc") {
            setSession(from.id, { step: "deposit_amount" });
            return go({ text: `${title("\u{1F4B3} DEPOSIT SALDO", "NOMINAL LAIN")}
Ketik nominal dalam Rupiah (angka saja), contoh <code>75000</code>.`, keys: kb([[btn("\u2B05\uFE0F KEMBALI", "deposit")]]) });
          }
          if (m = data.match(/^dp:(\d+)$/)) {
            const s = await chooseMethod(+m[1]);
            if (s.single) {
              await answer("Membuat deposit...");
              try {
                const d = await makeDeposit(user, +m[1], s.single);
                return show(b, chatId, mid, d.text, d.keys);
              } catch (e) {
                return show(b, chatId, mid, `\u274C ${errText(e)}`, kb([[btn("\u2B05\uFE0F KEMBALI", "deposit")]]));
              }
            }
            return go(s);
          }
          if (m = data.match(/^dm:(MANUAL|AUTO):(\d+)$/)) {
            await answer("Membuat deposit...");
            try {
              const d = await makeDeposit(user, +m[2], m[1]);
              return show(b, chatId, mid, d.text, d.keys);
            } catch (e) {
              return show(b, chatId, mid, `\u274C ${errText(e)}`, kb([[btn("\u2B05\uFE0F KEMBALI", "deposit")]]));
            }
          }
          return answer();
        } catch (e) {
          console.error("callback error:", e);
          answer("Terjadi kesalahan. Coba lagi.", true);
        }
      });
      b.on("message", async (msg) => {
        if (!msg.text || msg.text.startsWith("/") || !msg.from) return;
        const s = getSession(msg.from.id);
        if (!s) return;
        const chatId = msg.chat.id, text = msg.text.trim();
        const say = (t, keys) => b.sendMessage(chatId, t, { parse_mode: "HTML", disable_web_page_preview: true, reply_markup: keys });
        try {
          const user = await userOf(msg.from);
          const r = roles(msg.from, user);
          if (s.step === "broadcast_text") {
            if (!r.owner) return clearSession(msg.from.id);
            if (text.length < 3 || text.length > 1e3) return say("Teks 3\u20131000 karakter. Kirim ulang.");
            setSession(msg.from.id, { step: "broadcast_confirm", text });
            return say(`${title("\u{1F4E3} BROADCAST", "KONFIRMASI")}
${esc(text)}

Kirim ke semua member yang menautkan Telegram?`, kb([[btn("\u2705 KIRIM", "own:bcok"), btn("\u274C BATAL", "admin")]]));
          }
          if (!user) return;
          if (s.step === "order_target") {
            if (!validLink(text)) return say("\u274C Link tidak valid. Kirim URL lengkap diawali http:// atau https://.", kb([cancelRow]));
            const sv = await prisma.service.findFirst({ where: { code: s.code, ...liveWhere } });
            if (!sv) {
              clearSession(msg.from.id);
              return say("Layanan tidak tersedia.");
            }
            setSession(msg.from.id, { step: "order_qty", code: s.code, target: text });
            return say(`${title("\u{1F6D2} BUAT PESANAN", "LANGKAH 2/3")}
Target: <code>${esc(text.slice(0, 120))}</code>

Kirim <b>jumlah</b> (${num(sv.minQuantity)} \u2013 ${num(sv.maxQuantity)}).`, kb([cancelRow]));
          }
          if (s.step === "order_qty") {
            const qty = Number(text.replace(/[.,\s]/g, ""));
            const sv = await prisma.service.findFirst({ where: { code: s.code, ...liveWhere } });
            if (!sv) {
              clearSession(msg.from.id);
              return say("Layanan tidak tersedia.");
            }
            if (!Number.isInteger(qty) || qty < sv.minQuantity || qty > sv.maxQuantity) return say(`\u274C Jumlah harus ${num(sv.minQuantity)} \u2013 ${num(sv.maxQuantity)}.`, kb([cancelRow]));
            const charge = Math.ceil(Number(sv.pricePer1000) * qty / 1e3 * 100) / 100, token = crypto.randomBytes(6).toString("hex");
            setSession(msg.from.id, { step: "order_confirm", code: s.code, target: s.target, qty, token });
            return say(
              `${title("\u{1F6D2} KONFIRMASI PESANAN", "LANGKAH 3/3")}
` + card([["LAYANAN", esc(sv.name)], ["TARGET", `<code>${esc(s.target.slice(0, 120))}</code>`], ["JUMLAH", num(qty)], ["TOTAL", `<b>${rp(charge)}</b>`], ["SALDO", rp(user.balance)]]) + (Number(user.balance) < charge ? "\n\n\u26A0\uFE0F Saldo belum cukup. Lakukan deposit dulu." : ""),
              kb([[btn("\u2705 KONFIRMASI", `ok:${token}`)], [btn("\u{1F4B3} DEPOSIT", "deposit"), btn("\u274C BATAL", "home")]])
            );
          }
          if (s.step === "check_code") {
            clearSession(msg.from.id);
            const code = Number(text.replace(/\D/g, ""));
            const o = Number.isInteger(code) && code > 0 ? await prisma.order.findFirst({ where: { code, userId: user.id }, include: { service: { select: { name: true } } } }) : null;
            return say(o ? orderDetail(o) : "\u274C Order tidak ditemukan.", kb([[btn("\u{1F50E} CEK LAGI", "check"), btn("\u{1F3E0} MENU UTAMA", "home")]]));
          }
          if (s.step === "deposit_amount") {
            const amount = Number(text.replace(/[.,\s]|rp/gi, ""));
            if (!Number.isInteger(amount) || amount <= 0) return say("\u274C Nominal tidak valid. Ketik angka saja.", kb([[btn("\u2B05\uFE0F KEMBALI", "deposit")]]));
            clearSession(msg.from.id);
            const p = await getPaymentSettings();
            if (amount < p.depositMin || amount > p.depositMax) return say(`\u274C Nominal harus ${rp(p.depositMin)} \u2013 ${rp(p.depositMax)}.`, kb([[btn("\u2B05\uFE0F KEMBALI", "deposit")]]));
            const c = await chooseMethod(amount);
            if (c.single) {
              try {
                const d = await makeDeposit(user, amount, c.single);
                return say(d.text, d.keys);
              } catch (e) {
                return say(`\u274C ${errText(e)}`, kb([[btn("\u2B05\uFE0F KEMBALI", "deposit")]]));
              }
            }
            return say(c.text, c.keys);
          }
        } catch (e) {
          console.error("session error:", e);
          say("Terjadi kesalahan. Coba lagi nanti.");
        }
      });
      b.onText(/^\/(start|menu)\b/, (msg) => {
        clearSession(msg.from.id);
        sendHome(msg.chat.id, msg.from).catch((e) => console.error(e));
      });
      return { sendHome };
    }
    module2.exports = { register };
  }
});

// backend/jobs/telegram.js
var require_telegram = __commonJS({
  "backend/jobs/telegram.js"(exports2, module2) {
    var TelegramBot = require("node-telegram-bot-api");
    var config2 = require_config();
    var prisma = require_db();
    var { approveDeposit } = require_wallet();
    var { getTelegramSettings, setSetting } = require_app_settings();
    var bot = null;
    var running = null;
    var cfg = { adminIds: [], welcomeText: "" };
    var me = null;
    var rp = (n) => "Rp" + Number(n).toLocaleString("id-ID", { maximumFractionDigits: 2 });
    var isAdmin = (msg) => cfg.adminIds.includes(String(msg.from.id));
    var userOf = (msg) => prisma.user.findUnique({ where: { telegramId: String(msg.from.id) } });
    var reply = (msg, text) => bot.sendMessage(msg.chat.id, text);
    var safe = (fn) => async (msg, match) => {
      try {
        await fn(msg, match);
      } catch (e) {
        console.error(e);
        reply(msg, "Terjadi kesalahan. Coba lagi nanti.");
      }
    };
    function register(b) {
      const on = (re, fn) => b.onText(re, safe(fn));
      const ui = require_telegram_ui().register(b, () => cfg);
      on(/^\/help/, (msg) => reply(
        msg,
        "/menu - buka menu utama\n/link KODE - tautkan akun website\n/saldo - cek saldo\n/pesanan - 5 pesanan terakhir\n/layanan - kategori tersedia\n/status - status bot" + (isAdmin(msg) ? "\n\nAdmin:\n/ringkasan\n/deposit - deposit pending\n/approve ID_DEPOSIT" : "")
      ));
      on(/^\/status/, (msg) => reply(msg, "PROJECT SUNTIK: bot aktif."));
      on(/^\/link\s+(\w{6,16})/, async (msg, m) => {
        const u = await prisma.user.findFirst({ where: { telegramLinkCode: m[1].toUpperCase(), telegramLinkExpiry: { gt: /* @__PURE__ */ new Date() } } });
        if (!u) return reply(msg, "Kode tidak valid atau kedaluwarsa.");
        await prisma.user.update({ where: { id: u.id }, data: { telegramId: String(msg.from.id), telegramLinkCode: null, telegramLinkExpiry: null } });
        await reply(msg, `Akun ${u.email} berhasil ditautkan.`);
        ui.sendHome(msg.chat.id, msg.from).catch(() => {
        });
      });
      on(/^\/saldo/, async (msg) => {
        const u = await userOf(msg);
        if (!u) return reply(msg, "Akun belum ditautkan. Gunakan /link KODE.");
        reply(msg, `Saldo: ${rp(u.balance)}`);
      });
      on(/^\/pesanan/, async (msg) => {
        const u = await userOf(msg);
        if (!u) return reply(msg, "Akun belum ditautkan. Gunakan /link KODE.");
        const orders = await prisma.order.findMany({ where: { userId: u.id }, include: { service: { select: { name: true } } }, orderBy: { createdAt: "desc" }, take: 5 });
        reply(msg, orders.length ? orders.map((o) => `#${o.id.slice(-6)} ${o.service.name}
${o.quantity} - ${rp(o.charge)} - ${o.status}`).join("\n\n") : "Belum ada pesanan.");
      });
      on(/^\/layanan/, async (msg) => {
        const cats = await prisma.category.findMany({ where: { isActive: true, services: { some: { isActive: true, noDropVerified: true } } }, orderBy: { sortOrder: "asc" } });
        reply(msg, cats.length ? "Kategori (semua No Drop):\n" + cats.map((c) => `- ${c.name}`).join("\n") + `

Pesan lewat ${config2.publicBaseUrl}` : "Katalog belum tersedia.");
      });
      on(/^\/ringkasan/, async (msg) => {
        if (!isAdmin(msg)) return reply(msg, "Akses ditolak. Perintah ini khusus admin.");
        const [users, pending, deposits, tickets] = await Promise.all([
          prisma.user.count(),
          prisma.order.count({ where: { status: "PENDING" } }),
          prisma.deposit.count({ where: { status: "PENDING" } }),
          prisma.ticket.count({ where: { status: { not: "CLOSED" } } })
        ]);
        reply(msg, `Member: ${users}
Order pending: ${pending}
Deposit pending: ${deposits}
Tiket terbuka: ${tickets}`);
      });
      on(/^\/deposit/, async (msg) => {
        if (!isAdmin(msg)) return reply(msg, "Akses ditolak. Perintah ini khusus admin.");
        const list = await prisma.deposit.findMany({ where: { status: "PENDING" }, include: { user: { select: { email: true } } }, orderBy: { createdAt: "asc" }, take: 10 });
        reply(msg, list.length ? list.map((d) => `${d.id}
${d.user.email} - ${rp(d.amount)} (${d.method})`).join("\n\n") + "\n\n/approve ID" : "Tidak ada deposit pending.");
      });
      on(/^\/approve\s+(\S+)/, async (msg, m) => {
        if (!isAdmin(msg)) return reply(msg, "Akses ditolak. Perintah ini khusus admin.");
        try {
          const { deposit } = await approveDeposit(m[1], null);
          reply(msg, `Deposit disetujui: ${rp(deposit.amount)}`);
        } catch (e) {
          reply(msg, `Gagal: ${e.message}`);
        }
      });
      b.on("polling_error", (err) => console.error("Telegram polling error:", err.message));
    }
    async function stop() {
      if (bot) {
        const b = bot;
        bot = null;
        running = null;
        me = null;
        await b.stopPolling().catch(() => {
        });
      }
    }
    async function start(token) {
      const b = new TelegramBot(token, { polling: true });
      me = await b.getMe();
      register(b);
      bot = b;
      running = token;
      console.log(`PROJECT SUNTIK Telegram bot aktif sebagai @${me.username}.`);
    }
    var mode = "embedded";
    var timer = null;
    var busy = false;
    async function heartbeat(error = "") {
      await setSetting("telegram_status", { running: !!bot, username: me?.username || "", lastSeen: (/* @__PURE__ */ new Date()).toISOString(), error, mode }).catch(() => {
      });
    }
    async function tick(force = false) {
      if (busy) return;
      busy = true;
      let error = "";
      try {
        const s = await getTelegramSettings();
        cfg = { adminIds: s.adminIds, welcomeText: s.welcomeText };
        if (!s.enabled || !s.token) await stop();
        else if (force || running !== s.token) {
          await stop();
          await start(s.token);
        }
      } catch (e) {
        await stop();
        error = e.message === "PAYMENT_SECRET_DECRYPT_FAILED" ? "Token tidak bisa dibaca (JWT_SECRET berubah?). Isi ulang token." : "Gagal menjalankan bot: " + String(e.message).slice(0, 120);
        console.error(error);
      }
      await heartbeat(error);
      busy = false;
    }
    function startManager(opts = {}) {
      if (timer) return;
      mode = opts.mode || "embedded";
      tick();
      timer = setInterval(tick, 15e3);
      timer.unref?.();
    }
    async function refresh(force = false) {
      if (timer) await tick(force);
    }
    async function shutdown() {
      clearInterval(timer);
      timer = null;
      await stop();
      await setSetting("telegram_status", { running: false, lastSeen: (/* @__PURE__ */ new Date()).toISOString(), mode }).catch(() => {
      });
    }
    module2.exports = { startManager, refresh, shutdown, isRunning: () => !!bot };
  }
});

// backend/routes/admin.js
var require_admin = __commonJS({
  "backend/routes/admin.js"(exports2, module2) {
    var router = require("express").Router();
    var crypto = require("node:crypto");
    var { z } = require("zod");
    var prisma = require_db();
    var { requireAuth, requireAdmin, requireOwner } = require_auth3();
    var { classify } = require_nodrop();
    var { approveDeposit, finalizeOrder } = require_wallet();
    var { syncProvider } = require_sync();
    var provider = require_provider();
    var { ceil2, round2, httpError } = require_money();
    var { notifyUser, send: tgSend } = require_notify();
    var telegramBot = require_telegram();
    var { startBroadcast, isBroadcasting } = require_broadcast();
    var { getSetting, setSetting, getPaymentSettings, getTelegramSettings, encrypt } = require_app_settings();
    router.use(requireAuth, requireAdmin);
    var h = (fn) => (req, res, next) => fn(req, res).catch(next);
    var page = (q) => ({ take: Math.min(Number(q.limit) || 50, 200), skip: Math.max(Number(q.offset) || 0, 0) });
    router.get("/overview", h(async (_req, res) => {
      const [users, orders, services, pendingOrders, pendingDeposits, openTickets, verified, revenue] = await Promise.all([
        prisma.user.count(),
        prisma.order.count(),
        prisma.service.count(),
        prisma.order.count({ where: { status: "PENDING" } }),
        prisma.deposit.count({ where: { status: "PENDING" } }),
        prisma.ticket.count({ where: { status: { not: "CLOSED" } } }),
        prisma.service.count({ where: { isActive: true, noDropVerified: true } }),
        prisma.order.aggregate({ where: { status: { in: ["PROCESSING", "COMPLETED", "PARTIAL"] } }, _sum: { charge: true } })
      ]);
      res.json({ users, orders, services, pendingOrders, pendingDeposits, openTickets, liveServices: verified, revenue: revenue._sum.charge || 0 });
    }));
    router.get("/categories", h(async (_req, res) => {
      res.json({ categories: await prisma.category.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], include: { _count: { select: { services: true } } } }) });
    }));
    var catFields = { name: z.string().trim().min(2).max(60), icon: z.string().max(8), sortOrder: z.number().int(), isActive: z.boolean() };
    var catCreate = z.object({ name: catFields.name, icon: catFields.icon.optional(), sortOrder: catFields.sortOrder.optional(), isActive: catFields.isActive.optional() });
    var catPatch = z.object(catFields).partial();
    router.post("/categories", h(async (req, res) => {
      const c = await prisma.category.create({ data: catCreate.parse(req.body) });
      res.status(201).json({ category: c });
    }));
    router.patch("/categories/:id", h(async (req, res) => {
      const data = catPatch.parse(req.body);
      const c = await prisma.category.update({ where: { id: req.params.id }, data });
      if (data.name) await prisma.service.updateMany({ where: { categoryId: c.id }, data: { category: c.name } });
      res.json({ category: c });
    }));
    router.get("/services", h(async (req, res) => {
      const { q, category, status } = req.query;
      const services = await prisma.service.findMany({
        where: {
          ...category ? { category: String(category) } : {},
          ...q ? { name: { contains: String(q), mode: "insensitive" } } : {},
          ...status === "unverified" ? { noDropVerified: false } : {},
          ...status === "active" ? { isActive: true } : {}
        },
        include: { provider: { select: { name: true } } },
        orderBy: [{ category: "asc" }, { name: "asc" }],
        ...page(req.query)
      });
      res.json({ services });
    }));
    var serviceBase = z.object({
      name: z.string().min(2).max(160),
      category: z.string().min(2).max(80),
      description: z.string().max(2e3).optional(),
      pricePer1000: z.number().positive(),
      minQuantity: z.number().int().positive(),
      maxQuantity: z.number().int().positive(),
      providerId: z.string().optional(),
      providerServiceId: z.string().optional(),
      ownerConfirmNoDrop: z.string().min(5).max(300).optional()
      // catatan bukti No Drop (hanya OWNER)
    });
    router.post("/services", h(async (req, res) => {
      const input = serviceBase.refine((v) => v.maxQuantity >= v.minQuantity).parse(req.body);
      const { ownerConfirmNoDrop, ...data } = input;
      const verdict = classify({ name: data.name, category: data.category, description: data.description });
      let noDropVerified = verdict.ok, noDropSource = verdict.ok ? "FILTER" : null, noDropNote = verdict.reason;
      if (!verdict.ok && ownerConfirmNoDrop) {
        if (req.user.role !== "OWNER") throw httpError(403, "OWNER_ONLY_NODROP_OVERRIDE");
        noDropVerified = true;
        noDropSource = "OWNER";
        noDropNote = ownerConfirmNoDrop;
      }
      const cat = await prisma.category.upsert({ where: { name: data.category }, update: {}, create: { name: data.category } });
      const service = await prisma.service.create({ data: { ...data, categoryId: cat.id, noDropVerified, noDropSource, noDropNote, isActive: noDropVerified } });
      res.status(201).json({ service, note: noDropVerified ? void 0 : "Layanan disimpan NONAKTIF: bukti No Drop belum ada." });
    }));
    router.patch("/services/:id", h(async (req, res) => {
      const data = z.object({
        name: z.string().min(2).max(160),
        category: z.string().min(2).max(80),
        description: z.string().max(2e3),
        pricePer1000: z.number().positive(),
        priceLocked: z.boolean(),
        minQuantity: z.number().int().positive(),
        maxQuantity: z.number().int().positive(),
        isActive: z.boolean()
      }).partial().parse(req.body);
      const current = await prisma.service.findUnique({ where: { id: req.params.id } });
      if (!current) throw httpError(404, "SERVICE_NOT_FOUND");
      if (data.isActive && !current.noDropVerified) throw httpError(409, "NODROP_NOT_VERIFIED");
      if ((data.maxQuantity ?? current.maxQuantity) < (data.minQuantity ?? current.minQuantity)) throw httpError(400, "QUANTITY_RANGE_INVALID");
      if (data.pricePer1000 !== void 0) data.priceLocked = data.priceLocked ?? true;
      if (data.category) {
        const c = await prisma.category.upsert({ where: { name: data.category }, update: {}, create: { name: data.category } });
        data.categoryId = c.id;
      }
      res.json({ service: await prisma.service.update({ where: { id: current.id }, data }) });
    }));
    router.post("/services/:id/verify", requireOwner, h(async (req, res) => {
      const { note } = z.object({ note: z.string().min(5).max(300) }).parse(req.body);
      const service = await prisma.service.update({ where: { id: req.params.id }, data: { noDropVerified: true, noDropSource: "OWNER", noDropNote: note } });
      res.json({ service });
    }));
    var safeProvider = (p) => ({ ...p, apiKey: p.apiKey ? `\u2022\u2022\u2022\u2022${p.apiKey.slice(-4)}` : "" });
    router.get("/providers", requireOwner, h(async (_req, res) => {
      const providers = await prisma.provider.findMany({ orderBy: { name: "asc" }, include: { _count: { select: { services: true } } } });
      res.json({ providers: providers.map(safeProvider) });
    }));
    var provFields = {
      name: z.string().min(2).max(60),
      apiUrl: z.string().url().max(500),
      apiKey: z.string().min(4).max(300),
      markupPercent: z.number().min(0).max(1e3),
      rateMultiplier: z.number().positive(),
      isActive: z.boolean()
    };
    var provCreate = z.object({ ...provFields, markupPercent: provFields.markupPercent.default(30), rateMultiplier: provFields.rateMultiplier.default(1), isActive: provFields.isActive.default(true) });
    var provPatch = z.object(provFields).partial();
    router.post("/providers", requireOwner, h(async (req, res) => {
      const data = provCreate.parse(req.body);
      provider.assertSafeUrl(data.apiUrl);
      res.status(201).json({ provider: safeProvider(await prisma.provider.create({ data })) });
    }));
    router.patch("/providers/:id", requireOwner, h(async (req, res) => {
      const { reprice, ...rest } = req.body || {};
      const data = provPatch.parse(rest);
      if (data.apiUrl) provider.assertSafeUrl(data.apiUrl);
      const p = await prisma.provider.update({ where: { id: req.params.id }, data });
      if (reprice) {
        const svcs = await prisma.service.findMany({ where: { providerId: p.id, priceLocked: false, providerRate: { not: null } } });
        for (const s of svcs) await prisma.service.update({ where: { id: s.id }, data: { pricePer1000: ceil2(Number(s.providerRate) * (1 + Number(p.markupPercent) / 100)) } });
      }
      if (data.isActive === false) await prisma.service.updateMany({ where: { providerId: p.id }, data: { isActive: false } });
      res.json({ provider: safeProvider(p) });
    }));
    router.post("/providers/:id/test", requireOwner, h(async (req, res) => {
      const p = await prisma.provider.findUnique({ where: { id: req.params.id } });
      if (!p) throw httpError(404, "PROVIDER_NOT_FOUND");
      try {
        res.json({ ok: true, balance: await provider.balance(p) });
      } catch (e) {
        res.status(502).json({ ok: false, error: e.message });
      }
    }));
    router.post("/providers/:id/sync", requireOwner, h(async (req, res) => {
      const p = await prisma.provider.findUnique({ where: { id: req.params.id } });
      if (!p || !p.isActive) throw httpError(404, "PROVIDER_NOT_FOUND_OR_INACTIVE");
      try {
        res.json({ ok: true, ...await syncProvider(p) });
      } catch (e) {
        res.status(502).json({ ok: false, error: e.message });
      }
    }));
    router.get("/members", h(async (req, res) => {
      const q = req.query.q ? String(req.query.q) : null;
      const members = await prisma.user.findMany({
        where: q ? { OR: [{ email: { contains: q, mode: "insensitive" } }, { name: { contains: q, mode: "insensitive" } }] } : {},
        select: { id: true, name: true, email: true, role: true, balance: true, isActive: true, createdAt: true, _count: { select: { orders: true } } },
        orderBy: { createdAt: "desc" },
        ...page(req.query)
      });
      res.json({ members });
    }));
    router.patch("/members/:id", h(async (req, res) => {
      const data = z.object({ isActive: z.boolean(), role: z.enum(["CUSTOMER", "ADMIN", "OWNER"]) }).partial().parse(req.body);
      if (data.role && req.user.role !== "OWNER") throw httpError(403, "OWNER_ONLY");
      if (req.params.id === req.user.id && (data.isActive === false || data.role)) throw httpError(400, "CANNOT_CHANGE_SELF");
      const target = await prisma.user.findUnique({ where: { id: req.params.id } });
      if (!target) throw httpError(404, "USER_NOT_FOUND");
      if (target.role === "OWNER" && req.user.role !== "OWNER") throw httpError(403, "OWNER_ONLY");
      res.json({ member: await prisma.user.update({ where: { id: target.id }, data, select: { id: true, name: true, email: true, role: true, isActive: true } }) });
    }));
    router.post("/members/:id/adjust-balance", requireOwner, h(async (req, res) => {
      const { amount, reason } = z.object({ amount: z.number().refine((v) => v !== 0 && Math.abs(v) <= 1e8), reason: z.string().min(3).max(200) }).parse(req.body);
      const user = await prisma.$transaction(async (tx) => {
        const u = await tx.user.findUnique({ where: { id: req.params.id } });
        if (!u) throw httpError(404, "USER_NOT_FOUND");
        if (Number(u.balance) + amount < 0) throw httpError(400, "BALANCE_WOULD_BE_NEGATIVE");
        await tx.ledgerEntry.create({ data: { userId: u.id, type: "ADJUSTMENT", amount: round2(amount), reference: `adjust:${crypto.randomUUID()}`, description: `${reason} (oleh ${req.user.email})` } });
        return tx.user.update({ where: { id: u.id }, data: { balance: { increment: round2(amount) } }, select: { id: true, balance: true } });
      });
      res.json({ user });
    }));
    router.get("/deposits", h(async (req, res) => {
      const status = ["PENDING", "PAID", "REJECTED", "EXPIRED"].includes(req.query.status) ? req.query.status : void 0;
      const deposits = await prisma.deposit.findMany({ where: status ? { status } : {}, include: { user: { select: { email: true, name: true } } }, orderBy: { createdAt: "desc" }, ...page(req.query) });
      res.json({ deposits });
    }));
    router.post("/deposits/:id/approve", h(async (req, res) => {
      const { deposit, user } = await approveDeposit(req.params.id, req.user.id);
      notifyUser(user, `Deposit Rp${Number(deposit.amount).toLocaleString("id-ID")} disetujui. Saldo masuk.`);
      res.json({ deposit });
    }));
    router.post("/deposits/:id/reject", h(async (req, res) => {
      const r = await prisma.deposit.updateMany({ where: { id: req.params.id, status: "PENDING" }, data: { status: "REJECTED", approvedById: req.user.id } });
      if (r.count !== 1) throw httpError(409, "DEPOSIT_NOT_PENDING");
      res.json({ ok: true });
    }));
    router.get("/transactions", h(async (req, res) => {
      const type = ["DEPOSIT", "ORDER", "REFUND", "ADJUSTMENT", "REFERRAL"].includes(req.query.type) ? req.query.type : void 0;
      const entries = await prisma.ledgerEntry.findMany({ where: type ? { type } : {}, include: { user: { select: { email: true } } }, orderBy: { createdAt: "desc" }, ...page(req.query) });
      res.json({ entries });
    }));
    router.get("/orders", h(async (req, res) => {
      const status = ["PENDING", "PROCESSING", "COMPLETED", "PARTIAL", "CANCELED", "FAILED"].includes(req.query.status) ? req.query.status : void 0;
      const orders = await prisma.order.findMany({ where: status ? { status } : {}, include: { user: { select: { email: true } }, service: { select: { name: true, providerId: true } } }, orderBy: { createdAt: "desc" }, ...page(req.query) });
      res.json({ orders });
    }));
    router.patch("/orders/:id/status", h(async (req, res) => {
      const { status } = z.object({ status: z.enum(["PROCESSING", "COMPLETED", "PARTIAL", "CANCELED", "FAILED"]) }).parse(req.body);
      if (status === "PARTIAL") throw httpError(400, "PARTIAL_REQUIRES_REMAINS");
      res.json({ order: await finalizeOrder(req.params.id, status, { errorMessage: `Diubah manual oleh ${req.user.email}` }) });
    }));
    router.get("/tickets", h(async (req, res) => {
      const tickets = await prisma.ticket.findMany({
        where: ["OPEN", "ANSWERED", "CLOSED"].includes(req.query.status) ? { status: req.query.status } : { status: { not: "CLOSED" } },
        include: { user: { select: { email: true } } },
        orderBy: { updatedAt: "desc" },
        ...page(req.query)
      });
      res.json({ tickets });
    }));
    router.get("/tickets/:id", h(async (req, res) => {
      const ticket = await prisma.ticket.findUnique({ where: { id: req.params.id }, include: { messages: { orderBy: { createdAt: "asc" } }, user: { select: { email: true } } } });
      if (!ticket) throw httpError(404, "TICKET_NOT_FOUND");
      res.json({ ticket });
    }));
    router.post("/tickets/:id/reply", h(async (req, res) => {
      const { body } = z.object({ body: z.string().trim().min(1).max(3e3) }).parse(req.body);
      const t = await prisma.ticket.findUnique({ where: { id: req.params.id }, include: { user: true } });
      if (!t) throw httpError(404, "TICKET_NOT_FOUND");
      await prisma.$transaction([
        prisma.ticketMessage.create({ data: { ticketId: t.id, userId: req.user.id, isStaff: true, body } }),
        prisma.ticket.update({ where: { id: t.id }, data: { status: "ANSWERED" } })
      ]);
      notifyUser(t.user, `Tiket "${t.subject}" dibalas admin.`);
      res.json({ ok: true });
    }));
    router.post("/tickets/:id/close", h(async (req, res) => {
      await prisma.ticket.update({ where: { id: req.params.id }, data: { status: "CLOSED" } });
      res.json({ ok: true });
    }));
    router.get("/payment-settings", requireOwner, h(async (_req, res) => {
      const s = await getPaymentSettings();
      res.json({ settings: {
        manualEnabled: s.manualEnabled,
        autoEnabled: s.autoEnabled,
        instructions: s.instructions,
        depositMin: s.depositMin,
        depositMax: s.depositMax,
        provider: "PAKASIR",
        project: s.project,
        apiKeyConfigured: !!s.apiKey,
        apiKeyMasked: s.apiKey ? `\u2022\u2022\u2022\u2022${s.apiKey.slice(-4)}` : "",
        webhookSecretConfigured: !!s.webhookSecret,
        method: s.method,
        qrisOnly: s.qrisOnly
      } });
    }));
    router.put("/payment-settings", requireOwner, h(async (req, res) => {
      const input = z.object({
        manualEnabled: z.boolean(),
        autoEnabled: z.boolean(),
        instructions: z.string().max(3e3),
        depositMin: z.number().int().min(500).max(1e8),
        depositMax: z.number().int().min(500).max(1e8),
        project: z.string().trim().max(100).default(""),
        apiKey: z.string().max(300).optional(),
        webhookSecret: z.string().max(300).optional(),
        method: z.enum(["qris", "payment_link", "bri_va", "bni_va", "cimb_niaga_va", "danamon_va", "maybank_va", "bnc_va", "bsi_va", "muamalat_va", "ocbc_va"]),
        qrisOnly: z.boolean()
      }).parse(req.body);
      if (input.depositMax < input.depositMin) throw httpError(400, "DEPOSIT_LIMIT_INVALID");
      const previous = await getPaymentSettings();
      const apiKey = input.apiKey?.trim() || previous.apiKey;
      const webhookSecret = input.webhookSecret?.trim() || previous.webhookSecret;
      if (input.autoEnabled && (!input.project || !apiKey || !webhookSecret))
        throw httpError(400, "PAKASIR_CREDENTIALS_REQUIRED");
      const value = {
        manualEnabled: input.manualEnabled,
        autoEnabled: input.autoEnabled,
        instructions: input.instructions,
        depositMin: input.depositMin,
        depositMax: input.depositMax,
        project: input.project,
        apiKeyEncrypted: apiKey ? encrypt(apiKey) : "",
        webhookSecretEncrypted: webhookSecret ? encrypt(webhookSecret) : "",
        method: input.method,
        qrisOnly: input.qrisOnly
      };
      await setSetting("payment", value);
      res.json({ ok: true, message: "Pengaturan payment disimpan." });
    }));
    router.get("/features", requireOwner, h(async (_req, res) => {
      res.json({ features: await getSetting("owner_features", []) });
    }));
    router.put("/features", requireOwner, h(async (req, res) => {
      const { features } = z.object({ features: z.array(z.object({
        id: z.string().min(2).max(40),
        name: z.string().trim().min(2).max(80),
        description: z.string().max(240).default(""),
        enabled: z.boolean()
      })).max(50) }).parse(req.body);
      const ids = features.map((x) => x.id);
      if (new Set(ids).size !== ids.length) throw httpError(400, "DUPLICATE_FEATURE_ID");
      await setSetting("owner_features", features);
      res.json({ ok: true, features });
    }));
    var TOKEN_RE = /^\d{6,12}:[A-Za-z0-9_-]{30,60}$/;
    var tgApi = async (token, method) => {
      const r = await fetch(`https://api.telegram.org/bot${token}/${method}`, { signal: AbortSignal.timeout(1e4) });
      const j = await r.json().catch(() => ({}));
      if (!j.ok) throw httpError(400, "TELEGRAM_TOKEN_REJECTED");
      return j.result;
    };
    router.get("/telegram-settings", requireOwner, h(async (_req, res) => {
      const s = await getTelegramSettings();
      const [st, last, linked] = await Promise.all([getSetting("telegram_status", {}), getSetting("telegram_broadcast_last", null), prisma.user.count({ where: { telegramId: { not: null } } })]);
      const online = !!(st.running && st.lastSeen && Date.now() - new Date(st.lastSeen).getTime() < 6e4);
      res.json({
        settings: {
          enabled: s.enabled,
          tokenConfigured: !!s.token,
          tokenMasked: s.token ? `${s.token.split(":")[0]}:\u2022\u2022\u2022\u2022${s.token.slice(-4)}` : "",
          source: s.source,
          adminIds: s.adminIds,
          welcomeText: s.welcomeText,
          notifyAdmins: s.notifyAdmins
        },
        status: { online, mode: st.mode || "", username: st.username || "", lastSeen: st.lastSeen || null, error: st.error || "" },
        linkedUsers: linked,
        broadcastLast: last,
        broadcastRunning: isBroadcasting()
      });
    }));
    router.put("/telegram-settings", requireOwner, h(async (req, res) => {
      const input = z.object({
        enabled: z.boolean(),
        token: z.string().trim().max(100).optional(),
        adminIds: z.array(z.string().trim().regex(/^-?\d{5,20}$/)).max(20),
        welcomeText: z.string().max(1e3).default(""),
        notifyAdmins: z.boolean()
      }).parse(req.body);
      const prev = await getTelegramSettings();
      const token = input.token || prev.token;
      if (input.token && !TOKEN_RE.test(input.token)) throw httpError(400, "TELEGRAM_TOKEN_FORMAT");
      if (input.enabled && !token) throw httpError(400, "TELEGRAM_TOKEN_REQUIRED");
      await setSetting("telegram", {
        enabled: input.enabled,
        tokenEncrypted: token ? encrypt(token) : "",
        adminIds: [...new Set(input.adminIds)],
        welcomeText: input.welcomeText,
        notifyAdmins: input.notifyAdmins
      });
      await telegramBot.refresh(true).catch(() => {
      });
      res.json({ ok: true, message: "Pengaturan bot disimpan dan diterapkan." });
    }));
    router.post("/telegram/restart", requireOwner, h(async (_req, res) => {
      await telegramBot.refresh(true);
      res.json({ ok: true, embedded: telegramBot.isRunning() });
    }));
    router.post("/telegram/test", requireOwner, h(async (_req, res) => {
      const s = await getTelegramSettings();
      if (!s.token) throw httpError(400, "TELEGRAM_TOKEN_REQUIRED");
      const me = await tgApi(s.token, "getMe");
      const results = await Promise.all(s.adminIds.map(async (id) => {
        try {
          const r = await tgSend(s.token, id, "Tes dari Owner Panel PROJECT SUNTIK: koneksi bot berhasil.");
          const j = await r.json();
          return { id, ok: !!j.ok };
        } catch {
          return { id, ok: false };
        }
      }));
      res.json({ ok: true, bot: { username: me.username, name: me.first_name }, results });
    }));
    router.post("/telegram/broadcast", requireOwner, h(async (req, res) => {
      const { text } = z.object({ text: z.string().trim().min(3).max(1e3) }).parse(req.body);
      const { queued } = await startBroadcast(text);
      res.status(202).json({ ok: true, queued });
    }));
    router.get("/backup", requireOwner, h(async (_req, res) => {
      const models = ["user", "category", "provider", "service", "order", "ledgerEntry", "deposit", "ticket", "ticketMessage", "appSetting"];
      const backup = { product: "PROJECT SUNTIK", formatVersion: 1, createdAt: (/* @__PURE__ */ new Date()).toISOString(), data: {} };
      for (const model of models) backup.data[model] = await prisma[model].findMany();
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="project-suntik-backup-${(/* @__PURE__ */ new Date()).toISOString().slice(0, 10)}.json"`);
      res.send(JSON.stringify(backup, null, 2));
    }));
    router.post("/services/bulk-price", requireOwner, h(async (req, res) => {
      const { mode, value, category } = z.object({
        mode: z.enum(["PERCENT", "FIXED"]),
        value: z.number().positive().max(1e5),
        category: z.string().max(80).optional()
      }).parse(req.body);
      const where = { noDropVerified: true, ...category ? { category } : {} };
      const rows = await prisma.service.findMany({ where, select: { id: true, pricePer1000: true, priceLocked: true } });
      let updated = 0;
      for (const row of rows) {
        if (row.priceLocked) continue;
        const old = Number(row.pricePer1000);
        const next = mode === "PERCENT" ? old * (1 + value / 100) : old + value;
        await prisma.service.update({ where: { id: row.id }, data: { pricePer1000: Math.max(0.01, ceil2(next)) } });
        updated++;
      }
      res.json({ ok: true, updated, skippedLocked: rows.length - updated });
    }));
    module2.exports = router;
  }
});

// backend/lib/apiv2.js
var require_apiv2 = __commonJS({
  "backend/lib/apiv2.js"(exports2, module2) {
    var crypto = require("node:crypto");
    var prisma = require_db();
    var { createOrder } = require_orders();
    var { createDeposit } = require_deposits();
    var config2 = require_config();
    var { httpError } = require_money();
    var sha = (k) => crypto.createHash("sha256").update(String(k)).digest("hex");
    var STATUS = { PENDING: "Pending", PROCESSING: "In progress", COMPLETED: "Completed", PARTIAL: "Partial", CANCELED: "Canceled", FAILED: "Canceled" };
    var MESSAGES = {
      INSUFFICIENT_BALANCE: "Not enough funds on balance",
      SERVICE_NOT_FOUND: "Incorrect service ID",
      QUANTITY_OUT_OF_RANGE: "Incorrect quantity",
      INVALID_LINK: "Incorrect link",
      IDEMPOTENCY_KEY_IN_USE: "Duplicate request key",
      INVALID_AMOUNT: "Incorrect amount",
      INVALID_METHOD: "Incorrect method",
      AMOUNT_BELOW_MINIMUM: "Amount below minimum deposit",
      TOO_MANY_PENDING_DEPOSITS: "Too many pending deposits",
      AUTO_DEPOSIT_NOT_CONFIGURED: "Auto deposit is not available",
      TOO_MANY_OPEN_TICKETS: "Too many open tickets",
      INVALID_TICKET: "Incorrect subject or message"
    };
    var idemKey = (user, p) => p.idempotency_key ? `api:${user.id}:${String(p.idempotency_key).slice(0, 60)}` : `api:${crypto.randomUUID()}`;
    var iso = (d) => d ? new Date(d).toISOString() : null;
    var money = (n) => Number(n).toFixed(2);
    async function authKey(key) {
      if (typeof key !== "string" || key.length < 16 || key.length > 100) throw httpError(401, "Invalid API key");
      const user = await prisma.user.findUnique({ where: { apiKeyHash: sha(key) } });
      if (!user || !user.isActive) throw httpError(401, "Invalid API key");
      return user;
    }
    var statusRow = (o) => ({ charge: money(o.charge), start_count: null, status: STATUS[o.status] || "Pending", remains: o.remains ?? 0, currency: "IDR" });
    async function handle(p = {}) {
      const user = await authKey(p.key);
      switch (String(p.action)) {
        case "services": {
          const list = await prisma.service.findMany({ where: { isActive: true, noDropVerified: true, ...p.category ? { category: String(p.category) } : {} }, orderBy: { code: "asc" } });
          return list.map((s) => ({
            service: s.code,
            name: s.name,
            type: "Default",
            category: s.category,
            rate: money(s.pricePer1000),
            min: s.minQuantity,
            max: s.maxQuantity,
            refill: false,
            cancel: false,
            no_drop: true
          }));
        }
        case "add": {
          const { order } = await createOrder({
            user,
            serviceCode: Number(p.service),
            targetUrl: String(p.link || ""),
            quantity: Number(p.quantity),
            idempotencyKey: idemKey(user, p)
          });
          return { order: order.code };
        }
        case "status": {
          const codes = String(p.orders ?? p.order ?? "").split(",").map((x) => Number(x.trim())).filter(Number.isInteger);
          if (!codes.length || codes.length > 100) throw httpError(400, "Incorrect order ID");
          const rows = await prisma.order.findMany({ where: { userId: user.id, code: { in: codes } } });
          if (p.orders === void 0) return rows[0] ? statusRow(rows[0]) : (() => {
            throw httpError(404, "Incorrect order ID");
          })();
          return Object.fromEntries(codes.map((c) => {
            const o = rows.find((r) => r.code === c);
            return [c, o ? statusRow(o) : { error: "Incorrect order ID" }];
          }));
        }
        case "categories": {
          const cats = await prisma.category.findMany({ where: { isActive: true, services: { some: { isActive: true, noDropVerified: true } } }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
          return cats.map((c) => ({ category: c.name }));
        }
        case "history": {
          const take = Math.min(Math.max(parseInt(p.limit, 10) || 20, 1), 100), skip = Math.max(parseInt(p.offset, 10) || 0, 0);
          const wanted = p.status ? Object.keys(STATUS).filter((k) => STATUS[k].toLowerCase() === String(p.status).toLowerCase()) : null;
          if (wanted && !wanted.length) throw httpError(400, "Incorrect status");
          const rows = await prisma.order.findMany({
            where: { userId: user.id, ...wanted ? { status: { in: wanted } } : {} },
            include: { service: { select: { code: true, name: true } } },
            orderBy: { createdAt: "desc" },
            take,
            skip
          });
          return rows.map((o) => ({ order: o.code, service: o.service.code, service_name: o.service.name, link: o.targetUrl, quantity: o.quantity, ...statusRow(o), created_at: iso(o.createdAt) }));
        }
        case "profile":
          return { name: user.name, email: user.email, balance: money(user.balance), currency: "IDR", referral_code: user.referralCode, telegram_linked: !!user.telegramId };
        case "deposit": {
          const { deposit } = await createDeposit({ user, amount: Number(p.amount), method: String(p.method || "MANUAL").toUpperCase(), note: p.note || "", idempotencyKey: idemKey(user, p) });
          return { deposit: deposit.id, amount: money(deposit.amount), method: deposit.method, status: deposit.status, payment_ref: deposit.paymentRef, expires_at: iso(deposit.expiresAt), instructions: config2.paymentInstructions };
        }
        case "deposit_status": {
          const d = await prisma.deposit.findFirst({ where: { id: String(p.deposit || ""), userId: user.id } });
          if (!d) throw httpError(404, "Incorrect deposit ID");
          return { deposit: d.id, amount: money(d.amount), method: d.method, status: d.status, payment_ref: d.paymentRef, paid_at: iso(d.paidAt) };
        }
        case "ticket_create": {
          const subject = String(p.subject || "").trim(), message = String(p.message || "").trim();
          if (subject.length < 3 || subject.length > 120 || message.length < 3 || message.length > 3e3) throw httpError(400, "INVALID_TICKET");
          if (await prisma.ticket.count({ where: { userId: user.id, status: { not: "CLOSED" } } }) >= 10) throw httpError(429, "TOO_MANY_OPEN_TICKETS");
          const t = await prisma.ticket.create({ data: { userId: user.id, subject, messages: { create: { userId: user.id, body: message } } } });
          return { ticket: t.id };
        }
        case "ticket_list": {
          const rows = await prisma.ticket.findMany({ where: { userId: user.id }, orderBy: { updatedAt: "desc" }, take: 20 });
          return rows.map((t) => ({ ticket: t.id, subject: t.subject, status: t.status, updated_at: iso(t.updatedAt) }));
        }
        case "balance":
          return { balance: money(user.balance), currency: "IDR" };
        default:
          throw httpError(400, "Incorrect action");
      }
    }
    module2.exports = { handle, sha, MESSAGES };
  }
});

// backend/routes/me.js
var require_me = __commonJS({
  "backend/routes/me.js"(exports2, module2) {
    var router = require("express").Router();
    var crypto = require("node:crypto");
    var prisma = require_db();
    var bcrypt = require("bcryptjs");
    var { z } = require("zod");
    var config2 = require_config();
    var { requireAuth } = require_auth3();
    router.use(requireAuth);
    router.get("/", async (req, res, next) => {
      try {
        const u = req.user;
        const [referralCount, earned] = await Promise.all([
          prisma.user.count({ where: { referredById: u.id } }),
          prisma.ledgerEntry.aggregate({ where: { userId: u.id, type: "REFERRAL" }, _sum: { amount: true } })
        ]);
        res.json({
          user: {
            id: u.id,
            name: u.name,
            email: u.email,
            role: u.role,
            balance: u.balance,
            referralCode: u.referralCode,
            telegramLinked: !!u.telegramId
          },
          referral: {
            code: u.referralCode,
            count: referralCount,
            earned: earned._sum.amount || 0,
            percent: config2.referralPercent,
            link: `${config2.publicBaseUrl}/?ref=${u.referralCode}`
          }
        });
      } catch (err) {
        next(err);
      }
    });
    router.post("/telegram-code", async (req, res, next) => {
      try {
        const code = crypto.randomBytes(4).toString("hex").toUpperCase();
        await prisma.user.update({
          where: { id: req.user.id },
          data: { telegramLinkCode: code, telegramLinkExpiry: new Date(Date.now() + 10 * 6e4) }
        });
        res.json({ code, expiresInMinutes: 10 });
      } catch (err) {
        next(err);
      }
    });
    router.get("/api-key", (req, res) => res.json({ hasKey: !!req.user.apiKeyHash, prefix: req.user.apiKeyPrefix, createdAt: req.user.apiKeyCreatedAt }));
    router.post("/api-key", async (req, res, next) => {
      try {
        const key = "sk_" + crypto.randomBytes(24).toString("hex");
        await prisma.user.update({ where: { id: req.user.id }, data: { apiKeyHash: require_apiv2().sha(key), apiKeyPrefix: key.slice(0, 9), apiKeyCreatedAt: /* @__PURE__ */ new Date() } });
        res.status(201).json({ key, prefix: key.slice(0, 9) });
      } catch (err) {
        next(err);
      }
    });
    router.delete("/api-key", async (req, res, next) => {
      try {
        await prisma.user.update({ where: { id: req.user.id }, data: { apiKeyHash: null, apiKeyPrefix: null, apiKeyCreatedAt: null } });
        res.json({ ok: true });
      } catch (err) {
        next(err);
      }
    });
    router.get("/webhook", (req, res) => res.json({ url: req.user.webhookUrl, enabled: !!req.user.webhookUrl }));
    router.put("/webhook", async (req, res, next) => {
      try {
        const { url } = z.object({ url: z.string().url().max(500) }).parse(req.body);
        require_provider().assertSafeUrl(url);
        const secret = "whsec_" + crypto.randomBytes(24).toString("hex");
        await prisma.user.update({ where: { id: req.user.id }, data: { webhookUrl: url, webhookSecret: secret } });
        res.json({ url, secret });
      } catch (err) {
        if (err.definitive !== void 0) err.status = 400;
        next(err);
      }
    });
    router.delete("/webhook", async (req, res, next) => {
      try {
        await prisma.user.update({ where: { id: req.user.id }, data: { webhookUrl: null, webhookSecret: null } });
        res.json({ ok: true });
      } catch (err) {
        next(err);
      }
    });
    router.post("/password", async (req, res, next) => {
      try {
        const { current, next: nw } = z.object({ current: z.string().min(1).max(128), next: z.string().min(10).max(128) }).parse(req.body);
        if (!await bcrypt.compare(current, req.user.passwordHash)) return res.status(400).json({ error: "WRONG_PASSWORD" });
        await prisma.user.update({ where: { id: req.user.id }, data: { passwordHash: await bcrypt.hash(nw, 12) } });
        res.json({ ok: true });
      } catch (err) {
        next(err);
      }
    });
    router.get("/ledger", async (req, res, next) => {
      try {
        const entries = await prisma.ledgerEntry.findMany({ where: { userId: req.user.id }, orderBy: { createdAt: "desc" }, take: 100 });
        res.json({ entries });
      } catch (err) {
        next(err);
      }
    });
    module2.exports = router;
  }
});

// backend/routes/deposits.js
var require_deposits2 = __commonJS({
  "backend/routes/deposits.js"(exports2, module2) {
    var router = require("express").Router();
    var crypto = require("node:crypto");
    var { z } = require("zod");
    var prisma = require_db();
    var config2 = require_config();
    var { requireAuth } = require_auth3();
    var { approveDeposit } = require_wallet();
    var { createDeposit } = require_deposits();
    var { getPaymentSettings } = require_app_settings();
    var pakasir = require_pakasir();
    var createSchema = z.object({
      amount: z.number().int().positive().max(1e8),
      method: z.enum(["MANUAL", "AUTO"]).default("MANUAL"),
      note: z.string().trim().max(500).default(""),
      idempotencyKey: z.string().min(16).max(100)
    });
    router.post("/", requireAuth, async (req, res, next) => {
      try {
        const input = createSchema.parse(req.body);
        const { deposit, replayed } = await createDeposit({ user: req.user, ...input });
        const settings = await getPaymentSettings();
        res.status(replayed ? 200 : 201).json({ deposit, instructions: settings.instructions, ...replayed ? { replayed: true } : {} });
      } catch (err) {
        next(err);
      }
    });
    router.get("/mine", requireAuth, async (req, res, next) => {
      try {
        const deposits = await prisma.deposit.findMany({ where: { userId: req.user.id }, orderBy: { createdAt: "desc" }, take: 50 });
        const settings = await getPaymentSettings();
        res.json({
          deposits,
          instructions: settings.instructions,
          min: settings.depositMin,
          max: settings.depositMax,
          manualEnabled: settings.manualEnabled,
          autoEnabled: settings.autoEnabled
        });
      } catch (err) {
        next(err);
      }
    });
    router.post("/pakasir-webhook", async (req, res, next) => {
      try {
        const settings = await getPaymentSettings();
        if (!settings.autoEnabled || !settings.webhookSecret) return res.status(503).json({ error: "NOT_CONFIGURED" });
        const supplied = String(req.headers["x-secret"] || "");
        const a = Buffer.from(supplied), b = Buffer.from(settings.webhookSecret);
        if (!a.length || a.length !== b.length || !crypto.timingSafeEqual(a, b))
          return res.status(401).json({ error: "BAD_SECRET" });
        const body = z.object({
          txn_id: z.string().min(1),
          order_id: z.string().min(1),
          amount: z.number().int().positive(),
          status: z.string()
        }).parse(req.body);
        if (body.status !== "completed") return res.json({ ok: true, ignored: true });
        const dep = await prisma.deposit.findFirst({ where: { paymentRef: body.order_id, method: "AUTO" } });
        if (!dep) return res.status(404).json({ error: "DEPOSIT_NOT_FOUND" });
        if (Number(dep.amount) !== body.amount || dep.paymentTxnId && dep.paymentTxnId !== body.txn_id)
          return res.status(409).json({ error: "PAYMENT_MISMATCH" });
        if (dep.status === "PAID") return res.json({ ok: true, replayed: true });
        const verified = await pakasir.getTransactionStatus(body.txn_id);
        if (verified.status !== "completed" || verified.order_id !== dep.paymentRef || Number(verified.amount) !== Number(dep.amount))
          return res.status(409).json({ error: "PAKASIR_STATUS_NOT_VERIFIED" });
        await approveDeposit(dep.id, null);
        res.json({ ok: true });
      } catch (err) {
        next(err);
      }
    });
    module2.exports = router;
  }
});

// backend/routes/tickets.js
var require_tickets = __commonJS({
  "backend/routes/tickets.js"(exports2, module2) {
    var router = require("express").Router();
    var { z } = require("zod");
    var prisma = require_db();
    var { requireAuth } = require_auth3();
    var { notifyAdmins } = require_notify();
    router.use(requireAuth);
    router.get("/", async (req, res, next) => {
      try {
        const tickets = await prisma.ticket.findMany({ where: { userId: req.user.id }, orderBy: { updatedAt: "desc" }, take: 50 });
        res.json({ tickets });
      } catch (err) {
        next(err);
      }
    });
    router.post("/", async (req, res, next) => {
      try {
        const input = z.object({ subject: z.string().trim().min(3).max(120), body: z.string().trim().min(3).max(3e3) }).parse(req.body);
        const open = await prisma.ticket.count({ where: { userId: req.user.id, status: { not: "CLOSED" } } });
        if (open >= 10) return res.status(429).json({ error: "TOO_MANY_OPEN_TICKETS" });
        const ticket = await prisma.ticket.create({ data: {
          userId: req.user.id,
          subject: input.subject,
          messages: { create: { userId: req.user.id, body: input.body } }
        } });
        notifyAdmins(`Tiket baru dari ${req.user.email}: ${input.subject}`);
        res.status(201).json({ ticket });
      } catch (err) {
        next(err);
      }
    });
    router.get("/:id", async (req, res, next) => {
      try {
        const ticket = await prisma.ticket.findFirst({
          where: { id: req.params.id, userId: req.user.id },
          include: { messages: { orderBy: { createdAt: "asc" } } }
        });
        if (!ticket) return res.status(404).json({ error: "TICKET_NOT_FOUND" });
        res.json({ ticket });
      } catch (err) {
        next(err);
      }
    });
    router.post("/:id/reply", async (req, res, next) => {
      try {
        const { body } = z.object({ body: z.string().trim().min(1).max(3e3) }).parse(req.body);
        const ticket = await prisma.ticket.findFirst({ where: { id: req.params.id, userId: req.user.id } });
        if (!ticket) return res.status(404).json({ error: "TICKET_NOT_FOUND" });
        if (ticket.status === "CLOSED") return res.status(409).json({ error: "TICKET_CLOSED" });
        await prisma.$transaction([
          prisma.ticketMessage.create({ data: { ticketId: ticket.id, userId: req.user.id, body } }),
          prisma.ticket.update({ where: { id: ticket.id }, data: { status: "OPEN" } })
        ]);
        res.json({ ok: true });
      } catch (err) {
        next(err);
      }
    });
    module2.exports = router;
  }
});

// backend/routes/apiv2.js
var require_apiv22 = __commonJS({
  "backend/routes/apiv2.js"(exports2, module2) {
    var router = require("express").Router();
    var rateLimit2 = require("express-rate-limit");
    var { handle, sha, MESSAGES } = require_apiv2();
    var limiter = rateLimit2({
      windowMs: 6e4,
      limit: 60,
      standardHeaders: true,
      legacyHeaders: false,
      keyGenerator: (req) => req.body && typeof req.body.key === "string" && req.body.key ? "k:" + sha(req.body.key) : rateLimit2.ipKeyGenerator ? rateLimit2.ipKeyGenerator(req.ip) : String(req.ip),
      handler: (_req, res) => res.status(429).json({ error: "Too many requests" })
    });
    router.use(limiter);
    router.post("/", async (req, res) => {
      try {
        res.json(await handle(req.body || {}));
      } catch (e) {
        const status = e.status || 500;
        if (status >= 500) console.error(e);
        res.status(status).json({ error: status >= 500 ? "Server error" : MESSAGES[e.message] || e.message });
      }
    });
    module2.exports = router;
  }
});

// backend/jobs/worker.js
var require_worker = __commonJS({
  "backend/jobs/worker.js"(exports2, module2) {
    var prisma = require_db();
    var provider = require_provider();
    var { finalizeOrder } = require_wallet();
    var { notifyAdmins } = require_notify();
    var config2 = require_config();
    var STATUS_MAP = {
      completed: "COMPLETED",
      success: "COMPLETED",
      partial: "PARTIAL",
      canceled: "CANCELED",
      cancelled: "CANCELED",
      failed: "FAILED",
      refunded: "CANCELED",
      pending: "PROCESSING",
      processing: "PROCESSING",
      "in progress": "PROCESSING"
    };
    async function submitPending() {
      const orders = await prisma.order.findMany({
        where: { status: "PENDING", service: { providerId: { not: null }, isActive: true, noDropVerified: true } },
        include: { service: { include: { provider: true } } },
        take: 20,
        orderBy: { createdAt: "asc" }
      });
      for (const o of orders) {
        const claim = await prisma.order.updateMany({ where: { id: o.id, status: "PENDING" }, data: { status: "PROCESSING" } });
        if (claim.count !== 1) continue;
        try {
          if (!o.service.provider?.isActive) throw new provider.ProviderError("Provider nonaktif", true);
          const r = await provider.addOrder(o.service.provider, { service: o.service.providerServiceId, link: o.targetUrl, quantity: o.quantity });
          await prisma.order.update({ where: { id: o.id }, data: { providerOrderId: String(r.order), errorMessage: null } });
        } catch (err) {
          if (err.definitive) await finalizeOrder(o.id, "FAILED", { errorMessage: err.message });
          else {
            await prisma.order.update({ where: { id: o.id }, data: { errorMessage: `Perlu cek manual: ${err.message}` } });
            notifyAdmins(`Order ${o.id} perlu cek manual (provider tidak merespons).`);
          }
        }
      }
    }
    async function syncStatuses() {
      const orders = await prisma.order.findMany({
        where: { status: "PROCESSING", providerOrderId: { not: null } },
        include: { service: { include: { provider: true } } },
        take: 50,
        orderBy: { lastSyncedAt: { sort: "asc", nulls: "first" } }
      });
      for (const o of orders) {
        try {
          const r = await provider.orderStatus(o.service.provider, o.providerOrderId);
          const next = STATUS_MAP[String(r.status || "").toLowerCase()];
          if (!next || next === "PROCESSING") {
            await prisma.order.update({ where: { id: o.id }, data: { lastSyncedAt: /* @__PURE__ */ new Date() } });
            continue;
          }
          await finalizeOrder(o.id, next, { remains: r.remains != null ? parseInt(r.remains, 10) : null });
        } catch (err) {
          console.error("sync status", o.id, err.message);
        }
      }
    }
    async function expireDeposits() {
      await prisma.deposit.updateMany({ where: { status: "PENDING", method: "AUTO", expiresAt: { lt: /* @__PURE__ */ new Date() } }, data: { status: "EXPIRED" } });
    }
    async function runOnce() {
      await submitPending();
      await syncStatuses();
      await expireDeposits();
    }
    function start() {
      if (!config2.enableWorker) return;
      let busy = false;
      setInterval(async () => {
        if (busy) return;
        busy = true;
        try {
          await submitPending();
          await syncStatuses();
          await expireDeposits();
        } catch (err) {
          console.error("worker:", err.message);
        } finally {
          busy = false;
        }
      }, 2e4).unref();
    }
    module2.exports = { start, runOnce, submitPending, syncStatuses };
  }
});

// backend/server.js
var express = require("express");
var helmet = require("helmet");
var cors = require("cors");
var rateLimit = require("express-rate-limit");
var path = require("path");
var config = require_config();
var authRoutes = require_auth2();
var serviceRoutes = require_services();
var orderRoutes = require_orders2();
var adminRoutes = require_admin();
var meRoutes = require_me();
var depositRoutes = require_deposits2();
var ticketRoutes = require_tickets();
var apiV2Routes = require_apiv22();
var worker = require_worker();
var telegram = require_telegram();
var app = express();
app.disable("x-powered-by");
if (process.env.TRUST_PROXY) app.set("trust proxy", Number(process.env.TRUST_PROXY) || 1);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors({ origin: config.corsOrigin.split(",").map((x) => x.trim()), credentials: false }));
app.use(express.json({ limit: "100kb", verify: (req, _res, buf) => {
  req.rawBody = buf;
} }));
app.use(express.urlencoded({ extended: false, limit: "20kb" }));
app.use("/api/v2", apiV2Routes);
app.use("/api", rateLimit({ windowMs: 6e4, limit: 120, standardHeaders: true, legacyHeaders: false }));
app.get("/api/health", (_req, res) => res.json({ ok: true, name: config.appName }));
app.get("/api/stats", async (_req, res, next) => {
  try {
    const prisma = require_db();
    const [users, orders, services] = await Promise.all([
      prisma.user.count(),
      prisma.order.count(),
      prisma.service.count({ where: { isActive: true, noDropVerified: true } })
    ]);
    res.json({ users, orders, services, contact: { whatsapp: config.contactWhatsapp, telegram: config.contactTelegram } });
  } catch (err) {
    next(err);
  }
});
app.use("/api/auth", authRoutes);
app.use("/api/services", serviceRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/me", meRoutes);
app.use("/api/deposits", depositRoutes);
app.use("/api/tickets", ticketRoutes);
app.use("/api/admin", adminRoutes);
app.get("/api/cron/worker", async (req, res) => {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.authorization !== `Bearer ${secret}`) return res.status(401).json({ error: "UNAUTHORIZED" });
  try {
    await worker.runOnce();
    res.json({ ok: true });
  } catch (err) {
    console.error("cron worker:", err.message);
    res.status(500).json({ error: "WORKER_FAILED" });
  }
});
app.use("/api", (_req, res) => res.status(404).json({ error: "NOT_FOUND" }));
var FILES = { "/app.js": "app.js", "/styles.css": "styles.css" };
app.get(Object.keys(FILES), (req, res) => res.sendFile(path.join(__dirname, FILES[req.path])));
app.use((_req, res) => res.sendFile(path.join(__dirname, "index.html")));
app.use((err, _req, res, _next) => {
  if (err.name === "ZodError") return res.status(400).json({ error: "VALIDATION_ERROR", details: err.issues });
  if (err.code === "P2002") return res.status(409).json({ error: "DUPLICATE_VALUE" });
  if (err.code === "P2025") return res.status(404).json({ error: "NOT_FOUND" });
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 ? "INTERNAL_SERVER_ERROR" : err.message });
});
if (require.main === module) {
  app.listen(config.port, () => {
    console.log(`${config.appName} berjalan di port ${config.port}`);
    worker.start();
    if (process.env.ENABLE_BOT !== "false") telegram.startManager();
  });
}
module.exports = app;
