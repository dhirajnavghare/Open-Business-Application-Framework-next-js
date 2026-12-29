import {
  boolean,
  index,
  int,
  mysqlTable,
  text,
  uniqueIndex,
  varchar,
} from "drizzle-orm/mysql-core";
import { createdAtCol, idCol, nullableDatetimeCol, updatedAtCol } from "./helpers";

/**
 * Better Auth 1.7.32 schema (organization + admin + twoFactor plugins).
 * Compatible with both MariaDB 10.11+ and MySQL 8.4 LTS (utf8mb4_unicode_ci).
 */

export const user = mysqlTable(
  "user",
  {
    id: idCol().primaryKey(),
    name: varchar("name", { length: 160 }).notNull(),
    email: varchar("email", { length: 190 }).notNull(),
    emailVerified: boolean("emailVerified").notNull().default(false),
    image: text("image"),
    createdAt: createdAtCol("createdAt"),
    updatedAt: updatedAtCol("updatedAt"),
    role: varchar("role", { length: 48 }).default("user"),
    banned: boolean("banned").default(false),
    banReason: text("banReason"),
    banExpires: nullableDatetimeCol("banExpires"),
    twoFactorEnabled: boolean("twoFactorEnabled").default(false),
  },
  (t) => [uniqueIndex("uq_ba_user_email").on(t.email)],
);

export const session = mysqlTable(
  "session",
  {
    id: idCol().primaryKey(),
    expiresAt: nullableDatetimeCol("expiresAt").notNull(),
    token: varchar("token", { length: 128 }).notNull(),
    createdAt: createdAtCol("createdAt"),
    updatedAt: updatedAtCol("updatedAt"),
    ipAddress: varchar("ipAddress", { length: 64 }),
    userAgent: text("userAgent"),
    userId: varchar("userId", { length: 36 })
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    activeOrganizationId: varchar("activeOrganizationId", { length: 36 }),
    impersonatedBy: varchar("impersonatedBy", { length: 36 }),
  },
  (t) => [
    uniqueIndex("uq_ba_session_token").on(t.token),
    index("idx_ba_session_user").on(t.userId),
    index("idx_ba_session_expires").on(t.expiresAt),
  ],
);

export const account = mysqlTable(
  "account",
  {
    id: idCol().primaryKey(),
    accountId: varchar("accountId", { length: 190 }).notNull(),
    providerId: varchar("providerId", { length: 64 }).notNull(),
    userId: varchar("userId", { length: 36 })
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("accessToken"),
    refreshToken: text("refreshToken"),
    idToken: text("idToken"),
    accessTokenExpiresAt: nullableDatetimeCol("accessTokenExpiresAt"),
    refreshTokenExpiresAt: nullableDatetimeCol("refreshTokenExpiresAt"),
    scope: text("scope"),
    password: text("password"),
    createdAt: createdAtCol("createdAt"),
    updatedAt: updatedAtCol("updatedAt"),
  },
  (t) => [index("idx_ba_account_user").on(t.userId)],
);

export const verification = mysqlTable(
  "verification",
  {
    id: idCol().primaryKey(),
    identifier: varchar("identifier", { length: 190 }).notNull(),
    value: text("value").notNull(),
    expiresAt: nullableDatetimeCol("expiresAt").notNull(),
    createdAt: createdAtCol("createdAt"),
    updatedAt: updatedAtCol("updatedAt"),
  },
  (t) => [
    index("idx_ba_verification_identifier").on(t.identifier),
    index("idx_ba_verification_expires").on(t.expiresAt),
  ],
);

export const organization = mysqlTable(
  "organization",
  {
    id: idCol().primaryKey(),
    name: varchar("name", { length: 160 }).notNull(),
    slug: varchar("slug", { length: 64 }).notNull(),
    logo: text("logo"),
    createdAt: createdAtCol("createdAt"),
    metadata: text("metadata"),
  },
  (t) => [uniqueIndex("uq_ba_org_slug").on(t.slug)],
);

export const member = mysqlTable(
  "member",
  {
    id: idCol().primaryKey(),
    organizationId: varchar("organizationId", { length: 36 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    userId: varchar("userId", { length: 36 })
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    role: varchar("role", { length: 48 }).notNull().default("member"),
    createdAt: createdAtCol("createdAt"),
  },
  (t) => [
    uniqueIndex("uq_ba_member_org_user").on(t.organizationId, t.userId),
    index("idx_ba_member_user").on(t.userId),
  ],
);

export const invitation = mysqlTable(
  "invitation",
  {
    id: idCol().primaryKey(),
    organizationId: varchar("organizationId", { length: 36 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    email: varchar("email", { length: 190 }).notNull(),
    role: varchar("role", { length: 48 }),
    status: varchar("status", { length: 24 }).notNull().default("pending"),
    expiresAt: nullableDatetimeCol("expiresAt").notNull(),
    createdAt: createdAtCol("createdAt"),
    inviterId: varchar("inviterId", { length: 36 })
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (t) => [index("idx_ba_invitation_org").on(t.organizationId)],
);

export const twoFactor = mysqlTable(
  "twoFactor",
  {
    id: idCol().primaryKey(),
    secret: text("secret").notNull(),
    backupCodes: text("backupCodes").notNull(),
    userId: varchar("userId", { length: 36 })
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    verified: boolean("verified").default(false),
    failedVerificationCount: int("failedVerificationCount").default(0),
    lockedUntil: nullableDatetimeCol("lockedUntil"),
  },
  (t) => [index("idx_ba_twofactor_user").on(t.userId)],
);
