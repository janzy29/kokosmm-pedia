var __getOwnPropNames = Object.getOwnPropertyNames;
var __commonJS = (cb, mod) => function __require() {
  try {
    return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
  } catch (e) {
    throw mod = 0, e;
  }
};

// backend/db.js
var require_db = __commonJS({
  "backend/db.js"(exports2, module2) {
    var { PrismaClient } = require("@prisma/client");
    var prisma2 = new PrismaClient({
      log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"]
    });
    module2.exports = prisma2;
  }
});

// prisma/seed.js
require("dotenv").config();
var bcrypt = require("bcryptjs");
var prisma = require_db();
(async () => {
  const email = (process.env.OWNER_EMAIL || "").toLowerCase(), password = process.env.OWNER_PASSWORD || "";
  if (!email || password.length < 10) throw new Error("Isi OWNER_EMAIL dan OWNER_PASSWORD (min 10 karakter) di .env");
  const passwordHash = await bcrypt.hash(password, 12);
  await prisma.user.upsert({ where: { email }, update: { role: "OWNER" }, create: { name: "Owner", email, passwordHash, role: "OWNER" } });
  const cats = [["Instagram", "IG"], ["TikTok", "TT"], ["Telegram", "TG"], ["YouTube", "YT"], ["Facebook", "FB"], ["Lainnya", "+"]];
  for (const [i, [name, icon]] of cats.entries())
    await prisma.category.upsert({ where: { name }, update: {}, create: { name, icon, sortOrder: (i + 1) * 10 } });
  console.log("Seed selesai. Login owner:", email);
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
}).finally(() => prisma.$disconnect());
