import { getTableName } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";

const dialect = new PgDialect();

export interface MockUserRecord {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface MockInstallationRecord {
  id: string;
  userId: string;
  installationId: string;
  accountLogin: string;
  accountType: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface MockRepositoryRecord {
  id: string;
  userId: string;
  installationId: string;
  githubRepoId: number;
  name: string;
  fullName: string;
  ownerLogin: string;
  defaultBranch: string;
  isPrivate: boolean;
  htmlUrl: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface MockProjectRecord {
  id: string;
  userId: string;
  repositoryId: string;
  name: string;
  runtime: string;
  framework: string | null;
  packageManager: string | null;
  buildCommand: string | null;
  startCommand: string | null;
  port: number;
  deploymentTarget: string;
  rootDirectory: string;
  autoDeploy: boolean;
  serverId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface MockServerRecord {
  id: string;
  userId: string;
  name: string;
  type: string;
  host: string | null;
  sshPort: number | null;
  sshUser: string | null;
  publicKey: string | null;
  encryptedPrivateKey: string | null;
  privateKeyIv: string | null;
  privateKeyAuthTag: string | null;
  namespace: string | null;
  encryptedKubeconfig: string | null;
  kubeconfigIv: string | null;
  kubeconfigAuthTag: string | null;
  status: string;
  lastCheckedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface MockProjectEnvVarRecord {
  id: string;
  projectId: string;
  key: string;
  encryptedValue: string;
  iv: string;
  authTag: string;
  isSecret: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface MockDeploymentRecord {
  id: string;
  projectId: string;
  serverId: string | null;
  commitSha: string | null;
  commitMessage: string | null;
  imageTag: string | null;
  status: string;
  trigger: string;
  githubDeliveryId: string | null;
  logs: string;
  hostPort: number | null;
  deploymentUrl: string | null;
  errorMessage: string | null;
  aiAnalysis: any | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  createdAt: Date;
}

export const mockUsersStore: MockUserRecord[] = [];
export const mockInstallationsStore: MockInstallationRecord[] = [];
export const mockRepositoriesStore: MockRepositoryRecord[] = [];
export const mockProjectsStore: MockProjectRecord[] = [];
export const mockServersStore: MockServerRecord[] = [];
export const mockProjectEnvVarsStore: MockProjectEnvVarRecord[] = [];
export const mockDeploymentsStore: MockDeploymentRecord[] = [];

export function resetMockUsers() {
  mockUsersStore.length = 0;
  mockInstallationsStore.length = 0;
  mockRepositoriesStore.length = 0;
  mockProjectsStore.length = 0;
  mockServersStore.length = 0;
  mockProjectEnvVarsStore.length = 0;
  mockDeploymentsStore.length = 0;
}

function getStoreForTable(tableName: string): any[] {
  if (tableName === "users") return mockUsersStore;
  if (tableName === "github_installations") return mockInstallationsStore;
  if (tableName === "repositories") return mockRepositoriesStore;
  if (tableName === "projects") return mockProjectsStore;
  if (tableName === "servers") return mockServersStore;
  if (tableName === "project_env_vars") return mockProjectEnvVarsStore;
  if (tableName === "deployments") return mockDeploymentsStore;
  return [];
}

function matchCondition(record: any, condition: any): boolean {
  if (!condition) return true;
  try {
    const { sql, params } = dialect.sqlToQuery(condition);
    const regex = /"([^"]+)"\."([^"]+)" = \$(\d+)/g;
    let m: RegExpExecArray | null;
    while ((m = regex.exec(sql)) !== null) {
      const colName = m[2];
      const camel = colName.replace(/_([a-z])/g, (_, l) => l.toUpperCase());
      const paramVal = params[parseInt(m[3]) - 1];
      if (record[camel] != paramVal && record[colName] != paramVal) {
        return false;
      }
    }
    return true;
  } catch {
    return true;
  }
}

function projectRecord(record: any, fields?: Record<string, any>) {
  if (!fields) return { ...record };
  const res: Record<string, any> = {};
  for (const k of Object.keys(fields)) {
    res[k] = record[k];
  }
  return res;
}

export const mockDb = {
  select: (fields?: Record<string, any>) => ({
    from: (table: unknown) => {
      const tableName = getTableName(table as any);
      const store = getStoreForTable(tableName);

      const queryObj = {
        where: (condition: unknown) => {
          const filtered = store.filter((item) => matchCondition(item, condition));
          return {
            limit: async (_limitCount: number) => {
              const res = filtered.slice(0, _limitCount);
              return res.map((r) => projectRecord(r, fields));
            },
            orderBy: async (_orderField: unknown) => {
              // Return reverse order (desc)
              const sorted = [...filtered].reverse();
              return sorted.map((r) => projectRecord(r, fields));
            },
            then: (resolve: (val: any) => any, reject?: (err: any) => any) => {
              return Promise.resolve(filtered.map((r) => projectRecord(r, fields))).then(resolve, reject);
            },
          };
        },
        orderBy: async (_orderField: unknown) => {
          const sorted = [...store].reverse();
          return sorted.map((r) => projectRecord(r, fields));
        },
        limit: async (_limitCount: number) => {
          return store.slice(0, _limitCount).map((r) => projectRecord(r, fields));
        },
        then: (resolve: (val: any) => any, reject?: (err: any) => any) => {
          return Promise.resolve(store.map((r) => projectRecord(r, fields))).then(resolve, reject);
        },
      };

      return queryObj;
    },
  }),

  insert: (table: unknown) => {
    const tableName = getTableName(table as any);
    const store = getStoreForTable(tableName);

    return {
      values: (data: any) => ({
        returning: async (fields?: Record<string, any>) => {
          const newId = `rec_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
          const newRecord = {
            id: newId,
            ...data,
            createdAt: new Date(),
            updatedAt: new Date(),
          };
          store.push(newRecord);
          return [projectRecord(newRecord, fields)];
        },
      }),
    };
  },

  update: (table: unknown) => {
    const tableName = getTableName(table as any);
    const store = getStoreForTable(tableName);

    return {
      set: (data: any) => ({
        where: (condition: unknown) => {
          const applyUpdate = () => {
            const foundIdx = store.findIndex((item) => matchCondition(item, condition));
            if (foundIdx === -1) return null;
            store[foundIdx] = {
              ...store[foundIdx],
              ...data,
              updatedAt: new Date(),
            };
            return store[foundIdx];
          };
          let updatedRecord: any;
          let applied = false;
          const ensureApplied = () => {
            if (!applied) {
              applied = true;
              updatedRecord = applyUpdate();
            }
            return updatedRecord;
          };
          return {
            returning: async (fields?: Record<string, any>) => {
              const rec = ensureApplied();
              return rec ? [projectRecord(rec, fields)] : [];
            },
            then: (resolve: (val: any) => any, reject?: (err: any) => any) => {
              ensureApplied();
              return Promise.resolve([]).then(resolve, reject);
            },
          };
        },
      }),
    };
  },

  delete: (table: unknown) => {
    const tableName = getTableName(table as any);
    const store = getStoreForTable(tableName);

    return {
      where: async (condition: unknown) => {
        const toDeleteIndices = store
          .map((item, idx) => (matchCondition(item, condition) ? idx : -1))
          .filter((idx) => idx !== -1)
          .reverse();

        for (const idx of toDeleteIndices) {
          const removed = store.splice(idx, 1)[0];
          // If deleting installation, cascade to repositories
          if (tableName === "github_installations") {
            const repoIndices = mockRepositoriesStore
              .map((r, rIdx) => (r.installationId === removed.id ? rIdx : -1))
              .filter((rIdx) => rIdx !== -1)
              .reverse();
            for (const rIdx of repoIndices) {
              mockRepositoriesStore.splice(rIdx, 1);
            }
          }
        }
        return [];
      },
    };
  },
};
