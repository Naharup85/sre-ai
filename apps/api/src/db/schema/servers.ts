import {
  pgTable,
  uuid,
  text,
  integer,
  timestamp,
} from "drizzle-orm/pg-core";
import { users } from "./users.js";

export const servers = pgTable("servers", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  type: text("type").notNull(), // 'docker' | 'kubernetes'

  // Docker SSH fields (nullable when type === 'kubernetes')
  host: text("host"),
  sshPort: integer("ssh_port").default(22),
  sshUser: text("ssh_user"),
  publicKey: text("public_key"),
  encryptedPrivateKey: text("encrypted_private_key"),
  privateKeyIv: text("private_key_iv"),
  privateKeyAuthTag: text("private_key_auth_tag"),

  // Kubernetes fields (nullable when type === 'docker')
  namespace: text("namespace").default("default"),
  encryptedKubeconfig: text("encrypted_kubeconfig"),
  kubeconfigIv: text("kubeconfig_iv"),
  kubeconfigAuthTag: text("kubeconfig_auth_tag"),

  status: text("status").notNull().default("pending"), // 'pending' | 'connected' | 'error'
  lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});
